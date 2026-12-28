// Horizontal swipe-to-skip on the floating mini player (.mini).
// Left swipe skips next. Right swipe restarts, then previous.
// Pure gesture decisions live here so tests can cover edge guards, axis lock,
// and commit thresholds without a DOM. installMiniSwipe wires pointer events.

import { prevTap, type PrevDeck, type PrevTapMemory } from "./prev-step.ts"

/** Swipe-to-skip is live only while the pill is unfolded. */
export const miniSwipeEnabled = (mode: string | undefined): boolean => mode === "full"

/** Ignore pointers that start this close to either viewport edge. */
export const MINI_SWIPE_EDGE_PX = 24
/** Movement before a drag can lock to an axis. */
export const MINI_SWIPE_SLOP_PX = 10
/** Horizontal travel that commits a skip. */
export const MINI_SWIPE_COMMIT_PX = 44
/** Fast flick: shorter travel still commits if it finishes quickly. */
export const MINI_SWIPE_FLICK_PX = 20
export const MINI_SWIPE_FLICK_MS = 220
/** Cap on the rubber-band follow, in px. */
export const MINI_SWIPE_FOLLOW_CAP_PX = 26
const MINI_SWIPE_FOLLOW_RESIST = 0.45
const MINI_SWIPE_SETTLE_MS = 340

export type MiniSwipeLock = "pending" | "horizontal" | "vertical" | "ignored"
export type MiniSwipeSkip = "restart" | "previous" | "next"

export const miniSwipeNearEdge = (clientX: number, innerWidth: number): boolean =>
  clientX < MINI_SWIPE_EDGE_PX || clientX > innerWidth - MINI_SWIPE_EDGE_PX

export const miniSwipeStartLock = (clientX: number, innerWidth: number): MiniSwipeLock =>
  miniSwipeNearEdge(clientX, innerWidth) ? "ignored" : "pending"

/**
 * Lock once travel clears the slop. Horizontal only when |dx| clearly exceeds
 * |dy|; otherwise the gesture stays a vertical scroll.
 */
export const miniSwipeLockMove = (lock: MiniSwipeLock, dx: number, dy: number): MiniSwipeLock => {
  if (lock !== "pending") return lock
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  if (ax < MINI_SWIPE_SLOP_PX && ay < MINI_SWIPE_SLOP_PX) return "pending"
  return ax > ay ? "horizontal" : "vertical"
}

export const miniSwipeFlick = (dx: number, elapsedMs: number): boolean =>
  elapsedMs > 0 && elapsedMs <= MINI_SWIPE_FLICK_MS && Math.abs(dx) >= MINI_SWIPE_FLICK_PX

/** 1 left (next), -1 right (prev / restart), 0 no skip. */
export const miniSwipeCommitDir = (lock: MiniSwipeLock, dx: number, elapsedMs: number): -1 | 0 | 1 => {
  if (lock !== "horizontal") return 0
  if (Math.abs(dx) < MINI_SWIPE_COMMIT_PX && !miniSwipeFlick(dx, elapsedMs)) return 0
  if (dx < 0) return 1
  if (dx > 0) return -1
  return 0
}

/** Horizontal lock suppresses the trailing click, even if the skip does not commit. */
export const miniSwipeSuppressClick = (lock: MiniSwipeLock): boolean => lock === "horizontal"

/** dir 1 skips next; dir -1 uses the same restart-then-previous cycle as |<. */
export const miniSwipeSkip = (
  dir: -1 | 1,
  memory: PrevTapMemory,
  deck: PrevDeck,
  now: number
): MiniSwipeSkip => {
  if (dir === 1) return "next"
  return prevTap(memory, deck, now)
}

export type MiniSwipeDecision = {
  lock: MiniSwipeLock
  skip: -1 | 0 | 1
  suppressClick: boolean
}

/** One gesture from pointerdown to release. */
export const miniSwipeDecide = (input: {
  clientX: number
  innerWidth: number
  dx: number
  dy: number
  elapsedMs: number
}): MiniSwipeDecision => {
  const lock = miniSwipeLockMove(miniSwipeStartLock(input.clientX, input.innerWidth), input.dx, input.dy)
  return {
    lock,
    skip: miniSwipeCommitDir(lock, input.dx, input.elapsedMs),
    suppressClick: miniSwipeSuppressClick(lock)
  }
}

/** Rubber-band follow in px. Caps travel so content stays inside the pill. */
export const miniSwipeFollowX = (dx: number): number => {
  const raw = dx * MINI_SWIPE_FOLLOW_RESIST
  if (raw > MINI_SWIPE_FOLLOW_CAP_PX) return MINI_SWIPE_FOLLOW_CAP_PX
  if (raw < -MINI_SWIPE_FOLLOW_CAP_PX) return -MINI_SWIPE_FOLLOW_CAP_PX
  return raw
}

const reducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

type Session = {
  pointerId: number
  startX: number
  startY: number
  startT: number
  lock: MiniSwipeLock
  mini: HTMLElement
}

let session: Session | null = null
let suppressClick = false
let installed = false
let settleTimer = 0

/** True after a horizontal swipe so the trailing play click does not fire. */
export const miniSwipeBlocksClick = () => suppressClick

const setFollow = (mini: HTMLElement, x: number) => {
  if (reducedMotion()) {
    mini.style.removeProperty("--mini-swipe-x")
    return
  }
  mini.style.setProperty("--mini-swipe-x", `${x}px`)
}

const settle = (mini: HTMLElement) => {
  mini.classList.remove("is-swiping")
  window.clearTimeout(settleTimer)
  if (reducedMotion()) {
    mini.style.removeProperty("--mini-swipe-x")
    mini.classList.remove("is-swipe-settle")
    return
  }
  mini.classList.add("is-swipe-settle")
  mini.style.setProperty("--mini-swipe-x", "0px")
  settleTimer = window.setTimeout(() => {
    mini.classList.remove("is-swipe-settle")
  }, MINI_SWIPE_SETTLE_MS)
}

export const installMiniSwipe = (onSkip: (dir: -1 | 1) => void) => {
  if (installed) return
  installed = true

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return
    if (!e.isPrimary) return
    const mini = (e.target as Element | null)?.closest?.<HTMLElement>(".mini")
    if (!mini || !miniSwipeEnabled(mini.dataset.mini)) return
    suppressClick = false
    session = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startT: performance.now(),
      lock: miniSwipeStartLock(e.clientX, window.innerWidth),
      mini
    }
  }

  const onMove = (e: PointerEvent) => {
    if (!session || e.pointerId !== session.pointerId) return
    if (session.lock === "ignored") return
    if (!miniSwipeEnabled(session.mini.dataset.mini)) {
      session.lock = "ignored"
      settle(session.mini)
      return
    }
    const dx = e.clientX - session.startX
    const dy = e.clientY - session.startY
    const next = miniSwipeLockMove(session.lock, dx, dy)
    if (next === "horizontal" && session.lock !== "horizontal") {
      session.lock = "horizontal"
      session.mini.classList.remove("is-swipe-settle")
      session.mini.classList.add("is-swiping")
      try {
        session.mini.setPointerCapture(e.pointerId)
      } catch {}
    } else session.lock = next
    if (session.lock !== "horizontal") return
    if (e.cancelable) e.preventDefault()
    setFollow(session.mini, miniSwipeFollowX(dx))
  }

  const finish = (e: PointerEvent, cancelled: boolean) => {
    if (!session || e.pointerId !== session.pointerId) return
    const { mini, lock, startX, startT } = session
    const dx = e.clientX - startX
    const elapsed = performance.now() - startT
    session = null
    if (miniSwipeSuppressClick(lock)) suppressClick = true
    if (lock === "horizontal") settle(mini)
    if (cancelled) return
    const dir = miniSwipeCommitDir(lock, dx, elapsed)
    if (dir !== 0) onSkip(dir)
  }

  document.addEventListener("pointerdown", onDown)
  document.addEventListener("pointermove", onMove, { passive: false })
  document.addEventListener("pointerup", (e) => finish(e, false))
  document.addEventListener("pointercancel", (e) => finish(e, true))
  document.addEventListener("dragstart", (e) => {
    const mini = (e.target as Element | null)?.closest?.(".mini")
    if (!mini) return
    e.preventDefault()
  })
  document.addEventListener(
    "click",
    (e) => {
      if (!suppressClick) return
      if (e.detail === 0) return
      const mini = (e.target as Element | null)?.closest?.(".mini")
      suppressClick = false
      if (!mini) return
      e.preventDefault()
      e.stopImmediatePropagation()
    },
    true
  )
}
