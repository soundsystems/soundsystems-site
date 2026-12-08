// Scratch + deck audio engine. Loaded lazily, only once sound is turned on.
//
// Two "decks" run in one AudioWorklet processor. A deck plays a mono sample
// at a signed, smoothly slewed rate with cubic interpolation, so it can go
// forward, backward and stand still like a platter under a needle:
//   - the scratch deck loops one synthesized turn of "record" (a vocal-ish
//     "ahh" stab and an "ohh" over a quiet bed), generated in code below;
//   - the track deck plays one decoded track (see player.ts).
// One revolution is one second and eight tenths, the same as the player's
// 33 1/3 rpm clock, so rate = degrees per second / 200.
//
// All sound is generated here or decoded from files the owner uploads.

export const DEG_PER_SEC_AT_1X = 200

const WORKLET = `
class Deck extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: "rate", defaultValue: 0, automationRate: "k-rate" }]
  }
  constructor() {
    super()
    this.buf = null
    this.len = 0
    this.sr = 22050
    this.scale = 1
    this.pos = 0
    this.loop = false
    this.r = 0
    this.blocks = 0
    this.ended = false
    this.port.onmessage = (e) => {
      const d = e.data
      if (d.load) {
        this.buf = d.load
        this.len = d.load.length
        this.sr = d.sr
        this.scale = d.load instanceof Int16Array ? 1 / 32768 : 1
        this.loop = !!d.loop
        this.pos = d.start || 0
        this.ended = false
      } else if (d.unload) {
        this.buf = null
        this.len = 0
      } else if (d.seek !== undefined) {
        this.pos = Math.max(0, Math.min(this.len - 1, d.seek * this.sr))
        this.ended = false
      }
    }
  }
  at(i) {
    const n = this.len
    if (this.loop) {
      i = ((i % n) + n) % n
    } else if (i < 0 || i >= n) {
      return 0
    }
    return this.buf[i] * this.scale
  }
  process(_inputs, outputs, params) {
    const out = outputs[0]
    const L = out[0]
    const R = out[1] || L
    const n = L.length
    if (!this.buf) {
      L.fill(0)
      if (R !== L) R.fill(0)
      return true
    }
    const target = params.rate[0]
    const k = 1 - Math.exp(-1 / (sampleRate * 0.006))
    const step = this.sr / sampleRate
    const len = this.len
    for (let i = 0; i < n; i++) {
      this.r += (target - this.r) * k
      const r = this.r
      let p = this.pos + r * step
      if (this.loop) {
        if (p >= len) p -= len
        else if (p < 0) p += len
      } else if (p >= len - 1) {
        p = len - 1
        if (!this.ended && target > 0) {
          this.ended = true
          this.port.postMessage({ ended: true })
        }
      } else if (p < 0) {
        p = 0
      }
      this.pos = p
      const i0 = Math.floor(p)
      const f = p - i0
      const y0 = this.at(i0 - 1)
      const y1 = this.at(i0)
      const y2 = this.at(i0 + 1)
      const y3 = this.at(i0 + 2)
      const c1 = 0.5 * (y2 - y0)
      const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3
      const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2)
      let s = ((c3 * f + c2) * f + c1) * f + y1
      const a = Math.abs(r) * 8
      s *= a < 1 ? a : 1
      L[i] = s
      if (R !== L) R[i] = s
    }
    if (++this.blocks % 8 === 0) this.port.postMessage({ t: this.pos / this.sr })
    return true
  }
}
registerProcessor("deck", Deck)
`

const SYNTH_SR = 22050
const LOOP_SECONDS = 360 / DEG_PER_SEC_AT_1X // 1.8

// A formant "vowel": sum of three resonators driven by a glottal pulse train.
const makeVowel = (
  out: Float32Array,
  start: number,
  dur: number,
  f0From: number,
  f0To: number,
  formants: ReadonlyArray<readonly [number, number, number]>,
  amp: number
) => {
  const sr = SYNTH_SR
  const n = Math.floor(dur * sr)
  const states = formants.map(([f, bw]) => {
    const r = Math.exp((-Math.PI * bw) / sr)
    return { a1: 2 * r * Math.cos((2 * Math.PI * f) / sr), a2: -r * r, g: 1 - r, w: 0, y1: 0, y2: 0 }
  })
  let phase = 0
  let prev = 0
  const s0 = Math.floor(start * sr)
  for (let i = 0; i < n; i++) {
    const t = i / n
    const f0 = f0From + (f0To - f0From) * t + Math.sin(i / sr * 38) * 2.2
    phase += f0 / sr
    if (phase >= 1) phase -= 1
    // Rosenberg-style glottal pulse, then differentiate (lip radiation).
    const g =
      phase < 0.4
        ? 0.5 * (1 - Math.cos((Math.PI * phase) / 0.4))
        : phase < 0.5
          ? Math.cos((Math.PI * (phase - 0.4)) / 0.2)
          : 0
    const src = (g - prev) * 8
    prev = g
    let y = 0
    for (let k = 0; k < states.length; k++) {
      const s = states[k]
      const v = s.g * src + s.a1 * s.y1 + s.a2 * s.y2
      s.y2 = s.y1
      s.y1 = v
      y += v * formants[k][2]
    }
    const env = Math.min(1, i / (0.02 * sr)) * Math.min(1, (n - i) / (0.09 * sr))
    const j = (s0 + i) % out.length
    out[j] += y * env * amp
  }
}

const makeLoop = (): Float32Array => {
  const sr = SYNTH_SR
  const n = Math.round(LOOP_SECONDS * sr)
  const out = new Float32Array(n)
  // Quiet bed: integer cycles per loop so the seam is seamless.
  const tones: ReadonlyArray<readonly [number, number]> = [
    [99 / LOOP_SECONDS, 0.1],
    [198 / LOOP_SECONDS, 0.05],
    [396 / LOOP_SECONDS, 0.035],
    [472 / LOOP_SECONDS, 0.025],
    [593 / LOOP_SECONDS, 0.022]
  ]
  for (let i = 0; i < n; i++) {
    const t = i / sr
    let v = 0
    for (const [f, a] of tones) v += Math.sin(2 * Math.PI * f * t) * a
    out[i] = v
  }
  // Kicks at 0 and half way, closed hats at the quarter marks.
  const kick = (at: number) => {
    const m = Math.floor(0.22 * sr)
    let ph = 0
    for (let i = 0; i < m; i++) {
      const t = i / sr
      ph += (45 + 90 * Math.exp(-t * 28)) / sr
      out[(Math.floor(at * sr) + i) % n] += Math.sin(2 * Math.PI * ph) * Math.exp(-t * 13) * 0.55
    }
  }
  const hat = (at: number) => {
    const m = Math.floor(0.045 * sr)
    let last = 0
    for (let i = 0; i < m; i++) {
      const w = Math.random() * 2 - 1
      const hp = w - last
      last = w
      out[(Math.floor(at * sr) + i) % n] += hp * Math.exp(-i / (0.012 * sr)) * 0.16
    }
  }
  kick(0)
  kick(LOOP_SECONDS / 2)
  hat(LOOP_SECONDS / 4)
  hat((LOOP_SECONDS * 3) / 4)
  // The stabs: a falling "ahh" and a lower "ohh".
  makeVowel(out, 0.02, 0.55, 168, 118, [[730, 80, 1], [1090, 90, 0.55], [2440, 120, 0.3]], 0.2)
  makeVowel(out, 0.93, 0.5, 112, 92, [[570, 80, 1], [840, 90, 0.5], [2410, 120, 0.25]], 0.2)
  let peak = 0
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]))
  const norm = peak > 0 ? 0.8 / peak : 1
  for (let i = 0; i < n; i++) out[i] *= norm
  return out
}

// Surface noise: soft hiss with sparse crackle pops, loopable.
const makeNoise = (ctx: BaseAudioContext): AudioBuffer => {
  const sr = SYNTH_SR
  const n = sr * 2
  const buf = ctx.createBuffer(1, n, sr)
  const d = buf.getChannelData(0)
  let b0 = 0
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1
    b0 = 0.97 * b0 + 0.03 * w
    d[i] = (w - b0) * 0.25
    if (Math.random() < 0.0006) d[i] += (Math.random() * 2 - 1) * 0.9
  }
  return buf
}

export type Engine = {
  ctx: AudioContext
  setEnabled(on: boolean): void
  /** Feed one disc frame. omega in deg/s. */
  frame(f: { omega: number; held: boolean; driven: boolean; dt: number }): void
  blip(): void
  hasTrack(): boolean
  /** Load a mono Int16 sample at sampleRate; resolves once the worklet has it. */
  loadTrack(samples: Int16Array, sampleRate: number): void
  unloadTrack(): void
  seekTrack(seconds: number): void
  onTrackEnded(cb: () => void): void
  trackTime(): number
  destroy(): void
}

export const createEngine = async (ctx: AudioContext): Promise<Engine> => {
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }))
  try {
    await ctx.audioWorklet.addModule(url)
  } finally {
    URL.revokeObjectURL(url)
  }

  const mkDeck = () =>
    new AudioWorkletNode(ctx, "deck", { numberOfInputs: 0, outputChannelCount: [2] })
  const scratch = mkDeck()
  const track = mkDeck()
  const scratchGain = ctx.createGain()
  const trackGain = ctx.createGain()
  scratchGain.gain.value = 0
  trackGain.gain.value = 0
  scratch.connect(scratchGain)
  track.connect(trackGain)

  const noiseGain = ctx.createGain()
  noiseGain.gain.value = 0
  const noiseFilter = ctx.createBiquadFilter()
  noiseFilter.type = "bandpass"
  noiseFilter.frequency.value = 3000
  noiseFilter.Q.value = 0.5
  const noiseSrc = ctx.createBufferSource()
  noiseSrc.buffer = makeNoise(ctx)
  noiseSrc.loop = true
  noiseSrc.connect(noiseFilter).connect(noiseGain)
  noiseSrc.start()

  // Speed opens the lowpass: slow drags sound dull, fast ones bright.
  const lowpass = ctx.createBiquadFilter()
  lowpass.type = "lowpass"
  lowpass.frequency.value = 2500
  lowpass.Q.value = 0.4
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -14
  comp.ratio.value = 4
  const master = ctx.createGain()
  master.gain.value = 0
  scratchGain.connect(lowpass)
  trackGain.connect(lowpass)
  lowpass.connect(comp)
  noiseGain.connect(comp)
  comp.connect(master).connect(ctx.destination)

  // Synthesize one turn of record and hand it to the scratch deck.
  const loop = makeLoop()
  scratch.port.postMessage({ load: loop, sr: SYNTH_SR, loop: true, start: 0 })

  const scratchRate = scratch.parameters.get("rate")!
  const trackRate = track.parameters.get("rate")!
  let blipUntil = 0
  let trackLoaded = false
  let trackPos = 0
  let endedCb: (() => void) | null = null
  track.port.onmessage = (e) => {
    const d = e.data as { t?: number; ended?: boolean }
    if (d.t !== undefined) trackPos = d.t
    if (d.ended) endedCb?.()
  }

  // Smoothed values (per-frame, in JS) feeding the audio params.
  let rS = 0
  let lpS = 2500
  let sGain = 0
  let nGain = 0

  const engine: Engine = {
    ctx,
    setEnabled(on) {
      master.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, 0.04)
    },
    frame({ omega, held, driven, dt }) {
      // Smooth the measured speed: pointer events arrive unevenly.
      const tau = trackLoaded ? 0.018 : 0.03
      rS += (omega / DEG_PER_SEC_AT_1X - rS) * (1 - Math.exp(-dt / tau))
      if (Math.abs(rS) < 0.0005) rS = 0
      const speed = Math.abs(rS)
      const blipping = ctx.currentTime < blipUntil
      if (trackLoaded) {
        trackRate.value = rS
        if (!blipping) scratchRate.value = 0
      } else {
        if (!blipping) scratchRate.value = rS
        trackRate.value = 0
      }
      const k = 1 - Math.exp(-dt / 0.035)
      // Idle spin is silent; only a hand or a coasting fling makes noise.
      const synthTarget = !trackLoaded && (held || driven) ? Math.min(1, speed / 0.6) ** 0.7 : 0
      sGain += (synthTarget - sGain) * k
      if (!blipping) scratchGain.gain.value = sGain
      trackGain.gain.value = trackLoaded ? 1 : 0
      const noiseTarget = held || driven ? Math.min(1, speed / 3) * (trackLoaded ? 0.1 : 0.28) : 0
      nGain += (noiseTarget - nGain) * k
      noiseGain.gain.value = nGain
      const lpTarget = 2500 + Math.min(1, speed / 2.2) * 8500
      lpS += (lpTarget - lpS) * k
      lowpass.frequency.value = trackLoaded ? Math.max(lpS, 6000) : lpS
      noiseFilter.frequency.value = 1500 + Math.min(1, speed / 3) * 4500
    },
    blip() {
      // A tiny confirmation scrub so the toggle feels alive.
      const t = ctx.currentTime
      blipUntil = t + 0.25
      sGain = 0
      scratchGain.gain.cancelScheduledValues(t)
      scratchRate.setValueAtTime(0.1, t)
      scratchRate.linearRampToValueAtTime(1.9, t + 0.07)
      scratchRate.linearRampToValueAtTime(0, t + 0.2)
      scratchGain.gain.setValueAtTime(0.4, t)
      scratchGain.gain.linearRampToValueAtTime(0, t + 0.22)
    },
    hasTrack: () => trackLoaded,
    loadTrack(samples, sr) {
      trackPos = 0
      track.port.postMessage({ load: samples, sr, loop: false, start: 0 }, [samples.buffer])
      trackLoaded = true
    },
    unloadTrack() {
      track.port.postMessage({ unload: true })
      trackLoaded = false
      trackPos = 0
    },
    seekTrack(s) {
      track.port.postMessage({ seek: s })
      trackPos = s
    },
    onTrackEnded(cb) {
      endedCb = cb
    },
    trackTime: () => trackPos,
    destroy() {
      try {
        noiseSrc.stop()
      } catch {}
      scratch.disconnect()
      track.disconnect()
      master.disconnect()
    }
  }
  return engine
}
