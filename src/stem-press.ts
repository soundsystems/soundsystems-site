// Stem button gesture: tap mutes, hold or a second tap solos.
// Hold is timed from pointerdown, and a late timer after a main-thread stall
// must not turn a finished tap into a solo.

export const STEM_HOLD_MS = 420
export const STEM_DOUBLE_MS = 300
export const STEM_SLOP_PX = 11

export type StemRelease = "none" | "tap" | "solo"

export const stemMovedTooFar = (dx: number, dy: number) => dx * dx + dy * dy > STEM_SLOP_PX * STEM_SLOP_PX

/** What a pointer release should do. `held` means the hold timer already soloed. */
export const stemReleaseAction = (opts: {
  held: boolean
  cancel: boolean
  elapsed: number
  doubleTap: boolean
}): StemRelease => {
  if (opts.cancel) return "none"
  if (opts.held) return "none"
  if (opts.elapsed >= STEM_HOLD_MS) return "solo"
  if (opts.doubleTap) return "solo"
  return "tap"
}

/** Hold timer may fire only while that same press is still down. */
export const stemHoldStillActive = <T>(current: T | null, press: T) => current === press
