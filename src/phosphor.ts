// Two Phosphor surfaces. The 35x35 grid beside the BPM readout is an
// A / master / B peak-hold meter. The mixer center holds a dedicated XY
// master-filter pad. A single phase canvas in the BPM strip shows deck lock.
// The loop stops once audio is silent, trails have faded, and the filter
// is bypassed.
import { onPlatterWork } from "./cd-drag.ts"
import {
  currentBpm,
  gridOffset,
  isPlaying,
  onPlayerChange,
  trackReady
} from "./player.ts"
import {
  beatPhase,
  clipHot,
  decay,
  lvlColumn,
  meterLevel,
  N,
  peakAbs,
  PHASE_LOCK,
  phaseDelta,
  rowLit,
  TAU
} from "./phosphor-levels.ts"
import { getEngine, isSoundOn, loadEngine, onSoundChange } from "./sound.ts"

const METER = 35
const IDLE = 0.14
const LIT = 0.92
const SILENT = 0.012
const DECAY_EPS = 0.02
const REDUCED_MS = 480
const DEAD = 0.08
const SPLASH: ReadonlyArray<readonly [number, number, number]> = [
  [0, 0, 1],
  [1, 0, 0.4],
  [-1, 0, 0.4],
  [0, 1, 0.4],
  [0, -1, 0.4]
]

let installed = false
let raf = 0
let timer = 0
let meterOn = false
let padOn = false
let held = false
let last = 0
let latched = false
let dragging = false
let padX = 0
let padY = 0.5
let snapX = 0
let snapY = 0.5
let timeM: Float32Array<ArrayBuffer> | null = null
let timeA: Float32Array<ArrayBuffer> | null = null
let timeB: Float32Array<ArrayBuffer> | null = null
let meterIo: IntersectionObserver | null = null
let padIo: IntersectionObserver | null = null
let meterWatched: Element | null = null
let padWatched: Element | null = null
const meterGlow = new Float32Array(N * N)
const padGlow = new Float32Array(N * N)
const hold = new Float32Array(N)
const peaks = { a: 0, m: 0, b: 0 }
const reduced = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null

const meterOf = () => document.querySelector<HTMLCanvasElement>("canvas.dj-phosphor")
const padOf = () => document.querySelector<HTMLCanvasElement>("canvas.dj-xy-pad")
const phaseOf = () => document.querySelector<HTMLCanvasElement>("canvas.dj-phase")

const fit = (c: HTMLCanvasElement, cssW: number, cssH: number) => {
  const dpr = Math.min(window.devicePixelRatio || 1, 3)
  const w = Math.round(cssW * dpr)
  const h = Math.round(cssH * dpr)
  if (c.width !== w || c.height !== h) {
    c.width = w
    c.height = h
  }
  return dpr
}

const cssBox = (c: HTMLCanvasElement, fallback: number) => {
  const w = c.clientWidth || fallback
  const h = c.clientHeight || fallback
  return { w, h }
}

const drawDots = (
  c: HTMLCanvasElement,
  glow: Float32Array,
  css: number,
  clip: boolean
) => {
  const ctx = c.getContext("2d")
  if (!ctx) return
  const box = cssBox(c, css)
  const dpr = fit(c, box.w, box.h)
  const w = c.width
  const h = c.height
  ctx.clearRect(0, 0, w, h)
  const pitchX = w / N
  const pitchY = h / N
  const r = Math.max(1, Math.min(pitchX, pitchY) * 0.22)
  for (let row = 0; row < N; row++) {
    for (let col = 0; col < N; col++) {
      const v = glow[row * N + col]!
      const a = IDLE + (LIT - IDLE) * (v < 0 ? 0 : v > 1 ? 1 : v)
      if (clip && row === 0 && v > 0.4) ctx.fillStyle = `rgba(232,92,64,${Math.min(1, a + 0.08).toFixed(3)})`
      else ctx.fillStyle = `rgba(237,237,237,${a.toFixed(3)})`
      ctx.beginPath()
      ctx.arc((col + 0.5) * pitchX, (row + 0.5) * pitchY, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  return { ctx, dpr, w, h, pitchX, pitchY }
}

const drawMeter = () => {
  const c = meterOf()
  if (!c) return
  const drawn = drawDots(c, meterGlow, METER, clipHot(peaks.a) || clipHot(peaks.m) || clipHot(peaks.b))
  if (!drawn) return
  drawn.ctx.fillStyle = "rgba(237,237,237,0.88)"
  for (let col = 0; col < N; col++) {
    const v = hold[col]!
    if (v < 0.04) continue
    const row = Math.max(0, Math.min(N - 1, Math.round((1 - v) * (N - 1))))
    drawn.ctx.fillRect((col + 0.18) * drawn.pitchX, (row + 0.42) * drawn.pitchY, drawn.pitchX * 0.64, Math.max(1, drawn.dpr))
  }
}

const drawXy = () => {
  const c = padOf()
  if (!c) return
  const drawn = drawDots(c, padGlow, 120, false)
  if (!drawn) return
  if (dragging || latched || Math.abs(padX) > DEAD) {
    const cx = ((padX + 1) / 2) * drawn.w
    const cy = (1 - padY) * drawn.h
    drawn.ctx.strokeStyle = "rgba(237,237,237,0.55)"
    drawn.ctx.lineWidth = Math.max(1, drawn.dpr * 0.7)
    drawn.ctx.beginPath()
    drawn.ctx.moveTo(cx, 0)
    drawn.ctx.lineTo(cx, drawn.h)
    drawn.ctx.moveTo(0, cy)
    drawn.ctx.lineTo(drawn.w, cy)
    drawn.ctx.stroke()
    drawn.ctx.fillStyle = "rgba(255,255,255,0.95)"
    drawn.ctx.beginPath()
    drawn.ctx.arc(cx, cy, Math.max(1.6, 1.8 * drawn.dpr), 0, Math.PI * 2)
    drawn.ctx.fill()
  }
}

const drawPhase = () => {
  const c = phaseOf()
  if (!c) return
  const ctx = c.getContext("2d")
  if (!ctx) return
  const dpr = fit(c, 32, 10)
  const w = c.width
  const h = c.height
  ctx.clearRect(0, 0, w, h)
  const mid = w / 2
  const both = isPlaying("a") && isPlaying("b") && trackReady("a") && trackReady("b")
  ctx.fillStyle = both ? "rgba(190,190,190,0.45)" : "rgba(120,120,120,0.28)"
  ctx.fillRect(mid - dpr * 0.5, 1, Math.max(1, dpr), h - 2)
  if (!both) return
  const eng = getEngine()
  const bpmA = currentBpm("a")
  const bpmB = currentBpm("b")
  if (!eng || !bpmA || !bpmB) return
  const pa = beatPhase(eng.trackTime("a"), bpmA, gridOffset("a"))
  const pb = beatPhase(eng.trackTime("b"), bpmB, gridOffset("b"))
  const d = phaseDelta(pa, pb)
  const locked = Math.abs(d) <= PHASE_LOCK
  const span = w * 0.4
  ctx.fillStyle = locked ? "rgba(255,255,255,1)" : "rgba(220,220,220,0.8)"
  const tw = Math.max(1, dpr)
  ctx.fillRect(mid + d * span - tw / 2, 0, tw, h)
  ctx.fillRect(mid - d * span - tw / 2, 0, tw, h)
}

const maxGlow = () => {
  let m = 0
  for (let i = 0; i < meterGlow.length; i++) if (meterGlow[i]! > m) m = meterGlow[i]!
  for (let i = 0; i < padGlow.length; i++) if (padGlow[i]! > m) m = padGlow[i]!
  for (let i = 0; i < hold.length; i++) if (hold[i]! > m) m = hold[i]!
  return m
}

const restMeter = () => {
  meterGlow.fill(0)
  hold.fill(0)
  peaks.a = peaks.m = peaks.b = 0
}

const paintIdle = () => {
  restMeter()
  padGlow.fill(0)
  drawMeter()
  drawXy()
  drawPhase()
}

const paintTrail = (x: number, y: number, amt: number) => {
  const col = Math.round(((x + 1) / 2) * (N - 1))
  const row = Math.round((1 - y) * (N - 1))
  for (const [dc, dr, k] of SPLASH) {
    const cc = col + dc
    const rr = row + dr
    if (cc < 0 || cc >= N || rr < 0 || rr >= N) continue
    const i = rr * N + cc
    padGlow[i] = Math.max(padGlow[i]!, amt * k)
  }
}

const applyFilter = (x: number, y: number) => {
  padX = x
  padY = y
  getEngine()?.setMasterFilter(x, y)
}

const readPeak = (an: AnalyserNode | undefined, slot: "a" | "b" | "m") => {
  if (!an) return 0
  let buf = slot === "a" ? timeA : slot === "b" ? timeB : timeM
  if (!buf || buf.length !== an.fftSize) {
    buf = new Float32Array(an.fftSize)
    if (slot === "a") timeA = buf
    else if (slot === "b") timeB = buf
    else timeM = buf
  }
  an.getFloatTimeDomainData(buf)
  return peakAbs(buf)
}

const exciteLvl = (snap: boolean) => {
  const cols = { a: peaks.a, m: peaks.m, b: peaks.b }
  for (let col = 0; col < N; col++) {
    const peak = cols[lvlColumn(col)]
    const level = meterLevel(peak)
    hold[col] = snap ? level : Math.max(level, hold[col]!)
    for (let row = 0; row < N; row++) {
      const i = (N - 1 - row) * N + col
      const on = rowLit(level, row) || (row === N - 1 && clipHot(peak)) ? 1 : 0
      meterGlow[i] = snap ? on : Math.max(on, meterGlow[i]!)
    }
  }
}

const filterBusy = () => dragging || latched || Math.abs(padX) > DEAD || Math.abs(snapX) > 0.001

const tick = (now: number, snap: boolean) => {
  const engine = getEngine()
  const dt = last ? Math.min(0.08, (now - last) / 1000) : 1 / 60
  last = now

  if (!snap) {
    for (let i = 0; i < meterGlow.length; i++) meterGlow[i] = decay(meterGlow[i]!, dt)
    for (let i = 0; i < padGlow.length; i++) padGlow[i] = decay(padGlow[i]!, dt)
    for (let i = 0; i < hold.length; i++) hold[i] = decay(hold[i]!, dt, TAU * 1.35)
  }

  if (!dragging && !latched && (Math.abs(snapX) > 0.001 || Math.abs(snapY - 0.5) > 0.001)) {
    const k = snap ? 1 : 1 - Math.exp(-dt / 0.07)
    snapX += (0 - snapX) * k
    snapY += (0.5 - snapY) * k
    if (Math.abs(snapX) < 0.01) snapX = 0
    if (Math.abs(snapY - 0.5) < 0.01) snapY = 0.5
    applyFilter(snapX, snapY)
  }

  peaks.a = readPeak(engine?.scopeAnalyser("a"), "a")
  peaks.b = readPeak(engine?.scopeAnalyser("b"), "b")
  peaks.m = readPeak(engine?.masterAnalyser(), "m")
  const live = peaks.m > SILENT || peaks.a > SILENT || peaks.b > SILENT
  const both = isPlaying("a") && isPlaying("b")

  if (live) exciteLvl(snap)
  else if (snap) restMeter()

  if (dragging) paintTrail(padX, padY, 1)
  else if (snap && !filterBusy()) padGlow.fill(0)

  drawMeter()
  drawXy()
  drawPhase()
  return live || both || filterBusy() || (!snap && maxGlow() > DECAY_EPS)
}

const stop = () => {
  if (raf) cancelAnimationFrame(raf)
  if (timer) window.clearTimeout(timer)
  raf = 0
  timer = 0
}

const visible = () => (meterOn || padOn || held) && !document.hidden && (!!meterOf() || !!padOf())

const loop = (now: number) => {
  raf = 0
  timer = 0
  watch()
  const still = reduced?.matches ?? false
  if (!visible()) {
    paintIdle()
    return
  }
  const keep = tick(now, still)
  if (!keep) {
    if (still) paintIdle()
    return
  }
  if (still) timer = window.setTimeout(() => loop(performance.now()), REDUCED_MS)
  else raf = requestAnimationFrame(loop)
}

const kick = () => {
  if (!installed || raf || timer) return
  if (!meterOf() && !padOf()) return
  raf = requestAnimationFrame(loop)
}

const observe = (
  target: Element | null,
  watched: Element | null,
  io: IntersectionObserver | null,
  setIo: (next: IntersectionObserver) => void,
  setWatched: (next: Element | null) => void,
  setOn: (on: boolean) => void
) => {
  if (typeof IntersectionObserver !== "function") {
    setOn(true)
    return io
  }
  if (target === watched && (target === null || target.isConnected)) return io
  if (!io) {
    io = new IntersectionObserver((entries) => {
      const e = entries[entries.length - 1]!
      setOn(e.isIntersecting)
      if (e.isIntersecting) kick()
    })
    setIo(io)
  }
  if (watched) io.unobserve(watched)
  setWatched(target)
  setOn(false)
  if (target) io.observe(target)
  return io
}

const watch = () => {
  meterIo = observe(meterOf(), meterWatched, meterIo, (v) => { meterIo = v }, (v) => { meterWatched = v }, (v) => { meterOn = v })
  padIo = observe(padOf(), padWatched, padIo, (v) => { padIo = v }, (v) => { padWatched = v }, (v) => { padOn = v })
}

const syncLatch = () => {
  document.querySelector<HTMLButtonElement>(".dj-xy-latch")?.setAttribute("aria-pressed", latched ? "true" : "false")
}

const resetFilter = () => {
  latched = false
  dragging = false
  snapX = 0
  snapY = 0.5
  applyFilter(0, 0.5)
  syncLatch()
  kick()
}

const pointOf = (c: HTMLCanvasElement, e: PointerEvent) => {
  const r = c.getBoundingClientRect()
  const x = r.width ? ((e.clientX - r.left) / r.width) * 2 - 1 : 0
  const y = r.height ? 1 - (e.clientY - r.top) / r.height : 0.5
  return {
    x: Math.max(-1, Math.min(1, x)),
    y: Math.max(0, Math.min(1, y))
  }
}

const onPadDown = (e: PointerEvent) => {
  const c = padOf()
  if (!c || e.button !== 0) return
  e.preventDefault()
  dragging = true
  try {
    c.setPointerCapture(e.pointerId)
  } catch {}
  if (isSoundOn()) void loadEngine()
  const p = pointOf(c, e)
  if (latched && Math.abs(p.x) < DEAD && Math.abs(p.y - 0.5) < 0.18) {
    resetFilter()
    return
  }
  snapX = p.x
  snapY = p.y
  applyFilter(p.x, p.y)
  paintTrail(p.x, p.y, 1)
  kick()
}

const onPadMove = (e: PointerEvent) => {
  if (!dragging) return
  const c = padOf()
  if (!c) return
  const p = pointOf(c, e)
  snapX = p.x
  snapY = p.y
  applyFilter(p.x, p.y)
  paintTrail(p.x, p.y, 1)
  kick()
}

const onPadUp = (e: PointerEvent) => {
  if (!dragging) return
  const c = padOf()
  if (c?.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId)
  dragging = false
  if (!latched) {
    snapX = padX
    snapY = padY
  }
  kick()
}

/** Tempo readout travels into the mixer sheet: keep drawing even if the
 * page spot is off-screen. */
export const holdPhosphor = (on: boolean) => {
  held = on
  if (on) kick()
}

export const installPhosphor = () => {
  if (installed) return
  installed = true
  watch()
  paintIdle()
  syncLatch()
  const pad = padOf()
  pad?.addEventListener("pointerdown", onPadDown)
  pad?.addEventListener("pointermove", onPadMove)
  pad?.addEventListener("pointerup", onPadUp)
  pad?.addEventListener("pointercancel", onPadUp)
  document.querySelector<HTMLButtonElement>(".dj-xy-latch")?.addEventListener("click", () => {
    latched = !latched
    if (!latched) resetFilter()
    else syncLatch()
    kick()
  })
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stop()
      paintIdle()
    } else kick()
  })
  reduced?.addEventListener?.("change", () => {
    stop()
    last = 0
    kick()
  })
  window.addEventListener("pageshow", () => {
    watch()
    kick()
  })
  onSoundChange(() => kick())
  onPlayerChange(() => kick())
  onPlatterWork(() => kick())
  document.addEventListener("input", (e) => {
    const t = e.target
    if (t instanceof HTMLInputElement && (t.classList.contains("dj-xfade") || t.classList.contains("dj-vol") || t.classList.contains("dj-pitch"))) kick()
  })
  kick()
}
