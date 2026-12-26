// Mixer A/B chip tap: select, or mute/unmute the already-selected deck.
// Channel fader position stays in vol[d]; mute only scales the deck gain.

export type DeckId = "a" | "b"

/** Smooth mute/unmute ramp on the deck channel gain. */
export const CHIP_MUTE_FADE_S = 0.066

export type ChipTapInput = {
  deck: DeckId
  selected: DeckId
  muted: boolean
}

export type ChipTapResult = {
  /** Next mute flag for the tapped deck. */
  mute: boolean
  /** Deck that should be selected after the tap. */
  select: DeckId
  /** Gain ramp length in seconds. 0 means selection only. */
  fade: number
}

/** Pre-crossfader channel level: fader position, silenced while muted. */
export const channelLevel = (fader: number, muted: boolean) => (muted ? 0 : fader)

/**
 * Tap an A/B chip:
 * - muted: unmute with a 66 ms fade and select that deck
 * - already selected and live: mute with a 66 ms fade, keep selection
 * - unselected and live: select only
 */
export const chipTap = ({ deck, selected, muted }: ChipTapInput): ChipTapResult => {
  if (muted) return { mute: false, select: deck, fade: CHIP_MUTE_FADE_S }
  if (selected === deck) return { mute: true, select: deck, fade: CHIP_MUTE_FADE_S }
  return { mute: false, select: deck, fade: 0 }
}

export const chipMuteLabel = (deck: DeckId, selected: boolean, muted: boolean) => {
  const name = deck.toUpperCase()
  if (muted) return `Unmute deck ${name}`
  if (selected) return `Mute deck ${name}`
  return `Select deck ${name}`
}

export const chipMuteTitle = (deck: DeckId, selected: boolean, muted: boolean) => {
  if (muted) return `unmute ${deck}`
  if (selected) return `mute ${deck}`
  return `select ${deck}`
}
