// Drag-to-spin platters. Plain DOM listeners (delegated from the document) so
// they survive re-renders and route changes. Two platters:
//   "a": the big disc (.cd-scene: the services CD, or the 404 disc)
//   "b": the second deck's disc (any element with data-platter="b")
// Each keeps its own angle and speed, written to --cd-spin on its spin layer
// (.cd-spin or .dj-spin). The decks are independent: each platter drives only
// its own deck, and both can be dragged at once (multi-touch).
// A press that moves less than DRAG_THRESHOLD px is a tap and falls through
// to the element's click handler (the services CD flips). The hint under the
// disc is a separate button and also flips.
// Deck A keeps cruising through a quick tap so flip/censor never parks the
// platter at 0. Grab (and stop) only after the pointer travels past the drag
// threshold, or after TAP_MAX_MS so a still press is clearly a platter hold.
// Deck B has no tap-to-flip, so it still grabs on pointerdown.

export type Deck = "a" | "b"

const DRAG_THRESHOLD = 8 // px of pointer travel before a press counts as a drag
const MAX_VELOCITY = 1440 // deg/s
const SAMPLE_WINDOW = 100 // ms of recent movement used for release velocity
// Slow idle rotation: one turn per 50s, always clockwise, linear.
const IDLE_VELOCITY = 360 / 50 // deg/s
// How fast the velocity eases back to the idle speed after a fling.
const RETURN_RATE = 1.1 // 1/s
// A pitch change while the deck cruises: the motor follows the fader within
// about 60 ms, and it is not "worked" (no surface noise, no slip divert).
const PITCH_GLIDE_RATE = 17 // 1/s
// Scratch audio (platter and waveform) is driven on the pointer sample, not
// the next frame. Keep the last hand speed across a short still gap so a
// 60 Hz frame that lands between touch samples does not yank the rate to 0.
const WAVE_STILL_MS = 16
const WAVE_FRAME_S = 1 / 60
const WAVE_DT_MIN = 0.002
const WAVE_DT_MAX = 0.05

type Sample = { t: number; a: number }
type WaveformRelease = { finish: (settle: boolean) => void; sampled: boolean }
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
  pending: boolean
  worked: boolean
  glide: boolean
  moved: boolean
  waveformRelease: WaveformRelease | null
  pointerId: number | null
  scene: HTMLElement | null
  lastAngle: number
  samples: Sample[]
  startX: number
  startY: number
  waveAt: number
  waveOmega: number
  waveHeardAt: number
}

const mkPlatter = (): Platter => ({
  angle: 0,
  velocity: 0,
  prevFrameAngle: 0,
  transport: null,
  dragging: false,
  pending: false,
  worked: false,
  glide: false,
  moved: false,
  waveformRelease: null,
  pointerId: null,
  scene: null,
  lastAngle: 0,
  samples: [],
  startX: 0,
  startY: 0,
  waveAt: 0,
  waveOmega: 0,
  waveHeardAt: 0
})

const platters: Record<Deck, Platter> = { a: mkPlatter(), b: mkPlatter() }
const DECKS: readonly Deck[] = ["a", "b"]

// Scratch and deliberate holds must not also activate the platter. Keep the
// next-click guard per platter so touching one deck cannot affect the other.
const suppressPointerClick = new WeakSet<HTMLElement>()
const TAP_MAX_MS = 320
let raf = 0
let loopOn = false
let lastFrame = 0

// One MediaQueryList, read per frame (matchMedia() itself builds a new one).
const reducedMotionQuery = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null
const reducedMotion = () => !!reducedMotionQuery?.matches

const SCENE_SELECTOR = ".cd-scene, [data-platter]"
const deckOf = (scene: Element): Deck => (scene.getAttribute("data-platter") === "b" ? "b" : "a")
const sceneOf = (deck: Deck) =>
  document.querySelector<HTMLElement>(deck === "b" ? '[data-platter="b"]' : ".cd-scene")

// The scene (not the spin layer) carries the angle, so the fixed lighting
// layers next to the spin layer can read it too (the disc glint turns its
// surface with the disc inside a window that stays fixed on screen).
const scenes: Record<Deck, HTMLElement | null> = { a: null, b: null }
const sceneFor = (deck: Deck) => {
  const cached = scenes[deck]
  if (cached?.isConnected) return cached
  return (scenes[deck] = sceneOf(deck))
}

// Only discs on screen (or near it) get their angle written: an off-screen disc
// costs style and paint for nothing. When one scrolls back in, its current
// angle is written once, so it shows the right position straight away.
const onScreen: Record<Deck, boolean> = { a: true, b: true }
const shownSpin: Record<Deck, string> = { a: "", b: "" }
const apply = (deck: Deck, force = false) => {
  if (!onScreen[deck] && !force) return
  const v = `${platters[deck].angle.toFixed(2)}deg`
  if (v === shownSpin[deck]) return
  shownSpin[deck] = v
  sceneFor(deck)?.style.setProperty("--cd-spin", v)
}

let visibilityIo: IntersectionObserver | null = null
const observed: Record<Deck, HTMLElement | null> = { a: null, b: null }

const writeGlint = (d: Deck) => {
  const g = Math.round(glintSpd[d] * 200) / 200
  writeRefl(d)
  glintShown[d] = g
  sceneFor(d)?.style.setProperty("--cd-spd", String(g))
}

const watchVisibility = () => {
  if (typeof IntersectionObserver !== "function") return
  visibilityIo = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const d = deckOf(e.target)
        // Ignore discs that were removed by a route change: their last report
        // (not intersecting, disconnected) must not mark the new disc off screen.
        if (e.target !== observed[d] || !e.target.isConnected) continue
        onScreen[d] = e.isIntersecting
        if (e.isIntersecting) {
          apply(d, true)
          writeGlint(d)
        }
      }
    },
    { rootMargin: "150px 0px" }
  )
  syncObserved()
}

// Client-side route changes (home -> changelog -> back) replace the disc
// elements. Move the observer to the current discs; a newly mounted disc
// starts as on screen (the observer reports its real state right after) and
// gets its current angle and glint written, even if the value is unchanged.
const syncObserved = () => {
  const io = visibilityIo
  if (!io) return
  for (const d of DECKS) {
    const el = sceneOf(d)
    if (el === observed[d]) continue
    if (observed[d]) io.unobserve(observed[d])
    observed[d] = el
    if (!el) continue
    onScreen[d] = true
    shownSpin[d] = ""
    reflShown[d] = ""
    io.observe(el)
    apply(d, true)
    writeGlint(d)
  }
}

let domQueued = false
const watchDom = () => {
  const root = document.getElementById("app") ?? document.body
  new MutationObserver(() => {
    if (domQueued) return
    domQueued = true
    // Before the next frame, so the new disc is written in the same frame.
    queueMicrotask(() => {
      domQueued = false
      syncObserved()
    })
  }).observe(root, { childList: true, subtree: true })
}

// Back/forward cache restore: the page comes back frozen as it was left.
const onPageShow = (e: PageTransitionEvent) => {
  if (!e.persisted) return
  syncObserved()
  syncLoop()
  for (const d of DECKS) {
    apply(d, true)
    writeGlint(d)
  }
}

// Glint speed: how fast the disc is really turning (hand while scratching,
// platter while playing, braking, reversing or coasting), 0 to 1, smoothed so
// it swells quickly and settles slowly. Written as --cd-spd on the scene.
const GLINT_FULL = 720 // deg/s that counts as full speed (1x play is 200)
const GLINT_ATTACK = 18 // 1/s
const GLINT_RELEASE = 3.2 // 1/s
const glintSpd: Record<Deck, number> = { a: 0, b: 0 }
const glintShown: Record<Deck, number> = { a: -1, b: -1 }
const glintStep = (deck: Deck, omega: number, dt: number) => {
  if (reducedMotion() || dt <= 0) return
  const target = Math.min(1, Math.abs(omega) / GLINT_FULL)
  const cur = glintSpd[deck]
  const k = target > cur ? GLINT_ATTACK : GLINT_RELEASE
  const next = cur + (target - cur) * (1 - Math.exp(-k * dt))
  glintSpd[deck] = next < 0.003 && target === 0 ? 0 : next
  const shown = Math.round(glintSpd[deck] * 200) / 200
  if (shown === glintShown[deck] || !onScreen[deck]) return
  glintShown[deck] = shown
  sceneFor(deck)?.style.setProperty("--cd-spd", String(shown))
}

// Reflection intensity: the glint, sheen and streak layers fade with the
// platter's real speed (the same speed the glint reads), down to a subtle
// resting glint when the disc is still: a still CD still catches some light.
// Eased exponentially over a few hundred ms both ways so it never pops.
// Written as --cd-refl on the scene and only used as opacity in CSS, so the
// composited reflection layers are not repainted. Reduced motion: resting.
const REFL_PLAY = 200 // deg/s at 1x play: full reflections
const REFL_REST = 0.35 // intensity of the resting glint
const REFL_EASE = 4 // 1/s, about 250 ms time constant
const reflLevel: Record<Deck, number> = { a: REFL_REST, b: REFL_REST }
const reflShown: Record<Deck, string> = { a: "", b: "" }
function writeRefl(deck: Deck) {
  const g = reflLevel[deck].toFixed(3)
  if (g === reflShown[deck] || !onScreen[deck]) return
  reflShown[deck] = g
  sceneFor(deck)?.style.setProperty("--cd-refl", g)
}
const reflStep = (deck: Deck, speed: number, dt: number) => {
  const target = reducedMotion() ? REFL_REST : REFL_REST + (1 - REFL_REST) * Math.min(1, speed / REFL_PLAY)
  const cur = reflLevel[deck]
  const next = cur + (target - cur) * (1 - Math.exp(-REFL_EASE * dt))
  reflLevel[deck] = Math.abs(next - target) < 0.002 ? target : next
  writeRefl(deck)
}

// Scratch veil on the services disc. While the platter is dragged, the veil
// eases from 66.66% toward 33% with hand speed. A spring keeps that smooth.
// After release it returns over about 0.48s. Only --cd-smoke is written, and
// CSS uses it as opacity. Reduced motion leaves the rest value.
const SMOKE_REST = 0.6666
const SMOKE_LIT = 0.33
const SMOKE_FULL = 220 // deg/s of hand speed that reaches the lit veil
const SMOKE_SPRING = 220
const SMOKE_DAMP = 33
const SMOKE_RELEASE = 240
const SMOKE_RELEASE_DAMP = 33
let smokeLit = 0
let smokeVel = 0
let smokeShown = ""
const writeSmoke = (value: number) => {
  const smoke = value.toFixed(4)
  if (smoke === smokeShown || !onScreen.a) return
  smokeShown = smoke
  sceneFor("a")?.style.setProperty("--cd-smoke", smoke)
}
const resetSmoke = () => {
  smokeLit = 0
  smokeVel = 0
  smokeShown = ""
  sceneFor("a")?.style.setProperty("--cd-smoke", SMOKE_REST.toFixed(4))
}
const smokeStep = (speed: number, dragging: boolean, dt: number) => {
  if (reducedMotion() || dt <= 0) return
  const target = dragging ? Math.min(1, speed / SMOKE_FULL) : 0
  const spring = dragging ? SMOKE_SPRING : SMOKE_RELEASE
  const damp = dragging ? SMOKE_DAMP : SMOKE_RELEASE_DAMP
  const acc = (target - smokeLit) * spring - smokeVel * damp
  smokeVel += acc * dt
  let next = smokeLit + smokeVel * dt
  if (next < 0) {
    next = 0
    smokeVel = 0
  } else if (next > 1) {
    next = 1
    smokeVel = 0
  }
  if (Math.abs(next - target) < 0.02 && Math.abs(smokeVel) < 0.4) {
    next = target
    smokeVel = 0
  }
  smokeLit = next
  writeSmoke(SMOKE_REST + (SMOKE_LIT - SMOKE_REST) * next)
}

const pointerAngleAt = (clientX: number, clientY: number, el: HTMLElement) => {
  const r = el.getBoundingClientRect()
  return (Math.atan2(clientY - (r.top + r.height / 2), clientX - (r.left + r.width / 2)) * 180) / Math.PI
}

const pointerAngle = (e: PointerEvent, el: HTMLElement) => pointerAngleAt(e.clientX, e.clientY, el)

const eventTime = (e: { timeStamp?: number }) =>
  typeof e.timeStamp === "number" && e.timeStamp > 0 ? e.timeStamp : performance.now()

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

const transportSame = (a: Transport | null, b: Transport | null) =>
  a === b || (!!a && !!b && a.velocity === b.velocity && a.rate === b.rate && a.decel === b.decel)

// Play and pause used to wait for the next animation frame before the platter
// (and the audio rate) moved. Step this deck now so the brake or spin-up is
// heard on the pointer, click, or hotkey that triggered it.
const assignTransport = (deck: Deck, t: Transport | null) => {
  const p = platters[deck]
  const prev = p.transport
  if (t && prev && t.velocity > 0 && prev.velocity > 0) {
    if (t.velocity !== prev.velocity && !p.dragging && Math.abs(p.velocity - prev.velocity) < 4) p.glide = true
  } else p.glide = false
  const changed = !transportSame(prev, t)
  p.transport = t
  return changed
}

const kickTransport = (deck: Deck) => {
  if (document.hidden) return
  const p = platters[deck]
  if (p.dragging) return
  step(deck, platterNow(), WAVE_FRAME_S)
}

export const setTransport = (t: Transport | null, deck: Deck = "a") => {
  if (assignTransport(deck, t)) kickTransport(deck)
}

/** Set both deck transports, then step every deck that changed before either
 * rate is published. Logo brake and dual-deck play/pause use this so A and B
 * share one kick and one audio-rate commit. */
export const setPairedTransport = (a: Transport | null, b: Transport | null) => {
  const changedA = assignTransport("a", a)
  const changedB = assignTransport("b", b)
  if (!changedA && !changedB) return
  if (document.hidden) return
  spinBatch?.begin()
  const now = platterNow()
  if (changedA && !platters.a.dragging) step("a", now, WAVE_FRAME_S)
  if (changedB && !platters.b.dragging) step("b", now, WAVE_FRAME_S)
  spinBatch?.end()
}

/** True while a playing platter is still winding up toward cruise. */
export const isSpinningUp = (deck: Deck) => {
  const p = platters[deck]
  if (p.dragging || p.pending || p.glide || !p.transport) return false
  const target = p.transport.velocity
  return target > 4 && p.velocity < target - 4
}

/** Jump a platter to a speed immediately. Cue uses this so a stop or a
 * preview does not coast on the brake. A finger already on the disc keeps
 * the drag. */
export const snapPlatter = (deck: Deck, velocity: number) => {
  const p = platters[deck]
  if (p.dragging || p.pending) return
  p.velocity = velocity
  p.prevFrameAngle = p.angle
  p.glide = false
}

const idleVelocity = (p: Platter) => {
  if (document.hidden) return 0
  if (p.transport) return p.transport.velocity
  return reducedMotion() ? 0 : IDLE_VELOCITY
}

/** Current platter speed in deg/s (hand speed is not included). */
export const platterVelocity = (deck: Deck) => platters[deck].velocity
// Signed speed in deg/s from the last frame: the hand's speed while held,
// else the platter's own (the same omega the sound engine hears). The
// color-cycling wordmark (src/color-cycle.ts) follows it.
const omegas: Record<Deck, number> = { a: 0, b: 0 }
export const platterOmega = (deck: Deck) => omegas[deck]
export const isHeld = (deck: Deck) => platters[deck].dragging

// Slip mode: told when a platter starts or stops being worked (held,
// scratched, coasting from a fling, braking down or winding up).
type WorkListener = () => void
const workListeners = new Set<WorkListener>()
export const onPlatterWork = (fn: WorkListener) => {
  workListeners.add(fn)
}
export const isWorked = (deck: Deck) => platters[deck].dragging || platters[deck].worked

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
  if (b.dragging || b.pending) return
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

// Batch the two deck frames so the engine can publish both rates at one
// AudioContext time. Scratch still emits immediately, outside a batch.
type SpinBatch = { begin: () => void; end: () => void }
let spinBatch: SpinBatch | null = null
export const setSpinBatch = (batch: SpinBatch | null) => {
  spinBatch = batch
}

// Optional clock in milliseconds. Logo brake hands this the AudioContext
// timeline so both platters integrate the same dt the worklet hears.
let audioClock: (() => number) | null = null
const platterNow = () => (audioClock ? audioClock() : performance.now())
export const setPlatterAudioClock = (clock: (() => number) | null) => {
  audioClock = clock
  lastFrame = platterNow()
}

// Called when a platter is grabbed (the DJ panel tracks the last touched deck).
type TouchListener = (deck: Deck) => void
const touchListeners = new Set<TouchListener>()
export const onPlatterTouch = (fn: TouchListener) => {
  touchListeners.add(fn)
}

const step = (deck: Deck, now: number, dt: number) => {
  const p = platters[deck]
  const release = p.waveformRelease
  if (release?.sampled) finishWaveformDrag(deck, true)
  if (p.pending && p.samples[0] && performance.now() - p.samples[0].t >= TAP_MAX_MS) grabPlatter(deck)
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
      let dv = diff * (1 - Math.exp(-(p.glide ? PITCH_GLIDE_RATE : (p.transport?.rate ?? RETURN_RATE)) * dt))
      if (p.transport?.decel) {
        const lin = Math.sign(diff) * Math.min(Math.abs(diff), p.transport.decel * dt)
        if (Math.abs(lin) > Math.abs(dv)) dv = lin
      }
      p.velocity += dv
      if (Math.abs(p.velocity - target) < 0.05) {
        p.velocity = target
        p.glide = false
      }
      if (!reducedMotion()) p.angle += p.velocity * dt
      driven = !p.glide && Math.abs(p.velocity - target) > 4
      if (p.worked !== driven) {
        p.worked = driven
        workListeners.forEach((fn) => fn())
      }
      // Reduced motion: the platter still has a speed (it drives the audio)
      // but the disc itself stays still.
      if (!reducedMotion()) apply(deck)
    }
  }
  const prev = p.prevFrameAngle
  if (dt > 0 || !release) p.prevFrameAngle = p.angle
  let omega = 0
  if (dt > 0) {
    if (p.dragging) {
      const delta = p.angle - prev
      if (delta !== 0) {
        omega = delta / dt
        p.waveOmega = omega
        p.waveHeardAt = now
      } else if (p.waveHeardAt && now - p.waveHeardAt < WAVE_STILL_MS) {
        omega = p.waveOmega
      } else {
        p.waveOmega = 0
      }
    } else {
      omega = p.velocity
    }
  }
  if (dt > 0) omegas[deck] = omega
  glintStep(deck, dt > 0 ? (p.angle - prev) / dt : 0, dt)
  if (dt > 0) reflStep(deck, Math.abs(p.angle - prev) / dt, dt)
  if (deck === "a" && dt > 0) smokeStep(p.dragging ? Math.abs(omega) : 0, p.dragging, dt)
  if (spinListener && dt > 0) spinListener({ omega, held: p.dragging, driven, dt, now }, deck)
  if (release && !release.sampled && dt > 0) release.sampled = true
}

const frame = (rafNow: number) => {
  if (!loopOn) return
  // Tests drive the loop with a fake RAF clock. Logo brake swaps in the
  // AudioContext timeline so both decks share that dt.
  const now = audioClock ? platterNow() : rafNow
  const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000))
  lastFrame = now
  spinBatch?.begin()
  for (const d of DECKS) step(d, now, dt)
  spinBatch?.end()
  raf = requestAnimationFrame(frame)
}

const startLoop = () => {
  if (loopOn) return
  loopOn = true
  lastFrame = audioClock ? platterNow() : performance.now()
  raf = requestAnimationFrame(frame)
}

const stopLoop = () => {
  loopOn = false
  if (raf) cancelAnimationFrame(raf)
  raf = 0
}

const syncLoop = () => {
  if (document.hidden) {
    for (const d of DECKS) if (platters[d].waveformRelease) finishWaveformDrag(d, false)
    stopLoop()
  } else {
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

// Treat horizontal waveform movement as a second way to work the same
// platter, not as a separate audio effect. A physical or waveform pointer
// can own a given deck, but not both; the other deck remains independent.
const isWaveformHeld = (deck: Deck) => {
  const p = platters[deck]
  return p.dragging && p.scene === null
}

const hearWaveform = (deck: Deck, omega: number, dt: number, now: number) => {
  const p = platters[deck]
  p.waveOmega = omega
  p.waveHeardAt = now
  omegas[deck] = omega
  spinListener?.({ omega, held: true, driven: true, dt, now }, deck)
}

export const beginWaveformDrag = (deck: Deck) => {
  const p = platters[deck]
  if (p.dragging || p.pending) return false
  p.velocity = 0
  p.prevFrameAngle = p.angle
  p.dragging = true
  p.glide = false
  p.waveAt = performance.now()
  p.waveOmega = 0
  p.waveHeardAt = p.waveAt
  workListeners.forEach((fn) => fn())
  touchListeners.forEach((fn) => fn(deck))
  hearWaveform(deck, 0, WAVE_FRAME_S, p.waveAt)
  return true
}

export const moveWaveformDrag = (deck: Deck, degrees: number, now = performance.now()) => {
  if (!isWaveformHeld(deck)) return
  const p = platters[deck]
  p.angle += degrees
  const elapsed = p.waveAt ? (now - p.waveAt) / 1000 : WAVE_FRAME_S
  const dt = Math.min(WAVE_DT_MAX, Math.max(WAVE_DT_MIN, elapsed || WAVE_FRAME_S))
  p.waveAt = now
  hearWaveform(deck, degrees / dt, dt, now)
  if (!reducedMotion()) apply(deck)
}

const finishWaveformDrag = (deck: Deck, settle: boolean, finish?: WaveformRelease["finish"]) => {
  const p = platters[deck]
  const done = p.waveformRelease?.finish ?? finish
  p.waveformRelease = null
  p.dragging = false
  p.worked = false
  p.waveAt = 0
  p.waveOmega = 0
  p.waveHeardAt = 0
  // No fling: land the audio at transport speed before Slip rejoins.
  snapPlatter(deck, idleVelocity(p))
  done?.(settle)
  workListeners.forEach((fn) => fn())
}

export const endWaveformDrag = (deck: Deck, finish?: WaveformRelease["finish"]) => {
  if (!isWaveformHeld(deck)) return
  const p = platters[deck]
  if (finish && !document.hidden && p.angle !== p.prevFrameAngle) {
    // A move and release can arrive between frames. Leave that final signed
    // motion audible for one audio frame before settling the playhead. In
    // particular, a quick drag of a paused deck must not become a silent seek.
    p.waveformRelease = { finish, sampled: false }
    return
  }
  finishWaveformDrag(deck, !!finish && !document.hidden, finish)
}

export const cancelWaveformRelease = (deck: Deck) => {
  if (platters[deck].waveformRelease) finishWaveformDrag(deck, false)
}

const byPointer = (id: number) =>
  DECKS.map((d) => platters[d]).find((p) => (p.dragging || p.pending) && p.scene !== null && p.pointerId === id)

const grabPlatter = (deck: Deck) => {
  const p = platters[deck]
  if (p.dragging) return
  // Grabbing the disc stops any fling; the idle spin pauses while held and
  // comes back after release. The angle itself is untouched, so no jump.
  p.pending = false
  p.velocity = 0
  p.dragging = true
  p.glide = false
  p.waveAt = performance.now()
  p.waveOmega = 0
  p.waveHeardAt = p.waveAt
  workListeners.forEach((fn) => fn())
  hearWaveform(deck, 0, WAVE_FRAME_S, p.waveAt)
}

const capturePlatter = (p: Platter) => {
  if (!p.scene || p.pointerId === null) return
  p.scene.classList.add("is-spinning")
  try {
    p.scene.setPointerCapture(p.pointerId)
  } catch {}
}

const deferGrab = (deck: Deck, p: Platter) => deck === "a" && Math.abs(p.transport?.velocity ?? 0) > 4

const onDown = (e: PointerEvent) => {
  if (e.pointerType === "mouse" && e.button !== 0) return
  const target = (e.target as Element | null)?.closest?.<HTMLElement>(SCENE_SELECTOR)
  if (!target) return
  const deck = deckOf(target)
  const p = platters[deck]
  if (p.dragging || p.pending) return
  p.scene = target
  p.pointerId = e.pointerId
  p.moved = false
  suppressPointerClick.delete(target)
  p.lastAngle = pointerAngle(e, target)
  p.samples = [{ t: performance.now(), a: 0 }]
  p.startX = e.clientX
  p.startY = e.clientY
  touchListeners.forEach((fn) => fn(deck))
  if (deferGrab(deck, p)) {
    // Keep cruise through a tap-to-flip. Scratch and hold grab later.
    p.pending = true
    return
  }
  grabPlatter(deck)
  capturePlatter(p)
}

const applyPlatterMove = (e: PointerEvent, clientX: number, clientY: number, now: number) => {
  const p = byPointer(e.pointerId)
  if (!p || !p.scene) return
  const deck = deckOf(p.scene)
  if (!p.dragging) {
    if (Math.hypot(clientX - p.startX, clientY - p.startY) < DRAG_THRESHOLD) return
    p.moved = true
    grabPlatter(deck)
    capturePlatter(p)
  } else if (!p.moved && Math.hypot(clientX - p.startX, clientY - p.startY) >= DRAG_THRESHOLD) {
    p.moved = true
    capturePlatter(p)
  }
  if (e.cancelable) e.preventDefault()
  const a = pointerAngleAt(clientX, clientY, p.scene)
  const d = wrap(a - p.lastAngle)
  p.lastAngle = a
  p.angle += d
  const elapsed = p.waveAt ? (now - p.waveAt) / 1000 : WAVE_FRAME_S
  const dt = Math.min(WAVE_DT_MAX, Math.max(WAVE_DT_MIN, elapsed || WAVE_FRAME_S))
  p.waveAt = now
  // Hear the hand before any visual write so a fast reverse is audible on
  // this pointer sample, including coalesced mobile touch moves.
  if (d !== 0) hearWaveform(deck, d / dt, dt, now)
  apply(deck)
  const prev = p.samples[p.samples.length - 1]
  p.samples.push({ t: now, a: prev.a + d })
  while (p.samples.length > 2 && now - p.samples[0].t > SAMPLE_WINDOW) p.samples.shift()
}

const onMove = (e: PointerEvent) => {
  const samples = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : []
  if (samples.length) {
    for (const sample of samples) applyPlatterMove(e, sample.clientX, sample.clientY, eventTime(sample))
  } else {
    applyPlatterMove(e, e.clientX, e.clientY, eventTime(e))
  }
}

const onUp = (e: PointerEvent) => {
  const p = byPointer(e.pointerId)
  if (!p) return
  const scene = p.scene
  const moved = p.moved
  const heldNow = performance.now() - (p.samples[0]?.t ?? performance.now()) >= TAP_MAX_MS
  // A still hold can lift before the next frame grabs. Stop now so the
  // platter does not keep cruising through a deliberate hold.
  if (p.pending && heldNow && scene) grabPlatter(deckOf(scene))
  const pending = p.pending
  p.pending = false
  p.dragging = false
  if (!pending) workListeners.forEach((fn) => fn())
  p.pointerId = null
  scene?.classList.remove("is-spinning")
  if (scene && (moved || heldNow || e.type === "pointercancel")) suppressPointerClick.add(scene)
  if (moved) {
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
  p.waveAt = 0
  p.waveOmega = 0
  p.waveHeardAt = 0
  if (!pending && scene) {
    const deck = deckOf(scene)
    spinListener?.({ omega: p.velocity, held: false, driven: Math.abs(p.velocity) > 4, dt: WAVE_FRAME_S, now: performance.now() }, deck)
  }
}

const onClick = (e: MouseEvent) => {
  if (e.detail === 0) return // keyboard and assistive-technology activation
  const target = (e.target as Element | null)?.closest?.<HTMLElement>(SCENE_SELECTOR)
  if (!target || !suppressPointerClick.delete(target)) return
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
  window.addEventListener("pageshow", onPageShow)
  if (typeof matchMedia === "function") {
    matchMedia("(prefers-reduced-motion: reduce)").addEventListener?.("change", () => {
      if (!reducedMotion()) return
      for (const d of DECKS) if (!platters[d].transport) platters[d].velocity = 0
      resetSmoke()
    })
  }
  for (const d of DECKS) platters[d].velocity = idleVelocity(platters[d])
  watchVisibility()
  watchDom()
  syncLoop()
}
