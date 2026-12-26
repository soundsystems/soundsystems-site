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

/** Peak absolute sample in a time-domain buffer, 0..1+. */
export const peakAbs = (buf: Float32Array) => {
  let p = 0
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i]!
    const a = v < 0 ? -v : v
    if (a > p) p = a
  }
  return p
}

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
