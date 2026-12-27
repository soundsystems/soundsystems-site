// Channel peak meters sit above each mixer strip. The mixer center holds
// the XY pad for the selected FX. The visible phase canvas shows deck lock:
// phones keep it in the tempo grid, desktop parks it between the stacked
// waveforms. The loop stops once audio is silent, trails have faded, and
// the pad is idle or a latched glow has settled.
import { onPlatterWork } from "./cd-drag.ts"
import {
  currentBpm,
  gridOffset,
  isPlaying,
  onPlayerChange,
  trackReady
} from "./player.ts"
import {
  advancePadGlow,
  beatPhase,
  channelMeterLive,
  clipHot,
  dbLevel,
  lightPadGlow,
  METER_COLS,
  METER_ROWS,
  METER_SETTLE,
  meterDelta,
  meterLedAmount,
  meterLedFillPx,
  meterZone,
  N,
  newChannelMeter,
  padGlowAbove,
  padTrailAbove,
  peakAbs,
  PHASE_LOCK,
  phaseDelta,
  stepChannelMeter,
  type ChannelMeterState
} from "./phosphor-levels.ts"
import { getEngine, isSoundOn, loadEngine, onSoundChange } from "./sound.ts"

const IDLE = 0.16
const LIT = 0.95
const SILENT = 0.008
const DECAY_EPS = 0.02
const REDUCED_MS = 480
const DEAD = 0.08
const CLIP_HOLD = 0.7
const ZONE = {
  g: [62, 196, 92],
  y: [232, 188, 64],
  r: [232, 72, 64]
} as const

type Deck = "a" | "b"

let installed = false
let raf = 0
let timer = 0
let meterOn = false
let padOn = false
let phaseOn = false
let held = false
let last = 0
let latched = false
let dragging = false
let padTouched = false
let padX = 0
let padY = 0.5
let snapX = 0
let snapY = 0.5
let timeA: Float32Array<ArrayBuffer> | null = null
let timeB: Float32Array<ArrayBuffer> | null = null
let meterIo: IntersectionObserver | null = null
let padIo: IntersectionObserver | null = null
let phaseIo: IntersectionObserver | null = null
let meterWatched: Element | null = null
let padWatched: Element | null = null
let phaseWatched: Element | null = null
const padGlow = new Float32Array(N * N)
const channelMeter: Record<Deck, ChannelMeterState> = { a: newChannelMeter(), b: newChannelMeter() }
const clipUntil: Record<Deck, number> = { a: 0, b: 0 }
const meterCtx = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>()
const METER_CSS_W = 15
const METER_CSS_H = 36
const reduced = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null

const meters = () => [...document.querySelectorAll<HTMLCanvasElement>("canvas.dj-ch-meter")]
const padOf = () => document.querySelector<HTMLCanvasElement>("canvas.dj-xy-pad")
const phases = () => [...document.querySelectorAll<HTMLCanvasElement>("canvas.dj-phase")]
const phaseShown = (c: HTMLCanvasElement) => c.clientWidth > 0 && c.clientHeight > 0
const phaseOf = () => phases().find(phaseShown) ?? null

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

const drawXy = () => {
  const c = padOf()
  if (!c) return
  const ctx = c.getContext("2d")
  if (!ctx) return
  const cssW = c.clientWidth || 120
  const cssH = c.clientHeight || 120
  const dpr = fit(c, cssW, cssH)
  const w = c.width
  const h = c.height
  ctx.clearRect(0, 0, w, h)
  const pitchX = w / N
  const pitchY = h / N
  const r = Math.max(1, Math.min(pitchX, pitchY) * 0.22)
  for (let row = 0; row < N; row++) {
    for (let col = 0; col < N; col++) {
      const v = padGlow[row * N + col]!
      const a = 0.14 + 0.78 * (v < 0 ? 0 : v > 1 ? 1 : v)
      ctx.fillStyle = `rgba(237,237,237,${a.toFixed(3)})`
      ctx.beginPath()
      ctx.arc((col + 0.5) * pitchX, (row + 0.5) * pitchY, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  if (dragging || latched || Math.abs(padX) > DEAD) {
    const cx = ((padX + 1) / 2) * w
    const cy = (1 - padY) * h
    ctx.strokeStyle = "rgba(237,237,237,0.55)"
    ctx.lineWidth = Math.max(1, dpr * 0.7)
    ctx.beginPath()
    ctx.moveTo(cx, 0)
    ctx.lineTo(cx, h)
    ctx.moveTo(0, cy)
    ctx.lineTo(w, cy)
    ctx.stroke()
    ctx.fillStyle = "rgba(255,255,255,0.95)"
    ctx.beginPath()
    ctx.arc(cx, cy, Math.max(1.6, 1.8 * dpr), 0, Math.PI * 2)
    ctx.fill()
  }
}

const meterContext = (c: HTMLCanvasElement) => {
  let ctx = meterCtx.get(c)
  if (!ctx) {
    ctx = c.getContext("2d") ?? undefined
    if (ctx) meterCtx.set(c, ctx)
  }
  return ctx ?? null
}

const drawMeter = (c: HTMLCanvasElement, deck: Deck, now: number) => {
  const ctx = meterContext(c)
  if (!ctx) return
  const dpr = fit(c, METER_CSS_W, METER_CSS_H)
  const w = c.width
  const h = c.height
  ctx.clearRect(0, 0, w, h)
  const pitchX = w / METER_COLS
  const pitchY = h / METER_ROWS
  const insetX = Math.max(1, Math.round(dpr * 0.45))
  const insetY = Math.max(1, Math.round(dpr * 0.35))
  const rw = Math.max(1, Math.round(pitchX - insetX * 2))
  const rh = Math.max(1, Math.round(pitchY - insetY * 2))
  const meter = channelMeter[deck]
  const clipped = now < clipUntil[deck]
  const feather = Math.max(1, dpr * 0.7)
  for (let row = 0; row < METER_ROWS; row++) {
    const fromBottom = METER_ROWS - 1 - row
    const amt = clipped && fromBottom === METER_ROWS - 1 ? 1 : meterLedAmount(meter.level, fromBottom)
    const zone = meterZone(fromBottom)
    const rgb = ZONE[clipped && fromBottom === METER_ROWS - 1 ? "r" : zone]
    const y = Math.round(row * pitchY + insetY)
    const fillH = clipped && fromBottom === METER_ROWS - 1 ? rh : meterLedFillPx(meter.level, fromBottom, rh)
    for (let col = 0; col < METER_COLS; col++) {
      const x = Math.round(col * pitchX + insetX)
      ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${IDLE})`
      ctx.fillRect(x, y, rw, rh)
      if (fillH <= 0) continue
      ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${LIT})`
      ctx.fillRect(x, y + rh - fillH, rw, fillH)
      if (amt > 0 && amt < 1) {
        const fade = Math.min(feather, Math.max(0, rh - fillH))
        if (fade > 0) {
          ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(IDLE + (LIT - IDLE) * 0.38).toFixed(3)})`
          ctx.fillRect(x, Math.max(y, y + rh - fillH - fade), rw, fade)
        }
      }
    }
  }
  if (meter.peak > METER_SETTLE) {
    const thick = Math.max(1, Math.round(dpr))
    const y = Math.max(0, Math.min(h - thick, Math.round((1 - meter.peak) * h - thick / 2)))
    ctx.fillStyle = "rgba(255,255,255,0.92)"
    ctx.fillRect(Math.round(pitchX * 0.2), y, Math.max(1, w - Math.round(pitchX * 0.4)), thick)
  }
}

const drawPhase = () => {
  const c = phaseOf()
  if (!c) return
  const ctx = c.getContext("2d")
  if (!ctx) return
  const dpr = fit(c, c.clientWidth || 48, c.clientHeight || 14)
  const w = c.width
  const h = c.height
  ctx.clearRect(0, 0, w, h)
  const mid = w / 2
  const both = isPlaying("a") && isPlaying("b") && trackReady("a") && trackReady("b")
  // A full-width rail plus a bright centre tick so the idle meter still
  // reads on a phone. The old 1 px, 28% hairline vanished beside the scopes.
  const railH = Math.max(1, Math.round(dpr))
  const railY = Math.round((h - railH) / 2)
  ctx.fillStyle = both ? "rgba(170,170,170,0.7)" : "rgba(150,150,150,0.62)"
  ctx.fillRect(0, railY, w, railH)
  const tickW = Math.max(1, Math.round(dpr))
  ctx.fillStyle = both ? "rgba(230,230,230,0.95)" : "rgba(210,210,210,0.88)"
  ctx.fillRect(Math.round(mid - tickW / 2), 0, tickW, h)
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

const restMeters = () => {
  channelMeter.a.level = channelMeter.a.peak = channelMeter.a.peakHoldUntil = 0
  channelMeter.b.level = channelMeter.b.peak = channelMeter.b.peakHoldUntil = 0
  clipUntil.a = clipUntil.b = 0
}

const paintIdle = () => {
  restMeters()
  padGlow.fill(0)
  const now = performance.now() / 1000
  for (const c of meters()) drawMeter(c, c.dataset.deck === "b" ? "b" : "a", now)
  drawXy()
  drawPhase()
}

const paintTrail = (x: number, y: number, amt: number) => {
  lightPadGlow(padGlow, x, y, amt)
}

type PadHandler = (x: number, y: number, active: boolean) => void
let padHandler: PadHandler | null = null
export const setXyPadHandler = (fn: PadHandler) => {
  padHandler = fn
}

const padDriving = () => (dragging || latched) && padTouched

const applyPad = (x: number, y: number) => {
  padX = x
  padY = y
  padHandler?.(x, y, padDriving())
}

const readPeak = (an: AnalyserNode | undefined, slot: Deck) => {
  if (!an) return 0
  let buf = slot === "a" ? timeA : timeB
  if (!buf || buf.length !== an.fftSize) {
    buf = new Float32Array(an.fftSize)
    if (slot === "a") timeA = buf
    else timeB = buf
  }
  an.getFloatTimeDomainData(buf)
  return peakAbs(buf)
}

const padBusy = () => dragging || latched || Math.abs(padX) > DEAD || Math.abs(snapX) > 0.001

const padSnapping = () => !dragging && !latched && (Math.abs(snapX) > 0.001 || Math.abs(snapY - 0.5) > 0.001)

/** Keep frames while the pad is moving, a trail is fading, or unlock is easing home. */
const padNeedsFrames = () => {
  if (dragging || padSnapping()) return true
  if (latched) return padTrailAbove(padGlow, padX, padY, DECAY_EPS)
  return padGlowAbove(padGlow, DECAY_EPS)
}

const tick = (nowMs: number, snap: boolean) => {
  const engine = getEngine()
  const dt = meterDelta(nowMs, last)
  last = nowMs
  const now = nowMs / 1000

  if (padSnapping()) {
    const k = snap ? 1 : 1 - Math.exp(-dt / 0.07)
    snapX += (0 - snapX) * k
    snapY += (0.5 - snapY) * k
    if (Math.abs(snapX) < 0.01) snapX = 0
    if (Math.abs(snapY - 0.5) < 0.01) snapY = 0.5
    padX = snapX
    padY = snapY
  }

  const muted = !isSoundOn()
  let live = false
  for (const d of ["a", "b"] as const) {
    const peak = muted ? 0 : readPeak(engine?.channelAnalyser(d), d)
    const next = dbLevel(peak)
    channelMeter[d] = stepChannelMeter(channelMeter[d], next, dt, now, snap)
    if (clipHot(peak) || peak >= 1) clipUntil[d] = now + CLIP_HOLD
    if (channelMeterLive(channelMeter[d], peak, now, clipUntil[d], SILENT)) live = true
  }

  advancePadGlow(padGlow, dt, {
    snap,
    dragging,
    latched,
    x: padX,
    y: padY,
    clearIdle: !padBusy()
  })

  for (const c of meters()) drawMeter(c, c.dataset.deck === "b" ? "b" : "a", now)
  drawXy()
  drawPhase()
  const both = isPlaying("a") && isPlaying("b")
  return live || both || padNeedsFrames()
}

const stop = () => {
  if (raf) cancelAnimationFrame(raf)
  if (timer) window.clearTimeout(timer)
  raf = 0
  timer = 0
}

const visible = () => (meterOn || padOn || phaseOn || held) && !document.hidden && (!!meters().length || !!padOf() || !!phaseOf())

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
    restMeters()
    const t = now / 1000
    for (const c of meters()) drawMeter(c, c.dataset.deck === "b" ? "b" : "a", t)
    if (still && !latched) paintIdle()
    return
  }
  if (still) timer = window.setTimeout(() => loop(performance.now()), REDUCED_MS)
  else raf = requestAnimationFrame(loop)
}

const kick = () => {
  if (!installed || raf || timer) return
  if (!meters().length && !padOf() && !phaseOf()) return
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
  meterIo = observe(meters()[0] ?? null, meterWatched, meterIo, (v) => { meterIo = v }, (v) => { meterWatched = v }, (v) => { meterOn = v })
  padIo = observe(padOf(), padWatched, padIo, (v) => { padIo = v }, (v) => { padWatched = v }, (v) => { padOn = v })
  phaseIo = observe(phaseOf(), phaseWatched, phaseIo, (v) => { phaseIo = v }, (v) => { phaseWatched = v }, (v) => { phaseOn = v })
}

const syncLatch = () => {
  document.querySelector<HTMLButtonElement>(".dj-xy-latch")?.setAttribute("aria-pressed", latched ? "true" : "false")
}

const resetPad = () => {
  latched = false
  dragging = false
  padTouched = false
  snapX = 0
  snapY = 0.5
  applyPad(0, 0.5)
  syncLatch()
  kick()
}

/** Knob override: unlock, stop driving FX, and ease the point / trail home. */
export const yieldXyPad = () => {
  if (!installed) return
  const active = latched || dragging || padTouched
  latched = false
  dragging = false
  padTouched = false
  syncLatch()
  const still = reduced?.matches ?? false
  if (still) {
    snapX = 0
    snapY = 0.5
    padGlow.fill(0)
    applyPad(0, 0.5)
  } else {
    if (active || Math.abs(padX) > DEAD || Math.abs(padY - 0.5) > 0.01) {
      snapX = padX
      snapY = padY
    }
    applyPad(padX, padY)
  }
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
  padTouched = true
  try {
    c.setPointerCapture(e.pointerId)
  } catch {}
  if (isSoundOn()) void loadEngine()
  const p = pointOf(c, e)
  if (latched && Math.abs(p.x) < DEAD && Math.abs(p.y - 0.5) < 0.18) {
    resetPad()
    return
  }
  snapX = p.x
  snapY = p.y
  applyPad(p.x, p.y)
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
  applyPad(p.x, p.y)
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
    padTouched = false
    applyPad(padX, padY)
  }
  kick()
}

/** Tempo readout travels into the mixer sheet: keep drawing even if the
 * page spot is off-screen. */
export const holdPhosphor = (on: boolean) => {
  held = on
  // Sheet open/close reparents the waveforms and can swap which canvas
  // is laid out. Rewatch so drawing follows the visible meter.
  watch()
  kick()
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
    if (!latched) resetPad()
    else {
      padTouched = true
      snapX = padX
      snapY = padY
      syncLatch()
      applyPad(padX, padY)
    }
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
  // Crossing 64rem swaps which phase canvas is laid out. Rewatch and redraw
  // so the visible meter gets a crisp DPR fit.
  if (typeof matchMedia === "function") {
    matchMedia("(min-width: 64rem)").addEventListener("change", () => {
      watch()
      kick()
    })
  }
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
