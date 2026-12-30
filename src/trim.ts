// Per-channel trim: a bipolar pre-fader offset on top of auto gain.
// Knob travel is linear in position (-100..100) so 0 dB sits at the centre
// detent. The dB range is asymmetric, like a Pioneer TRIM: more cut than boost.

export const TRIM_POS_MIN = -100
export const TRIM_POS_MAX = 100
export const TRIM_POS_DEFAULT = 0
export const TRIM_DB_MIN = -13
export const TRIM_DB_MAX = 6.66
export const TRIM_DEAD = 4 // position units, centre dead zone

export const clampTrimPos = (v: number) => {
  if (!Number.isFinite(v)) return TRIM_POS_DEFAULT
  return Math.max(TRIM_POS_MIN, Math.min(TRIM_POS_MAX, v))
}

/** Snap the centre dead zone to 0 dB. */
export const snapTrimPos = (v: number) => {
  const x = clampTrimPos(v)
  return Math.abs(x) < TRIM_DEAD ? TRIM_POS_DEFAULT : x
}

/** Map knob position to dB. Left half is cut, right half is boost, centre is 0. */
export const trimPosToDb = (pos: number) => {
  const p = snapTrimPos(pos)
  if (p === 0) return 0
  if (p < 0) return (TRIM_DB_MIN * -p) / -TRIM_POS_MIN
  return (TRIM_DB_MAX * p) / TRIM_POS_MAX
}

export const trimDbToPos = (db: number) => {
  if (!Number.isFinite(db) || db === 0) return TRIM_POS_DEFAULT
  if (db < 0) return clampTrimPos((db / TRIM_DB_MIN) * TRIM_POS_MIN)
  return clampTrimPos((db / TRIM_DB_MAX) * TRIM_POS_MAX)
}

/** MIDI trim is 0..1 with 0.5 at 0 dB. */
export const trimMidiToPos = (v: number) => {
  const x = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0.5))
  return snapTrimPos((x - 0.5) * (TRIM_POS_MAX - TRIM_POS_MIN))
}

export const trimMidiToDb = (v: number) => trimPosToDb(trimMidiToPos(v))

export const formatTrimDb = (db: number) => {
  if (Number.isFinite(db) && Math.abs(db - TRIM_DB_MAX) <= 0.005) {
    return `+${TRIM_DB_MAX.toFixed(2)}`
  }
  const n = Math.round(db * 10) / 10
  if (n === 0) return "0"
  const mag = Math.abs(n)
  const text = Number.isInteger(mag) ? String(mag) : mag.toFixed(1)
  return `${n > 0 ? "+" : "−"}${text}`
}

export const trimAngle = (pos: number) => {
  const p = clampTrimPos(pos)
  const span = TRIM_POS_MAX - TRIM_POS_MIN
  return -135 + (270 * (p - TRIM_POS_MIN)) / span
}

export const resetTrimPos = () => TRIM_POS_DEFAULT
