import { buildPalette, buildWord, EM, frameWords, paint, PALETTES, scaleWord, type Offsets, type PaletteName } from "./color-cycle-word.ts"
import { currentBpm, isPlaying, onPlayerChange } from "./player.ts"

// Drives the color-cycling wordmark on the home page (src/color-cycle-word.ts).
//
// The h1 keeps its text, in the same font, for screen readers, search and
// anyone without JavaScript. Once the first frame is drawn, a canvas laid
// exactly over the letters takes their place (`[data-cc-ready]`, set here and
// not by the view, so a re-render keeps it).
//
// Idle, the colors drift slowly across the word. While a deck plays, they
// follow the track: one full sweep of the ramp, white-hot band included,
// passes every point on the word once per beat. Speeds ease toward their
// targets so starting and stopping the music glides instead of jumping.
// Rates are in palette steps per second.
//
// Reduced motion: one still frame, no loop. The loop also stops while the
// word is off screen or the tab is hidden.

// Visitors can switch palettes with the "colors" button under the wordmark,
// or by tapping the word itself. The choice is kept in localStorage.
const NAMES = Object.keys(PALETTES) as PaletteName[]
const STORE = "sndsys:palette"
const loadPalette = (): PaletteName => {
  try {
    const v = localStorage.getItem(STORE)
    if (v && (NAMES as string[]).includes(v)) return v as PaletteName
  } catch {}
  return "neon"
}
const STEPS = 48 // the face ramp
const IDLE = { sweep: 5, spark: 2.2 }
const FRAME_MS = 1000 / 30

const reduceMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

// Shared across page visits, so coming back to the home page picks up the
// colors where they were.
const o: Offsets = { sweep: 0, spark: 0 }
const rate = { ...IDLE }
const target = { ...IDLE }
const px = buildWord()
let palette = loadPalette()
let base = buildPalette(palette)
let redraw = () => {}

// The button shows the palette's name through `data-name` (set here, not by
// the view, so a re-render keeps it).
const label = () =>
  document.querySelectorAll<HTMLElement>(".cc-palette").forEach((b) => {
    b.dataset.name = palette
    b.setAttribute("aria-label", `Wordmark colors: ${palette}. Tap for the next`)
  })

const nextPalette = () => {
  palette = NAMES[(NAMES.indexOf(palette) + 1) % NAMES.length]!
  base = buildPalette(palette)
  try {
    localStorage.setItem(STORE, palette)
  } catch {}
  label()
  redraw()
}
const work = new Float32Array(256 * 4)
const words = new Uint32Array(256)

const retarget = () => {
  const bpm = isPlaying() ? currentBpm() : null
  if (bpm && bpm > 0) {
    target.sweep = (STEPS * bpm) / 60
    target.spark = IDLE.spark * 2
  } else {
    target.sweep = IDLE.sweep
    target.spark = IDLE.spark
  }
}

// Binds one wordmark. Returns a function that unbinds it.
const bind = (h1: HTMLElement): (() => void) => {
  const text = h1.querySelector<HTMLElement>(".cc-word-text")
  const canvas = h1.querySelector<HTMLCanvasElement>("canvas.cc-word-canvas")
  const ctx = canvas?.getContext("2d")
  if (!text || !canvas || !ctx) return () => {}

  let image: ImageData | null = null
  let dst = new Uint32Array(0)
  let map = new Uint8Array(0)
  let size = ""

  // Size the canvas to the text. On high-density screens that is one canvas
  // pixel per device pixel. Where a dot would be under 5 device pixels (a
  // 1x desktop screen), whole-pixel rounding makes the dots and gaps uneven,
  // so the word is drawn at a multiple of that and scaled down smoothly,
  // the way the browser draws the font itself at that size.
  const layout = () => {
    const font = parseFloat(getComputedStyle(text).fontSize)
    const dpr = window.devicePixelRatio || 1
    const key = `${font}:${dpr}`
    if (!font || key === size) return
    size = key
    const cell = EM.pitch * font * dpr
    const k = cell < 5 ? Math.ceil(5 / cell) : 1
    const scaled = scaleWord(px, cell * k, EM.dot * font * dpr * k)
    canvas.width = scaled.w
    canvas.height = scaled.h
    canvas.style.width = `${scaled.w / dpr / k}px`
    canvas.style.height = `${scaled.h / dpr / k}px`
    map = scaled.map
    image = ctx.createImageData(scaled.w, scaled.h)
    dst = new Uint32Array(image.data.buffer)
  }

  const draw = () => {
    if (!image) return
    frameWords(base, work, words, o)
    paint(map, words, dst)
    ctx.putImageData(image, 0, 0)
    h1.dataset.ccReady = ""
  }

  let raf = 0
  let last = 0
  let acc = FRAME_MS
  let onScreen = true
  let alive = true

  const tick = (now: number) => {
    raf = requestAnimationFrame(tick)
    const dt = Math.min(0.1, last ? (now - last) / 1000 : 0)
    last = now
    // Ease rates toward the target (about a second to settle).
    const k = 1 - Math.exp(-dt * 3)
    rate.sweep += (target.sweep - rate.sweep) * k
    rate.spark += (target.spark - rate.spark) * k
    o.sweep += rate.sweep * dt
    o.spark += rate.spark * dt
    acc += dt * 1000
    if (acc < FRAME_MS) return
    acc = 0
    draw()
  }

  const start = () => {
    if (!alive || raf || !image || reduceMotion() || !onScreen || document.hidden) return
    last = 0
    raf = requestAnimationFrame(tick)
  }
  const stop = () => {
    cancelAnimationFrame(raf)
    raf = 0
  }
  const onVisibility = () => (document.hidden ? stop() : start())
  const motion = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null
  const onMotion = () => {
    if (reduceMotion()) {
      stop()
      draw()
    } else start()
  }

  redraw = draw
  const onWordClick = () => nextPalette()
  h1.addEventListener("click", onWordClick)

  // Draw once the wordmark font has loaded, so the size is final.
  const first = () => {
    if (!alive) return
    layout()
    draw()
    start()
  }
  if (document.fonts) document.fonts.ready.then(first, first)
  else first()

  const ro =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(() => {
          layout()
          draw()
        })
      : null
  ro?.observe(text)
  const io =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver((entries) => {
          onScreen = entries.some((e) => e.isIntersecting)
          onScreen ? start() : stop()
        })
      : null
  io?.observe(h1)
  document.addEventListener("visibilitychange", onVisibility)
  motion?.addEventListener?.("change", onMotion)

  return () => {
    alive = false
    redraw = () => {}
    h1.removeEventListener("click", onWordClick)
    stop()
    ro?.disconnect()
    io?.disconnect()
    document.removeEventListener("visibilitychange", onVisibility)
    motion?.removeEventListener?.("change", onMotion)
  }
}

export const installColorCycle = () => {
  onPlayerChange(retarget)
  retarget()
  document.addEventListener("click", (e) => {
    if ((e.target as Element | null)?.closest?.(".cc-palette")) nextPalette()
  })

  // The wordmark only exists on the home page, and client-side navigation
  // replaces it, so (re)bind whenever a new one appears.
  let current: HTMLElement | null = null
  let unbind = () => {}
  const check = () => {
    label()
    const el = document.querySelector<HTMLElement>("h1.cc-word")
    if (el === current) return
    unbind()
    current = el
    unbind = el ? bind(el) : () => {}
  }
  check()
  const app = document.getElementById("app")
  if (!app) return
  let queued = false
  new MutationObserver(() => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      check()
    })
  }).observe(app, { childList: true, subtree: true })
}
