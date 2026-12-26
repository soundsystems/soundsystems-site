// Per-deck pitch sync: the tapped deck follows the other, then both faders
// stay linked until either sync is tapped again. Glide math lives here so the
// mixer can animate the follower without tying tests to the DOM.

export type DeckId = "a" | "b"
export type PitchRangePct = 33 | 66

export const PITCH_GLIDE_MS = 280

export const otherDeck = (d: DeckId): DeckId => (d === "a" ? "b" : "a")

export const pitchSyncTap = (
  tapped: DeckId,
  linked: boolean
): { action: "unlock" } | { action: "lock"; follow: DeckId; lead: DeckId } =>
  linked ? { action: "unlock" } : { action: "lock", follow: tapped, lead: otherDeck(tapped) }

/** Widen the follower to +/-66 when the lead sits outside the fine range. */
export const pitchSyncRange = (followRange: PitchRangePct, leadPct: number): PitchRangePct =>
  Math.abs(leadPct) > followRange && followRange < 66 ? 66 : followRange

export const clampPitchPct = (range: PitchRangePct, pct: number) => Math.max(-range, Math.min(range, pct))

export const easeOutQuint = (t: number) => {
  const x = Math.min(1, Math.max(0, t))
  return 1 - (1 - x) ** 5
}

export const pitchGlideValue = (from: number, to: number, elapsed: number, duration = PITCH_GLIDE_MS) => {
  if (duration <= 0) return to
  return from + (to - from) * easeOutQuint(elapsed / duration)
}

export type PitchGlideClock = {
  now: () => number
  raf: (fn: (t: number) => void) => number
  caf: (id: number) => void
}

/** Animate from -> to. Cancel leaves the last written value in place. */
export const startPitchGlide = (opts: {
  from: number
  to: number
  duration?: number
  reduced?: boolean
  clock: PitchGlideClock
  onFrame: (pct: number) => void
  onDone?: () => void
}) => {
  const duration = opts.duration ?? PITCH_GLIDE_MS
  const write = (pct: number) => opts.onFrame(pct)
  if (opts.reduced || duration <= 0 || opts.from === opts.to) {
    write(opts.to)
    opts.onDone?.()
    return () => {}
  }
  let id = 0
  let live = true
  const t0 = opts.clock.now()
  const tick = () => {
    if (!live) return
    const elapsed = opts.clock.now() - t0
    if (elapsed >= duration) {
      live = false
      write(opts.to)
      opts.onDone?.()
      return
    }
    write(pitchGlideValue(opts.from, opts.to, elapsed, duration))
    id = opts.clock.raf(tick)
  }
  id = opts.clock.raf(tick)
  return () => {
    if (!live) return
    live = false
    opts.clock.caf(id)
  }
}
