// One-beat slip reverse used when Deck A is flipped while it is playing.
// The hidden playhead keeps cruising forward; the audible head runs backward
// for one beat, then rejoins. Independent of the user's slip toggle.

export const CENSOR_FALLBACK_SEC = 0.5

/** Wall-clock seconds for one beat at the deck's effective tempo. */
export const censorBeatSeconds = (bpm: number | null | undefined, cruise: number): number => {
  if (!(typeof bpm === "number" && bpm > 0 && cruise > 0)) return CENSOR_FALLBACK_SEC
  return 60 / (bpm * cruise)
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
        if (!(next.slipOn && next.divert)) next.pos = next.bg
      }
    } else if (!(next.slipOn && next.divert)) {
      next.bg = next.pos
    } else {
      next.bg = clampHead(next.bg + next.cruise * step, next.last)
    }
  }
  return next
}
