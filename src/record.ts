// Mix recorder: taps the engine's master output (post crossfader, FX, master
// gain and limiter) two ways at once:
//   - a MediaRecorder (compressed: webm/opus, or mp4 on Safari) = "small"
//   - a raw PCM tap in an AudioWorklet, kept as 16-bit stereo = "wav"
// Stop doesn't download straight away: the rec control offers wav / small.
// Agents pass stop_recording { format }. Loaded lazily the first time the
// user (or a WebMCP agent) hits rec, so it adds nothing to the first paint.

import { getEngine, isSoundOn, loadEngine, setSound, unlockAudio } from "./sound.ts"
import type { Engine } from "./sound-engine.ts"

export type RecFormat = "wav" | "small"

export type RecState = {
  recording: boolean
  startedAt: number | null
  elapsed: number
  mime: string | null
  /** A finished take waiting for a wav / small choice. */
  pending: boolean
  /** The raw capture hit its memory cap; the wav holds only the start. */
  capped: boolean
}

export type RecResult =
  | {
      ok: true
      mime: string
      bytes: number
      duration: number
      name: string
      format: RecFormat
      /** Object URL of the recording (revoke when done). Also on window.__sndsysLastMix. */
      url: string
    }
  | { ok: false; error: string }

type Take = {
  small: Blob | null
  smallMime: string
  wavParts: Blob[]
  wavBytes: number
  wavRate: number
  frames: number
  capped: boolean
  duration: number
  stamp: string
}

type LastMix = { blob: Blob; url: string; mime: string; bytes: number; duration: number; name: string; format: RecFormat; at: number }

declare global {
  interface Window {
    __sndsysLastMix?: LastMix
    /** Both files of the last take, for checks. */
    __sndsysLastTake?: { wav: Blob | null; small: Blob | null; frames: number; rate: number; capped: boolean; dropped: number }
  }
}

// Raw capture limits. 16-bit stereo is about 11.5 MB a minute at 48 kHz, and
// phones can run out of memory on very long sets, so the raw capture stops
// at a cap (small keeps going). Phones get a lower cap.
const isPhone = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 820
const capBytes = () => (isPhone() ? 420 : 900) * 1024 * 1024

// PCM tap worklet. Idle until "start". It copies the master into pooled
// stereo buffers (sent in by the main thread and transferred back), so the
// audio thread never allocates once recording. Each pool buffer holds
// BLOCKS render quanta (128 frames each).
const TAP = `
class SndsysRecTap extends AudioWorkletProcessor {
  constructor() {
    super()
    this.pool = []
    this.cur = null
    this.at = 0
    this.on = false
    this.views = new WeakMap()
    this.port.onmessage = (e) => {
      const d = e.data
      if (d.pool) { for (const b of d.pool) this.pool.push(b) }
      else if (d.cmd === "start") { this.on = true }
      else if (d.cmd === "stop") {
        this.on = false
        if (this.cur && this.at) this.port.postMessage({ buf: this.cur, frames: this.at / 2, end: true }, [this.cur])
        else this.port.postMessage({ end: true })
        this.cur = null
        this.at = 0
      }
    }
  }
  process(inputs) {
    if (!this.on) return true
    const inp = inputs[0]
    const l = inp && inp[0]
    if (!l) return true
    const r = inp[1] || l
    const n = l.length
    let i = 0
    while (i < n) {
      if (!this.cur) {
        this.cur = this.pool.pop() || null
        this.at = 0
        if (!this.cur) { this.port.postMessage({ drop: n - i }); return true }
      }
      let f = this.views.get(this.cur)
      if (!f) { f = new Float32Array(this.cur); this.views.set(this.cur, f) }
      const room = (f.length - this.at) / 2
      const take = Math.min(room, n - i)
      for (let k = 0; k < take; k++) {
        f[this.at++] = l[i + k]
        f[this.at++] = r[i + k]
      }
      i += take
      if (this.at === f.length) {
        this.port.postMessage({ buf: this.cur, frames: f.length / 2 }, [this.cur])
        this.cur = null
        this.at = 0
      }
    }
    return true
  }
}
registerProcessor("sndsys-rec-tap", SndsysRecTap)
`

const BLOCKS = 32 // 4096 frames per pooled buffer (~85 ms at 48 kHz)
const POOL = 12

const pickMime = () => {
  const MR = window.MediaRecorder
  if (!MR) return null
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/aac", "audio/ogg;codecs=opus"]) {
    if (MR.isTypeSupported(t)) return t
  }
  return ""
}

const pad = (n: number) => (n < 10 ? "0" + n : String(n))
const stamp = () => {
  const d = new Date()
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "-" + pad(d.getHours()) + pad(d.getMinutes())
}
const extOf = (mime: string) => (mime.includes("mp4") || mime.includes("aac") ? "mp4" : mime.includes("ogg") ? "ogg" : "webm")

let rec: MediaRecorder | null = null
let chunks: BlobPart[] = []
let mime: string | null = null
let startedAt: number | null = null
let tick = 0
let take: Take | null = null
const listeners = new Set<() => void>()

// Raw capture state for the running take.
let tap: AudioWorkletNode | null = null
let tapSink: GainNode | null = null
let tapEng: Engine | null = null
let tapMod: Promise<void> | null = null
let rawParts: Blob[] = []
let rawBytes = 0
let rawFrames = 0
let rawRate = 48000
let rawCapped = false
let rawDropped = 0
let rawEnd: (() => void) | null = null

const emit = () => listeners.forEach((fn) => fn())
export const onRecChange = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export const recState = (): RecState => ({
  recording: !!rec && rec.state !== "inactive",
  startedAt,
  elapsed: startedAt ? (performance.now() - startedAt) / 1000 : 0,
  mime,
  pending: !!take,
  capped: !!take?.capped
})

const download = (blob: Blob, name: string) => {
  const a = document.createElement("a")
  const url = URL.createObjectURL(blob)
  a.href = url
  a.download = name
  a.rel = "noopener"
  a.style.display = "none"
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

// 16-bit PCM WAV header (44 bytes). Sizes are 32-bit; 4 GB is about 6 hours
// of stereo 48 kHz, far past the memory cap, so plain RIFF is enough.
const wavHeader = (bytes: number, rate: number, ch = 2, bits = 16) => {
  const b = new ArrayBuffer(44)
  const v = new DataView(b)
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i))
  }
  str(0, "RIFF")
  v.setUint32(4, 36 + bytes, true)
  str(8, "WAVE")
  str(12, "fmt ")
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, ch, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, (rate * ch * bits) / 8, true)
  v.setUint16(32, (ch * bits) / 8, true)
  v.setUint16(34, bits, true)
  str(36, "data")
  v.setUint32(40, bytes, true)
  return b
}

// Float stereo chunk -> 16-bit little-endian interleaved. Plain rounding and
// clipping; no dither (inaudible at 16 bits for a mix, and keeps it exact).
const toInt16 = (buf: ArrayBuffer, frames: number) => {
  const f = new Float32Array(buf, 0, frames * 2)
  const out = new Int16Array(frames * 2)
  for (let i = 0; i < f.length; i++) {
    const x = f[i]!
    const y = x >= 1 ? 32767 : x <= -1 ? -32768 : Math.round(x * 32767)
    out[i] = y
  }
  return out
}

const setupTap = async (eng: Engine) => {
  const ctx = eng.ctx
  if (!ctx.audioWorklet || typeof AudioWorkletNode === "undefined") return false
  try {
    if (!tapMod) {
      tapMod = (async () => {
        const url = URL.createObjectURL(new Blob([TAP], { type: "application/javascript" }))
        try {
          await ctx.audioWorklet.addModule(url)
        } finally {
          URL.revokeObjectURL(url)
        }
      })()
    }
    await tapMod
    const node = new AudioWorkletNode(ctx, "sndsys-rec-tap", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: "explicit",
      channelInterpretation: "speakers"
    })
    // Pull the node without making a sound.
    const sink = ctx.createGain()
    sink.gain.value = 0
    node.connect(sink).connect(ctx.destination)
    const cap = capBytes()
    node.port.onmessage = (e) => {
      const d = e.data as { buf?: ArrayBuffer; frames?: number; end?: boolean; drop?: number }
      if (d.drop) {
        // The pool ran dry (main thread stalled for over a second): keep the
        // timeline by writing silence for the missed frames.
        rawDropped += d.drop
        if (!rawCapped) {
          rawParts.push(new Blob([new Int16Array(d.drop * 2).buffer]))
          rawBytes += d.drop * 4
          rawFrames += d.drop
        }
      }
      if (d.buf && d.frames) {
        if (!rawCapped) {
          const pcm = toInt16(d.buf, d.frames)
          rawParts.push(new Blob([pcm.buffer]))
          rawBytes += pcm.byteLength
          rawFrames += d.frames
          if (rawBytes >= cap) rawCapped = true
        }
        // Return the buffer to the pool.
        try {
          node.port.postMessage({ pool: [d.buf] }, [d.buf])
        } catch {}
      }
      if (d.end) {
        rawEnd?.()
        rawEnd = null
      }
    }
    const pool: ArrayBuffer[] = []
    for (let i = 0; i < POOL; i++) pool.push(new ArrayBuffer(BLOCKS * 128 * 2 * 4))
    node.port.postMessage({ pool }, pool)
    eng.connectMasterTap(node)
    tap = node
    tapSink = sink
    tapEng = eng
    rawRate = ctx.sampleRate
    return true
  } catch {
    tapMod = null
    return false
  }
}

const teardownTap = () => {
  if (tap) {
    tapEng?.disconnectMasterTap(tap)
    try {
      tap.port.onmessage = null
      tap.disconnect()
    } catch {}
  }
  try {
    tapSink?.disconnect()
  } catch {}
  tap = null
  tapSink = null
  tapEng = null
}

export const startRecording = async (): Promise<{ ok: true; mime: string; wav: boolean } | { ok: false; error: string }> => {
  if (rec && rec.state !== "inactive") return { ok: false, error: "already recording" }
  if (typeof MediaRecorder === "undefined") return { ok: false, error: "MediaRecorder is not supported here" }
  const chosen = pickMime()
  if (chosen === null) return { ok: false, error: "MediaRecorder is not supported here" }

  unlockAudio()
  if (!isSoundOn()) setSound(true, { quiet: true })
  const eng = await loadEngine()
  if (!eng) return { ok: false, error: "audio is not available" }
  void eng.ctx.resume().catch(() => {})

  // A new take replaces one still waiting for a choice.
  take = null
  teardownTap()
  rawParts = []
  rawBytes = 0
  rawFrames = 0
  rawCapped = false
  rawDropped = 0

  const stream = eng.tapMaster()
  const wav = await setupTap(eng)
  mime = chosen
  chunks = []
  try {
    rec = new MediaRecorder(stream, chosen ? { mimeType: chosen, audioBitsPerSecond: 256_000 } : { audioBitsPerSecond: 256_000 })
  } catch (e) {
    eng.releaseTap()
    teardownTap()
    rec = null
    mime = null
    emit()
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
  mime = rec.mimeType || chosen || "audio/webm"
  rec.ondataavailable = (e) => {
    if (e.data && e.data.size) chunks.push(e.data)
  }
  tap?.port.postMessage({ cmd: "start" })
  startedAt = performance.now()
  window.clearInterval(tick)
  tick = window.setInterval(emit, 250)
  rec.start(1000)
  emit()
  return { ok: true, mime: mime!, wav }
}

const fileFor = (t: Take, format: RecFormat) => {
  if (format === "wav") {
    if (!t.frames) return null
    const blob = new Blob([wavHeader(t.wavBytes, t.wavRate), ...t.wavParts], { type: "audio/wav" })
    return { blob, mime: "audio/wav", name: "sndsys-mix-" + t.stamp + ".wav", duration: t.frames / t.wavRate }
  }
  if (!t.small) return null
  return { blob: t.small, mime: t.smallMime, name: "sndsys-mix-" + t.stamp + "." + extOf(t.smallMime), duration: t.duration }
}

/** Save a finished take in the chosen format (the wav / small choice). */
export const saveRecording = (format: RecFormat): RecResult => {
  const t = take
  if (!t) return { ok: false, error: "no recording to save" }
  const f = fileFor(t, format) ?? fileFor(t, format === "wav" ? "small" : "wav")
  if (!f) return { ok: false, error: "recording is empty" }
  const fmt: RecFormat = f.mime === "audio/wav" ? "wav" : "small"
  const url = URL.createObjectURL(f.blob)
  if (window.__sndsysLastMix?.url) URL.revokeObjectURL(window.__sndsysLastMix.url)
  window.__sndsysLastMix = { blob: f.blob, url, mime: f.mime, bytes: f.blob.size, duration: f.duration, name: f.name, format: fmt, at: Date.now() }
  download(f.blob, f.name)
  return { ok: true, mime: f.mime, bytes: f.blob.size, duration: f.duration, name: f.name, format: fmt, url }
}

export const stopRecording = async (opts: { format?: RecFormat; defer?: boolean } = {}): Promise<RecResult> => {
  const eng = getEngine()
  const r = rec
  if (!r || r.state === "inactive") {
    eng?.releaseTap()
    rec = null
    startedAt = null
    window.clearInterval(tick)
    emit()
    return { ok: false, error: "not recording" }
  }
  const duration = startedAt ? (performance.now() - startedAt) / 1000 : 0
  const usedMime = mime || r.mimeType || "audio/webm"
  const node = tap
  const rawDone = node
    ? new Promise<void>((resolve) => {
        rawEnd = resolve
        window.setTimeout(resolve, 1500)
        node.port.postMessage({ cmd: "stop" })
      })
    : Promise.resolve()
  let blob: Blob | null = null
  try {
    blob = await new Promise<Blob>((resolve, reject) => {
      r.onstop = () => resolve(new Blob(chunks, { type: usedMime }))
      r.onerror = () => reject(new Error("recording failed"))
      try {
        r.stop()
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)))
      }
    })
  } catch {
    blob = null
  }
  await rawDone
  eng?.releaseTap()
  const t: Take = {
    small: blob,
    smallMime: usedMime,
    wavParts: rawParts,
    wavBytes: rawBytes,
    wavRate: rawRate,
    frames: rawFrames,
    capped: rawCapped,
    duration,
    stamp: stamp()
  }
  teardownTap()
  rawParts = []
  rec = null
  startedAt = null
  window.clearInterval(tick)
  chunks = []
  mime = null
  if (!t.small && !t.frames) {
    emit()
    return { ok: false, error: "recording failed" }
  }
  take = t
  window.__sndsysLastTake = {
    wav: t.frames ? new Blob([wavHeader(t.wavBytes, t.wavRate), ...t.wavParts], { type: "audio/wav" }) : null,
    small: t.small,
    frames: t.frames,
    rate: t.wavRate,
    capped: t.capped,
    dropped: rawDropped
  }
  emit()
  if (opts.defer) return { ok: true, mime: "", bytes: 0, duration, name: "", format: "small", url: "" }
  const want: RecFormat = opts.format === "wav" ? "wav" : "small"
  const res = saveRecording(want)
  if (res.ok && want === "wav" && res.format !== "wav") return { ok: false, error: "wav capture is not available here" }
  return res
}
