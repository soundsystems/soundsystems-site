// Master 7x7 phosphor meter in the tempo readout. Taps the engine's
// listen-only master AnalyserNode (post-limiter) and maps seven log-spaced
// bands across the columns, amplitude up the rows. Each cell holds a CRT
// afterglow that decays over ~520 ms. The loop stops once the mix is silent
// and the trails have faded; reduced motion holds a still meter.
import { onPlatterWork } from "./cd-drag.ts"
import { onPlayerChange } from "./player.ts"
import { BANDS, bandLevel, decay, N, rowLit } from "./phosphor-levels.ts"
import { getEngine, onSoundChange } from "./sound.ts"

const CSS = 35
const IDLE = 0.14
const LIT = 0.92
const SILENT = 0.012
const DECAY_EPS = 0.02
const REDUCED_MS = 480

let installed = false
let raf = 0
let timer = 0
let onScreen = false
let held = false
let last = 0
let lastXf = 0.5
let lastPeak = 0
let freq: Uint8Array<ArrayBuffer> | null = null
let io: IntersectionObserver | null = null
let watched: Element | null = null
const glow = new Float32Array(N * N)
const reduced = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null

const canvasOf = () => document.querySelector<HTMLCanvasElement>("canvas.dj-phosphor")

const fit = (c: HTMLCanvasElement) => {
  const dpr = Math.min(window.devicePixelRatio || 1, 3)
  const w = Math.round(CSS * dpr)
  if (c.width !== w || c.height !== w) {
    c.width = w
    c.height = w
  }
  return dpr
}

const draw = (c: HTMLCanvasElement) => {
  const ctx = c.getContext("2d")
  if (!ctx) return
  const dpr = fit(c)
  const w = c.width
  ctx.clearRect(0, 0, w, w)
  const pitch = w / N
  const r = Math.max(1, 1.15 * dpr)
  for (let row = 0; row < N; row++) {
    for (let col = 0; col < N; col++) {
      const v = glow[row * N + col]!
      const a = IDLE + (LIT - IDLE) * (v < 0 ? 0 : v > 1 ? 1 : v)
      ctx.fillStyle = `rgba(237,237,237,${a.toFixed(3)})`
      ctx.beginPath()
      ctx.arc((col + 0.5) * pitch, (row + 0.5) * pitch, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

const maxGlow = () => {
  let m = 0
  for (let i = 0; i < glow.length; i++) if (glow[i]! > m) m = glow[i]!
  return m
}

const rest = () => {
  glow.fill(0)
  lastPeak = 0
}

const paintIdle = () => {
  const c = canvasOf()
  if (!c) return
  rest()
  draw(c)
}

const readBands = (an: AnalyserNode) => {
  if (!freq || freq.length !== an.frequencyBinCount) freq = new Uint8Array(an.frequencyBinCount)
  an.getByteFrequencyData(freq)
  const levels = new Float32Array(N)
  let peak = 0
  for (let c = 0; c < N; c++) {
    const [lo, hi] = BANDS[c]!
    levels[c] = bandLevel(freq, an.context.sampleRate, an.fftSize, lo, hi)
    if (levels[c]! > peak) peak = levels[c]!
  }
  return { levels, peak }
}

const excite = (levels: Float32Array, flash: number, snap: boolean) => {
  for (let col = 0; col < N; col++) {
    const level = Math.min(1, levels[col]! + flash)
    for (let row = 0; row < N; row++) {
      const i = (N - 1 - row) * N + col
      const on = rowLit(level, row) ? 1 : 0
      glow[i] = snap ? on : Math.max(on, glow[i]!)
    }
  }
}

const tick = (now: number, snap: boolean) => {
  const c = canvasOf()
  if (!c) return false
  const engine = getEngine()
  const an = engine?.masterAnalyser()
  const dt = last ? Math.min(0.08, (now - last) / 1000) : 1 / 60
  last = now

  if (!snap) {
    for (let i = 0; i < glow.length; i++) glow[i] = decay(glow[i]!, dt)
  }

  let live = false
  if (an && engine) {
    const { levels, peak } = readBands(an)
    const xf = engine.visualMixer().position
    const chop = Math.abs(xf - lastXf)
    lastXf = xf
    const onset = peak - lastPeak
    lastPeak = peak
    live = peak > SILENT
    if (live || chop > 0.04) {
      const flash = snap ? 0 : Math.min(0.35, Math.max(0, onset) * 1.4 + chop * 1.8)
      excite(levels, flash, snap)
    } else if (snap) {
      rest()
    }
  } else if (snap) {
    rest()
  }

  draw(c)
  return live || (!snap && maxGlow() > DECAY_EPS)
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
