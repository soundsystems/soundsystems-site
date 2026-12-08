// Drag-to-spin for the services CD. Plain DOM listeners (delegated from the
// document) so it survives re-renders and route changes. The spin angle is
// kept here and written to the --cd-spin custom property on .cd-spin.
// A press that moves less than DRAG_THRESHOLD px is a tap and falls through
// to the button's click handler, which flips the disc.

const DRAG_THRESHOLD = 8 // px of pointer travel before a press counts as a drag
const FRICTION = 2.2 // 1/s, exponential decay of angular velocity
const MAX_VELOCITY = 1440 // deg/s
const STOP_VELOCITY = 4 // deg/s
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

const stopMomentum = () => {
  if (raf) cancelAnimationFrame(raf)
  raf = 0
}

const startMomentum = (velocity: number) => {
  stopMomentum()
  let v = Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, velocity))
  let last = performance.now()
  const step = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    angle += v * dt
    v *= Math.exp(-FRICTION * dt)
    apply()
    if (Math.abs(v) > STOP_VELOCITY) raf = requestAnimationFrame(step)
    else raf = 0
  }
  raf = requestAnimationFrame(step)
}

const onDown = (e: PointerEvent) => {
  if (e.pointerType === "mouse" && e.button !== 0) return
  const target = (e.target as Element | null)?.closest?.<HTMLElement>(".cd-scene")
  if (!target) return
  stopMomentum()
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
      if (dt > 0.01 && idle < 80) startMomentum((last.a - first.a) / dt)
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
}
