// Horizontal swipe-to-skip on the floating mini player (.mini).
// Left swipe skips next. A short right pull restarts; a long right pull
// goes previous in one gesture. Pure gesture decisions live here so tests
// can cover edge guards, axis lock, and commit thresholds without a DOM.
// installMiniSwipe wires pointer events.

import { prevTap, type PrevDeck, type PrevTapMemory } from "./prev-step.ts"

/** Swipe-to-skip is live only while the pill is unfolded. */
export const miniSwipeEnabled = (mode: string | undefined): boolean => mode === "full"

/** Ignore pointers that start this close to either viewport edge. */
export const MINI_SWIPE_EDGE_PX = 24
/** Movement before a drag can lock to an axis. */
export const MINI_SWIPE_SLOP_PX = 10
/** Horizontal travel that commits a skip. */
export const MINI_SWIPE_COMMIT_PX = 44
/**
 * Right-pull travel that skips the restart cycle and loads the previous
 * track. Distance is the only gate: a fast flick still needs this much
 * travel, so velocity cannot promote restart into previous.
 */
export const MINI_SWIPE_PREV_PX = 96
/** Fast flick: shorter travel still commits if it finishes quickly. */
export const MINI_SWIPE_FLICK_PX = 20
export const MINI_SWIPE_FLICK_MS = 220
/** Cap on the left-swipe rubber-band follow, in px. */
export const MINI_SWIPE_FOLLOW_CAP_PX = 26
const MINI_SWIPE_FOLLOW_RESIST = 0.45
/** Back-pull tracks 1:1 up to this finger travel, then rubber-bands. */
export const MINI_SWIPE_BACK_FREE_PX = 26
/** iOS rubber-band dimension for the back pull. */
export const MINI_SWIPE_BACK_DIM_PX = 70
/** iOS rubber-band coefficient. 1 keeps the join with the free zone 1:1. */
export const MINI_SWIPE_BACK_C = 1
/** Tiny extra follow when the pull crosses into the previous zone. */
export const MINI_SWIPE_DETENT_PX = 1.5
/** Subtle content scale while the previous zone is armed. */
export const MINI_SWIPE_DETENT_SCALE = 0.975
const MINI_SWIPE_SETTLE_MS = 340
const SPRING_STIFFNESS = 210
const SPRING_DAMPING = 22
const SPRING_REST_PX = 0.15
const SPRING_REST_V = 8
const SPRING_DT_CAP = 0.034

export type MiniSwipeLock = "pending" | "horizontal" | "vertical" | "ignored"
export type MiniSwipeSkip = "restart" | "previous" | "next"
export type MiniSwipeBack = "restart" | "previous"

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

/**
 * Back-direction commit. Previous requires MINI_SWIPE_PREV_PX of travel.
 * A flick can restart below the normal commit distance, but never previous.
 */
export const miniSwipeBackCommit = (dx: number, elapsedMs: number): MiniSwipeBack | null => {
  if (dx <= 0) return null
  if (dx >= MINI_SWIPE_PREV_PX) return "previous"
  if (dx >= MINI_SWIPE_COMMIT_PX || miniSwipeFlick(dx, elapsedMs)) return "restart"
  return null
}

/** Horizontal lock suppresses the trailing click, even if the skip does not commit. */
export const miniSwipeSuppressClick = (lock: MiniSwipeLock): boolean => lock === "horizontal"

/**
 * dir 1 skips next. A short dir -1 uses the same restart-then-previous cycle
 * as |<. A long back pull loads previous immediately and clears the cycle.
 */
export const miniSwipeSkip = (
  dir: -1 | 1,
  memory: PrevTapMemory,
  deck: PrevDeck,
  now: number,
  longPull = false
): MiniSwipeSkip => {
  if (dir === 1) return "next"
  if (longPull) {
    memory[deck] = null
    return "previous"
  }
  return prevTap(memory, deck, now)
}

export type MiniSwipeDecision = {
  lock: MiniSwipeLock
  skip: -1 | 0 | 1
  action: MiniSwipeSkip | null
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
  const skip = miniSwipeCommitDir(lock, input.dx, input.elapsedMs)
  let action: MiniSwipeSkip | null = null
  if (skip === 1) action = "next"
  else if (skip === -1) action = miniSwipeBackCommit(input.dx, input.elapsedMs)
  return {
    lock,
    skip,
    action,
    suppressClick: miniSwipeSuppressClick(lock)
  }
}

/** iOS-style rubber band: distance * dim * c / (dim + c * distance). */
export const miniSwipeRubberBand = (distance: number, dim: number, c: number): number => {
  const d = Math.abs(distance)
  if (d === 0 || dim <= 0 || c <= 0) return 0
  return (d * dim * c) / (dim + c * d)
}

/**
 * Rubber-band follow in px.
 * Left swipe keeps the original damped cap. Right swipe tracks 1:1 through
 * the free zone, then follows the iOS resistance curve.
 */
export const miniSwipeFollowX = (dx: number): number => {
  if (dx <= 0) {
    const raw = dx * MINI_SWIPE_FOLLOW_RESIST
    if (raw < -MINI_SWIPE_FOLLOW_CAP_PX) return -MINI_SWIPE_FOLLOW_CAP_PX
    return raw
  }
  if (dx <= MINI_SWIPE_BACK_FREE_PX) return dx
  const extra = dx - MINI_SWIPE_BACK_FREE_PX
  return MINI_SWIPE_BACK_FREE_PX + miniSwipeRubberBand(extra, MINI_SWIPE_BACK_DIM_PX, MINI_SWIPE_BACK_C)
}

export const miniSwipePrevZone = (dx: number): boolean => dx >= MINI_SWIPE_PREV_PX

export type MiniSwipeVisual = {
  x: number
  scale: number
  prev: boolean
}

/** Visual follow, including the previous-zone detent. */
export const miniSwipeVisual = (dx: number): MiniSwipeVisual => {
  const prev = miniSwipePrevZone(dx)
  const x = miniSwipeFollowX(dx) + (prev ? MINI_SWIPE_DETENT_PX : 0)
  return {
    x,
    scale: prev ? MINI_SWIPE_DETENT_SCALE : 1,
    prev
  }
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
  lastDx: number
}

let session: Session | null = null
let suppressClick = false
let installed = false
let settleTimer = 0
let springRaf = 0
let springMini: HTMLElement | null = null
let springX = 0
let springV = 0
let springScale = 1
let springScaleV = 0
let springLast = 0
let lastDx = 0

/** True after a horizontal swipe so the trailing play click does not fire. */
export const miniSwipeBlocksClick = () => suppressClick

const setVisual = (mini: HTMLElement, visual: MiniSwipeVisual) => {
  if (reducedMotion()) {
    mini.style.removeProperty("--mini-swipe-x")
    mini.style.removeProperty("--mini-swipe-scale")
    mini.classList.remove("is-swipe-prev")
    return
  }
  mini.style.setProperty("--mini-swipe-x", `${visual.x}px`)
  mini.style.setProperty("--mini-swipe-scale", String(visual.scale))
  mini.classList.toggle("is-swipe-prev", visual.prev)
}

const readFollowX = (mini: HTMLElement): number => {
  const raw = mini.style.getPropertyValue("--mini-swipe-x")
  const n = Number.parseFloat(raw)
  return Number.isFinite(n) ? n : 0
}

const readScale = (mini: HTMLElement): number => {
  const raw = mini.style.getPropertyValue("--mini-swipe-scale")
  const n = Number.parseFloat(raw)
  return Number.isFinite(n) ? n : 1
}

const stopSpring = () => {
  if (springRaf) cancelAnimationFrame(springRaf)
  springRaf = 0
  springMini = null
}

const clearSwipeChrome = (mini: HTMLElement) => {
  mini.classList.remove("is-swiping", "is-swipe-settle", "is-swipe-spring", "is-swipe-prev")
  mini.style.removeProperty("--mini-swipe-x")
  mini.style.removeProperty("--mini-swipe-scale")
}

const settle = (mini: HTMLElement) => {
  mini.classList.remove("is-swiping")
  window.clearTimeout(settleTimer)
  stopSpring()
  if (reducedMotion()) {
    clearSwipeChrome(mini)
    return
  }
  springMini = mini
  springX = readFollowX(mini)
  springScale = readScale(mini)
  springV = 0
  springScaleV = 0
  springLast = performance.now()
  mini.classList.remove("is-swipe-settle")
  mini.classList.add("is-swipe-spring")
  mini.classList.remove("is-swipe-prev")

  const tick = (now: number) => {
    if (springMini !== mini) return
    const dt = Math.min(SPRING_DT_CAP, Math.max(0, (now - springLast) / 1000))
    springLast = now
    const ax = -SPRING_STIFFNESS * springX - SPRING_DAMPING * springV
    springV += ax * dt
    springX += springV * dt
    const as = -SPRING_STIFFNESS * (springScale - 1) - SPRING_DAMPING * springScaleV
    springScaleV += as * dt
    springScale += springScaleV * dt
    mini.style.setProperty("--mini-swipe-x", `${springX}px`)
    mini.style.setProperty("--mini-swipe-scale", String(springScale))
    const rest =
      Math.abs(springX) < SPRING_REST_PX &&
      Math.abs(springV) < SPRING_REST_V &&
      Math.abs(springScale - 1) < 0.002 &&
      Math.abs(springScaleV) < 0.04
    if (rest) {
      springRaf = 0
      springMini = null
      clearSwipeChrome(mini)
      return
    }
    springRaf = requestAnimationFrame(tick)
  }

  springRaf = requestAnimationFrame(tick)
  settleTimer = window.setTimeout(() => {
    if (springMini !== mini) return
    stopSpring()
    clearSwipeChrome(mini)
  }, MINI_SWIPE_SETTLE_MS + 80)
}

export const installMiniSwipe = (onSkip: (skip: MiniSwipeSkip) => void) => {
  if (installed) return
  installed = true

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return
    if (!e.isPrimary) return
    const mini = (e.target as Element | null)?.closest?.<HTMLElement>(".mini")
    if (!mini || !miniSwipeEnabled(mini.dataset.mini)) return
    suppressClick = false
    const interrupting = springMini === mini
    if (interrupting) stopSpring()
    mini.classList.remove("is-swipe-settle", "is-swipe-spring")
    const heldDx = interrupting ? lastDx : 0
    session = {
      pointerId: e.pointerId,
      startX: e.clientX - heldDx,
      startY: e.clientY,
      startT: performance.now(),
      lock: interrupting ? "horizontal" : miniSwipeStartLock(e.clientX, window.innerWidth),
      mini,
      lastDx: heldDx
    }
    if (interrupting) {
      mini.classList.add("is-swiping")
      try {
        mini.setPointerCapture(e.pointerId)
      } catch {}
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
      session.mini.classList.remove("is-swipe-settle", "is-swipe-spring")
      session.mini.classList.add("is-swiping")
      try {
        session.mini.setPointerCapture(e.pointerId)
      } catch {}
    } else session.lock = next
    if (session.lock !== "horizontal") return
    if (e.cancelable) e.preventDefault()
    session.lastDx = dx
    lastDx = dx
    setVisual(session.mini, miniSwipeVisual(dx))
  }

  const finish = (e: PointerEvent, cancelled: boolean) => {
    if (!session || e.pointerId !== session.pointerId) return
    const { mini, lock, startX, startT } = session
    const dx = e.clientX - startX
    const elapsed = performance.now() - startT
    session = null
    lastDx = dx
    if (miniSwipeSuppressClick(lock)) suppressClick = true
    if (lock === "horizontal") settle(mini)
    if (cancelled) return
    const dir = miniSwipeCommitDir(lock, dx, elapsed)
    if (dir === 1) onSkip("next")
    else if (dir === -1) {
      const back = miniSwipeBackCommit(dx, elapsed)
      if (back) onSkip(back)
    }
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
