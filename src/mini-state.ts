// Floating mini player (.mini) visibility. Pure decisions so tests can cover
// home fold vs full, other pages, and the mobile mixer sheet without a DOM.

export type MiniMode = "off" | "fold" | "full"

/**
 * Home keeps the pill folded while the decks (transport row) are in view.
 * Away from that row, or on any other page, it unfolds to the track pill
 * while something plays and stays a round speaker button while paused.
 */
export const miniPlayerMode = (input: {
  hasTrack: boolean
  home: boolean
  decksInView: boolean
  playing: boolean
  loadingTap: boolean
}): MiniMode => {
  if (!input.hasTrack) return "off"
  if (input.home && input.decksInView) return "fold"
  return input.playing || input.loadingTap ? "full" : "fold"
}

/** Mobile mixer is a bottom sheet below 64rem; the inline desktop mixer is not. */
export const miniHiddenByMixerSheet = (mixerOpen: boolean, wide: boolean): boolean =>
  mixerOpen && !wide

/**
 * Home scrolls back to the decks when the track title is tapped. A sound
 * press can unfold the pill under the finger, so a delayed mobile click
 * lands on .mini-home even though the gesture started on .mini-sound.
 * That click must not scroll.
 */
export const miniHomeScrollsOnClick = (input: {
  onHomePage: boolean
  clickOnHome: boolean
  gestureStartedOnSound: boolean
}): boolean => input.onHomePage && input.clickOnHome && !input.gestureStartedOnSound
