// Drag-to-spin for the services CD. Plain DOM listeners (delegated from the
// document) so it survives re-renders and route changes. The spin angle is
// kept here and written to the --cd-spin custom property on .cd-spin.
// A press that moves less than DRAG_THRESHOLD px is a tap and falls through
// to the button's click handler, which flips the disc.

const DRAG_THRESHOLD = 8 // px of pointer travel before a press counts as a drag
const MAX_VELOCITY = 1440 // deg/s
const SAMPLE_WINDOW = 100 // ms of recent movement used for release velocity

type Sample = { t: number; a: number }

let angle = 0 // degrees, unbounded
let dragging = false
let moved = false
let pointerId: number | null = null
let scene: HTMLElement | null = null
let lastAngle = 0
let samples: Sample[] = []
let suppressClick = false
let raf = 0

const reducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

const apply = () => {
  const spin = document.querySelector<HTMLElement>(".cd-spin")
  if (spin) spin.style.setProperty("--cd-spin", `${angle.toFixed(2)}deg`)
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

// Slow idle rotation: one turn per 50s, always clockwise, linear.
const IDLE_VELOCITY = 360 / 50 // deg/s
// How fast the velocity eases back to the idle speed after a fling.
const RETURN_RATE = 1.1 // 1/s

// Angular velocity of the disc in deg/s. Starts at the idle speed unless
// reduced motion is on.
let velocity = 0
let loopOn = false
let lastFrame = 0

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
let prevFrameAngle = 0
let skipIndex = 0
let skipNextAt = 0

// The 404 disc marks itself with data-cd-skip; the home services disc does not.
const skipMode = () =>
  document.querySelector(".cd-scene[data-cd-skip]") !== null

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
  angle += jump
  skipNextAt = now + pause
  apply()
}

// Optional transport override (the player): the speed the platter eases
// toward when nobody is touching it, and how quickly it gets there (1/s).
// null means the normal idle spin.
// decel (deg/s^2) adds a linear brake so a stop finishes instead of trailing off.
type Transport = { velocity: number; rate: number; decel?: number }
let transport: Transport | null = null
export const setTransport = (t: Transport | null) => {
  transport = t
}

const idleVelocity = () => {
  if (document.hidden) return 0
  if (transport) return transport.velocity
  return reducedMotion() ? 0 : IDLE_VELOCITY
}

// Optional per-frame observer of the platter (used by the sound engine).
// omega is the signed speed in deg/s (the hand's speed while held, else the
// platter's own). held: a pointer is down on the disc. driven: the user is
// moving it or it is coasting from a fling, i.e. more than idle motion.
export type SpinFrame = { omega: number; held: boolean; driven: boolean; dt: number; now: number }
type SpinListener = (f: SpinFrame) => void
let spinListener: SpinListener | null = null
export const setSpinListener = (fn: SpinListener | null) => {
  spinListener = fn
}

const frame = (now: number) => {
  if (!loopOn) return
  const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000))
  lastFrame = now
  let driven = dragging
  if (!dragging) {
    // Ease toward the idle speed (0 when paused), so momentum blends into
    // the idle spin with no jump in angle or speed.
    if (skipMode()) {
      // Scratched-CD stutter: discrete jumps, no smooth motion in between.
      velocity = 0
      skipStep(now)
    } else {
      const target = idleVelocity()
      const diff = target - velocity
      let dv = diff * (1 - Math.exp(-(transport?.rate ?? RETURN_RATE) * dt))
      if (transport?.decel) {
        const lin = Math.sign(diff) * Math.min(Math.abs(diff), transport.decel * dt)
        if (Math.abs(lin) > Math.abs(dv)) dv = lin
      }
      velocity += dv
      if (Math.abs(velocity - target) < 0.05) velocity = target
      if (!reducedMotion()) angle += velocity * dt
      driven = Math.abs(velocity - target) > 4
      // Reduced motion: the platter still has a speed (it drives the audio)
      // but the disc itself stays still.
      if (!reducedMotion()) apply()
    }
  }
  const prevFrameAngle0 = prevFrameAngle
  prevFrameAngle = angle
  if (spinListener && dt > 0) {
    const omega = dragging ? (angle - prevFrameAngle0) / dt : velocity
    spinListener({ omega, held: dragging, driven, dt, now })
  }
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
  else startLoop()
}

const onDown = (e: PointerEvent) => {
  if (e.pointerType === "mouse" && e.button !== 0) return
  const target = (e.target as Element | null)?.closest?.<HTMLElement>(".cd-scene")
  if (!target) return
  // Grabbing the disc stops any fling; the idle spin pauses while held and
  // comes back after release. The angle itself is untouched, so no jump.
  velocity = 0
  scene = target
  pointerId = e.pointerId
  dragging = true
  moved = false
  suppressClick = false
  lastAngle = pointerAngle(e, target)
  samples = [{ t: performance.now(), a: 0 }]
  startX = e.clientX
  startY = e.clientY
}

let startX = 0
let startY = 0

const onMove = (e: PointerEvent) => {
  if (!dragging || e.pointerId !== pointerId || !scene) return
  if (!moved) {
    if (Math.hypot(e.clientX - startX, e.clientY - startY) < DRAG_THRESHOLD) return
    moved = true
    scene.classList.add("is-spinning")
    try { scene.setPointerCapture(e.pointerId) } catch {}
  }
  if (e.cancelable) e.preventDefault()
  const a = pointerAngle(e, scene)
  const d = wrap(a - lastAngle)
  lastAngle = a
  angle += d
  apply()
  const now = performance.now()
  const prev = samples[samples.length - 1]
  samples.push({ t: now, a: prev.a + d })
  while (samples.length > 2 && now - samples[0].t > SAMPLE_WINDOW) samples.shift()
}

const onUp = (e: PointerEvent) => {
  if (!dragging || e.pointerId !== pointerId) return
  dragging = false
  pointerId = null
  scene?.classList.remove("is-spinning")
  if (moved) {
    suppressClick = true
    if (e.type !== "pointercancel" && !reducedMotion()) {
      const first = samples[0]
      const last = samples[samples.length - 1]
      const dt = (last.t - first.t) / 1000
      // Ignore stale movement: if the pointer paused before release, no fling.
      const idle = performance.now() - last.t
      if (dt > 0.01 && idle < 80) {
        velocity = Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, (last.a - first.a) / dt))
      }
    }
  }
  scene = null
}

const onClick = (e: MouseEvent) => {
  if (!suppressClick) return
  const target = (e.target as Element | null)?.closest?.(".cd-scene")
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
      if (reducedMotion() && !transport) velocity = 0
    })
  }
  velocity = idleVelocity()
  syncLoop()
}
