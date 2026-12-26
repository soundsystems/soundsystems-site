// Per-deck waveform ignition: fire when play starts, or when a deck that
// already had a track receives a different one. The first assignment of each
// deck is the session load, not a user swap.
export type Deck = "a" | "b"

export type BeamWatch = {
  track: Record<Deck, string | null>
  playing: Record<Deck, boolean>
}

const DECKS = ["a", "b"] as const

export const emptyBeamWatch = (): BeamWatch => ({
  track: { a: null, b: null },
  playing: { a: false, b: false }
})

export const snapshotBeamWatch = (
  watch: BeamWatch,
  next: { track: Record<Deck, string | null>; playing: Record<Deck, boolean> }
) => {
  for (const d of DECKS) {
    watch.track[d] = next.track[d]
    watch.playing[d] = next.playing[d]
  }
}

/** Decks that should ignite, then updates `watch` to `next`. */
export const takeBeamIgnites = (
  watch: BeamWatch,
  next: { track: Record<Deck, string | null>; playing: Record<Deck, boolean> }
): Deck[] => {
  const ignite: Deck[] = []
  for (const d of DECKS) {
    const id = next.track[d]
    const swapped = !!(id && watch.track[d] && id !== watch.track[d])
    const started = next.playing[d] && !watch.playing[d]
    if (swapped || started) ignite.push(d)
    if (id) watch.track[d] = id
    watch.playing[d] = next.playing[d]
  }
  return ignite
}
