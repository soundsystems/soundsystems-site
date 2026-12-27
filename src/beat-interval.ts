// Shared beat-step selector for jump size and tap-to-flip censor.
// Default is 1/2 beat; tap cycles 1/2 -> 1 -> 2 -> 4 -> 1/16 -> 1/8 -> 1/4 -> 1/2.
// Steps double and halve, the same power-of-two increments Serato uses.

export const BEAT_INTERVALS = [
  { v: 1 / 16, label: "1/16" },
  { v: 1 / 8, label: "1/8" },
  { v: 1 / 4, label: "1/4" },
  { v: 1 / 2, label: "1/2" },
  { v: 1, label: "1" },
  { v: 2, label: "2" },
  { v: 4, label: "4" }
] as const

export type BeatInterval = (typeof BEAT_INTERVALS)[number]

const DEFAULT_IX = 3 // 1/2 beat
let ix = DEFAULT_IX

export const beatIntervalIndex = () => ix

export const beatInterval = (): BeatInterval => BEAT_INTERVALS[ix]!

export const selectedBeatInterval = () => beatInterval().v

export const selectedBeatLabel = () => beatInterval().label

export const beatIntervalWord = (beats = selectedBeatInterval()) => (beats > 1 ? "beats" : "beat")

export const cycleBeatInterval = () => {
  ix = (ix + 1) % BEAT_INTERVALS.length
  return beatInterval()
}

export const resetBeatInterval = () => {
  ix = DEFAULT_IX
}
