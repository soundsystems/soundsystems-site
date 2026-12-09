// Scratch + deck audio engine. Loaded lazily, only once sound is turned on.
//
// Decks run in one AudioWorklet processor. A deck plays a mono sample
// at a signed, smoothly slewed rate with cubic interpolation, so it can go
// forward, backward and stand still like a platter under a needle:
//   - the scratch deck loops one synthesized turn of "record" (a vocal-ish
//     "ahh" stab and an "ohh" over a quiet bed), generated in code below;
//   - the track node plays one decoded track (see player.ts) with two voices:
//     deck A and deck B (an "instant double" of the same track), each with its
//     own platter, mixed by an equal-power crossfader.
// One revolution is one second and eight tenths, the same as the player's
// 33 1/3 rpm clock, so rate = degrees per second / 200.
//
// All sound is generated here or decoded from files the owner uploads.

export { DEG_PER_SEC_AT_1X } from "./sound-engine-consts.ts"
import { DEG_PER_SEC_AT_1X } from "./sound-engine-consts.ts"

// One processor type. A node plays one buffer with one or two voices (two
// playheads over the same memory: the track node uses voice 0 for deck A and
// voice 1 for deck B, the "instant double", so the decoded track is held once).
// Each voice has its own signed, slewed rate and its own stereo output.
const WORKLET = `
class Deck extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "rate", defaultValue: 0, automationRate: "k-rate" },
      { name: "rateB", defaultValue: 0, automationRate: "k-rate" }
    ]
  }
  constructor(opts) {
    super()
    const po = (opts && opts.processorOptions) || {}
    this.nv = po.voices === 2 ? 2 : 1
    this.v = []
    for (let i = 0; i < this.nv; i++) this.v.push({ pos: 0, r: 0, ended: false })
    this.buf = null
    this.len = 0
    this.sr = 22050
    this.scale = 1
    this.loop = false
    this.blocks = 0
    this.port.onmessage = (e) => {
      const d = e.data
      if (d.load) {
        this.buf = d.load
        this.len = d.load.length
        this.sr = d.sr
        this.scale = d.load instanceof Int16Array ? 1 / 32768 : 1
        this.loop = !!d.loop
        for (const v of this.v) {
          v.pos = d.start || 0
          v.ended = false
        }
      } else if (d.unload) {
        this.buf = null
        this.len = 0
      } else if (d.seek !== undefined) {
        const p = Math.max(0, Math.min(this.len - 1, d.seek * this.sr))
        for (let i = 0; i < this.nv; i++) {
          if (d.voice === undefined || d.voice === i) {
            this.v[i].pos = p
            this.v[i].ended = false
          }
        }
      } else if (d.skip !== undefined) {
        const v = this.v[d.voice || 0]
        if (v && this.len) {
          v.pos = Math.max(0, Math.min(this.len - 1, v.pos + d.skip * this.sr))
          v.ended = false
        }
      } else if (d.sync) {
        // Copy voice 0's playhead and speed to voice 1, sample exact.
        if (this.nv === 2) {
          this.v[1].pos = this.v[0].pos
          this.v[1].r = this.v[0].r
          this.v[1].ended = this.v[0].ended
        }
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
  render(v, target, L, R, primary) {
    const n = L.length
    const k = 1 - Math.exp(-1 / (sampleRate * 0.006))
    const step = this.sr / sampleRate
    const len = this.len
    for (let i = 0; i < n; i++) {
      v.r += (target - v.r) * k
      const r = v.r
      let p = v.pos + r * step
      if (this.loop) {
        if (p >= len) p -= len
        else if (p < 0) p += len
      } else if (p >= len - 1) {
        p = len - 1
        if (!v.ended && target > 0) {
          v.ended = true
          if (primary) this.port.postMessage({ ended: true })
        }
      } else if (p < 0) {
        p = 0
      }
      v.pos = p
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
  }
  process(_inputs, outputs, params) {
    for (let vi = 0; vi < this.nv; vi++) {
      const out = outputs[vi]
      if (!out || !out[0]) continue
      const L = out[0]
      const R = out[1] || L
      if (!this.buf) {
        L.fill(0)
        if (R !== L) R.fill(0)
        continue
      }
      const target = vi === 0 ? params.rate[0] : params.rateB[0]
      this.render(this.v[vi], target, L, R, vi === 0)
    }
    if (this.buf && ++this.blocks % 8 === 0) {
      this.port.postMessage({ t: this.v.map((v) => v.pos / this.sr) })
    }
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

export type DeckId = "a" | "b"
export type FxType = "reverb" | "flanger"

// FX step limits. Shortest flanger LFO period 1/16 s (16 Hz): at 1/32 beat and
// a high tempo the raw step is a few ms, which would turn the sweep into a
// buzzy ring-mod. Longest 64 s, so 32 beats is a slow sweep even at low tempos.
// Reverb decay 0.12 s to 32 s (a 32 s stereo impulse is about 12 MB at 48 kHz).
const FX_LFO_MIN_PERIOD = 1 / 16
const FX_LFO_MAX_PERIOD = 64
const FX_REVERB_MIN_RT60 = 0.12
const FX_REVERB_MAX_RT60 = 32

// Reverb impulse: stereo noise with an exponential decay that falls 60 dB over
// rt60 seconds, darkening as it decays, with a short fade-in. Made in code.
const makeImpulse = (ctx: BaseAudioContext, rt60: number): AudioBuffer => {
  const sr = ctx.sampleRate
  const n = Math.max(1, Math.floor(rt60 * sr))
  const buf = ctx.createBuffer(2, n, sr)
  const k = 6.907755 / rt60 // ln(1000): -60 dB at rt60
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c)
    let lp = 0
    let energy = 0
    for (let i = 0; i < n; i++) {
      const t = i / sr
      const w = Math.random() * 2 - 1
      // One-pole lowpass whose cutoff falls over the tail.
      const a = 0.15 + 0.8 * Math.min(1, t / rt60)
      lp += (w - lp) * (1 - a)
      const env = Math.exp(-k * t) * Math.min(1, t / 0.008)
      const v = lp * env
      d[i] = v
      energy += v * v
    }
    const g = energy > 0 ? 0.6 / Math.sqrt(energy) : 0
    for (let i = 0; i < n; i++) d[i] *= g
  }
  return buf
}

export type Engine = {
  ctx: AudioContext
  setEnabled(on: boolean): void
  /** Feed one platter frame. omega in deg/s. */
  frame(f: { omega: number; held: boolean; driven: boolean; dt: number }, deck?: DeckId): void
  blip(): void
  hasTrack(): boolean
  /** Load a mono Int16 sample; both decks get it (deck B is an instant double). */
  loadTrack(samples: Int16Array, sampleRate: number): void
  unloadTrack(): void
  /** Seek one deck, or both when deck is omitted. */
  seekTrack(seconds: number, deck?: DeckId): void
  /** Jump a deck's playhead by seconds (negative = back). */
  skip(deck: DeckId, seconds: number): void
  /** Snap deck B's playhead and speed to deck A's, sample exact. */
  resync(): void
  /** Master FX after the crossfader. wet 0..1 (0 = bypass); seconds = step
   * length in time (beats x 60 / tempo): reverb decay (RT60) or flanger LFO period.
   * Clamped so the extremes stay musical: flanger period 1/16 s to 64 s (LFO
   * 0.0156 to 16 Hz), reverb RT60 0.12 s to 32 s. */
  setFx(fx: { type: FxType; wet: number; seconds: number }): void
  /** While the page is hidden (no animation frames), hold or ramp the deck
   * rates on the audio clock. Frames take over again by themselves. */
  driveRates(a: number, b: number, tau: number): void
  /** iOS background: send the output through a media element instead of
   * straight to the speakers (only when a stream destination was given). */
  setBackgroundRoute(on: boolean): void
  /** Crossfader, 0 = all A, 1 = all B (equal power). */
  setXfade(x: number): void
  xfadeGains(): { a: number; b: number }
  onTrackEnded(cb: () => void): void
  trackTime(deck?: DeckId): number
  trackDuration(): number
  destroy(): void
}

export const createEngine = async (
  ctx: AudioContext,
  opts: { bgDest?: MediaStreamAudioDestinationNode | null } = {}
): Promise<Engine> => {
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }))
  try {
    await ctx.audioWorklet.addModule(url)
  } finally {
    URL.revokeObjectURL(url)
  }

  const scratch = new AudioWorkletNode(ctx, "deck", { numberOfInputs: 0, outputChannelCount: [2] })
  // One node, two voices over the same decoded track: deck A and deck B.
  const track = new AudioWorkletNode(ctx, "deck", {
    numberOfInputs: 0,
    numberOfOutputs: 2,
    outputChannelCount: [2, 2],
    processorOptions: { voices: 2 }
  })
  const scratchGain = ctx.createGain()
  const gainA = ctx.createGain()
  const gainB = ctx.createGain()
  scratchGain.gain.value = 0
  gainA.gain.value = 0
  gainB.gain.value = 0
  scratch.connect(scratchGain)
  track.connect(gainA, 0)
  track.connect(gainB, 1)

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
  gainA.connect(lowpass)
  gainB.connect(lowpass)
  noiseGain.connect(comp)

  // ---- Master FX (after the crossfader, so on both decks) ----------------
  // lowpass -> dry ----------------------------------------------> comp
  //         -> reverb send -> convolver x2 (crossfaded on change) -> comp
  //         -> flanger: (x + delay(x, LFO-modulated, feedback)) / 2 -> comp
  // Equal-power dry/wet; at wet 0 the dry gain is exactly 1 and the wet
  // branches are disconnected, so the signal path is the plain dry one.
  const dry = ctx.createGain()
  lowpass.connect(dry).connect(comp)
  const revWet = ctx.createGain()
  revWet.gain.value = 0
  revWet.connect(comp)
  const convs = [ctx.createConvolver(), ctx.createConvolver()]
  const convGains = convs.map((c) => {
    const g = ctx.createGain()
    g.gain.value = 0
    c.connect(g).connect(revWet)
    return g
  })
  let convIdx = 0
  let revRt = 0
  const flgWet = ctx.createGain()
  flgWet.gain.value = 0
  flgWet.connect(comp)
  const flgMix = ctx.createGain()
  flgMix.gain.value = 0.5
  flgMix.connect(flgWet)
  const flgDelay = ctx.createDelay(0.05)
  flgDelay.delayTime.value = 0.0028
  const flgFb = ctx.createGain()
  flgFb.gain.value = 0.55
  flgDelay.connect(flgFb).connect(flgDelay)
  flgDelay.connect(flgMix)
  const lfo = ctx.createOscillator()
  lfo.type = "triangle"
  lfo.frequency.value = 0.5
  const lfoDepth = ctx.createGain()
  lfoDepth.gain.value = 0.0022
  lfo.connect(lfoDepth).connect(flgDelay.delayTime)
  lfo.start()
  let fxType: FxType = "reverb"
  let fxWet = 0
  let revOn = false
  let flgOn = false
  let offTimer = 0
  const setBranch = (which: "rev" | "flg", on: boolean) => {
    if (which === "rev" && on !== revOn) {
      revOn = on
      if (on) convs.forEach((c) => lowpass.connect(c))
      else convs.forEach((c) => lowpass.disconnect(c))
    }
    if (which === "flg" && on !== flgOn) {
      flgOn = on
      if (on) {
        lowpass.connect(flgDelay)
        lowpass.connect(flgMix)
      } else {
        lowpass.disconnect(flgDelay)
        lowpass.disconnect(flgMix)
      }
    }
  }
  const setReverbTime = (rt: number) => {
    if (revRt && Math.abs(rt - revRt) / revRt < 0.03) return
    revRt = rt
    const t = ctx.currentTime
    const next = 1 - convIdx
    convs[next].buffer = makeImpulse(ctx, rt)
    convGains[convIdx].gain.setTargetAtTime(0, t, 0.03)
    convGains[next].gain.cancelScheduledValues(t)
    convGains[next].gain.setTargetAtTime(1, t, 0.03)
    convIdx = next
  }

  // Output: straight to the speakers, or (iOS background) through a media
  // stream that a hidden <audio> element plays.
  const direct = ctx.createGain()
  comp.connect(master).connect(direct).connect(ctx.destination)
  const bgGain = ctx.createGain()
  bgGain.gain.value = 0
  if (opts.bgDest) master.connect(bgGain).connect(opts.bgDest)
  let bgDriven = false

  // Synthesize one turn of record and hand it to the scratch deck.
  const loop = makeLoop()
  scratch.port.postMessage({ load: loop, sr: SYNTH_SR, loop: true, start: 0 })

  const scratchRate = scratch.parameters.get("rate")!
  const rateA = track.parameters.get("rate")!
  const rateB = track.parameters.get("rateB")!
  let blipUntil = 0
  let trackLoaded = false
  let trackLen = 0
  const pos = { a: 0, b: 0 }
  let endedCb: (() => void) | null = null
  track.port.onmessage = (e) => {
    const d = e.data as { t?: number[]; ended?: boolean }
    if (d.t) {
      pos.a = d.t[0]
      pos.b = d.t[1] ?? d.t[0]
    }
    if (d.ended) endedCb?.()
  }

  // Equal-power crossfader.
  let xf = 0
  const xg = () => ({ a: Math.cos((xf * Math.PI) / 2), b: Math.sin((xf * Math.PI) / 2) })

  // Smoothed values (per-frame, in JS) feeding the audio params.
  const rS = { a: 0, b: 0 }
  const speedOf = { a: 0, b: 0 }
  const active = { a: false, b: false }
  let lpS = 2500
  let sGain = 0
  let nGain = 0

  const engine: Engine = {
    ctx,
    setEnabled(on) {
      master.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, 0.04)
    },
    frame({ omega, held, driven, dt }, deck = "a") {
      if (bgDriven) {
        // Frames are back: drop the audio-clock ramps and continue from the
        // rates they reached, so there is no step.
        bgDriven = false
        const t = ctx.currentTime
        for (const [k, prm] of [["a", rateA], ["b", rateB]] as const) {
          const v = prm.value
          prm.cancelScheduledValues(t)
          prm.value = v
          rS[k] = v
        }
      }
      // Smooth the measured speed: pointer events arrive unevenly.
      const tau = trackLoaded ? 0.018 : 0.03
      let r = rS[deck] + (omega / DEG_PER_SEC_AT_1X - rS[deck]) * (1 - Math.exp(-dt / tau))
      if (Math.abs(r) < 0.0005) r = 0
      rS[deck] = r
      speedOf[deck] = Math.abs(r)
      active[deck] = held || driven
      const blipping = ctx.currentTime < blipUntil
      if (deck === "b") {
        // Deck B only plays the track (it is hidden until there is a playlist).
        rateB.value = trackLoaded ? r : 0
        return
      }
      const speed = speedOf.a
      if (trackLoaded) {
        rateA.value = r
        if (!blipping) scratchRate.value = 0
      } else {
        if (!blipping) scratchRate.value = r
        rateA.value = 0
      }
      const k = 1 - Math.exp(-dt / 0.035)
      // Idle spin is silent; only a hand or a coasting fling makes noise.
      const synthTarget = !trackLoaded && (held || driven) ? Math.min(1, speed / 0.6) ** 0.7 : 0
      sGain += (synthTarget - sGain) * k
      if (!blipping) scratchGain.gain.value = sGain
      const g = xg()
      gainA.gain.value = trackLoaded ? g.a : 0
      gainB.gain.value = trackLoaded ? g.b : 0
      // Surface noise and brightness follow whichever deck is being worked.
      const g2 = trackLoaded ? g : { a: 1, b: 0 }
      const work = Math.max(active.a ? speed * g2.a : 0, active.b ? speedOf.b * g2.b : 0)
      const anyActive = (active.a && g2.a > 0.05) || (active.b && g2.b > 0.05)
      const noiseTarget = anyActive ? Math.min(1, work / 3) * (trackLoaded ? 0.1 : 0.28) : 0
      nGain += (noiseTarget - nGain) * k
      noiseGain.gain.value = nGain
      const bright = trackLoaded ? Math.max(speed * g2.a, speedOf.b * g2.b) : speed
      const lpTarget = 2500 + Math.min(1, bright / 2.2) * 8500
      lpS += (lpTarget - lpS) * k
      lowpass.frequency.value = trackLoaded ? Math.max(lpS, 6000) : lpS
      noiseFilter.frequency.value = 1500 + Math.min(1, work / 3) * 4500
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
      pos.a = 0
      pos.b = 0
      trackLen = samples.length / sr
      track.port.postMessage({ load: samples, sr, loop: false, start: 0 }, [samples.buffer])
      trackLoaded = true
    },
    unloadTrack() {
      track.port.postMessage({ unload: true })
      trackLoaded = false
      pos.a = 0
      pos.b = 0
      trackLen = 0
    },
    seekTrack(s, deck) {
      track.port.postMessage(deck ? { seek: s, voice: deck === "b" ? 1 : 0 } : { seek: s })
      if (!deck || deck === "a") pos.a = s
      if (!deck || deck === "b") pos.b = s
    },
    skip(deck, seconds) {
      if (!trackLoaded) return
      track.port.postMessage({ skip: seconds, voice: deck === "b" ? 1 : 0 })
      pos[deck] = Math.max(0, Math.min(trackLen, pos[deck] + seconds))
    },
    resync() {
      if (!trackLoaded) return
      track.port.postMessage({ sync: true })
      pos.b = pos.a
      rS.b = rS.a
    },
    setXfade(x) {
      xf = Math.max(0, Math.min(1, x))
      if (!trackLoaded) return
      const g = xg()
      gainA.gain.value = g.a
      gainB.gain.value = g.b
    },
    xfadeGains: xg,
    setFx({ type, wet, seconds }) {
      const t = ctx.currentTime
      const w = Math.max(0, Math.min(1, wet))
      const sec = Math.max(FX_LFO_MIN_PERIOD, Math.min(FX_LFO_MAX_PERIOD, seconds))
      fxType = type
      fxWet = w
      window.clearTimeout(offTimer)
      const dryG = Math.cos((w * Math.PI) / 2)
      const wetG = Math.sin((w * Math.PI) / 2)
      // Linear ramps land exactly on the target (bit-exact dry at wet 0).
      const ramp = (prm: AudioParam, v: number) => {
        const cur = prm.value
        prm.cancelScheduledValues(t)
        prm.setValueAtTime(cur, t)
        prm.linearRampToValueAtTime(v, t + 0.03)
      }
      ramp(dry.gain, w === 0 ? 1 : dryG)
      if (w > 0) setBranch(type === "reverb" ? "rev" : "flg", true)
      ramp(revWet.gain, type === "reverb" ? wetG : 0)
      ramp(flgWet.gain, type === "flanger" ? wetG : 0)
      if (type === "reverb" || revRt === 0) setReverbTime(Math.max(FX_REVERB_MIN_RT60, Math.min(FX_REVERB_MAX_RT60, sec)))
      lfo.frequency.setTargetAtTime(1 / sec, t, 0.05)
      // Disconnect idle branches once their gain has faded (saves CPU; at
      // wet 0 the path is exactly the dry one).
      offTimer = window.setTimeout(() => {
        if (fxWet === 0 || fxType !== "flanger") setBranch("flg", false)
        if (fxWet === 0 || fxType !== "reverb") setBranch("rev", false)
      }, 300)
    },
    driveRates(a, b, tau) {
      bgDriven = true
      const t = ctx.currentTime
      for (const [prm, v] of [[rateA, trackLoaded ? a : 0], [rateB, trackLoaded ? b : 0]] as const) {
        const cur = prm.value
        prm.cancelScheduledValues(t)
        prm.setValueAtTime(cur, t)
        prm.setTargetAtTime(v, t, Math.max(0.005, tau))
      }
    },
    setBackgroundRoute(on) {
      if (!opts.bgDest) return
      const t = ctx.currentTime
      direct.gain.setTargetAtTime(on ? 0 : 1, t, 0.03)
      bgGain.gain.setTargetAtTime(on ? 1 : 0, t, 0.03)
    },
    onTrackEnded(cb) {
      endedCb = cb
    },
    trackTime: (deck = "a") => pos[deck],
    trackDuration: () => trackLen,
    destroy() {
      try {
        noiseSrc.stop()
      } catch {}
      try {
        lfo.stop()
      } catch {}
      scratch.disconnect()
      track.disconnect()
      master.disconnect()
    }
  }
  return engine
}
