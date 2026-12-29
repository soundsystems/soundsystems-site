// Horizontal swipe-to-skip on the floating mini player (.mini).
// Left swipe skips next. A short right pull restarts; a long right pull
// goes previous in one gesture. Pure gesture decisions live here so tests
// can cover edge guards, axis lock, commit thresholds, rubber-banding,
// detent hysteresis, velocity, and springs without a DOM.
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
/** Disarm the previous detent this far below the arm threshold. */
export const MINI_SWIPE_PREV_DISARM_PX = 90
/** Fast flick: shorter travel still commits if it finishes quickly. */
export const MINI_SWIPE_FLICK_PX = 20
export const MINI_SWIPE_FLICK_MS = 220
/** Finger travel that still tracks 1:1 before rubber-band resistance. */
export const MINI_SWIPE_FREE_PX = 28
/** Apple rubber-band coefficient. */
export const MINI_SWIPE_RUBBER_C = 0.55
/** Fallback rubber-band dimension when the pill width is unknown. */
export const MINI_SWIPE_DIM_FALLBACK_PX = 220
/** Extra lean toward the pull once the previous detent arms. */
export const MINI_SWIPE_DETENT_PX = 2.5
/** Subtle content scale while the previous zone is armed. */
export const MINI_SWIPE_DETENT_SCALE = 0.982
/** Subtle content opacity while the previous zone is armed. */
export const MINI_SWIPE_DETENT_OPACITY = 0.92
/** Pointer history window used for release velocity, in ms. */
export const MINI_SWIPE_HISTORY_MS = 80
/** Apple momentum projection deceleration rate. */
export const MINI_SWIPE_PROJECTION_D = 0.998
/** Snap-back spring response, in seconds. */
export const MINI_SWIPE_SNAP_RESPONSE_S = 0.36
/** Hint of bounce on a momentum-driven commit. */
export const MINI_SWIPE_COMMIT_BOUNCE = 0.15
/** Fast detent-cue spring response, in seconds. */
export const MINI_SWIPE_DETENT_RESPONSE_S = 0.18
/** Reduced-motion settle duration, in ms. */
export const MINI_SWIPE_REDUCED_SETTLE_MS = 160
/** Light haptic pulse when the previous detent arms, in ms. */
export const MINI_SWIPE_HAPTIC_MS = 8
const SPRING_REST_PX = 0.15
const SPRING_REST_V = 8
const SPRING_DT_CAP = 0.034
const SLIDE_ENTER_PX = 40

export type MiniSwipeLock = "pending" | "horizontal" | "vertical" | "ignored"
export type MiniSwipeSkip = "restart" | "previous" | "next"
export type MiniSwipeBack = "restart" | "previous"

export type MiniSwipeSample = { x: number; t: number }

export type MiniSwipeSpring = {
  x: number
  v: number
}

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

/** Apple momentum projection: current + (v/1000)*d/(1-d). */
export const miniSwipeProject = (
  current: number,
  velocityPxPerS: number,
  deceleration = MINI_SWIPE_PROJECTION_D
): number => current + (velocityPxPerS / 1000) * (deceleration / (1 - deceleration))

/** Release velocity in px/s from a short pointer history. */
export const miniSwipeReleaseVelocity = (samples: MiniSwipeSample[]): number => {
  if (samples.length < 2) return 0
  const last = samples[samples.length - 1]!
  let first = samples[0]!
  for (let i = samples.length - 2; i >= 0; i--) {
    const sample = samples[i]!
    if (last.t - sample.t > MINI_SWIPE_HISTORY_MS) break
    first = sample
  }
  const dt = last.t - first.t
  if (dt <= 0) return 0
  return ((last.x - first.x) / dt) * 1000
}

/** 1 left (next), -1 right (prev / restart), 0 no skip. */
export const miniSwipeCommitDir = (
  lock: MiniSwipeLock,
  dx: number,
  elapsedMs: number,
  velocity = 0
): -1 | 0 | 1 => {
  if (lock !== "horizontal") return 0
  const projected = miniSwipeProject(dx, velocity)
  const flicked = miniSwipeFlick(dx, elapsedMs)
  if (dx < 0) {
    if (dx > -MINI_SWIPE_COMMIT_PX && projected > -MINI_SWIPE_COMMIT_PX && !flicked) return 0
    return 1
  }
  if (dx > 0) {
    if (dx < MINI_SWIPE_COMMIT_PX && projected < MINI_SWIPE_COMMIT_PX && !flicked) return 0
    return -1
  }
  return 0
}

/**
 * Back-direction commit. Previous requires MINI_SWIPE_PREV_PX of raw travel.
 * A flick or momentum projection can restart, but never previous.
 */
export const miniSwipeBackCommit = (
  dx: number,
  elapsedMs: number,
  velocity = 0
): MiniSwipeBack | null => {
  if (dx <= 0) return null
  if (dx >= MINI_SWIPE_PREV_PX) return "previous"
  const projected = miniSwipeProject(dx, velocity)
  if (dx >= MINI_SWIPE_COMMIT_PX || projected >= MINI_SWIPE_COMMIT_PX || miniSwipeFlick(dx, elapsedMs)) {
    return "restart"
  }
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
  velocity?: number
}): MiniSwipeDecision => {
  const lock = miniSwipeLockMove(miniSwipeStartLock(input.clientX, input.innerWidth), input.dx, input.dy)
  const velocity = input.velocity ?? 0
  const skip = miniSwipeCommitDir(lock, input.dx, input.elapsedMs, velocity)
  let action: MiniSwipeSkip | null = null
  if (skip === 1) action = "next"
  else if (skip === -1) action = miniSwipeBackCommit(input.dx, input.elapsedMs, velocity)
  return {
    lock,
    skip,
    action,
    suppressClick: miniSwipeSuppressClick(lock)
  }
}

/** Apple rubber band: (x * dim * c) / (dim + c * |x|). */
export const miniSwipeRubberBand = (distance: number, dim: number, c: number): number => {
  const d = Math.abs(distance)
  if (d === 0 || dim <= 0 || c <= 0) return 0
  return (d * dim * c) / (dim + c * d)
}

/**
 * Follow in px. Tracks 1:1 through the free zone, then rubber-bands with
 * the pill width as the dimension. Never hits a hard wall.
 */
export const miniSwipeFollowX = (dx: number, dim = MINI_SWIPE_DIM_FALLBACK_PX): number => {
  const sign = dx < 0 ? -1 : 1
  const adx = Math.abs(dx)
  if (adx <= MINI_SWIPE_FREE_PX) return dx
  const extra = adx - MINI_SWIPE_FREE_PX
  return sign * (MINI_SWIPE_FREE_PX + miniSwipeRubberBand(extra, dim, MINI_SWIPE_RUBBER_C))
}

/** Inverse of miniSwipeFollowX, used to resume from a live presentation value. */
export const miniSwipeFollowInverse = (x: number, dim = MINI_SWIPE_DIM_FALLBACK_PX): number => {
  const sign = x < 0 ? -1 : 1
  const ax = Math.abs(x)
  if (ax <= MINI_SWIPE_FREE_PX) return x
  const rubber = Math.min(ax - MINI_SWIPE_FREE_PX, dim - 0.5)
  const extra = (rubber * dim) / (MINI_SWIPE_RUBBER_C * (dim - rubber))
  return sign * (MINI_SWIPE_FREE_PX + extra)
}

/**
 * Previous-zone arming with hysteresis. Arms at the long threshold and
 * stays armed until travel falls a few px below it.
 */
export const miniSwipeDetentArmed = (dx: number, wasArmed: boolean): boolean => {
  if (dx >= MINI_SWIPE_PREV_PX) return true
  if (wasArmed && dx >= MINI_SWIPE_PREV_DISARM_PX) return true
  return false
}

export type MiniSwipeVisual = {
  x: number
  scale: number
  opacity: number
  prev: boolean
}

/** Visual follow. Reduced motion keeps tracking and drops the detent cue. */
export const miniSwipeVisual = (
  dx: number,
  armed: boolean,
  dim = MINI_SWIPE_DIM_FALLBACK_PX,
  reduced = false
): MiniSwipeVisual => {
  const prev = !reduced && armed && dx > 0
  return {
    x: miniSwipeFollowX(dx, dim) + (prev ? MINI_SWIPE_DETENT_PX : 0),
    scale: prev ? MINI_SWIPE_DETENT_SCALE : 1,
    opacity: prev ? MINI_SWIPE_DETENT_OPACITY : 1,
    prev
  }
}

/** Critically damped snap uses bounce 0. Momentum commits may bounce a little. */
export const miniSwipeSpringStep = (
  state: MiniSwipeSpring,
  target: number,
  dt: number,
  response: number,
  bounce: number
): MiniSwipeSpring => {
  const omega = (2 * Math.PI) / response
  const zeta = bounce > 0 ? Math.max(0.65, 1 - bounce * 2) : 1
  const stiffness = omega * omega
  const damping = 2 * zeta * omega
  const ax = -stiffness * (state.x - target) - damping * state.v
  const v = state.v + ax * dt
  const x = state.x + v * dt
  return { x, v }
}

export const miniSwipeSpringSettled = (state: MiniSwipeSpring, target: number): boolean =>
  Math.abs(state.x - target) < SPRING_REST_PX && Math.abs(state.v) < SPRING_REST_V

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
  dim: number
  armed: boolean
  samples: MiniSwipeSample[]
  visualSamples: MiniSwipeSample[]
}

let session: Session | null = null
let suppressClick = false
let installed = false
let springRaf = 0
let detentRaf = 0
let reducedTimer = 0
let liveMini: HTMLElement | null = null
let liveX = 0
let liveScale = 1
let liveOpacity = 1
let liveV = 0
let detentX = 0
let detentXV = 0
let detentScale = 1
let detentScaleV = 0
let detentOpacity = 1
let detentOpacityV = 0
let pendingSlide: -1 | 0 | 1 = 0
let holdingCommit = false

/** True after a horizontal swipe so the trailing play click does not fire. */
export const miniSwipeBlocksClick = () => suppressClick

/** Live on-screen follow, in px. */
export const miniSwipeLiveX = () => liveX

/** Direction of the next spatial track slide: 1 right, -1 left, 0 none. */
export const miniSwipeTakeSlide = (): -1 | 0 | 1 => {
  const dir = pendingSlide
  pendingSlide = 0
  return dir
}

const movers = (mini: HTMLElement): HTMLElement[] => {
  const home = mini.querySelector<HTMLElement>(".mini-home")
  const sound = mini.querySelector<HTMLElement>(".mini-sound")
  return [home, sound].filter((el): el is HTMLElement => !!el)
}

const cueNodes = (mini: HTMLElement): HTMLElement[] => {
  const disc = mini.querySelector<HTMLElement>(".mini-disc")
  const title = mini.querySelector<HTMLElement>(".mini-title")
  return [disc, title].filter((el): el is HTMLElement => !!el)
}

const writeTransform = (mini: HTMLElement, x: number, scale: number) => {
  const value = `translate3d(${x}px, 0, 0) scale(${scale})`
  for (const el of movers(mini)) el.style.transform = value
}

const writeCueOpacity = (mini: HTMLElement, opacity: number) => {
  for (const el of cueNodes(mini)) {
    if (opacity >= 0.999) el.style.removeProperty("opacity")
    else el.style.opacity = String(opacity)
  }
}

const readPresentationX = (mini: HTMLElement): number => {
  const home = mini.querySelector<HTMLElement>(".mini-home")
  if (!home) return liveX
  const transform = getComputedStyle(home).transform
  if (!transform || transform === "none") return liveX
  try {
    return new DOMMatrixReadOnly(transform).m41
  } catch {
    return liveX
  }
}

const applyLive = (mini: HTMLElement) => {
  liveMini = mini
  writeTransform(mini, liveX + detentX, liveScale * detentScale)
  writeCueOpacity(mini, liveOpacity * detentOpacity)
}

const clearInlineMotion = (mini: HTMLElement) => {
  for (const el of movers(mini)) {
    el.style.removeProperty("transform")
    el.style.removeProperty("will-change")
    el.style.removeProperty("transition")
  }
  for (const el of cueNodes(mini)) el.style.removeProperty("opacity")
  mini.classList.remove("is-swiping", "is-swipe-settle", "is-swipe-spring", "is-swipe-prev")
}

const stopSpring = () => {
  if (springRaf) cancelAnimationFrame(springRaf)
  springRaf = 0
}

const stopDetent = () => {
  if (detentRaf) cancelAnimationFrame(detentRaf)
  detentRaf = 0
}

const stopReduced = () => {
  window.clearTimeout(reducedTimer)
  reducedTimer = 0
}

const pillDim = (mini: HTMLElement): number => {
  const width = mini.getBoundingClientRect().width
  return width > 80 ? width : MINI_SWIPE_DIM_FALLBACK_PX
}

const pushSample = (samples: MiniSwipeSample[], x: number, t: number) => {
  samples.push({ x, t })
  while (samples.length > 2 && t - samples[0]!.t > MINI_SWIPE_HISTORY_MS * 2) samples.shift()
}

const hapticArm = () => {
  const vibrate = typeof navigator !== "undefined" ? navigator.vibrate?.bind(navigator) : undefined
  if (!vibrate) return
  try {
    vibrate(MINI_SWIPE_HAPTIC_MS)
  } catch {}
}

const tickDetent = (mini: HTMLElement, armed: boolean, reduced: boolean) => {
  stopDetent()
  if (reduced) {
    detentX = 0
    detentXV = 0
    detentScale = 1
    detentScaleV = 0
    detentOpacity = 1
    detentOpacityV = 0
    applyLive(mini)
    return
  }
  const targetX = armed ? MINI_SWIPE_DETENT_PX : 0
  const targetScale = armed ? MINI_SWIPE_DETENT_SCALE : 1
  const targetOpacity = armed ? MINI_SWIPE_DETENT_OPACITY : 1
  let last = performance.now()
  const tick = (now: number) => {
    if (liveMini !== mini) return
    const dt = Math.min(SPRING_DT_CAP, Math.max(0, (now - last) / 1000))
    last = now
    const nextX = miniSwipeSpringStep({ x: detentX, v: detentXV }, targetX, dt, MINI_SWIPE_DETENT_RESPONSE_S, 0)
    const nextS = miniSwipeSpringStep(
      { x: detentScale, v: detentScaleV },
      targetScale,
      dt,
      MINI_SWIPE_DETENT_RESPONSE_S,
      0
    )
    const nextO = miniSwipeSpringStep(
      { x: detentOpacity, v: detentOpacityV },
      targetOpacity,
      dt,
      MINI_SWIPE_DETENT_RESPONSE_S,
      0
    )
    detentX = nextX.x
    detentXV = nextX.v
    detentScale = nextS.x
    detentScaleV = nextS.v
    detentOpacity = nextO.x
    detentOpacityV = nextO.v
    applyLive(mini)
    const rest =
      miniSwipeSpringSettled({ x: detentX, v: detentXV }, targetX) &&
      Math.abs(detentScale - targetScale) < 0.002 &&
      Math.abs(detentOpacity - targetOpacity) < 0.01
    if (rest) {
      detentX = targetX
      detentScale = targetScale
      detentOpacity = targetOpacity
      detentXV = 0
      detentScaleV = 0
      detentOpacityV = 0
      applyLive(mini)
      detentRaf = 0
      return
    }
    detentRaf = requestAnimationFrame(tick)
  }
  detentRaf = requestAnimationFrame(tick)
}

const settleReduced = (mini: HTMLElement) => {
  stopSpring()
  stopDetent()
  mini.classList.remove("is-swiping")
  mini.classList.add("is-swipe-settle")
  const from = liveX
  const start = performance.now()
  const step = () => {
    const t = Math.min(1, (performance.now() - start) / MINI_SWIPE_REDUCED_SETTLE_MS)
    liveX = from * (1 - t)
    liveScale = 1
    liveOpacity = 1
    detentX = 0
    detentScale = 1
    detentOpacity = 1
    applyLive(mini)
    if (t < 1) {
      reducedTimer = window.setTimeout(step, 16)
      return
    }
    liveX = 0
    liveV = 0
    clearInlineMotion(mini)
    liveMini = null
  }
  reducedTimer = window.setTimeout(step, 16)
}

const settleSpring = (mini: HTMLElement, velocity: number, bounce: number) => {
  stopSpring()
  stopDetent()
  stopReduced()
  mini.classList.remove("is-swiping", "is-swipe-prev")
  mini.classList.add("is-swipe-spring")
  liveMini = mini
  liveX = readPresentationX(mini)
  liveV = velocity
  liveScale = 1
  liveOpacity = 1
  detentX = 0
  detentScale = 1
  detentOpacity = 1
  let last = performance.now()
  const tick = (now: number) => {
    if (liveMini !== mini) return
    const dt = Math.min(SPRING_DT_CAP, Math.max(0, (now - last) / 1000))
    last = now
    const next = miniSwipeSpringStep({ x: liveX, v: liveV }, 0, dt, MINI_SWIPE_SNAP_RESPONSE_S, bounce)
    liveX = next.x
    liveV = next.v
    applyLive(mini)
    if (miniSwipeSpringSettled({ x: liveX, v: liveV }, 0)) {
      liveX = 0
      liveV = 0
      springRaf = 0
      clearInlineMotion(mini)
      liveMini = null
      return
    }
    springRaf = requestAnimationFrame(tick)
  }
  springRaf = requestAnimationFrame(tick)
}

const holdCommit = (mini: HTMLElement) => {
  stopSpring()
  stopDetent()
  stopReduced()
  holdingCommit = true
  liveMini = mini
  liveX = readPresentationX(mini)
  mini.classList.remove("is-swiping")
  mini.classList.add("is-swipe-spring")
}

/** Spatial slide after a next/previous commit. Incoming enters from the pull side. */
export const miniSwipePlayCommitSlide = (mini: HTMLElement, dir: -1 | 1, ghost: HTMLElement | null) => {
  holdingCommit = false
  const reduced = reducedMotion()
  const leave = dir * Math.max(mini.getBoundingClientRect().width * 0.45, 48)
  const enter = dir * SLIDE_ENTER_PX
  if (ghost) {
    ghost.style.transform = `translate3d(${liveX}px, 0, 0)`
    if (!reduced && typeof ghost.animate === "function") {
      ghost.animate(
        [
          { transform: `translate3d(${liveX}px, 0, 0)`, opacity: 1 },
          { transform: `translate3d(${liveX + leave}px, 0, 0)`, opacity: 0 }
        ],
        { duration: 280, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" }
      )
    }
  }
  liveX = reduced ? 0 : enter
  liveScale = 1
  liveOpacity = 1
  detentX = 0
  detentScale = 1
  detentOpacity = 1
  applyLive(mini)
  if (reduced) {
    clearInlineMotion(mini)
    liveMini = null
    return
  }
  settleSpring(mini, dir * 80, MINI_SWIPE_COMMIT_BOUNCE)
}

export const installMiniSwipe = (onSkip: (skip: MiniSwipeSkip) => void) => {
  if (installed) return
  installed = true

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return
    if (!e.isPrimary) return
    if (session) return
    const mini = (e.target as Element | null)?.closest?.<HTMLElement>(".mini")
    if (!mini || !miniSwipeEnabled(mini.dataset.mini)) return
    suppressClick = false
    const interrupting = liveMini === mini && (springRaf !== 0 || holdingCommit || Math.abs(liveX) > 0.2)
    const presentation = interrupting ? readPresentationX(mini) : 0
    if (interrupting) {
      stopSpring()
      stopDetent()
      stopReduced()
      holdingCommit = false
    }
    const dim = pillDim(mini)
    const resumeDx = interrupting ? miniSwipeFollowInverse(presentation, dim) : 0
    session = {
      pointerId: e.pointerId,
      startX: e.clientX - resumeDx,
      startY: e.clientY,
      startT: performance.now(),
      lock: interrupting ? "horizontal" : miniSwipeStartLock(e.clientX, window.innerWidth),
      mini,
      lastDx: resumeDx,
      dim,
      armed: interrupting ? miniSwipeDetentArmed(resumeDx, false) : false,
      samples: [{ x: e.clientX, t: performance.now() }],
      visualSamples: [{ x: presentation, t: performance.now() }]
    }
    liveMini = mini
    liveX = presentation
    liveV = interrupting ? liveV : 0
    for (const el of movers(mini)) {
      el.style.transition = "none"
      el.style.willChange = "transform"
    }
    try {
      mini.setPointerCapture(e.pointerId)
    } catch {}
    if (interrupting) {
      mini.classList.add("is-swiping")
      applyLive(mini)
    }
  }

  const onMove = (e: PointerEvent) => {
    if (!session || e.pointerId !== session.pointerId) return
    if (session.lock === "ignored") return
    if (!miniSwipeEnabled(session.mini.dataset.mini)) {
      session.lock = "ignored"
      settleSpring(session.mini, 0, 0)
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
    const now = performance.now()
    pushSample(session.samples, e.clientX, now)
    const reduced = reducedMotion()
    const wasArmed = session.armed
    session.armed = miniSwipeDetentArmed(dx, session.armed)
    if (session.armed && !wasArmed) {
      session.mini.classList.add("is-swipe-prev")
      hapticArm()
    } else if (!session.armed && wasArmed) {
      session.mini.classList.remove("is-swipe-prev")
    }
    liveX = miniSwipeFollowX(dx, session.dim)
    liveScale = 1
    liveOpacity = 1
    pushSample(session.visualSamples, liveX, now)
    applyLive(session.mini)
    tickDetent(session.mini, session.armed && dx > 0, reduced)
  }

  const finish = (e: PointerEvent, cancelled: boolean) => {
    if (!session || e.pointerId !== session.pointerId) return
    const { mini, lock, startX, startT, samples, visualSamples } = session
    const dx = e.clientX - startX
    const elapsed = performance.now() - startT
    const fingerV = miniSwipeReleaseVelocity(samples)
    const visualV = miniSwipeReleaseVelocity(visualSamples)
    session = null
    try {
      mini.releasePointerCapture(e.pointerId)
    } catch {}
    if (miniSwipeSuppressClick(lock)) suppressClick = true
    const reduced = reducedMotion()
    const dir = cancelled ? 0 : miniSwipeCommitDir(lock, dx, elapsed, reduced ? 0 : fingerV)
    let action: MiniSwipeSkip | null = null
    if (dir === 1) action = "next"
    else if (dir === -1) action = miniSwipeBackCommit(dx, elapsed, reduced ? 0 : fingerV)

    if (lock === "horizontal") {
      if (action === "previous" || action === "next") {
        pendingSlide = action === "previous" ? 1 : -1
        holdCommit(mini)
      } else if (reduced) {
        settleReduced(mini)
      } else {
        const bounce = action === "restart" && Math.abs(fingerV) > 400 ? MINI_SWIPE_COMMIT_BOUNCE : 0
        settleSpring(mini, visualV, bounce)
      }
    } else {
      clearInlineMotion(mini)
    }

    if (cancelled || !action) return
    onSkip(action)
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
