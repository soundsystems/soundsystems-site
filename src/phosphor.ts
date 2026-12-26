// Compact Phosphor module in the tempo readout. FLT is an XY master filter
// pad; LVL is an A / master / B peak-hold meter. A central phase canvas in
// the same readout shows whether the two decks are locked. The loop stops
// once audio is silent, trails have faded, and the filter is bypassed.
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

const CSS = 35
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

type Mode = "flt" | "lvl"

let installed = false
let raf = 0
let timer = 0
let onScreen = false
let held = false
let last = 0
let mode: Mode = "flt"
let latched = false
let dragging = false
let padX = 0
let padY = 0.5
let snapX = 0
let snapY = 0.5
let timeM: Float32Array<ArrayBuffer> | null = null
let timeA: Float32Array<ArrayBuffer> | null = null
let timeB: Float32Array<ArrayBuffer> | null = null
let io: IntersectionObserver | null = null
let watched: Element | null = null
const glow = new Float32Array(N * N)
const hold = new Float32Array(N)
const peaks = { a: 0, m: 0, b: 0 }
const reduced = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null

const canvasOf = () => document.querySelector<HTMLCanvasElement>("canvas.dj-phosphor")
const phaseOf = () => document.querySelector<HTMLCanvasElement>("canvas.dj-phase")
const moduleOf = () => document.querySelector<HTMLElement>(".dj-phos")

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

const drawPad = (c: HTMLCanvasElement) => {
  const ctx = c.getContext("2d")
  if (!ctx) return
  const dpr = fit(c, CSS, CSS)
  const w = c.width
  ctx.clearRect(0, 0, w, w)
  const pitch = w / N
  const r = Math.max(1, 1.15 * dpr)
  const clipRow = mode === "lvl" && (clipHot(peaks.a) || clipHot(peaks.m) || clipHot(peaks.b))
  for (let row = 0; row < N; row++) {
    for (let col = 0; col < N; col++) {
      const v = glow[row * N + col]!
      const a = IDLE + (LIT - IDLE) * (v < 0 ? 0 : v > 1 ? 1 : v)
      if (clipRow && row === 0 && v > 0.4) ctx.fillStyle = `rgba(232,92,64,${Math.min(1, a + 0.08).toFixed(3)})`
      else ctx.fillStyle = `rgba(237,237,237,${a.toFixed(3)})`
      ctx.beginPath()
      ctx.arc((col + 0.5) * pitch, (row + 0.5) * pitch, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  if (mode === "lvl") {
    ctx.fillStyle = "rgba(237,237,237,0.88)"
    for (let col = 0; col < N; col++) {
      const h = hold[col]!
      if (h < 0.04) continue
      const row = Math.max(0, Math.min(N - 1, Math.round((1 - h) * (N - 1))))
      ctx.fillRect((col + 0.18) * pitch, (row + 0.42) * pitch, pitch * 0.64, Math.max(1, dpr))
    }
  }
  if (mode === "flt" && (dragging || latched || Math.abs(padX) > DEAD)) {
    const cx = ((padX + 1) / 2) * w
    const cy = (1 - padY) * w
    ctx.strokeStyle = "rgba(237,237,237,0.55)"
    ctx.lineWidth = Math.max(1, dpr * 0.7)
    ctx.beginPath()
    ctx.moveTo(cx, 0)
    ctx.lineTo(cx, w)
    ctx.moveTo(0, cy)
    ctx.lineTo(w, cy)
    ctx.stroke()
    ctx.fillStyle = "rgba(255,255,255,0.95)"
    ctx.beginPath()
    ctx.arc(cx, cy, Math.max(1.4, 1.6 * dpr), 0, Math.PI * 2)
    ctx.fill()
  }
}

const drawPhase = () => {
  const c = phaseOf()
  if (!c) return
  const ctx = c.getContext("2d")
  if (!ctx) return
  const cssW = 32
  const cssH = 10
  const dpr = fit(c, cssW, cssH)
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
  const xA = mid + d * span
  const xB = mid - d * span
  ctx.fillStyle = locked ? "rgba(255,255,255,1)" : "rgba(220,220,220,0.8)"
  const tw = Math.max(1, dpr)
  ctx.fillRect(xA - tw / 2, 0, tw, h)
  ctx.fillRect(xB - tw / 2, 0, tw, h)
}

const maxGlow = () => {
  let m = 0
  for (let i = 0; i < glow.length; i++) if (glow[i]! > m) m = glow[i]!
  for (let i = 0; i < hold.length; i++) if (hold[i]! > m) m = hold[i]!
  return m
}

const restGlow = () => {
  glow.fill(0)
  hold.fill(0)
  peaks.a = peaks.m = peaks.b = 0
}

const paintIdle = () => {
  const c = canvasOf()
  if (c) {
    restGlow()
    drawPad(c)
  }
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
    glow[i] = Math.max(glow[i]!, amt * k)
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
      glow[i] = snap ? on : Math.max(on, glow[i]!)
    }
  }
}

const breathe = (peak: number, snap: boolean) => {
  const level = Math.min(1, peak / 0.7)
  for (let col = 0; col < N; col++) {
    const fall = 1 - Math.abs(col - 3) / 4
    const v = level * fall
    for (let row = 0; row < N; row++) {
      const i = (N - 1 - row) * N + col
      const on = rowLit(v, row) ? 0.55 : 0
      glow[i] = snap ? on : Math.max(on, glow[i]!)
    }
  }
}

const filterBusy = () => dragging || latched || Math.abs(padX) > DEAD || Math.abs(snapX) > 0.001

const tick = (now: number, snap: boolean) => {
  const c = canvasOf()
  if (!c) return false
  const engine = getEngine()
  const dt = last ? Math.min(0.08, (now - last) / 1000) : 1 / 60
  last = now

  if (!snap) {
    for (let i = 0; i < glow.length; i++) glow[i] = decay(glow[i]!, dt)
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

  if (mode === "lvl") {
    if (live) exciteLvl(snap)
    else if (snap) restGlow()
  } else if (dragging) {
    paintTrail(padX, padY, 1)
  } else if (live && !filterBusy()) {
    breathe(peaks.m, snap)
  } else if (snap && !filterBusy()) {
    restGlow()
  }

  drawPad(c)
  drawPhase()
  return live || both || filterBusy() || (!snap && maxGlow() > DECAY_EPS)
}

const stop = () => {
  if (raf) cancelAnimationFrame(raf)
  if (timer) window.clearTimeout(timer)
  raf = 0
  timer = 0
}

const loop = (now: number) => {
  raf = 0
  timer = 0
  watch()
  const still = reduced?.matches ?? false
  const visible = (onScreen || held) && !document.hidden && !!canvasOf()
  if (!visible) {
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
  if (!canvasOf()) return
  raf = requestAnimationFrame(loop)
}

const watch = () => {
  const target = canvasOf()
  if (typeof IntersectionObserver !== "function") {
    onScreen = true
    return
  }
  if (target === watched && (target === null || target.isConnected)) return
  if (!io) {
    io = new IntersectionObserver((entries) => {
      const e = entries[entries.length - 1]!
      if (e.target !== watched) return
      onScreen = e.isIntersecting
      if (onScreen) kick()
      else paintIdle()
    })
  }
  if (watched) io.unobserve(watched)
  watched = target
  onScreen = false
  if (target) io.observe(target)
}

const syncKeys = () => {
  document.querySelectorAll<HTMLButtonElement>(".dj-phos-mode").forEach((b) => {
    const on = b.dataset.mode === mode
    b.setAttribute("aria-pressed", on ? "true" : "false")
  })
  const latch = document.querySelector<HTMLButtonElement>(".dj-phos-latch")
  if (latch) latch.setAttribute("aria-pressed", latched ? "true" : "false")
  moduleOf()?.setAttribute("data-mode", mode)
}

const setMode = (next: Mode) => {
  mode = next
  if (mode === "lvl" && !latched) {
    snapX = 0
    snapY = 0.5
    applyFilter(0, 0.5)
  }
  syncKeys()
  restGlow()
  kick()
}

const resetFilter = () => {
  latched = false
  dragging = false
  snapX = 0
  snapY = 0.5
  applyFilter(0, 0.5)
  syncKeys()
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
  const c = canvasOf()
  if (!c || e.button !== 0) return
  if (mode !== "flt") return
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
  if (!dragging || mode !== "flt") return
  const c = canvasOf()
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
  const c = canvasOf()
  if (c?.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId)
  dragging = false
  if (!latched) {
    snapX = padX
    snapY = padY
  }
  kick()
}

/** Tempo readout travels into the mixer sheet: keep drawing even if the
 * page spot is off-screen (the observer watches the canvas as it moves). */
export const holdPhosphor = (on: boolean) => {
  held = on
  if (on) kick()
}

export const installPhosphor = () => {
  if (installed) return
  installed = true
  watch()
  paintIdle()
  syncKeys()
  const canvas = canvasOf()
  canvas?.addEventListener("pointerdown", onPadDown)
  canvas?.addEventListener("pointermove", onPadMove)
  canvas?.addEventListener("pointerup", onPadUp)
  canvas?.addEventListener("pointercancel", onPadUp)
  document.querySelectorAll<HTMLButtonElement>(".dj-phos-mode").forEach((b) => {
    b.addEventListener("click", () => setMode(b.dataset.mode === "lvl" ? "lvl" : "flt"))
  })
  document.querySelector<HTMLButtonElement>(".dj-phos-latch")?.addEventListener("click", () => {
    latched = !latched
    if (!latched) resetFilter()
    else syncKeys()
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
