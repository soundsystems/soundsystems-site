// Mix recorder: taps the engine's master output (post crossfader, FX and
// master gain) into a MediaRecorder. Loaded lazily the first time the user
// (or a WebMCP agent) hits rec, so it adds nothing to the first paint.
//
// Chrome / Firefox: audio/webm;codecs=opus. Safari: audio/mp4 (aac). The file
// downloads on stop; agents also get an object URL and duration/size.

import { getEngine, isSoundOn, loadEngine, setSound, unlockAudio } from "./sound.ts"

export type RecState = {
  recording: boolean
  startedAt: number | null
  elapsed: number
  mime: string | null
}

export type RecResult =
  | {
      ok: true
      mime: string
      bytes: number
      duration: number
      name: string
      /** Object URL of the recording (revoke when done). Also on window.__sndsysLastMix. */
      url: string
    }
  | { ok: false; error: string }

type LastMix = { blob: Blob; url: string; mime: string; bytes: number; duration: number; name: string; at: number }

declare global {
  interface Window {
    __sndsysLastMix?: LastMix
  }
}

const pickMime = () => {
  const MR = window.MediaRecorder
  if (!MR) return null
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/aac", "audio/ogg;codecs=opus"]) {
    if (MR.isTypeSupported(t)) return t
  }
  return ""
}

const pad = (n: number) => (n < 10 ? "0" + n : String(n))
const stampName = (ext: string) => {
  const d = new Date()
  return "sndsys-mix-" + d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "-" + pad(d.getHours()) + pad(d.getMinutes()) + "." + ext
}
const extOf = (mime: string) => (mime.includes("mp4") || mime.includes("aac") ? "mp4" : mime.includes("ogg") ? "ogg" : "webm")

let rec: MediaRecorder | null = null
let chunks: BlobPart[] = []
let mime: string | null = null
let startedAt: number | null = null
let tick = 0
const listeners = new Set<() => void>()

const emit = () => listeners.forEach((fn) => fn())
export const onRecChange = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export const recState = (): RecState => ({
  recording: !!rec && rec.state !== "inactive",
  startedAt,
  elapsed: startedAt ? (performance.now() - startedAt) / 1000 : 0,
  mime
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

export const startRecording = async (): Promise<{ ok: true; mime: string } | { ok: false; error: string }> => {
  if (rec && rec.state !== "inactive") return { ok: false, error: "already recording" }
  if (typeof MediaRecorder === "undefined") return { ok: false, error: "MediaRecorder is not supported here" }
  const chosen = pickMime()
  if (chosen === null) return { ok: false, error: "MediaRecorder is not supported here" }

  unlockAudio()
  if (!isSoundOn()) setSound(true, { quiet: true })
  const eng = await loadEngine()
  if (!eng) return { ok: false, error: "audio is not available" }
  void eng.ctx.resume().catch(() => {})

  const stream = eng.tapMaster()
  mime = chosen
  chunks = []
  try {
    rec = new MediaRecorder(stream, chosen ? { mimeType: chosen, audioBitsPerSecond: 256_000 } : { audioBitsPerSecond: 256_000 })
  } catch (e) {
    eng.releaseTap()
    rec = null
    mime = null
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
  mime = rec.mimeType || chosen || "audio/webm"
  rec.ondataavailable = (e) => {
    if (e.data && e.data.size) chunks.push(e.data)
  }
  startedAt = performance.now()
  window.clearInterval(tick)
  tick = window.setInterval(emit, 250)
  rec.start(1000)
  emit()
  return { ok: true, mime: mime! }
}

export const stopRecording = async (): Promise<RecResult> => {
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
  let blob: Blob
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
  } catch (e) {
    eng?.releaseTap()
    rec = null
    startedAt = null
    window.clearInterval(tick)
    chunks = []
    emit()
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
  eng?.releaseTap()
  rec = null
  startedAt = null
  window.clearInterval(tick)
  chunks = []
  mime = null
  emit()

  const name = stampName(extOf(usedMime))
  const url = URL.createObjectURL(blob)
  if (window.__sndsysLastMix?.url) URL.revokeObjectURL(window.__sndsysLastMix.url)
  window.__sndsysLastMix = { blob, url, mime: usedMime, bytes: blob.size, duration, name, at: Date.now() }
  download(blob, name)
  return { ok: true, mime: usedMime, bytes: blob.size, duration, name, url }
}
