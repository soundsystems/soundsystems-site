import { BASELINE_ROW, buildPalette, buildWord, EM, frameWords, paint, PALETTES, scaleWord, type Offsets, type PaletteName, type RGB } from "./color-cycle-word.ts"
import { currentBpm, isPlaying, onPlayerChange } from "./player.ts"
import { getEngine } from "./sound.ts"

// Drives the color-cycling wordmark on the home page (src/color-cycle-word.ts).
//
// The h1 keeps its text, in the same font, for screen readers, search and
// anyone without JavaScript. Once the first frame is drawn, a canvas laid
// exactly over the letters takes their place (`[data-cc-ready]`, set here and
// not by the view, so a re-render keeps it).
//
// With no music playing, the word is the plain wordmark color and nothing
// moves. While a deck plays, the colors fade in and sweep across the word,
// one full sweep of the ramp past every point per beat, and transients in
// the audio (a kick, a snare) light the letters from the baseline up, like a
// level meter that only answers to hits. When the
// music stops, the colors fade back out and the loop stops.
//
// Reduced motion: no sweep and no meter. The word still turns colored while
// music plays, as a still frame.

// Visitors can switch palettes with the "colors" button beside the tagline,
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
const FRAME_MS = 1000 / 30
const FADE = 1.2 // seconds for the colors to fade in or out
const RELEASE = 0.12 // seconds for the meter to fall back after a peak
const GAIN_DECAY = 3 // seconds for the meter's loudest-recent reference to fall
const AVERAGE = 0.3 // seconds the meter's running average looks back

const reduceMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

// Shared across page visits, so coming back to the home page picks up where
// it left off.
const o: Offsets = { sweep: 0 }
let palette = loadPalette()
let base = buildPalette(palette)
const px = buildWord()
const work = new Float32Array(256 * 4)
const words = new Uint32Array(256)
let playing = false
let bpm = 120
let color = 0 // 0 plain, 1 full color
let level = 0 // meter, 0 to 1
let peakRef = 0.05
let avg = 0
let samples: Uint8Array<ArrayBuffer> | null = null
let wake = () => {}

// The loudest moment across both decks' outputs right now, 0 to 1.
const peak = (): number => {
  const engine = getEngine()
  if (!engine) return 0
  let p = 0
  for (const d of ["a", "b"] as const) {
    const an = engine.scopeAnalyser(d)
    if (!samples || samples.length !== an.fftSize) samples = new Uint8Array(an.fftSize)
    an.getByteTimeDomainData(samples)
    for (let i = 0; i < samples.length; i++) {
      const v = Math.abs(samples[i]! - 128)
      if (v > p) p = v
    }
  }
  return p / 128
}

const retarget = () => {
  playing = isPlaying()
  bpm = (playing && currentBpm()) || 120
  wake()
}

// The button shows the palette's name through `data-name` (set here, not by
// the view, so a re-render keeps it).
const label = () =>
  document.querySelectorAll<HTMLElement>(".cc-palette").forEach((b) => {
    b.dataset.name = palette
    b.setAttribute("aria-label", `Wordmark colors: ${palette}. Tap for the next`)
  })

let redraw = () => {}
const nextPalette = () => {
  palette = NAMES[(NAMES.indexOf(palette) + 1) % NAMES.length]!
  base = buildPalette(palette)
  try {
    localStorage.setItem(STORE, palette)
  } catch {}
  label()
  redraw()
}

const parseColor = (css: string): RGB => {
  const m = css.match(/[\d.]+/g)
  return m && m.length >= 3 ? [+m[0]!, +m[1]!, +m[2]!] : [237, 237, 237]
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
  // The plain color comes from the h1: the text inside it turns transparent
  // once the canvas shows.
  let neutral: RGB = parseColor(getComputedStyle(h1).color)
  let meterBottom = 0 // canvas px: the baseline
  let meterSpan = 0 // canvas px: baseline to the top of the tallest letters

  // Size the canvas to the text. On high-density screens that is one canvas
  // pixel per device pixel. Where a dot would be under 5 device pixels (a
  // 1x desktop screen), whole-pixel rounding makes the dots and gaps uneven,
  // so the word is drawn at a multiple of that and scaled down smoothly,
  // the way the browser draws the font itself at that size.
  const layout = () => {
    neutral = parseColor(getComputedStyle(h1).color)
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
    meterBottom = (BASELINE_ROW + 1) * cell * k
    meterSpan = meterBottom
  }

  const draw = () => {
    if (!image) return
    frameWords(base, work, words, o, neutral, color)
    paint(map, words, dst)
    ctx.putImageData(image, 0, 0)
    // The meter: light the dots from the baseline up to the current level,
    // with a soft top edge. source-atop only touches dots already drawn.
    if (level > 0.01 && color > 0.01) {
      const top = meterBottom - meterSpan * level
      const g = ctx.createLinearGradient(0, meterBottom, 0, Math.max(0, top - meterSpan * 0.12))
      const a = 0.55 * color
      g.addColorStop(0, `rgba(255,255,255,${a})`)
      g.addColorStop(0.85, `rgba(255,255,255,${a * 0.6})`)
      g.addColorStop(1, "rgba(255,255,255,0)")
      ctx.save()
      ctx.globalCompositeOperation = "source-atop"
      ctx.fillStyle = g
      ctx.fillRect(0, Math.max(0, top - meterSpan * 0.12), canvas.width, meterBottom - top + meterSpan * 0.12)
      ctx.restore()
    }
    h1.dataset.ccReady = ""
  }

  let raf = 0
  let last = 0
  let acc = FRAME_MS
  let onScreen = true
  let alive = true

  const settled = () => !playing && color <= 0 && level <= 0

  const tick = (now: number) => {
    raf = requestAnimationFrame(tick)
    const dt = Math.min(0.1, last ? (now - last) / 1000 : 0)
    last = now
    color = Math.min(1, Math.max(0, color + (playing ? dt : -dt) / FADE))
    o.sweep += ((STEPS * bpm) / 60) * dt * color
    const p = playing ? peak() : 0
    peakRef = Math.max(p, peakRef * Math.exp(-dt / GAIN_DECAY), 0.05)
    // Transients only: how far this peak jumps above the recent average
    // (about a third of a second), against the loudest recent jump. A loud
    // but steady passage stays low; a kick or a snare shoots up.
    avg += (p - avg) * (1 - Math.exp(-dt / AVERAGE))
    const floor = avg * 1.05
    const target = Math.min(1, Math.max(0, (p - floor) / Math.max(0.02, peakRef - floor)))
    level = target > level ? target : level * Math.exp(-dt / RELEASE)
    if (level < 0.005) level = 0
    acc += dt * 1000
    if (acc < FRAME_MS) return
    acc = 0
    draw()
    if (settled()) stop()
  }

  const start = () => {
    if (!alive || raf || !image || !onScreen || document.hidden) return
    if (reduceMotion()) {
      color = playing ? 1 : 0
      level = 0
      draw()
      return
    }
    if (settled()) return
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
    stop()
    start()
  }

  redraw = draw
  wake = start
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
    wake = () => {}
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
