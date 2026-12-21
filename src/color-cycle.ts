import { BASELINE_ROW, buildPalette, buildWord, EM, frameWords, paint, PALETTES, scaleWord, type Offsets, type PaletteName, type RGB } from "./color-cycle-word.ts"
import { isWorked, onPlatterWork, platterOmega } from "./cd-drag.ts"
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
// moves. Once a deck plays (or a platter is scratched), the word follows
// what comes out of the mixer:
// - colors: fade in with how much of each deck is heard (up-fader times
//   crossfader), so pulling both down fades the word back to plain;
// - sweep: one full sweep of the ramp past every point per beat, moved by the
//   platters themselves, so the pitch fader speeds it up, holding a disc
//   freezes it and scratching runs it back and forth;
// - meter: transients (a kick, a snare) light the letters from the baseline up;
// - channel filter: a low-pass darkens the letters from the top down, a
//   high-pass from the bottom up, the way it takes out the highs or the lows;
// - fx: reverb lets the meter glow longer, flanger wobbles the colors, trans
//   gates the word on and off, roll loops the sweep, the filter fx sweeps the
//   darkening up and down, each on the effect's own beat length and as far as
//   its dry/wet is turned up.
// When the music stops, the colors fade back out and the loop stops.
//
// Reduced motion: no sweep, meter or effects. The word still turns colored
// while music plays, as a still frame.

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

const DECKS = ["a", "b"] as const
const STEPS = 48 // the face ramp
const NORMAL = 200 // platter deg/s at normal speed: 33 1/3 rpm
const FRAME_MS = 1000 / 30
const FADE = 1.2 // seconds for the colors to fade in or out
const RELEASE = 0.12 // seconds for the meter to fall back after a hit
const GAIN_DECAY = 3 // seconds for the meter's loudest-recent reference to fall
const AVERAGE = 0.3 // seconds the meter's running average looks back
const SMOOTH = 0.08 // seconds of smoothing on the sweep speed and filter

const reduceMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

// The DJ panel's module loads with the player; the word reads the filter and
// fx state from it once it is there, and does without until then.
let dj: typeof import("./dj.ts") | null = null
let djAsked = false
const askDj = () => {
  if (djAsked) return
  djAsked = true
  import("./dj.ts").then(
    (m) => (dj = m),
    () => (djAsked = false)
  )
}

// Shared across page visits, so coming back to the home page picks up where
// it left off.
const o: Offsets = { sweep: 0 }
let palette = loadPalette()
let base = buildPalette(palette)
const px = buildWord()
const work = new Float32Array(256 * 4)
const words = new Uint32Array(256)
let playing = false
let color = 0 // 0 plain, 1 full color
let level = 0 // meter, 0 to 1
let speed = 0 // sweep, ramp steps a second (negative runs it back)
let filter = 0 // -1 low-pass .. 1 high-pass
let dim = 0 // trans gate, 0 to 1
let rollFrom: number | null = null // sweep where a roll began
let peakRef = 0.05
let avg = 0
let samples: Uint8Array<ArrayBuffer> | null = null
let wake = () => {}

// The loudest moment across both decks' outputs right now, 0 to 1.
const peak = (): number => {
  const engine = getEngine()
  if (!engine) return 0
  let p = 0
  for (const d of DECKS) {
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

// What the decks and the mixer are doing this frame.
const listen = () => {
  const levels = getEngine()?.mixLevels()
  const mix = dj?.mixState()
  let heard = 0
  let rate = 0
  let filt = 0
  let weights = 0
  for (const d of DECKS) {
    if (!isPlaying(d) && !isWorked(d)) continue
    const w = levels ? levels[d] : 1
    heard += w
    // Weight each deck by how much of it is heard, but never by nothing, so
    // a deck faded all the way out still moves the colors it no longer shows.
    const k = Math.max(w, 0.001)
    weights += k
    rate += k * ((STEPS * (currentBpm(d) || 120)) / 60) * (platterOmega(d) / NORMAL)
    filt += k * (mix?.filter[d] ?? 0)
  }
  return {
    active: weights > 0,
    heard: Math.min(1, heard),
    rate: weights ? rate / weights : 0,
    filter: weights ? filt / weights : 0
  }
}

const retarget = () => {
  playing = isPlaying()
  if (playing) askDj()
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
  let baseline = 0 // canvas px: the row the letters stand on
  let shown = o.sweep // the sweep as drawn, after flanger and roll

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
    baseline = (BASELINE_ROW + 1) * cell * k
  }

  // Shade the dots already drawn (source-atop) with a vertical gradient of
  // one color, `from` fully on and `to` fully off.
  const shade = (rgb: string, alpha: number, from: number, to: number) => {
    if (alpha <= 0.01 || from === to) return
    const g = ctx.createLinearGradient(0, from, 0, to)
    g.addColorStop(0, `rgba(${rgb},${alpha})`)
    g.addColorStop(0.8, `rgba(${rgb},${alpha * 0.6})`)
    g.addColorStop(1, `rgba(${rgb},0)`)
    ctx.fillStyle = g
    ctx.fillRect(0, Math.min(from, to), canvas.width, Math.abs(to - from))
  }

  const draw = () => {
    if (!image) return
    frameWords(base, work, words, { sweep: shown }, neutral, color)
    paint(map, words, dst)
    ctx.putImageData(image, 0, 0)
    if (color > 0.01) {
      ctx.save()
      ctx.globalCompositeOperation = "source-atop"
      // Hits light the letters from the baseline up.
      const top = baseline * (1 - level)
      shade("255,255,255", 0.55 * color * Math.min(1, level * 4), baseline, Math.max(0, top - baseline * 0.12))
      // A low-pass darkens from the top, a high-pass from the bottom.
      const reach = Math.abs(filter) * canvas.height * 1.1
      if (filter < 0) shade("0,0,0", 0.9 * color, 0, reach)
      else shade("0,0,0", 0.9 * color, canvas.height, canvas.height - reach)
      // Trans gates the whole word.
      if (dim > 0.01) {
        ctx.fillStyle = `rgba(0,0,0,${0.8 * dim * color})`
        ctx.fillRect(0, 0, canvas.width, canvas.height)
      }
      ctx.restore()
    }
    h1.dataset.ccReady = ""
  }

  let raf = 0
  let last = 0
  let acc = FRAME_MS
  let onScreen = true
  let alive = true
  let active = false

  const settled = () => !active && !playing && color <= 0 && level <= 0

  const tick = (now: number) => {
    raf = requestAnimationFrame(tick)
    const dt = Math.min(0.1, last ? (now - last) / 1000 : 0)
    last = now
    const t = now / 1000
    const live = listen()
    active = live.active
    const fx = dj?.fxState()
    const wet = fx && fx.type !== "off" ? fx.mix : 0
    const beat = Math.max(0.05, fx?.seconds || 0.5)
    const phase = (t / beat) % 1

    // Colors: in with what is heard, out when nothing is.
    const want = live.active ? live.heard : 0
    color += Math.max(-dt / FADE, Math.min(dt / FADE, want - color))
    color = Math.min(1, Math.max(0, color))

    // Sweep: follows the platters, smoothed against jitter from the hand.
    const s = 1 - Math.exp(-dt / SMOOTH)
    speed += ((live.active ? live.rate : 0) - speed) * s
    o.sweep += speed * dt
    let sweep = o.sweep
    if (fx?.type === "flanger") sweep += Math.sin(phase * 2 * Math.PI) * 6 * wet
    if (fx?.type === "roll" && wet > 0 && Math.abs(speed) > 0.01) {
      rollFrom ??= o.sweep
      const loop = speed * beat
      sweep = rollFrom + ((((o.sweep - rollFrom) % loop) + loop) % loop)
    } else rollFrom = null
    shown = sweep

    // Filter: the channel filters, plus the filter fx swinging on its beat.
    let f = live.filter
    if (fx?.type === "filter") f += Math.sin(phase * 2 * Math.PI) * 0.6 * wet
    filter += (Math.max(-1, Math.min(1, f)) - filter) * s

    dim = fx?.type === "trans" && phase >= 0.5 ? wet : 0

    // Meter: transients only, how far this peak jumps above the recent
    // average, against the loudest recent jump. A loud but steady passage
    // stays low; a kick or a snare shoots up. Reverb lengthens the fall.
    const p = live.active ? peak() : 0
    peakRef = Math.max(p, peakRef * Math.exp(-dt / GAIN_DECAY), 0.05)
    avg += (p - avg) * (1 - Math.exp(-dt / AVERAGE))
    const floor = avg * 1.05
    const target = Math.min(1, Math.max(0, (p - floor) / Math.max(0.02, peakRef - floor)))
    const release = RELEASE + (fx?.type === "reverb" ? 0.9 * wet : 0)
    level = target > level ? target : level * Math.exp(-dt / release)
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
      filter = 0
      dim = 0
      draw()
      return
    }
    if (!playing && !DECKS.some(isWorked) && color <= 0) return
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
  // A scratch or a fling on a paused deck wakes the word too.
  onPlatterWork(() => {
    askDj()
    wake()
  })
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
