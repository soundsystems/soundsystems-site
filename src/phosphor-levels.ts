// Pure mapping for the master phosphor meter. Kept free of DOM and audio so
// the band, row and afterglow maths can be tested in Node.

export const N = 7
export const TAU = 0.52 // seconds, Hairline Phosphor's default afterglow

// Column edges in Hz: sub, bass, low-mid, mid, high-mid, presence, air.
export const BANDS: ReadonlyArray<readonly [number, number]> = [
  [30, 60],
  [60, 120],
  [120, 250],
  [250, 500],
  [500, 1200],
  [1200, 4000],
  [4000, 14000]
]

export const bandLevel = (freq: Uint8Array, sampleRate: number, fftSize: number, lo: number, hi: number) => {
  const binHz = sampleRate / fftSize
  const i0 = Math.max(1, Math.floor(lo / binHz))
  const i1 = Math.min(freq.length - 1, Math.ceil(hi / binHz))
  let peak = 0
  for (let i = i0; i <= i1; i++) if (freq[i]! > peak) peak = freq[i]!
  // Music sits well below full scale; lift and soft-clip so quiet passages
  // still light a row without slamming every column on a loud master.
  const n = peak / 255
  return Math.tanh(n * 2.4)
}

export const rowLit = (level: number, rowFromBottom: number) => level >= (rowFromBottom + 0.35) / N

export const decay = (value: number, dt: number, tau = TAU) => value * Math.exp(-dt / tau)

/** Cross splash around the XY pad cell: full at the point, softer on the arms. */
export const PAD_SPLASH: ReadonlyArray<readonly [number, number, number]> = [
  [0, 0, 1],
  [1, 0, 0.4],
  [-1, 0, 0.4],
  [0, 1, 0.4],
  [0, -1, 0.4]
]

export const padCellAt = (x: number, y: number) => ({
  col: Math.round(((Math.max(-1, Math.min(1, x)) + 1) / 2) * (N - 1)),
  row: Math.round((1 - Math.max(0, Math.min(1, y))) * (N - 1))
})

export const lightPadGlow = (glow: Float32Array, x: number, y: number, amt = 1) => {
  const { col, row } = padCellAt(x, y)
  for (const [dc, dr, k] of PAD_SPLASH) {
    const cc = col + dc
    const rr = row + dr
    if (cc < 0 || cc >= N || rr < 0 || rr >= N) continue
    const i = rr * N + cc
    glow[i] = Math.max(glow[i]!, amt * k)
  }
}

const padHoldIndex = (x: number, y: number) => {
  const held = new Set<number>()
  const { col, row } = padCellAt(x, y)
  for (const [dc, dr] of PAD_SPLASH) {
    const cc = col + dc
    const rr = row + dr
    if (cc < 0 || cc >= N || rr < 0 || rr >= N) continue
    held.add(rr * N + cc)
  }
  return held
}

/** True when any cell still carries afterglow. */
export const padGlowAbove = (glow: Float32Array, eps: number) => {
  for (let i = 0; i < glow.length; i++) if (glow[i]! > eps) return true
  return false
}

/** True when glow remains outside the latched splash, such as a fading trail. */
export const padTrailAbove = (glow: Float32Array, x: number, y: number, eps: number) => {
  const held = padHoldIndex(x, y)
  for (let i = 0; i < glow.length; i++) {
    if (!held.has(i) && glow[i]! > eps) return true
  }
  return false
}

export type PadGlowStep = {
  snap: boolean
  dragging: boolean
  latched: boolean
  x: number
  y: number
  clearIdle: boolean
}

/** Advance XY pad afterglow. A latched idle point stays lit after decay. */
export const advancePadGlow = (glow: Float32Array, dt: number, state: PadGlowStep) => {
  if (!state.snap) {
    for (let i = 0; i < glow.length; i++) glow[i] = decay(glow[i]!, dt)
  } else if (state.latched && !state.dragging) {
    glow.fill(0)
  }
  if (state.dragging || state.latched) lightPadGlow(glow, state.x, state.y, 1)
  else if (state.snap && state.clearIdle) glow.fill(0)
}

export type BufferPeakRms = { peak: number; rms: number }

/** One pass over a time-domain buffer: peak and RMS, no extra analyser. */
export const bufferPeakRms = (buf: Float32Array): BufferPeakRms => {
  let peak = 0
  let sumSq = 0
  const n = buf.length
  for (let i = 0; i < n; i++) {
    const v = buf[i]!
    const a = v < 0 ? -v : v
    if (a > peak) peak = a
    sumSq += v * v
  }
  return { peak, rms: n > 0 ? Math.sqrt(sumSq / n) : 0 }
}

/** Peak absolute sample in a time-domain buffer, 0..1+. */
export const peakAbs = (buf: Float32Array) => bufferPeakRms(buf).peak

/** -1 dBFS: the limiter is being pushed. */
export const CLIP = 10 ** (-1 / 20)

export const clipHot = (peak: number) => peak > CLIP

export const METER_FLOOR_DB = -36
export const METER_ROWS = 9
export const METER_COLS = 3

/** Peak to 0..1 on a -36 dB .. 0 dB meter. */
export const dbLevel = (peak: number) => {
  if (!(peak > 0)) return 0
  const db = 20 * Math.log10(peak)
  if (db <= METER_FLOOR_DB) return 0
  if (db >= 0) return 1
  return (db - METER_FLOOR_DB) / -METER_FLOOR_DB
}

/** Channel VU ceiling: the column fills at CLIP (-1 dBFS). Clip lives on the LEDs above. */
export const VU_CEIL_DB = -1

/** Peak to 0..1 on a -36 dB .. CLIP meter. */
export const vuDbLevel = (peak: number) => {
  if (!(peak > 0)) return 0
  const db = 20 * Math.log10(peak)
  if (db <= METER_FLOOR_DB) return 0
  if (db >= VU_CEIL_DB) return 1
  return (db - METER_FLOOR_DB) / (VU_CEIL_DB - METER_FLOOR_DB)
}

/** Fast peak-meter attack: transients still read, single-sample flicker does not. */
export const METER_ATTACK_TAU = 0.018
/** Exponential release after a pause, brake, or quieter passage. */
export const METER_RELEASE_TAU = 0.33
/** Seconds the peak-hold pip stays put before it falls. */
export const METER_PEAK_HOLD_S = 0.16
/** Exponential fall of the peak-hold pip after the hold window. */
export const METER_PEAK_FALL_TAU = 0.29
/** Snap residual envelope to rest so a paused meter cannot stick. */
export const METER_SETTLE = 0.004

export type ChannelMeterState = {
  level: number
  peak: number
  peakHoldUntil: number
}

export const newChannelMeter = (): ChannelMeterState => ({
  level: 0,
  peak: 0,
  peakHoldUntil: 0
})

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

/** Frame-rate independent one-pole follow. */
export const followMeter = (current: number, target: number, dt: number, tau: number) => {
  const t = Math.max(1e-4, tau)
  const d = Math.max(0, dt)
  return current + (target - current) * (1 - Math.exp(-d / t))
}

const settleRest = (value: number, target: number) => (target <= 0 && value < METER_SETTLE ? 0 : value)

/**
 * Ballistic channel meter: short attack, exponential release, peak hold then fall.
 * Mutates `meter` in place so a 30 fps Low Power Mode frame stays allocation-free.
 * `snap` jumps to the live sample (prefers-reduced-motion).
 */
export const stepChannelMeter = (
  meter: ChannelMeterState,
  sample: number,
  dt: number,
  now: number,
  snap = false
): ChannelMeterState => {
  const target = Number.isFinite(sample) ? clamp01(sample) : 0
  if (snap) {
    meter.level = target
    meter.peak = target
    meter.peakHoldUntil = 0
    return meter
  }

  const tau = target > meter.level ? METER_ATTACK_TAU : METER_RELEASE_TAU
  meter.level = settleRest(followMeter(meter.level, target, dt, tau), target)

  if (target >= meter.peak) {
    meter.peak = target
    meter.peakHoldUntil = now + METER_PEAK_HOLD_S
  } else if (now >= meter.peakHoldUntil) {
    meter.peak = settleRest(followMeter(meter.peak, target, dt, METER_PEAK_FALL_TAU), target)
  }
  if (meter.peak < meter.level) meter.peak = meter.level
  if (meter.peak <= 0) meter.peakHoldUntil = 0
  return meter
}

/** Wall-clock step for meter ballistics. Caps a hitch without assuming 60 fps. */
export const meterDelta = (nowMs: number, lastMs: number, fallback = 1 / 30) => {
  if (!(lastMs > 0) || !(nowMs > lastMs)) return fallback
  return Math.min(0.1, (nowMs - lastMs) / 1000)
}

/** True while the bar, peak pip, live sample, or clip lamp still needs frames. */
export const channelMeterLive = (
  meter: ChannelMeterState,
  samplePeak: number,
  now: number,
  clipUntil: number,
  silent = 0.008
) => samplePeak > silent || meter.level > 0 || meter.peak > 0 || now < clipUntil

/**
 * How fully a LED row is lit, 0..1. The leading row uses the leftover fraction
 * so the bar can fall through a segment instead of popping off.
 */
export const meterLedAmount = (level: number, rowFromBottom: number, rows = METER_ROWS) => {
  const fill = clamp01(level) * rows
  return clamp01(fill - rowFromBottom)
}

/** Pixel height of the lit slice inside one LED, measured up from its floor. */
export const meterLedFillPx = (level: number, rowFromBottom: number, ledHeight: number, rows = METER_ROWS) =>
  Math.max(0, ledHeight) * meterLedAmount(level, rowFromBottom, rows)

/** LED zone for a row counted from the bottom: green, amber, red. */
export const meterZone = (rowFromBottom: number, rows = METER_ROWS): "g" | "y" | "r" => {
  const t = (rowFromBottom + 1) / rows
  if (t > 0.88) return "r"
  if (t > 0.66) return "y"
  return "g"
}

/** Beat phase 0..1 from track time, BPM and first-downbeat offset. */
export const beatPhase = (time: number, bpm: number, offset: number) => {
  if (!(bpm > 0)) return 0
  const beats = (time - offset) / (60 / bpm)
  return ((beats % 1) + 1) % 1
}

/** Signed phase error in beats, wrapped to -0.5..0.5. */
export const phaseDelta = (a: number, b: number) => {
  let d = a - b
  if (d > 0.5) d -= 1
  if (d < -0.5) d += 1
  return d
}

export const PHASE_LOCK = 0.045

// ---- channel VU (phosphor column in the volume fader track) ----

/** Target segment count on a mixer-length fader. Never fewer than 22. */
export const VU_SEGS_TARGET = 28
export const VU_SEGS_MIN = 22
export const VU_SEGS_MAX = 36
/** CSS pixel pitch that keeps a segment crisp. */
export const VU_SEG_PITCH = 4.8
/** Reserved meter width inside the 44px fader hit area. */
export const VU_CSS_W = 18
/** Cap device pixel ratio so two strips stay cheap beside other GPU work. */
export const VU_DPR_CAP = 2
/** Peak-hold fallback when the deck has no BPM, in seconds. */
export const VU_PEAK_HOLD_FALLBACK_S = 0.5
/** Exponential fall of the peak hairline after the hold window. */
export const VU_PEAK_FALL_TAU = 0.42
/** Time-based phosphor persistence after the live level drops. */
export const VU_PERSIST_TAU = 0.38
/** Fast attack so transients still read on the column. */
export const VU_ATTACK_TAU = 0.016
/** Live-level release, quicker than persistence so the trail can lag. */
export const VU_RELEASE_TAU = 0.22
/** Cool-white phosphor used when a deck has no cover tint yet. */
export const VU_COOL_R = 0.92
export const VU_COOL_G = 0.96
export const VU_COOL_B = 1
/** Clip LEDs: identical hot red-amber on every track. */
export const VU_CLIP_R = 1
export const VU_CLIP_G = 0.36
export const VU_CLIP_B = 0.22
/** Stereo clip LEDs above the fader travel: one segment per column. */
export const VU_CLIP_SEGS = 2
/**
 * In-track red-amber overload segments, sitting just below the cap at 100%.
 * Together with the LED pair above the cap that is five red steps.
 */
export const VU_OVER_SEGS = 4
/** Red steps: four in-track segments plus the LED pair. */
export const VU_OVER_STEPS = 5
/**
 * Step thresholds in dBFS. A real mixer ladder: first red at CLIP, then
 * +1, +3, +5, and the top LEDs at the trim ceiling.
 */
export const VU_OVER_STEP_DB: readonly number[] = [-1, 1, 3, 5, 6.66]
/** Fader cap height in CSS pixels. Covers the top of the meter at 100%. */
export const VU_CAP_PX = 14
/** Crest at or above this (dB) reads as an open, peaky hit: no squash boost. */
export const VU_CREST_OPEN_DB = 8
/** Crest at or below this (dB) reads as brickwalled: full squash boost. */
export const VU_CREST_FLAT_DB = 2
/** Extra dB added to the overload score when the buffer is fully squashed. */
export const VU_SQUASH_BOOST_DB = 4.5
/** Dim '+' / cap glow at one red step. Full glow at the top of the ladder. */
export const VU_CLIP_GLOW_MIN = 0.74
/** Crossfade time for a new cover tint, matching the pill wash. */
export const VU_TINT_FADE_TAU = 0.28
/** Hue gap from clip red-amber that still reads as clipping, in degrees. */
export const VU_RED_HUE_GUARD_DEG = 40
/** Below this saturation a tint cannot be mistaken for clip red. */
export const VU_RED_SAT_GUARD = 0.22
/** Guard rotates a warm confusable tint to this gold hue. */
export const VU_SAFE_HUE_WARM = 54
/** Guard rotates a magenta/red confusable tint to this violet hue. */
export const VU_SAFE_HUE_COOL = 292
/** After a hue shift, keep chroma from climbing back toward clip. */
export const VU_GUARD_SAT_CAP = 0.4
/** Meter tints stay this muted even when the cover is vivid. */
export const VU_TINT_SAT_CAP = 0.38
/** Lit segments stay mostly white-hot, with only a faint album tint. */
export const VU_LIT_TINT = 0.14
/** Afterglow / decay trail carries more of the album tint. */
export const VU_TRAIL_TINT = 0.58
/** Dim unlit cell guide carries the album tint. */
export const VU_GUIDE_TINT = 0.5
/** Peak hairline below clip stays close to white. */
export const VU_PEAK_TINT = 0.18
/** Snap residual glow to rest. */
export const VU_SETTLE = 0.004
/** aria-valuenow updates at most this often, in milliseconds. */
export const VU_ARIA_MS = 250

export type VuColumnState = {
  level: number
  persist: number
  peak: number
  peakHoldUntil: number
}

export type VuMeterState = {
  l: VuColumnState
  r: VuColumnState
}

export const newVuColumn = (): VuColumnState => ({
  level: 0,
  persist: 0,
  peak: 0,
  peakHoldUntil: 0
})

export const newVuMeter = (): VuMeterState => ({
  l: newVuColumn(),
  r: newVuColumn()
})

/** Scale segment count to the fader length so cells stay crisp. */
export const vuSegmentCount = (cssHeight: number) => {
  if (!(cssHeight > 0)) return VU_SEGS_TARGET
  const n = Math.round(cssHeight / VU_SEG_PITCH)
  if (n < VU_SEGS_MIN) return VU_SEGS_MIN
  if (n > VU_SEGS_MAX) return VU_SEGS_MAX
  return n
}

/** Identical CSS box for WebGL and the 2D fallback. Height follows the track. */
export const vuFallbackSize = (trackW: number, trackH: number) => {
  const cssW = VU_CSS_W
  const cssH = Math.max(1, Math.round(trackH > 0 ? trackH : 0))
  const segs = vuSegmentCount(cssH)
  return {
    cssW,
    cssH,
    segs,
    trackW: Math.max(0, trackW),
    dprCap: VU_DPR_CAP
  }
}

export const vuBackingSize = (cssW: number, cssH: number, dpr: number) => {
  const cap = Math.min(Math.max(1, dpr || 1), VU_DPR_CAP)
  return {
    w: Math.max(1, Math.round(cssW * cap)),
    h: Math.max(1, Math.round(cssH * cap)),
    dpr: cap
  }
}

/**
 * Map analyser peaks onto the two columns. The existing channel tap exposes
 * one time-domain buffer, so both columns share that mono peak unless a
 * second channel buffer is already available.
 */
export const vuStereoLevels = (leftPeak: number, rightPeak?: number) => {
  const l = vuDbLevel(leftPeak)
  const r = rightPeak === undefined ? l : vuDbLevel(rightPeak)
  return { l, r }
}

const settleVu = (value: number) => (value < VU_SETTLE ? 0 : value)

/** Advance one phosphor column: ballistics, persistence, peak hold then fall. */
export const stepVuColumn = (
  col: VuColumnState,
  sample: number,
  dt: number,
  now: number,
  snap = false,
  holdS = VU_PEAK_HOLD_FALLBACK_S
): VuColumnState => {
  const target = Number.isFinite(sample) ? clamp01(sample) : 0
  if (snap) {
    col.level = target
    col.persist = target
    col.peak = target
    col.peakHoldUntil = 0
    return col
  }

  const tau = target > col.level ? VU_ATTACK_TAU : VU_RELEASE_TAU
  col.level = settleVu(followMeter(col.level, target, dt, tau))
  if (target <= 0 && col.level < VU_SETTLE) col.level = 0

  if (col.level >= col.persist) col.persist = col.level
  else col.persist = settleVu(decay(col.persist, dt, VU_PERSIST_TAU))
  if (col.persist < col.level) col.persist = col.level

  const hold = holdS > 0 && Number.isFinite(holdS) ? holdS : VU_PEAK_HOLD_FALLBACK_S
  if (target >= col.peak) {
    col.peak = target
    col.peakHoldUntil = now + hold
  } else if (now >= col.peakHoldUntil) {
    col.peak = settleVu(followMeter(col.peak, target, dt, VU_PEAK_FALL_TAU))
  }
  if (col.peak < col.persist) col.peak = col.persist
  if (col.peak <= 0) col.peakHoldUntil = 0
  return col
}

export const stepVuMeter = (
  meter: VuMeterState,
  left: number,
  right: number,
  dt: number,
  now: number,
  snap = false,
  holdS = VU_PEAK_HOLD_FALLBACK_S
): VuMeterState => {
  stepVuColumn(meter.l, left, dt, now, snap, holdS)
  stepVuColumn(meter.r, right, dt, now, snap, holdS)
  return meter
}

export const clearVuPeaks = (meter: VuMeterState) => {
  meter.l.peak = meter.l.persist
  meter.r.peak = meter.r.persist
  meter.l.peakHoldUntil = 0
  meter.r.peakHoldUntil = 0
}

export const restVuMeter = (meter: VuMeterState) => {
  meter.l = newVuColumn()
  meter.r = newVuColumn()
}

export const vuMeterLive = (meter: VuMeterState, samplePeak: number, silent = 0.008) =>
  samplePeak > silent ||
  meter.l.level > 0 ||
  meter.r.level > 0 ||
  meter.l.persist > 0 ||
  meter.r.persist > 0 ||
  meter.l.peak > 0 ||
  meter.r.peak > 0

/** Integer 0..100 for the louder column, used by the throttled meter role. */
export const vuAriaNow = (meter: VuMeterState) =>
  Math.round(Math.max(meter.l.persist, meter.r.persist) * 100)

/** Spatial afterglow just above the lit column, matching the fragment shader. */
export const vuAfterglow = (y: number, level: number) => Math.exp(-Math.max(0, y - level) * 26) * 0.42

export type VuRgb = { r: number; g: number; b: number }

export const vuCoolWhite = (): VuRgb => ({ r: VU_COOL_R, g: VU_COOL_G, b: VU_COOL_B })
export const vuClipRgb = (): VuRgb => ({ r: VU_CLIP_R, g: VU_CLIP_G, b: VU_CLIP_B })

export const vuRgbFrom255 = (tint: readonly [number, number, number]): VuRgb => ({
  r: tint[0] / 255,
  g: tint[1] / 255,
  b: tint[2] / 255
})

const vuMixRgb = (a: VuRgb, b: VuRgb, t: number): VuRgb => {
  const k = t < 0 ? 0 : t > 1 ? 1 : t
  return {
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k
  }
}

export const vuHueSat = (c: VuRgb) => {
  const max = Math.max(c.r, c.g, c.b)
  const min = Math.min(c.r, c.g, c.b)
  const l = (max + min) / 2
  const d = max - min
  if (d <= 1e-6) return { h: 0, s: 0, l }
  const s = d / (1 - Math.abs(2 * l - 1))
  const h = max === c.r ? ((c.g - c.b) / d + 6) % 6 : max === c.g ? (c.b - c.r) / d + 2 : (c.r - c.g) / d + 4
  return { h: h * 60, s, l }
}

const vuRgbFromHsl = (h: number, s: number, l: number): VuRgb => {
  const hue = ((h % 360) + 360) % 360
  const sat = s < 0 ? 0 : s > 1 ? 1 : s
  const lit = l < 0 ? 0 : l > 1 ? 1 : l
  const c = (1 - Math.abs(2 * lit - 1)) * sat
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1))
  const m = lit - c / 2
  const rgb = hue < 60 ? [c, x, 0] : hue < 60 * 2 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x]
  return { r: rgb[0]! + m, g: rgb[1]! + m, b: rgb[2]! + m }
}

export const vuHueDist = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

/** Heard tempo: analysed BPM times the deck cruise, or null with no BPM. */
export const vuHeardBpm = (bpm: number | null | undefined, cruise = 1) => {
  if (!(typeof bpm === "number" && bpm > 0 && Number.isFinite(bpm))) return null
  const rate = Math.abs(cruise)
  if (!(rate > 0) || !Number.isFinite(rate)) return bpm
  return bpm * rate
}

/** Peak hairline holds for one beat, or ~0.5s when BPM is missing. */
export const vuPeakHoldS = (bpm: number | null | undefined) => {
  if (typeof bpm === "number" && bpm > 0 && Number.isFinite(bpm)) return 60 / bpm
  return VU_PEAK_HOLD_FALLBACK_S
}

/** True when a sample is at or above 0 dBFS. */
export const vuClipHot = (peak: number) => peak >= 1

const dbOf = (amp: number) => (amp > 0 ? 20 * Math.log10(amp) : Number.NEGATIVE_INFINITY)

/** Peak-to-RMS crest in dB. Open music sits high; a brickwall sits near 0. */
export const crestFactorDb = (peak: number, rms: number) => {
  if (!(peak > 0) || !(rms > 0)) return VU_CREST_OPEN_DB
  return 20 * Math.log10(peak / rms)
}

/**
 * 0 when the buffer is peaky, 1 when it is squashed flat. Used so a dense
 * limited hit lights more red than a lone transient at the same peak.
 */
export const squashAmt = (peak: number, rms: number) => {
  const span = VU_CREST_OPEN_DB - VU_CREST_FLAT_DB
  if (!(span > 0)) return 0
  const t = (VU_CREST_OPEN_DB - crestFactorDb(peak, rms)) / span
  return t < 0 ? 0 : t > 1 ? 1 : t
}

/**
 * Over-level in dB, plus a squash boost once the channel is actually clipping.
 * Below CLIP the score stays at the raw peak so quiet dense audio stays dark.
 */
export const overloadScoreDb = (peak: number, rms: number) => {
  const db = dbOf(peak)
  if (!clipHot(peak)) return db
  return db + squashAmt(peak, rms) * VU_SQUASH_BOOST_DB
}

/** How many red ladder steps the live buffer lights, 0..VU_OVER_STEPS. */
export const overloadSteps = (peak: number, rms: number) => {
  if (!clipHot(peak)) return 0
  const score = overloadScoreDb(peak, rms)
  let n = 0
  for (const t of VU_OVER_STEP_DB) if (score + 1e-9 >= t) n++
  return n > VU_OVER_STEPS ? VU_OVER_STEPS : n
}

/** In-track reds follow the first VU_OVER_SEGS steps. The LED pair is the last. */
export const inTrackOverSegs = (steps: number) => {
  if (!(steps > 0)) return 0
  return steps < VU_OVER_SEGS ? steps : VU_OVER_SEGS
}

/** '+' and cap glow, 0 when dark, then a subtle climb with the step count. */
export const clipGlowAmt = (steps: number) => {
  if (!(steps > 0)) return 0
  const n = steps > VU_OVER_STEPS ? VU_OVER_STEPS : steps
  return VU_CLIP_GLOW_MIN + (1 - VU_CLIP_GLOW_MIN) * (n / VU_OVER_STEPS)
}

/** Segments hidden under the cap when the fader sits at 100%. */
export const vuCapSkipSegs = (cssH: number, segs: number) => {
  const n = segs > 0 ? segs : VU_SEGS_TARGET
  if (!(cssH > 0)) return 3
  const skip = Math.round((VU_CAP_PX / cssH) * n)
  if (skip < 1) return 1
  const maxSkip = Math.max(0, n - VU_OVER_SEGS)
  return skip > maxSkip ? maxSkip : skip
}

/** Y of the lowest red-zone cell, counted from the floor. */
export const vuOverY = (segs: number, skip = 0) => {
  const n = segs > 0 ? segs : VU_SEGS_TARGET
  const topSkip = skip > 0 ? skip : 0
  return 1 - (topSkip + VU_OVER_SEGS) / n
}

/** Y of the top of the red zone, just below the skipped cap segments. */
export const vuOverTopY = (segs: number, skip = 0) => {
  const n = segs > 0 ? segs : VU_SEGS_TARGET
  const topSkip = skip > 0 ? skip : 0
  return 1 - topSkip / n
}

export const vuInOverZone = (y: number, segs: number, skip = 0) =>
  y >= vuOverY(segs, skip) && y < vuOverTopY(segs, skip)

/**
 * True when this Y is a lit red ladder cell. The lowest red-zone segment
 * lights first, matching a mixer LED stack.
 */
export const vuOverMix = (y: number, segs: number, over: number, skip = 0) => {
  if (!(over > 0) || !vuInOverZone(y, segs, skip)) return 0
  const n = segs > 0 ? segs : VU_SEGS_TARGET
  const fromTop = n - 1 - Math.floor(y * n)
  const zoneBotFromTop = (skip > 0 ? skip : 0) + VU_OVER_SEGS - 1
  const litFromBot = zoneBotFromTop - fromTop
  return litFromBot < over ? 1 : 0
}

/** In-track clip Y kept for callers: the floor of the red zone. */
export const vuClipY = (segs: number) => vuOverY(segs, 0)

export const vuClipMix = (y: number, segs = VU_SEGS_TARGET) => (vuInOverZone(y, segs, 0) ? 1 : 0)

export type ClipLampState = {
  holdUntil: number
}

export const newClipLamp = (): ClipLampState => ({ holdUntil: 0 })

/** Refresh the hold window while peak is above CLIP. */
export const stepClipLamp = (
  lamp: ClipLampState,
  peak: number,
  now: number,
  holdS = VU_PEAK_HOLD_FALLBACK_S
): ClipLampState => {
  const hold = holdS > 0 && Number.isFinite(holdS) ? holdS : VU_PEAK_HOLD_FALLBACK_S
  if (clipHot(peak) && Number.isFinite(now)) lamp.holdUntil = now + hold
  return lamp
}

/** Lit while the hold window is open. Fade after that is a CSS opacity change. */
export const clipLampOn = (lamp: ClipLampState, now: number) => now < lamp.holdUntil

export const clearClipLamp = (lamp: ClipLampState) => {
  lamp.holdUntil = 0
}

export type ClipLadderState = {
  steps: number
  holdUntil: number
}

export const newClipLadder = (): ClipLadderState => ({ steps: 0, holdUntil: 0 })

export const clipLadderOn = (ladder: ClipLadderState) => ladder.steps > 0

export const clearClipLadder = (ladder: ClipLadderState) => {
  ladder.steps = 0
  ladder.holdUntil = 0
}

/**
 * Instant attack, one-beat hold, then drop one step per beat toward the live
 * count. `snap` jumps to the live steps (prefers-reduced-motion).
 */
export const stepClipLadder = (
  ladder: ClipLadderState,
  liveSteps: number,
  now: number,
  holdS = VU_PEAK_HOLD_FALLBACK_S,
  snap = false
): ClipLadderState => {
  const live = liveSteps > 0 ? Math.min(VU_OVER_STEPS, Math.floor(liveSteps)) : 0
  const hold = holdS > 0 && Number.isFinite(holdS) ? holdS : VU_PEAK_HOLD_FALLBACK_S
  if (snap) {
    ladder.steps = live
    ladder.holdUntil = 0
    return ladder
  }
  if (!Number.isFinite(now)) return ladder
  if (live >= ladder.steps) {
    ladder.steps = live
    ladder.holdUntil = live > 0 ? now + hold : 0
    return ladder
  }
  if (now >= ladder.holdUntil) {
    ladder.steps = Math.max(live, ladder.steps - 1)
    ladder.holdUntil = ladder.steps > live ? now + hold : live > 0 ? now + hold : 0
  }
  return ladder
}

/**
 * Keep a cover tint from reading as clip. Reddish and orange hues rotate
 * away from the clip hue, and chroma is capped so normal levels stay distinct.
 */
export const vuTintSafe = (c: VuRgb): VuRgb => {
  const { h, s, l } = vuHueSat(c)
  if (s < VU_RED_SAT_GUARD) return { r: c.r, g: c.g, b: c.b }
  const clipH = vuHueSat(vuClipRgb()).h
  if (vuHueDist(h, clipH) > VU_RED_HUE_GUARD_DEG) return { r: c.r, g: c.g, b: c.b }
  const delta = ((h - clipH + 540) % 360) - 180
  const safeH = delta >= 0 ? VU_SAFE_HUE_WARM : VU_SAFE_HUE_COOL
  return vuRgbFromHsl(safeH, Math.min(s, VU_GUARD_SAT_CAP), l)
}

/** Guard, then mute, a 0..1 cover tint for the phosphor column. */
export const vuMeterTint = (c: VuRgb): VuRgb => {
  const guarded = vuTintSafe(c)
  const { h, s, l } = vuHueSat(guarded)
  if (s <= 0) return guarded
  return vuRgbFromHsl(h, Math.min(s, VU_TINT_SAT_CAP), l)
}

export const vuTintSettled = (cur: VuRgb, target: VuRgb, eps = VU_SETTLE) =>
  Math.abs(cur.r - target.r) <= eps && Math.abs(cur.g - target.g) <= eps && Math.abs(cur.b - target.b) <= eps

export const vuTintFollow = (cur: VuRgb, target: VuRgb, dt: number, snap = false): VuRgb => {
  if (snap) return { r: target.r, g: target.g, b: target.b }
  return {
    r: followMeter(cur.r, target.r, dt, VU_TINT_FADE_TAU),
    g: followMeter(cur.g, target.g, dt, VU_TINT_FADE_TAU),
    b: followMeter(cur.b, target.b, dt, VU_TINT_FADE_TAU)
  }
}

/**
 * Segment colour for the 2D fallback, matching the fragment shader.
 * Red-zone cells ignore the album tint. Lit cells below stay mostly white-hot.
 */
export const vuSegmentRgb = (
  y: number,
  tint: VuRgb,
  segs: number,
  lit: number,
  after: number,
  over = 0,
  skip = 0
): VuRgb => {
  if (vuOverMix(y, segs, over, skip) || (vuInOverZone(y, segs, skip) && lit <= 0 && after <= 0.02)) {
    return vuClipRgb()
  }
  const cool = vuCoolWhite()
  if (lit > 0) return vuMixRgb(cool, tint, VU_LIT_TINT)
  if (after > 0.02) return vuMixRgb(cool, tint, VU_TRAIL_TINT)
  return vuMixRgb(cool, tint, VU_GUIDE_TINT)
}

export const vuPeakRgb = (peak: number, tint: VuRgb, segs: number, skip = 0): VuRgb => {
  if (vuInOverZone(peak, segs, skip)) return vuClipRgb()
  return vuMixRgb(vuCoolWhite(), tint, VU_PEAK_TINT)
}
