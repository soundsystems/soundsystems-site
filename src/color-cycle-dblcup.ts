// Secret "dblcup" wordmark palette: unlocked by running doubles with both
// decks slowed to the same displayed pitch. No DOM in here.

import { PALETTES, type PaletteName } from "./color-cycle-word.ts"

export const DBLCUP_PALETTE = "dblcup" as const
export const DBLCUP_STORE = "sndsys:dblcup"

export type DblcupDeck = {
  playing: boolean
  pitch: number
  trackId?: string | null
  trackUrl?: string | null
}

/** Pitch as the mixer prints it, in percent to 0.1. */
export const displayedPitchPct = (pitch: number) => {
  const pct = pitch * 100
  const mag = Number(Math.abs(pct).toFixed(1))
  if (mag === 0) return 0
  return pct < 0 ? -mag : mag
}

export const sameDblcupTrack = (a: DblcupDeck, b: DblcupDeck) => {
  if (a.trackId && b.trackId) return a.trackId === b.trackId
  if (a.trackUrl && b.trackUrl) return a.trackUrl === b.trackUrl
  return false
}

/** Both decks playing the same track, slowed to the same negative 0.1% pitch. */
export const dblcupUnlocks = (a: DblcupDeck, b: DblcupDeck) => {
  if (!a.playing || !b.playing) return false
  if (!sameDblcupTrack(a, b)) return false
  const pa = displayedPitchPct(a.pitch)
  const pb = displayedPitchPct(b.pitch)
  return pa < 0 && pb < 0 && pa === pb
}

/** Palettes the colors button may cycle. `dblcup` stays out until unlocked. */
export const cyclePaletteNames = (unlocked: boolean): PaletteName[] =>
  (Object.keys(PALETTES) as PaletteName[]).filter((name) => unlocked || name !== DBLCUP_PALETTE)

/** Remember that the secret dblcup palette is available. */
export const persistDblcupUnlock = () => {
  try {
    localStorage.setItem(DBLCUP_STORE, "1")
  } catch {}
}

export const readDblcupUnlock = () => {
  try {
    return localStorage.getItem(DBLCUP_STORE) === "1"
  } catch {
    return false
  }
}
