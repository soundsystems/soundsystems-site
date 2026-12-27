// Slip reverse used when Deck A is flipped while it is playing.
// The hidden playhead keeps cruising forward; the audible head runs backward
// immediately, then rejoins on the selected beat-step grid. Independent of the
// user's slip toggle.

export const CENSOR_FALLBACK_SEC = 0.5

const censorBeats = (beats: number | null | undefined) =>
  typeof beats === "number" && beats > 0 && Number.isFinite(beats) ? beats : 1

/** Wall-clock seconds for the selected beat step at the deck's effective tempo. */
export const censorBeatSeconds = (
  bpm: number | null | undefined,
  cruise: number,
  beats = 1
): number => {
  const step = censorBeats(beats)
  if (!(typeof bpm === "number" && bpm > 0 && cruise > 0)) return CENSOR_FALLBACK_SEC * step
  return (step * 60) / (bpm * cruise)
}

/**
 * Track-timeline seconds from `posSec` until the slip head lands on the
 * selected beat-step boundary. A late tap (less than half a step remaining)
 * extends by one full step so the reverse stays a musical gesture and still
 * rejoins on the grid. Returns null when BPM is unknown.
 */
export const censorTrackSeconds = (
  bpm: number | null | undefined,
  posSec: number,
  gridOff = 0,
  beats = 1
): number | null => {
  if (!(typeof bpm === "number" && bpm > 0) || !Number.isFinite(posSec)) return null
  const stepSec = (censorBeats(beats) * 60) / bpm
  let phase = (posSec - gridOff) % stepSec
  if (phase < 0) phase += stepSec
  let rem = stepSec - phase
  if (rem <= 1e-9) rem = stepSec
  if (rem < 0.5 * stepSec) rem += stepSec
  return rem
}

/** Wall-clock censor length: quantized track time divided by cruise. */
export const censorWallSeconds = (
  bpm: number | null | undefined,
  cruise: number,
  posSec: number,
  gridOff = 0,
  beats = 1
): number => {
  const step = censorBeats(beats)
  if (!(cruise > 0)) return CENSOR_FALLBACK_SEC * step
  const track = censorTrackSeconds(bpm, posSec, gridOff, step)
  if (track == null) return CENSOR_FALLBACK_SEC * step
  return track / cruise
}

export const clampHead = (pos: number, last: number): number => {
  if (!(last > 0)) return 0
  return Math.max(0, Math.min(last, pos))
}

export type CensorHeads = {
  pos: number
  bg: number
  last: number
  cruise: number
  censor: boolean
  left: number
  slipOn: boolean
  divert: boolean
}

/** Start or retrigger a censor. A retrigger keeps the running slip head. */
export const beginCensor = (s: CensorHeads, dur: number, sampleRate: number): CensorHeads => {
  const next = { ...s }
  if (!next.censor && !(next.slipOn && next.divert)) next.bg = next.pos
  next.censor = true
  next.left = Math.max(1, Math.round(dur * sampleRate))
  return next
}

/** Advance audible and slip heads. `audibleRate` is signed (negative = reverse). */
export const stepCensor = (
  s: CensorHeads,
  frames: number,
  audibleRate: number,
  trackSr: number,
  sampleRate: number
): CensorHeads => {
  const next = { ...s }
  const step = trackSr / sampleRate
  for (let i = 0; i < frames; i++) {
    next.pos = clampHead(next.pos + audibleRate * step, next.last)
    if (next.censor) {
      next.bg = clampHead(next.bg + next.cruise * step, next.last)
      next.left--
      if (next.left <= 0) {
        next.censor = false
        next.left = 0
        // Flip censor always rejoins the hidden head, even when the user's
        // slip toggle is on. Divert only keeps scratching / cueing slipped.
        next.pos = next.bg
      }
    } else if (!(next.slipOn && next.divert)) {
      next.bg = next.pos
    } else {
      next.bg = clampHead(next.bg + next.cruise * step, next.last)
    }
  }
  return next
}
