// Tiny per-deck oscilloscopes beside the two tempo lines (see DiscControls in
// App.ts). Each deck has one AnalyserNode in the engine, tapped after its
// channel filter, up-fader and crossfader gain and before the shared master
// FX, so the trace shows that deck's own output but not the shared FX.
// One requestAnimationFrame loop draws both canvases, reuses one buffer, and
// stops while the readouts are off-screen, the tab is hidden, or the user asks
// for reduced motion (then a flat line). A silent deck draws a flat line.
import { getEngine } from "./sound.ts"

type Deck = "a" | "b"
const CSS_W = 56
const CSS_H = 14
const SILENT = 3 // byte deviation from 128 that still counts as silence

let installed = false
let raf = 0
let onScreen = false
let held = false // the readout is in the open mixer sheet, which is on screen
let buf: Uint8Array<ArrayBuffer> | null = null
let io: IntersectionObserver | null = null
const reduced = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null

const canvases = (): HTMLCanvasElement[] => [...document.querySelectorAll<HTMLCanvasElement>("canvas.dj-scope")]

// Laid-out size and colour per canvas, kept current by a ResizeObserver:
// reading clientWidth or computed style in the drawing frame would force a
// layout every frame (costly on phones while a fader moves).
type Box = { w: number; h: number; color: string }
const boxes = new WeakMap<HTMLCanvasElement, Box>()
let ro: ResizeObserver | null = null
const boxOf = (c: HTMLCanvasElement): Box => {
  let b = boxes.get(c)
  if (!b || !ro) {
    b = { w: c.clientWidth, h: c.clientHeight, color: b?.color || getComputedStyle(c).color || "#8a8a8a" }
    boxes.set(c, b)
    if (typeof ResizeObserver === "function") {
      ro ||= new ResizeObserver((entries) => {
        for (const e of entries) {
          const box = boxes.get(e.target as HTMLCanvasElement)
          const s = e.contentBoxSize?.[0]
          if (!box) continue
          box.w = s ? s.inlineSize : e.contentRect.width
          box.h = s ? s.blockSize : e.contentRect.height
        }
      })
      ro.observe(c)
    }
  }
  return b
}

const fit = (c: HTMLCanvasElement) => {
  const dpr = Math.min(window.devicePixelRatio || 1, 3)
  // The scopes are bigger while the readout is docked in the mixer sheet, so
  // follow the canvas's laid-out size (the default size before layout).
  const b = boxOf(c)
  const w = Math.round((b.w || CSS_W) * dpr)
  const h = Math.round((b.h || CSS_H) * dpr)
  if (c.width !== w || c.height !== h) {
    c.width = w
    c.height = h
  }
  return dpr
}

const drawLine = (c: HTMLCanvasElement, data: Uint8Array | null) => {
  const ctx = c.getContext("2d")
  if (!ctx) return
  const dpr = fit(c)
  const w = c.width
  const h = c.height
  ctx.clearRect(0, 0, w, h)
  ctx.lineWidth = Math.max(1, dpr)
  ctx.strokeStyle = boxOf(c).color
  ctx.lineJoin = "round"
  ctx.beginPath()
  const mid = h / 2
  if (!data) {
    ctx.moveTo(0, mid)
    ctx.lineTo(w, mid)
  } else {
    // Trigger: start at a rising zero crossing so the trace stands still.
    const n = data.length
    const span = n >> 1
    let start = 0
    for (let i = 1; i < span; i++) {
      if (data[i - 1]! < 128 && data[i]! >= 128) {
        start = i
        break
      }
    }
    const amp = mid - ctx.lineWidth
    for (let x = 0; x < span; x++) {
      // Music peaks well below full scale, so lift the trace (x2.5) and
      // soft-clip it so loud parts stay inside the canvas.
      const v = Math.tanh(((data[start + x]! - 128) / 128) * 2.5)
      const y = mid - v * amp
      const px = (x / (span - 1)) * w
      if (x === 0) ctx.moveTo(px, y)
      else ctx.lineTo(px, y)
    }
  }
  ctx.stroke()
}

const isSilent = (data: Uint8Array) => {
  for (let i = 0; i < data.length; i++) if (Math.abs(data[i]! - 128) > SILENT) return false
  return true
}

const frame = () => {
  raf = 0
  watch()
  const engine = getEngine()
  const still = reduced?.matches ?? false
  for (const c of canvases()) {
    const d: Deck = c.dataset.deck === "b" ? "b" : "a"
    const an = engine?.scopeAnalyser(d)
    if (!an || still) {
      drawLine(c, null)
      continue
    }
    if (!buf || buf.length !== an.fftSize) buf = new Uint8Array(an.fftSize)
    an.getByteTimeDomainData(buf)
    drawLine(c, isSilent(buf) ? null : buf)
  }
  if (!still && (onScreen || held) && !document.hidden) raf = requestAnimationFrame(frame)
}

const kick = () => {
  if (raf || !installed) return
  if (canvases().length === 0) return
  raf = requestAnimationFrame(frame)
}

// One IntersectionObserver, pointed at the readouts. Home remounts on
// navigation, so it is re-pointed when the element changes (no extra
// MutationObserver: the check rides on the drawing frames and on pageshow /
// visibility events).
let watched: Element | null = null
const watch = () => {
  const target = document.querySelector(".cd-readouts")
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
    })
  }
  if (watched) io.unobserve(watched)
  watched = target
  onScreen = false
  if (target) io.observe(target)
  else onScreen = false
}

/** The readout travels into the mixer sheet: keep drawing even though its
 * spot on the page may be off-screen (the observer watches the page spot). */
export const holdScope = (on: boolean) => {
  held = on
  if (on) kick()
}

export const refreshScope = () => {
  if (!installed) return
  watch()
  kick()
}

export const installScope = () => {
  if (installed) return
  installed = true
  watch()
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) kick()
  })
  reduced?.addEventListener?.("change", () => kick())
  window.addEventListener("pageshow", () => {
    watch()
    kick()
  })
  kick()
}
