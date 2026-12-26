// |< : a single tap restarts the current track; a second tap inside the
// double-tap window loads the previous track. Each deck keeps its own timer.

/** Milliseconds after a |< tap during which a second tap goes previous. */
export const PREV_DOUBLE_TAP_MS = 450

export type PrevDeck = "a" | "b"
export type PrevTapAction = "restart" | "previous"

/** Last |< tap time per deck, or null when that deck has no open window. */
export type PrevTapMemory = Record<PrevDeck, number | null>

export const createPrevTapMemory = (): PrevTapMemory => ({ a: null, b: null })

/**
 * Resolve one |< tap on `deck`.
 * First tap (or a tap after the window) restarts. A second tap inside
 * PREV_DOUBLE_TAP_MS goes previous and clears that deck's window so a
 * following tap starts a new cycle.
 */
export const prevTap = (memory: PrevTapMemory, deck: PrevDeck, now: number): PrevTapAction => {
  const last = memory[deck]
  if (last !== null && now - last <= PREV_DOUBLE_TAP_MS) {
    memory[deck] = null
    return "previous"
  }
  memory[deck] = now
  return "restart"
}
