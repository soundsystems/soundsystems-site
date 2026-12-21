import type { Deck } from "./cd-drag.ts"

// Discrete things a DJ does to a deck, announced for anything that wants to
// show them (the color-cycling wordmark flashes on each). Listeners only
// watch: nothing here changes what the deck does.
export type DeckMove =
  | { kind: "cue"; deck: Deck } // back to the cue point (a cue press or hold)
  | { kind: "jump"; deck: Deck; beats: number } // a beat jump, negative is back
  | { kind: "loop"; deck: Deck; beats: number } // a loop or roll starts (beats > 0) or ends (0)
  | { kind: "double"; deck: Deck; from: Deck } // instant double: `from` copied onto `deck`

const listeners = new Set<(m: DeckMove) => void>()

export const onDeckMove = (fn: (m: DeckMove) => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

export const deckMoved = (m: DeckMove) => {
  for (const fn of listeners) {
    try {
      fn(m)
    } catch {}
  }
}
