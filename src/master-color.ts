// Master-bus curves: safety limiter and a color stage voiced after a
// late-1980s Italian club DJ mixer. Native WaveShaper tables, no worklet.

export const LIM_KNEE = 0.75 // linear below this (-2.5 dBFS)
export const LIM_CEIL = 0.944 // never above this (-0.5 dBFS)
export const LIM_PREGAIN = 0.5
export const CURVE_N = 8193

// Color stage. Low shelf weight, gentle air rolloff, then an asymmetric
// discrete-style saturator. Drive and bias keep a -13 dBFS sine under
// ~0.3% THD, with 2nd harmonic leading until the bus is pushed.
export const COLOR_LOW_HZ = 80
export const COLOR_LOW_DB = 0.7
export const COLOR_LOW_Q = 0.7
export const COLOR_HIGH_HZ = 15000
export const COLOR_HIGH_DB = -0.5
export const COLOR_HIGH_Q = 0.7
export const COLOR_DC_HZ = 10
export const COLOR_DC_Q = 0.7
export const COLOR_DRIVE = 0.45
export const COLOR_BIAS = 0.11
export const COLOR_PREGAIN = 0.5
// Holds program loudness after the shelves and the saturator's tiny loss.
export const COLOR_MAKEUP = 0.96

const fillCurve = (fn: (x: number) => number): Float32Array<ArrayBuffer> => {
  const c = new Float32Array(CURVE_N)
  for (let i = 0; i < CURVE_N; i++) {
    const x = ((i / (CURVE_N - 1)) * 2 - 1) * 2
    c[i] = fn(x)
  }
  return c
}

/** Soft clip table. The shaper sees half level, so x in -1..1 stands for -2..2. */
let limCurve: Float32Array<ArrayBuffer> | null = null
export const softClipCurve = (): Float32Array<ArrayBuffer> => {
  if (limCurve) return limCurve
  const span = LIM_CEIL - LIM_KNEE
  limCurve = fillCurve((x) => {
    const a = Math.abs(x)
    const y = a <= LIM_KNEE ? a : LIM_KNEE + span * Math.tanh((a - LIM_KNEE) / span)
    return x < 0 ? -y : y
  })
  return limCurve
}

const colorSlope0 = COLOR_DRIVE * (1 - Math.tanh(COLOR_DRIVE * COLOR_BIAS) ** 2)

/** Asymmetric saturator with unity slope at 0. Positive and negative halves differ. */
export const colorSat = (x: number) =>
  (Math.tanh(COLOR_DRIVE * (x + COLOR_BIAS)) - Math.tanh(COLOR_DRIVE * COLOR_BIAS)) / colorSlope0

let satCurve: Float32Array<ArrayBuffer> | null = null
export const colorSatCurve = (): Float32Array<ArrayBuffer> => {
  if (!satCurve) satCurve = fillCurve(colorSat)
  return satCurve
}

/** WaveShaper lookup: input clamped to -1..1, linear interpolation. */
export const lookupCurve = (curve: Float32Array, x: number) => {
  const n = curve.length
  const v = x < -1 ? -1 : x > 1 ? 1 : x
  const p = (v + 1) * 0.5 * (n - 1)
  const i = Math.floor(p)
  if (i >= n - 1) return curve[n - 1]!
  const f = p - i
  return curve[i]! * (1 - f) + curve[i + 1]! * f
}

/** Limiter as the graph runs it: half-level into the shaper, ceiling on the way out. */
export const applySoftClip = (x: number, curve = softClipCurve()) => lookupCurve(curve, x * LIM_PREGAIN)

/** Color saturator as the graph runs it, without the shelves or DC block. */
export const applyColorSat = (x: number, curve = colorSatCurve()) => lookupCurve(curve, x * COLOR_PREGAIN)
