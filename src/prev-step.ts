// CDJ |< : past the start, restart this track; near the start, go previous.
// Both decks share this through onStep in player.ts.

/** Seconds into a track after which |< restarts instead of skipping back. */
export const PREV_RESTART_AFTER = 3

/** True when |< should seek the current track to 0:00 rather than load previous. */
export const prevRestartsTrack = (position: number) => position > PREV_RESTART_AFTER
