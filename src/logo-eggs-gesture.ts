// Pure timings and click counting for the header logo easter eggs.

export const HOLD_MS = 190
export const TRIPLE_MS = 440
export const SPIN_MS = 560
export const SPIN_DEG = 45
export const SCREW_RATE = 0.78

export const nextClickCount = (count: number, lastAt: number, now: number, windowMs = TRIPLE_MS) =>
  now - lastAt <= windowMs ? count + 1 : 1
