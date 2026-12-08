// Drag-to-spin platters. Plain DOM listeners (delegated from the document) so
// they survive re-renders and route changes. Two platters:
//   "a": the big disc (.cd-scene: the services CD, or the 404 disc)
//   "b": the second deck's disc (any element with data-platter="b")
// Each keeps its own angle and speed, written to --cd-spin on its spin layer
// (.cd-spin or .dj-spin), and both can be dragged at once (multi-touch).
// A press that moves less than DRAG_THRESHOLD px is a tap and falls through
// to the element's click handler (the services CD flips).

export type Deck = "a" | "b"

const DRAG_THRESHOLD = 8 // px of pointer travel before a press counts as a drag
const MAX_VELOCITY = 1440 // deg/s
const SAMPLE_WINDOW = 100 // ms of recent movement used for release velocity
// Slow idle rotation: one turn per 50s, always clockwise, linear.
const IDLE_VELOCITY = 360 / 50 // deg/s
// How fast the velocity eases back to the idle speed after a fling.
const RETURN_RATE = 1.1 // 1/s

type Sample = { t: number; a: number }
// Optional transport override (the player): the speed the platter eases
// toward when nobody is touching it, and how quickly it gets there (1/s).
// null means the normal idle spin.
// decel (deg/s^2) adds a linear brake so a stop finishes instead of trailing off.
export type Transport = { velocity: number; rate: number; decel?: number }

type Platter = {
  angle: number // degrees, unbounded
  velocity: number // deg/s
  prevFrameAngle: number
  transport: Transport | null
  dragging: boolean
  moved: boolean
  pointerId: number | null
  scene: HTMLElement | null
  lastAngle: number
  samples: Sample[]
  startX: number
  startY: number
}

const mkPlatter = (): Platter => ({
  angle: 0,
  velocity: 0,
  prevFrameAngle: 0,
  transport: null,
  dragging: false,
  moved: false,
  pointerId: null,
  scene: null,
  lastAngle: 0,
  samples: [],
  startX: 0,
  startY: 0
})

const platters: Record<Deck, Platter> = { a: mkPlatter(), b: mkPlatter() }
const DECKS: readonly Deck[] = ["a", "b"]

let suppressClick = false
// Linked: both platters move as one. Physics run on platter "a"; "b" copies
// its motion frame by frame, keeping whatever angle offset it had.
let linked = false
export const setPlattersLinked = (on: boolean) => {
  if (linked === on) return
  // Hand any grab on b over to a so nothing is left half-dragged.
  linked = on
  if (on) {
    const a = platters.a
    const b = platters.b
    if (b.dragging && !a.dragging) {
      Object.assign(a, { dragging: true, moved: b.moved, pointerId: b.pointerId, scene: b.scene, lastAngle: b.lastAngle, samples: b.samples, startX: b.startX, startY: b.startY, velocity: 0 })
    }
    b.dragging = false
    b.pointerId = null
    b.velocity = a.velocity
  }
}
export const plattersLinked = () => linked
const phys = (deck: Deck): Deck => (linked ? "a" : deck)
let raf = 0
let loopOn = false
let lastFrame = 0

const reducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

const SCENE_SELECTOR = ".cd-scene, [data-platter]"
const deckOf = (scene: Element): Deck => (scene.getAttribute("data-platter") === "b" ? "b" : "a")
const sceneOf = (deck: Deck) =>
  document.querySelector<HTMLElement>(deck === "b" ? '[data-platter="b"]' : ".cd-scene")

const apply = (deck: Deck) => {
  // Always the deck's own disc: when linked, a's drag geometry may come from b's disc.
  const scene = sceneOf(deck)
  const spin = scene?.querySelector<HTMLElement>(".cd-spin, .dj-spin")
  if (spin) spin.style.setProperty("--cd-spin", `${platters[deck].angle.toFixed(2)}deg`)
}

const pointerAngle = (e: PointerEvent, el: HTMLElement) => {
  const r = el.getBoundingClientRect()
  return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI
}

const wrap = (d: number) => {
  while (d > 180) d -= 360
  while (d < -180) d += 360
  return d
}

// 404 "skipping disc": small jerky jumps forward and back with pauses between.
// Each step is [jump in degrees, pause after it in ms]. One cycle drifts a
// little forward, like a CD that keeps catching on the same scratch.
const SKIP_STEPS: ReadonlyArray<readonly [number, number]> = [
  [9, 420],
  [-5, 260],
  [6, 700],
  [-8, 340],
  [4, 180],
  [7, 900],
  [-6, 300],
  [3, 520]
]
let skipIndex = 0
let skipNextAt = 0

// The 404 disc marks itself with data-cd-skip; the home services disc does not.
const skipMode = () => document.querySelector(".cd-scene[data-cd-skip]") !== null

const skipStep = (now: number) => {
  if (reducedMotion() || document.hidden) {
    skipNextAt = 0
    return
  }
  if (skipNextAt === 0) {
    skipNextAt = now + 500
    return
  }
  if (now < skipNextAt) return
  const [jump, pause] = SKIP_STEPS[skipIndex % SKIP_STEPS.length]
  skipIndex++
  platters.a.angle += jump
  skipNextAt = now + pause
  apply("a")
}

export const setTransport = (t: Transport | null, deck: Deck = "a") => {
  platters[deck].transport = t
}

const idleVelocity = (p: Platter) => {
  if (document.hidden) return 0
  if (p.transport) return p.transport.velocity
  return reducedMotion() ? 0 : IDLE_VELOCITY
}

/** Current platter speed in deg/s (hand speed is not included). */
export const platterVelocity = (deck: Deck) => platters[deck].velocity
export const isHeld = (deck: Deck) => platters[deck].dragging

/** Turn a platter by some degrees (a beat jump) without changing its speed. */
export const nudgePlatter = (deck: Deck, deg: number) => {
  const p = platters[deck]
  p.angle += deg
  p.prevFrameAngle += deg // not a hand movement: keep omega clean
  if (!reducedMotion()) apply(deck)
}

/** Make platter `to` match `from`: same angle and speed. */
export const matchPlatter = (from: Deck, to: Deck) => {
  const a = platters[from]
  const b = platters[to]
  if (b.dragging) return
  b.velocity = a.velocity
  b.angle = a.angle
  b.prevFrameAngle = a.angle
  if (!reducedMotion()) apply(to)
}

// Optional per-frame observer of the platters (used by the sound engine).
// omega is the signed speed in deg/s (the hand's speed while held, else the
// platter's own). held: a pointer is down on the disc. driven: the user is
// moving it or it is coasting from a fling, i.e. more than idle motion.
export type SpinFrame = { omega: number; held: boolean; driven: boolean; dt: number; now: number }
type SpinListener = (f: SpinFrame, deck: Deck) => void
let spinListener: SpinListener | null = null
export const setSpinListener = (fn: SpinListener | null) => {
  spinListener = fn
}

// Called when a platter is grabbed (the DJ panel tracks the last touched deck).
type TouchListener = (deck: Deck) => void
const touchListeners = new Set<TouchListener>()
export const onPlatterTouch = (fn: TouchListener) => {
  touchListeners.add(fn)
}

let aDelta = 0
let aOmega = 0
let aHeld = false
let aDriven = false

const step = (deck: Deck, now: number, dt: number) => {
  const p = platters[deck]
  if (deck === "b" && linked) {
    // Mirror platter a: same motion, own angle offset.
    p.velocity = platters.a.velocity
    p.angle += aDelta
    p.prevFrameAngle = p.angle
    if (!reducedMotion() || platters.a.dragging) apply("b")
    if (spinListener && dt > 0) spinListener({ omega: aOmega, held: aHeld, driven: aDriven, dt, now }, "b")
    return
  }
  let driven = p.dragging
  if (!p.dragging) {
    // Ease toward the idle speed (0 when paused), so momentum blends into
    // the idle spin with no jump in angle or speed.
    if (deck === "a" && skipMode()) {
      // Scratched-CD stutter: discrete jumps, no smooth motion in between.
      p.velocity = 0
      skipStep(now)
    } else {
      const target = idleVelocity(p)
      const diff = target - p.velocity
      let dv = diff * (1 - Math.exp(-(p.transport?.rate ?? RETURN_RATE) * dt))
      if (p.transport?.decel) {
        const lin = Math.sign(diff) * Math.min(Math.abs(diff), p.transport.decel * dt)
        if (Math.abs(lin) > Math.abs(dv)) dv = lin
      }
      p.velocity += dv
      if (Math.abs(p.velocity - target) < 0.05) p.velocity = target
      if (!reducedMotion()) p.angle += p.velocity * dt
      driven = Math.abs(p.velocity - target) > 4
      // Reduced motion: the platter still has a speed (it drives the audio)
      // but the disc itself stays still.
      if (!reducedMotion()) apply(deck)
    }
  }
  const prev = p.prevFrameAngle
  p.prevFrameAngle = p.angle
  const omega = dt > 0 ? (p.dragging ? (p.angle - prev) / dt : p.velocity) : 0
  if (deck === "a") {
    aDelta = p.angle - prev
    aOmega = omega
    aHeld = p.dragging
    aDriven = driven
  }
  if (spinListener && dt > 0) spinListener({ omega, held: p.dragging, driven, dt, now }, deck)
}

const frame = (now: number) => {
  if (!loopOn) return
  const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000))
  lastFrame = now
  for (const d of DECKS) step(d, now, dt)
  raf = requestAnimationFrame(frame)
}

const startLoop = () => {
  if (loopOn) return
  loopOn = true
  lastFrame = performance.now()
  raf = requestAnimationFrame(frame)
}

const stopLoop = () => {
  loopOn = false
  if (raf) cancelAnimationFrame(raf)
  raf = 0
}

const syncLoop = () => {
  if (document.hidden) stopLoop()
  else {
    // Back from the background: the audio kept going at the transport speed
    // (see player.ts), so settle each platter on that speed instead of
    // easing up from wherever it was. No jump in angle, no rate spike.
    if (!loopOn) {
      for (const d of DECKS) {
        const p = platters[d]
        if (!p.dragging) p.velocity = idleVelocity(p)
        p.prevFrameAngle = p.angle
      }
    }
    startLoop()
  }
}

const byPointer = (id: number) => DECKS.map((d) => platters[d]).find((p) => p.dragging && p.pointerId === id)

const onDown = (e: PointerEvent) => {
  if (e.pointerType === "mouse" && e.button !== 0) return
  const target = (e.target as Element | null)?.closest?.<HTMLElement>(SCENE_SELECTOR)
  if (!target) return
  const deck = deckOf(target)
  const p = platters[phys(deck)]
  if (p.dragging) return
  // Grabbing the disc stops any fling; the idle spin pauses while held and
  // comes back after release. The angle itself is untouched, so no jump.
  p.velocity = 0
  p.scene = target
  p.pointerId = e.pointerId
  p.dragging = true
  p.moved = false
  suppressClick = false
  p.lastAngle = pointerAngle(e, target)
  p.samples = [{ t: performance.now(), a: 0 }]
  p.startX = e.clientX
  p.startY = e.clientY
  touchListeners.forEach((fn) => fn(deck))
}

const onMove = (e: PointerEvent) => {
  const p = byPointer(e.pointerId)
  if (!p || !p.scene) return
  if (!p.moved) {
    if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < DRAG_THRESHOLD) return
    p.moved = true
    p.scene.classList.add("is-spinning")
    try {
      p.scene.setPointerCapture(e.pointerId)
    } catch {}
  }
  if (e.cancelable) e.preventDefault()
  const a = pointerAngle(e, p.scene)
  const d = wrap(a - p.lastAngle)
  p.lastAngle = a
  p.angle += d
  if (linked) {
    // a carries the physics; b turns by the same amount, either disc can drive.
    apply("a")
  } else apply(deckOf(p.scene))
  const now = performance.now()
  const prev = p.samples[p.samples.length - 1]
  p.samples.push({ t: now, a: prev.a + d })
  while (p.samples.length > 2 && now - p.samples[0].t > SAMPLE_WINDOW) p.samples.shift()
}

const onUp = (e: PointerEvent) => {
  const p = byPointer(e.pointerId)
  if (!p) return
  p.dragging = false
  p.pointerId = null
  p.scene?.classList.remove("is-spinning")
  if (p.moved) {
    suppressClick = true
    if (e.type !== "pointercancel" && !reducedMotion()) {
      const first = p.samples[0]
      const last = p.samples[p.samples.length - 1]
      const dt = (last.t - first.t) / 1000
      // Ignore stale movement: if the pointer paused before release, no fling.
      const idle = performance.now() - last.t
      if (dt > 0.01 && idle < 80) {
        p.velocity = Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, (last.a - first.a) / dt))
      }
    }
  }
  p.scene = null
}

const onClick = (e: MouseEvent) => {
  if (!suppressClick) return
  const target = (e.target as Element | null)?.closest?.(SCENE_SELECTOR)
  if (!target) return
  suppressClick = false
  e.preventDefault()
  e.stopImmediatePropagation()
}

export const installCdDrag = () => {
  document.addEventListener("pointerdown", onDown)
  document.addEventListener("pointermove", onMove, { passive: false })
  document.addEventListener("pointerup", onUp)
  document.addEventListener("pointercancel", onUp)
  document.addEventListener("click", onClick, true)
  document.addEventListener("visibilitychange", syncLoop)
  if (typeof matchMedia === "function") {
    matchMedia("(prefers-reduced-motion: reduce)").addEventListener?.("change", () => {
      if (!reducedMotion()) return
      for (const d of DECKS) if (!platters[d].transport) platters[d].velocity = 0
    })
  }
  for (const d of DECKS) platters[d].velocity = idleVelocity(platters[d])
  syncLoop()
}
