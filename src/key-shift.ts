// Per-deck key shift: integer semitones, Serato-style, without moving tempo.
// Range is a full octave, -12..+12 (0.5x..2x). The dial labels those ends
// +11.1 and -11.1 so the readout never shows 12. Camelot steps and the WSOLA
// grain ratio live here so the mixer, WebMCP and tests share them.

export const KEY_SHIFT_MIN = -12
export const KEY_SHIFT_MAX = 12
export const KEY_SHIFT_DEFAULT = 0
/** Semitones in one octave. */
export const SEMITONES_PER_OCTAVE = 12
/** One semitone is a fifth around the Camelot wheel. */
export const CAMELOT_SEMITONE_STEPS = 7
export const CAMELOT_WHEEL = SEMITONES_PER_OCTAVE

export const clampKeyShift = (n: number) => {
  if (!Number.isFinite(n)) return KEY_SHIFT_DEFAULT
  return Math.max(KEY_SHIFT_MIN, Math.min(KEY_SHIFT_MAX, Math.round(n)))
}

/** Pitch ratio for `semitones` of key shift: 2 ** (semitones / octave). */
export const keyRatio = (semitones: number) => 2 ** (clampKeyShift(semitones) / SEMITONES_PER_OCTAVE)

/** Grain read ratio: key lock holds pitch at the shift; vinyl multiplies by rate. */
export const grainPitchRatio = (keyLock: boolean, rate: number, semitones: number) => {
  const kr = keyRatio(semitones)
  return keyLock ? kr : rate * kr
}

/** WSOLA runs when key lock is stretching, or whenever a key shift is on. */
export const wsolaNeeded = (keyLock: boolean, rate: number, semitones: number) => {
  if (clampKeyShift(semitones) !== 0) return true
  if (!keyLock) return false
  return Math.abs(rate - 1) >= 0.002
}

export const keyShiftAngle = (semitones: number) => {
  const v = clampKeyShift(semitones)
  const span = KEY_SHIFT_MAX - KEY_SHIFT_MIN
  return -135 + (270 * (v - KEY_SHIFT_MIN)) / span
}

export const formatKeyShift = (semitones: number) => {
  const v = clampKeyShift(semitones)
  if (v === 0) return "0"
  const mag = Math.abs(v) === SEMITONES_PER_OCTAVE ? "11.1" : String(Math.abs(v))
  return `${v > 0 ? "+" : "\u2212"}${mag}`
}

const wrapCamelot = (n: number) => ((((n - 1) % CAMELOT_WHEEL) + CAMELOT_WHEEL) % CAMELOT_WHEEL) + 1

/** Shift a Camelot code by whole semitones. +1 = +7 wheel steps, -1 = -7. */
export const shiftCamelot = (key: string | null, semitones: number): string | null => {
  const m = key?.match(/^(\d+)([AB])$/)
  if (!m) return null
  const steps = CAMELOT_SEMITONE_STEPS * Math.round(semitones)
  return `${wrapCamelot(Number(m[1]) + steps)}${m[2]}`
}

/** Vinyl pitch: speed moves the key by the nearest semitone. */
export const shiftCamelotByRate = (key: string | null, rate: number): string | null => {
  if (!(rate > 0)) return shiftCamelot(key, 0)
  const semis = Math.round(SEMITONES_PER_OCTAVE * Math.log2(rate))
  return shiftCamelot(key, semis)
}

/** Key heard on a deck: track key, then key shift, then vinyl pitch if unlocked. */
export const heardCamelot = (key: string | null, semitones: number, keyLock: boolean, rate: number) => {
  const shifted = shiftCamelot(key, clampKeyShift(semitones))
  return keyLock ? shifted : shiftCamelotByRate(shifted, rate)
}
