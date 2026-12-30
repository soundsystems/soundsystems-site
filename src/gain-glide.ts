// Click-safe AudioParam moves: hold the current value, then glide.
// cancelAndHoldAtTime keeps the automation timeline from stacking when a
// control is hammered (trim drags, MIDI, ramps). The fallback snapshots the
// playing value, cancels pending events, and pins that snapshot.

export const CHAN_TRIM_GLIDE_S = 0.04
export const TRACK_GAIN_GLIDE_S = 0.05

export const dbToGain = (db: number) => Math.pow(10, (Number.isFinite(db) ? db : 0) / 20)

type HoldParam = AudioParam & {
  cancelAndHoldAtTime?: (cancelTime: number) => AudioParam
}

export const glideAudioParam = (param: AudioParam, value: number, now: number, tau: number) => {
  const hold = (param as HoldParam).cancelAndHoldAtTime
  if (typeof hold === "function") {
    hold.call(param, now)
  } else {
    const current = param.value
    param.cancelScheduledValues(now)
    param.setValueAtTime(current, now)
  }
  param.setTargetAtTime(value, now, tau)
}

/** Apply a glide only when the target gain actually changed. */
export const applyGlidedGain = (
  param: AudioParam,
  value: number,
  now: number,
  tau: number,
  last: { value: number }
) => {
  if (value === last.value) return false
  last.value = value
  glideAudioParam(param, value, now, tau)
  return true
}
