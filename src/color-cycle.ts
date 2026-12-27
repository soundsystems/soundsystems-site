import { artRamp } from "./color-cycle-art.ts"
import { cyclePaletteNames, dblcupUnlocks, persistDblcupUnlock, readDblcupUnlock, DBLCUP_PALETTE } from "./color-cycle-dblcup.ts"
import { STACK_SPLIT_COL, BASELINE_ROW, buildPalette, COLS, buildWord, EM, frameWord, paint, ROWS, scaleWord, STEPS, type PaletteName, type RGB } from "./color-cycle-word.ts"
import { clampPlayScale, crossfadeWordmark, deckMotion, maxPlayScaleForLayout, playScaleClearancePads, playScaleShiftX, playScaleWordmark, scalePlayBox, stretchWordmark, unionPlayScaleBox, WORDMARK_DESKTOP_STRETCH, WORDMARK_MOBILE_STRETCH, WORDMARK_PLAY_CLEARANCE, WORDMARK_PLAY_SCALE_PAD, type PlayScaleBox } from "./color-cycle-motion.ts"
import { dimWordRows, newAudibleHold, newVolumeMeter, rmsLevel, stepAudibleHold, stepVolumeMeter, titleLightColor } from "./color-cycle-volume.ts"
import { isWorked, onPlatterWork, platterOmega } from "./cd-drag.ts"
import { onDeckMove, type DeckMove } from "./deck-moves.ts"
import { currentBpm, currentTrack, getMode300, getPitch, isPlaying, onMixChange, onPlayerChange, trackReady } from "./player.ts"
import { getEngine } from "./sound.ts"

// Drives the color-cycling wordmark on the home page (src/color-cycle-word.ts).
//
// The h1 keeps its text, in the same font, for screen readers, search and
// anyone without JavaScript. Once the first frame is drawn, a canvas laid
// exactly over the letters takes their place (`[data-cc-ready]`, set here and
// not by the view, so a re-render keeps it).
//
// Each deck gets a full-wordmark layer; the raw crossfader position blends
// the two layers. With no music playing, both are plain and nothing moves.
// Once a deck plays (or its platter is scratched), its layer follows it:
// - colors: channel gain, platter speed and the deck's real audible level
//   drive the layer's color before the crossfade, so a muted or stopped deck
//   contributes plain text, and a playing flag cannot light the word before
//   the brake has wound the music back up or a new track is actually heard;
// - sweep: one full sweep of the ramp past every point per beat, moved by the
//   platters themselves, so the pitch fader speeds it up, holding a disc
//   freezes it and scratching runs it back and forth;
// - volume: the master bus fills the letters from the bottom up, so a quiet
//   intro lights only the lower rows and a typical peak reaches the top;
// - hits, heard in three bands: kicks light the letters from the baseline
//   up, snares light a band through their middle, hi-hats spark single dots
//   along their tops;
// - channel filter: a low-pass darkens the letters from the top down, a
//   high-pass from the bottom up, the way it takes out the highs or the lows;
// - fx: reverb lets the meter glow longer, flanger wobbles the colors, trans
//   gates the word on and off, roll loops the sweep, the filter fx sweeps the
//   darkening up and down, each on the effect's own beat length and as far as
//   its dry/wet is turned up.
// - deck moves: a cue flashes the word and snaps its colors back to rest, a
//   beat jump whirls them by as many sweeps, a loop or roll pad repeats the
//   same stretch with a flash each time round, and an instant double copies
//   one layer's colors onto the other.
// When the music stops, the colors fade back out and the loop stops.
//
// Reduced motion: no sweep, hits, effects, flashes, stretch or play zoom. The
// word still turns colored with the same motor and audible envelope, as a
// still frame that follows brake wind-up and wind-down.

// Visitors can switch palettes with the "colors" button beside the tagline,
// or by tapping the word itself. The choice is kept in localStorage. "track"
// (the default) takes each layer's colors from the cover art of its deck's
// track (src/color-cycle-art.ts), and uses neon where there is no art to read.
type Choice = "track" | PaletteName
const STORE = "sndsys:palette"
const FALLBACK: PaletteName = "neon"
let dblcupUnlocked = readDblcupUnlock()
const paletteNames = (): Choice[] => ["track", ...cyclePaletteNames(dblcupUnlocked)]
const loadPalette = (): Choice => {
  try {
    const v = localStorage.getItem(STORE)
    if (v && (paletteNames() as string[]).includes(v)) return v as Choice
  } catch {}
  return "track"
}

const DECKS = ["a", "b"] as const
const FRAME_MS = 1000 / 30
const GAIN_DECAY = 3 // seconds for the meter's loudest-recent reference to fall
const AVERAGE = 0.3 // seconds the meter's running average looks back
const SMOOTH = 0.08 // seconds of smoothing on the filter
const BLEND = 0.5 // seconds for a layer to change ramps when a new track loads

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

// Hits, heard per deck in three bands of its spectrum: a kick down low, a
// snare's crack in the upper mids, hi-hats and cymbals up top. Each band
// lights its own part of the letters.
const BANDS = { kick: [40, 140], snare: [1500, 5000], hat: [7000, 16000] } as const
type Band = keyof typeof BANDS
const BAND_NAMES = Object.keys(BANDS) as Band[]
const RELEASES: Record<Band, number> = { kick: 0.14, snare: 0.12, hat: 0.08 }
// A band's hit tracker: how far it jumps above its recent average, against
// its loudest recent jump. A loud but steady sound stays low; a hit shoots up.
type Onset = { level: number; ref: number; avg: number }
const onsetNew = (): Onset => ({ level: 0, ref: 1e-4, avg: 0 })
type Spark = { x: number; y: number; age: number }
const SPARK_LIFE = 0.18 // seconds
const FLASH = 0.18 // seconds for a deck move's flash to fade
const HOP = 0.06 // seconds to whirl through a beat jump

// One deck's full-word layer. Shared across page visits, so coming back to the home
// page picks up where it left off.
type Word = {
  sweep: number // how far the ramp has turned
  shown: number // the sweep as drawn, after flanger and roll
  ramp: Float32Array // as drawn, blending toward `target`
  target: Float32Array
  art: string | null // the cover the target came from
  color: number // 0 plain, 1 full color
  hits: Record<Band, Onset> // kicks, snares and hi-hats, 0 to 1 each
  sparks: Spark[] // hi-hat sparkles along the tops of the letters
  speed: number // ramp steps a second (negative runs it back)
  filter: number // -1 low-pass .. 1 high-pass
  rollFrom: number | null // sweep where a roll began
  cueFlash: number // explicit cue feedback can outlast the stopped platter
  flash: number // a deck move's white flash, 0 to 1
  hop: number // sweep still to whirl through after a beat jump
  loop: { from: number; len: number; n: number } | null // a roll pad held
  barRepeats: number | null // counted repeats reported by the audio clock
}
let palette = loadPalette()
export const currentPaletteChoice = () => palette
const fixedRamp = () => buildPalette(palette === "track" ? FALLBACK : palette)
const newWord = (): Word => {
  const r = fixedRamp()
  return { sweep: 0, shown: 0, ramp: r.slice(), target: r, art: null, color: 0, hits: { kick: onsetNew(), snare: onsetNew(), hat: onsetNew() }, sparks: [], speed: 0, filter: 0, rollFrom: null, flash: 0, cueFlash: 0, hop: 0, loop: null, barRepeats: null }
}
const word = { a: newWord(), b: newWord() }
const px = buildWord()
// The middle of the letters' x-height, in dot rows, where snares light up.
const MID_ROW = 11.5
// The top dot of every stroke across the wordmark, where either deck can spark.
const TOPS: { x: number; y: number }[] = []
for (let y = 0; y <= BASELINE_ROW; y++)
  for (let x = 0; x < COLS; x++)
    if (px[y * COLS + x] && (y === 0 || !px[(y - 1) * COLS + x])) TOPS.push({ x, y })
const words = new Uint32Array(STEPS + 1)
let playing = false
let dim = 0 // trans gate, 0 to 1
let spectrum: Float32Array<ArrayBuffer> | null = null
let masterTime: Float32Array<ArrayBuffer> | null = null
const scopeTime: { a: Float32Array<ArrayBuffer> | null; b: Float32Array<ArrayBuffer> | null } = { a: null, b: null }
const audibleHold = { a: newAudibleHold(), b: newAudibleHold() }
const audible = { a: 0, b: 0 }
let volumeMeter = newVolumeMeter()
let wake = () => {}
let redraw = () => {}
let raf = () => false // whether a bound word is animating

// Something is still moving on a word even with no music.
const busy = (w: Word) => w.color > 0 || w.cueFlash > 0 || w.flash > 0 || w.hop !== 0 || w.sparks.length > 0 || BAND_NAMES.some((b) => w.hits[b].level > 0)

// A deck move: cue, beat jump, loop, instant double. Each shows on that
// deck's word.
const onMove = (m: DeckMove) => {
  if (reduceMotion()) return
  const w = word[m.deck]
  if (m.kind === "cue") {
    // Back to the cue: a flash, and the colors snap back to where they rest.
    w.cueFlash = 1
    w.hop = 0
    w.sweep = Math.floor(w.sweep / STEPS) * STEPS
  } else if (m.kind === "jump") {
    // One sweep per beat, so a jump whirls the colors by as many sweeps.
    w.hop += m.beats * STEPS
    w.flash = Math.max(w.flash, 0.35)
  } else if (m.kind === "loop") {
    w.loop = m.beats > 0 ? { from: w.sweep, len: m.beats * STEPS, n: 0 } : null
  } else {
    // Instant double: the copy takes the other word's colors and place,
    // blending over from where it was.
    const src = word[m.from]
    w.sweep = src.sweep
    w.hop = 0
    w.target = src.target
    w.art = src.art
    w.flash = 0.6
  }
  askDj()
  wake()
}

// Point each word at the ramp it should wear: the chosen palette, or under
// "track" its deck's cover once read. `now` skips the blend (a still word).
const pickRamps = (now = false) => {
  for (const d of DECKS) {
    const w = word[d]
    const art = palette === "track" ? (currentTrack(d)?.art ?? null) : null
    if (art && art === w.art) continue
    w.art = art
    w.target = fixedRamp()
    if (now) w.ramp = w.target.slice()
    if (!art) continue
    artRamp(art).then((r) => {
      if (!r || w.art !== art) return
      w.target = r
      if (!raf()) w.ramp = r.slice()
      redraw()
      wake()
    })
  }
}
// How loud each band of one deck is right now, as linear magnitude.
const bands = (d: (typeof DECKS)[number]): Record<Band, number> | null => {
  const engine = getEngine()
  if (!engine) return null
  const an = engine.scopeAnalyser(d)
  if (!spectrum || spectrum.length !== an.frequencyBinCount) spectrum = new Float32Array(an.frequencyBinCount)
  an.getFloatFrequencyData(spectrum)
  const hz = an.context.sampleRate / an.fftSize
  const out = { kick: 0, snare: 0, hat: 0 }
  for (const b of BAND_NAMES) {
    const lo = Math.max(1, Math.floor(BANDS[b][0] / hz))
    const hi = Math.min(spectrum.length - 1, Math.max(lo, Math.ceil(BANDS[b][1] / hz)))
    let sum = 0
    for (let i = lo; i <= hi; i++) sum += 10 ** (spectrum[i]! / 20)
    out[b] = sum / (hi - lo + 1)
  }
  return out
}

const onsetStep = (o: Onset, v: number, dt: number, release: number) => {
  o.ref = Math.max(v, o.ref * Math.exp(-dt / GAIN_DECAY), 1e-4)
  o.avg += (v - o.avg) * (1 - Math.exp(-dt / AVERAGE))
  const floor = o.avg * 1.15
  const t = Math.min(1, Math.max(0, (v - floor) / Math.max(o.ref * 0.1, o.ref - floor)))
  const was = o.level
  o.level = t > o.level ? t : o.level * Math.exp(-dt / release)
  if (o.level < 0.005) o.level = 0
  return t - was // how sharply it rose this frame
}

// RMS of one deck's scope tap. Used only to decide whether the title lights
// may show; the y-axis meter still reads the master bus.
const deckRms = (d: (typeof DECKS)[number]) => {
  const engine = getEngine()
  if (!engine) return 0
  const an = engine.scopeAnalyser(d)
  let buf = scopeTime[d]
  if (!buf || buf.length !== an.fftSize) {
    buf = new Float32Array(an.fftSize)
    scopeTime[d] = buf
  }
  an.getFloatTimeDomainData(buf)
  return rmsLevel(buf)
}

// What one deck and its channel are doing this frame.
const listen = (d: (typeof DECKS)[number], levels: { a: number; b: number } | undefined) => {
  const omega = platterOmega(d)
  // A skip keeps the platter at cruise while the next track loads, so
  // trackReady alone would blank the word and then snap it back on. Follow
  // play / work / motion, and let the audible gate decide the lights.
  const moving = Math.abs(omega) > 0.5 || isWorked(d)
  const liveDeck = trackReady(d) || isPlaying(d)
  const active = liveDeck && (isPlaying(d) || isWorked(d) || moving)
  const motion = deckMotion(active, omega, getPitch(d), levels?.[d] ?? 1)
  return {
    active,
    color: motion.color,
    rate: ((STEPS * (currentBpm(d) || 120)) / 60) * motion.speed,
    filter: active ? (dj?.mixState().filter[d] ?? 0) : 0
  }
}

const applyPaletteChoice = (next: Choice) => {
  palette = next
  for (const d of DECKS) word[d].art = null
  pickRamps(true)
  try {
    localStorage.setItem(STORE, palette)
  } catch {}
  label()
  redraw()
}

const applyDblcupPalette = () => {
  dblcupUnlocked = true
  persistDblcupUnlock()
  applyPaletteChoice(DBLCUP_PALETTE)
}

export const setPaletteForTest = (next: Choice) => {
  if (next !== "track" && !(paletteNames() as string[]).includes(next) && next !== DBLCUP_PALETTE) return
  if (next === DBLCUP_PALETTE) dblcupUnlocked = true
  applyPaletteChoice(next)
}

const maybeUnlockDblcup = () => {
  if (dblcupUnlocked) return
  const ta = currentTrack("a")
  const tb = currentTrack("b")
  if (!dblcupUnlocks(
    { playing: isPlaying("a"), pitch: getPitch("a"), trackId: ta?.id ?? null, trackUrl: ta?.url ?? null },
    { playing: isPlaying("b"), pitch: getPitch("b"), trackId: tb?.id ?? null, trackUrl: tb?.url ?? null }
  )) return
  applyDblcupPalette()
}

let mode300PaletteArmed = false
let mode300ReturnPalette: Choice | null = null
const maybeActivateMode300Dblcup = () => {
  const on = getMode300()
  if (on && !mode300PaletteArmed) {
    mode300ReturnPalette = palette === DBLCUP_PALETTE ? "track" : palette
    applyDblcupPalette()
    mode300PaletteArmed = true
    return
  }
  if (!on && mode300PaletteArmed) {
    const restore = mode300ReturnPalette && mode300ReturnPalette !== DBLCUP_PALETTE ? mode300ReturnPalette : "track"
    mode300ReturnPalette = null
    mode300PaletteArmed = false
    applyPaletteChoice(restore)
    return
  }
  if (!on) {
    mode300PaletteArmed = false
    mode300ReturnPalette = null
  }
}

const retarget = () => {
  playing = isPlaying()
  if (playing) askDj()
  maybeActivateMode300Dblcup()
  maybeUnlockDblcup()
  syncPalette()
  pickRamps(!raf())
  wake()
}

// The button shows the palette's name through `data-name` (set here, not by
// the view, so a re-render keeps it).
const label = () =>
  document.querySelectorAll<HTMLElement>(".cc-palette").forEach((b) => {
    b.dataset.name = palette
    b.setAttribute("aria-label", `Wordmark colors: ${palette}. Tap for the next`)
  })

// Disable immediately at stop, while CSS eases the control out. A render
// before JS (or before the first valid canvas) never exposes the control.
const syncPalette = () => {
  const ready = document.querySelector("h1.cc-word[data-cc-ready]")
  const enabled = Boolean(ready) && DECKS.some((d) => isPlaying(d) && trackReady(d))
  document.querySelectorAll<HTMLButtonElement>(".cc-palette").forEach((button) => {
    if (button.disabled === enabled) button.disabled = !enabled
  })
  if (ready) ready.toggleAttribute("data-cc-palette", enabled)
}

const nextPalette = () => {
  if (!document.querySelector(".cc-palette:not(:disabled)")) return
  const names = paletteNames()
  applyPaletteChoice(names[(names.indexOf(palette) + 1) % names.length]!)
}

const parseColor = (css: string): RGB => {
  const m = css.match(/[\d.]+/g)
  return m && m.length >= 3 ? [+m[0]!, +m[1]!, +m[2]!] : [237, 237, 237]
}

const boxOf = (el: Element | null | undefined): PlayScaleBox | null => {
  if (!el || typeof el.getBoundingClientRect !== "function") return null
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
}

const pageScroll = () => ({
  x: typeof window !== "undefined" ? window.scrollX || window.pageXOffset || 0 : 0,
  y: typeof window !== "undefined" ? window.scrollY || window.pageYOffset || 0 : 0
})

/** Document-space box. Viewport rects move with scroll and must not drive
 * hero padding or the play-scale shift, or the page fights the gesture. */
const docBoxOf = (el: Element | null | undefined): PlayScaleBox | null => {
  const box = boxOf(el)
  if (!box) return null
  const { x, y } = pageScroll()
  return { left: box.left + x, top: box.top + y, right: box.right + x, bottom: box.bottom + y }
}

const shiftBoxY = (box: PlayScaleBox | null, dy: number): PlayScaleBox | null =>
  box ? { left: box.left, top: box.top + dy, right: box.right, bottom: box.bottom + dy } : null

const readPlayPad = (h1: HTMLElement, name: string) => {
  const n = parseFloat(h1.style.getPropertyValue(name))
  return Number.isFinite(n) ? n : 0
}

const setPlayPads = (h1: HTMLElement, top: number, bottom: number) => {
  const nextTop = top > 0.5 ? `${Math.round(top * 100) / 100}px` : ""
  const nextBottom = bottom > 0.5 ? `${Math.round(bottom * 100) / 100}px` : ""
  if (h1.style.getPropertyValue("--cc-play-pad-top") !== nextTop) {
    if (nextTop) h1.style.setProperty("--cc-play-pad-top", nextTop)
    else h1.style.removeProperty("--cc-play-pad-top")
  }
  if (h1.style.getPropertyValue("--cc-play-pad-bottom") !== nextBottom) {
    if (nextBottom) h1.style.setProperty("--cc-play-pad-bottom", nextBottom)
    else h1.style.removeProperty("--cc-play-pad-bottom")
  }
}

// Zoom the resting mark, then open enough hero padding for the painted
// letters (including the y descender) to clear the header, tagline and
// selected works. A shift centers the scaled box in the viewport and keeps
// it inside the padded edges. Measure in document space and recover rest
// layout from the current pads so a scroll does not collapse the hero or
// grow padding under the gesture.
const applyPlayScale = (h1: HTMLElement, text: HTMLElement, canvas: HTMLElement | null, scale: number, maxScale: number) => {
  if (!text?.style) return
  if (!(scale > 1.001) || reduceMotion()) {
    if (text.style.transform) text.style.transform = ""
    text.style.removeProperty?.("will-change")
    h1.style.removeProperty("--cc-play-pad-top")
    h1.style.removeProperty("--cc-play-pad-bottom")
    return
  }
  const width = text.offsetWidth || 0
  const viewport = typeof window !== "undefined" ? window.innerWidth : 0
  const appliedTop = readPlayPad(h1, "--cc-play-pad-top")
  const appliedBottom = readPlayPad(h1, "--cc-play-pad-bottom")
  text.style.transform = ""
  const fitWidthOf = (painted: PlayScaleBox) => Math.max(width, painted.right - painted.left)
  const fittedFor = (painted: PlayScaleBox, value: number) => clampPlayScale(value, fitWidthOf(painted), viewport)
  const measure = (rest: boolean) => {
    const textBox = docBoxOf(text)
    if (!textBox) return null
    let painted = unionPlayScaleBox(textBox, docBoxOf(canvas))
    const header = docBoxOf(typeof document !== "undefined" ? document.querySelector("header") : null)
    let tagline = docBoxOf(typeof document !== "undefined" ? document.querySelector(".cc-tagline") : null)
    let works = docBoxOf(typeof document !== "undefined" ? document.querySelector(".projects .page-heading") : null)
    let layoutText = textBox
    if (rest) {
      layoutText = shiftBoxY(textBox, -appliedTop)!
      painted = shiftBoxY(painted, -appliedTop)!
      tagline = shiftBoxY(tagline, -(appliedTop + appliedBottom))
      works = shiftBoxY(works, -(appliedTop + appliedBottom))
    }
    const originX = layoutText.left + (layoutText.right - layoutText.left) / 2
    const originY = layoutText.top + (layoutText.bottom - layoutText.top) / 2
    const fitted = fittedFor(painted, scale)
    const maxFitted = fittedFor(painted, maxScale)
    const scrollX = pageScroll().x
    let canvasBox = docBoxOf(canvas)
    if (rest) canvasBox = shiftBoxY(canvasBox, -appliedTop)
    const ink = canvasBox ?? painted
    const shiftX = playScaleShiftX(ink.left - scrollX, ink.right - ink.left, fitted, viewport, maxFitted, originX - scrollX)
    return { painted, header, tagline, works, originX, originY, shiftX, fitted }
  }
  const first = measure(true)
  if (!first) return
  const visual = scalePlayBox(first.painted, first.originX, first.originY, first.fitted, first.shiftX, 0)
  const belowTop = Math.min(first.tagline?.top ?? Infinity, first.works?.top ?? Infinity)
  const pads = playScaleClearancePads(visual, first.header?.bottom ?? 0, Number.isFinite(belowTop) ? belowTop : visual.bottom)
  setPlayPads(h1, pads.top, pads.bottom)
  const next = measure(false) ?? first
  let shiftY = 0
  const placed = scalePlayBox(next.painted, next.originX, next.originY, next.fitted, next.shiftX, 0)
  if (placed.top < WORDMARK_PLAY_SCALE_PAD) shiftY = WORDMARK_PLAY_SCALE_PAD - placed.top
  const headerBottom = next.header?.bottom ?? 0
  if (placed.top + shiftY < headerBottom + 1) shiftY += headerBottom + 1 - (placed.top + shiftY)
  if (shiftY > 0) {
    const belowTop = Math.min(next.tagline?.top ?? Infinity, next.works?.top ?? Infinity)
    if (Number.isFinite(belowTop)) {
      const extraBottom = Math.max(0, placed.bottom + shiftY + WORDMARK_PLAY_CLEARANCE - belowTop)
      if (extraBottom > pads.bottom) setPlayPads(h1, pads.top, extraBottom)
    }
  }
  const transform = `translate(${next.shiftX}px, ${shiftY}px) scale(${next.fitted})`
  if (text.style.transform !== transform) {
    text.style.willChange = "transform"
    text.style.transform = transform
  }
}

// Binds one wordmark. Returns a function that unbinds it.
const bind = (h1: HTMLElement): (() => void) => {
  const text = h1.querySelector<HTMLElement>(".cc-word-text")
  const display = h1.querySelector<HTMLCanvasElement>("canvas.cc-word-canvas")
  const visible = display?.getContext("2d")
  const canvas = document.createElement("canvas")
  const ctx = canvas.getContext("2d")
  if (!text || !display || !visible || !ctx) return () => {}

  let image: ImageData | null = null
  let dst = new Uint32Array(0)
  let map = new Uint8Array(0)
  let size = ""
  // The plain color comes from the h1: the text inside it turns transparent
  // once the canvas shows.
  let neutral: RGB = parseColor(getComputedStyle(h1).color)
  let cell = 0 // canvas px per dot pitch
  let dot = 0 // canvas px per dot
  let baseline = 0 // canvas px: the row the letters stand on
  let maxStretch = WORDMARK_DESKTOP_STRETCH
  let maxPlayScale = maxPlayScaleForLayout(false, typeof window !== "undefined" ? window.innerWidth : 1280)
  let split = 0 // horizontal source offset for the second word, when stacked
  let stackStep = 0 // vertical destination offset for the second word
  const wide = typeof matchMedia === "function" ? matchMedia("(min-width: 48rem)") : null
  const xl = typeof matchMedia === "function" ? matchMedia("(min-width: 108rem)") : null
  // Reuse one surface for both full-word layers. drawImage copies each result
  // into the output canvas before we render the next deck onto this surface.
  const layer = document.createElement("canvas")
  const layerCtx = layer.getContext("2d")
  if (!layerCtx) return () => {}

  // Size the canvas to the text. On high-density screens that is one canvas
  // pixel per device pixel. Where a dot would be under 5 device pixels (a
  // 1x desktop screen), whole-pixel rounding makes the dots and gaps uneven,
  // so the word is drawn at a multiple of that and scaled down smoothly,
  // the way the browser draws the font itself at that size.
  const layout = () => {
    neutral = parseColor(getComputedStyle(h1).color)
    const style = getComputedStyle(text)
    const font = parseFloat(style.fontSize)
    const stacked = wide?.matches === false
    const dpr = window.devicePixelRatio || 1
    const lineStep = stacked ? Number(style.getPropertyValue("--cc-stack-step")) || 1.7 : 0
    maxStretch = stacked ? WORDMARK_MOBILE_STRETCH : WORDMARK_DESKTOP_STRETCH
    maxPlayScale = maxPlayScaleForLayout(stacked, window.innerWidth)
    const key = `${font}:${dpr}:${lineStep}`
    if (!font || key === size) return
    size = key
    const c = EM.pitch * font * dpr
    const k = c < 5 ? Math.ceil(5 / c) : 1
    cell = c * k
    dot = EM.dot * font * dpr * k
    const scaled = scaleWord(px, cell, dot)
    canvas.width = layer.width = scaled.w
    canvas.height = layer.height = scaled.h
    split = stacked ? Math.round(STACK_SPLIT_COL * cell) : 0
    stackStep = Math.round(lineStep * font * dpr * k)
    const extra = Math.ceil((ROWS - 1) * cell * maxStretch)
    display.width = split ? Math.max(split, scaled.w - split) : scaled.w
    display.height = scaled.h + extra + stackStep
    display.style.width = `${display.width / dpr / k}px`
    display.style.height = `${display.height / dpr / k}px`
    display.style.top = `calc(0.137em - ${extra / (2 * dpr * k)}px)`
    map = scaled.map
    image = ctx.createImageData(scaled.w, scaled.h)
    dst = new Uint32Array(image.data.buffer)
    baseline = (BASELINE_ROW + 1) * cell
  }

  // Shade the dots already drawn (source-atop) with a vertical gradient of
  // one color, `from` fully on and `to` fully off.
  const shade = (out: CanvasRenderingContext2D, rgb: string, alpha: number, from: number, to: number) => {
    if (alpha <= 0.01 || from === to) return
    const g = out.createLinearGradient(0, from, 0, to)
    g.addColorStop(0, `rgba(${rgb},${alpha})`)
    g.addColorStop(0.8, `rgba(${rgb},${alpha * 0.6})`)
    g.addColorStop(1, `rgba(${rgb},0)`)
    out.fillStyle = g
    out.fillRect(0, Math.min(from, to), canvas.width, Math.abs(to - from))
  }

  const drawLayer = (out: CanvasRenderingContext2D, d: (typeof DECKS)[number], flash: number) => {
    if (!image) return
    const w = word[d]
    frameWord(w.ramp, w.shown, w.color, neutral, words)
    paint(map, words, dst)
    if (playing && !reduceMotion() && w.color > 0.01) dimWordRows(dst, canvas.width, canvas.height, volumeMeter.height)
    out.putImageData(image, 0, 0)
    if (w.color <= 0.01 && flash <= 0.01) return
    out.save()
    out.globalCompositeOperation = "source-atop"
    const { kick, snare } = w.hits
    if (w.color > 0.01) {
      // Kicks light the letters from the baseline up.
      shade(out, "255,255,255", 0.55 * w.color * Math.min(1, kick.level * 4), baseline, baseline * (1 - 0.5 * kick.level))
      // Snares light a band through the middle of the letters.
      const mid = MID_ROW * cell
      const half = (1.5 + 4 * snare.level) * cell
      const a = 0.5 * w.color * Math.min(1, snare.level * 3)
      shade(out, "255,255,255", a, mid, mid - half)
      shade(out, "255,255,255", a, mid, mid + half)
      // A low-pass darkens from the top, a high-pass from the bottom.
      const reach = Math.abs(w.filter) * canvas.height * 1.1
      if (w.filter < 0) shade(out, "0,0,0", 0.9 * w.color, 0, reach)
      else shade(out, "0,0,0", 0.9 * w.color, canvas.height, canvas.height - reach)
      // Trans gates the whole word.
      if (dim > 0.01) {
        out.fillStyle = `rgba(0,0,0,${0.8 * dim * w.color})`
        out.fillRect(0, 0, canvas.width, canvas.height)
      }
      // Hi-hats spark single dots along the tops of the letters.
      for (const s of w.sparks) {
        out.fillStyle = `rgba(255,255,255,${0.95 * w.color * (1 - s.age / SPARK_LIFE)})`
        out.fillRect(Math.round(s.x * cell), Math.round(s.y * cell), Math.ceil(dot), Math.ceil(dot))
      }
    }
    // Cue is explicit visual feedback even after the platter comes to rest.
    if (flash > 0.01) {
      out.fillStyle = `rgba(255,255,255,${0.75 * flash})`
      out.fillRect(0, 0, canvas.width, canvas.height)
    }
    out.restore()
  }

  // The playlist rim reads this live wordmark light. When the word is plain,
  // the property is cleared so the rim falls back to a soft neutral.
  let lastLight = ""
  const publishLight = () => {
    const section = document.querySelector<HTMLElement>(".cd-section[data-active-deck]")
    const prefer: "a" | "b" = section?.dataset?.activeDeck === "b" ? "b" : "a"
    const other: "a" | "b" = prefer === "b" ? "a" : "b"
    const d = word[prefer].color >= word[other].color ? prefer : other
    const w = word[d]
    const root = document.documentElement
    if (!root?.style) return
    if (w.color < 0.04) {
      if (lastLight) {
        lastLight = ""
        root.style.removeProperty("--cc-light")
      }
      return
    }
    let r = 0
    let g = 0
    let b = 0
    for (let i = 0; i < STEPS; i++) {
      r += w.ramp[i * 3]!
      g += w.ramp[i * 3 + 1]!
      b += w.ramp[i * 3 + 2]!
    }
    r = Math.round(neutral[0] + (r / STEPS - neutral[0]) * w.color)
    g = Math.round(neutral[1] + (g / STEPS - neutral[1]) * w.color)
    b = Math.round(neutral[2] + (b / STEPS - neutral[2]) * w.color)
    const next = `rgb(${r} ${g} ${b})`
    if (next === lastLight) return
    lastLight = next
    root.style.setProperty("--cc-light", next)
  }

  const draw = () => {
    if (!image) return
    const mixer = getEngine()?.visualMixer()
    const position = mixer?.position ?? 0.5
    const w = crossfadeWordmark(position)
    const deckFlash = (d: (typeof DECKS)[number]) => Math.max(
      word[d].flash * word[d].color,
      trackReady(d) ? word[d].cueFlash * (mixer?.channels[d] ?? 1) : 0
    )
    const flashA = deckFlash("a"), flashB = deckFlash("b")
    if (w.a === 1 || w.b === 1 || (!word.a.color && !word.b.color && flashA <= 0.01 && flashB <= 0.01)) {
      // At the endpoints (or when both layers are plain), draw just once.
      if (w.b === 1) drawLayer(ctx, "b", flashB)
      else drawLayer(ctx, "a", flashA)
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.save()
      // Add weighted premultiplied colors, rather than layering B on top of
      // a faded A with source-over. The opaque dots keep their coverage.
      ctx.globalCompositeOperation = "lighter"
      for (const d of DECKS) {
        drawLayer(layerCtx, d, d === "a" ? flashA : flashB)
        ctx.globalAlpha = w[d]
        ctx.drawImage(layer, 0, 0)
      }
      ctx.restore()
    }
    // Lengthen the grid vertically by spacing whole pixel rows. Don't
    // resample the dots or grow the heading's layout box.
    const stretch = stretchWordmark(word.a.color, word.b.color, position, reduceMotion(), maxStretch)
    const center = (display.height - stackStep - canvas.height - (ROWS - 1) * cell * (stretch - 1)) / 2
    publishLight()
    visible.clearRect(0, 0, display.width, display.height)
    const place = (from: number, to: number, h: number) => {
      if (!split) visible.drawImage(canvas, 0, from, canvas.width, h, 0, to, canvas.width, h)
      else {
        visible.drawImage(canvas, 0, from, split, h, 0, to, split, h)
        visible.drawImage(canvas, split, from, canvas.width - split, h, 0, to + stackStep, canvas.width - split, h)
      }
    }
    if (stretch === 1) place(0, Math.round(center), canvas.height)
    else for (let row = 0; row < ROWS; row++) {
      const from = Math.round(row * cell)
      const h = Math.min(canvas.height, Math.round((row + 1) * cell)) - from
      const to = Math.round(from + center + row * cell * (stretch - 1))
      if (h > 0) place(from, to, h)
    }
    // Composite-only zoom: the heading's layout box stays at rest size.
    const playScale = playScaleWordmark(word.a.color, word.b.color, reduceMotion(), maxPlayScale)
    applyPlayScale(h1, text, display, playScale, maxPlayScale)
    if (!h1.hasAttribute("data-cc-ready")) {
      h1.dataset.ccReady = ""
      syncPalette()
    }
  }

  let frame = 0
  let last = 0
  let acc = FRAME_MS
  let onScreen = true
  let alive = true
  let active = false

  const settled = () => !active && !playing && audible.a <= 0 && audible.b <= 0 && !DECKS.some((d) => busy(word[d]))

  const tick = (now: number) => {
    frame = requestAnimationFrame(tick)
    const dt = Math.min(0.1, last ? (now - last) / 1000 : 1 / 30)
    last = now
    const t = now / 1000
    maybeUnlockDblcup()
    const engine = getEngine()
    const levels = engine?.visualMixer().channels
    const fx = dj?.fxState()
    const wet = fx && fx.type !== "off" ? fx.mix : 0
    const beat = Math.max(0.05, fx?.seconds || 0.5)
    const phase = (t / beat) % 1
    const s = 1 - Math.exp(-dt / SMOOTH)
    const bl = 1 - Math.exp(-dt / BLEND)
    dim = fx?.type === "trans" && phase >= 0.5 ? wet : 0
    active = false

    for (const d of DECKS) {
      const w = word[d]
      const live = listen(d, levels)
      active ||= live.active
      // Cold start, unpause and track swap stay shut until real audio arrives.
      // After this playing track has been heard, hold the gate through quiet
      // valleys. A stopped deck snaps shut; skip-load and a new track id reset
      // the hold. Brake wind-down stays active (isWorked), so motor * gain
      // still eases the word closed, and fader / chip mute do the same.
      audibleHold[d] = stepAudibleHold(
        audibleHold[d],
        live.active ? deckRms(d) : 0,
        dt,
        {
          active: live.active,
          playing: isPlaying(d),
          ready: trackReady(d),
          trackId: currentTrack(d)?.id ?? null
        },
        !live.active
      )
      audible[d] = audibleHold[d].gate

      // The actual platter speed supplies the ramp, including the deck's
      // brake knob, pitch and instant cut. The audible gate keeps that ramp
      // from lighting the word before sound is actually back.
      w.color = titleLightColor(live.color, audible[d])
      // A new track's colors blend in.
      for (let i = 0; i < w.ramp.length; i++) w.ramp[i]! += (w.target[i]! - w.ramp[i]!) * bl

      // Follow the signed platter motion without adding lag to a hold or
      // a scratch reversal.
      w.speed = reduceMotion() ? 0 : live.rate
      w.sweep += w.speed * dt
      if (reduceMotion()) {
        w.hop = 0
        w.flash = 0
        w.cueFlash = 0
        w.loop = null
        w.filter = 0
        w.shown = w.sweep
        w.sparks = []
        for (const b of BAND_NAMES) w.hits[b].level = 0
        continue
      }
      if (w.hop) {
        const move = Math.abs(w.hop) < 0.01 ? w.hop : w.hop * (1 - Math.exp(-dt / HOP))
        w.sweep += move
        w.hop -= move
      }
      let sweep = w.sweep
      if (fx?.type === "flanger") sweep += Math.sin(phase * 2 * Math.PI) * 6 * wet
      if (fx?.type === "roll" && wet > 0 && Math.abs(w.speed) > 0.01) {
        w.rollFrom ??= w.sweep
        const loop = w.speed * beat
        sweep = w.rollFrom + ((((w.sweep - w.rollFrom) % loop) + loop) % loop)
      } else w.rollFrom = null
      // Counted bar loops are beat-aligned. Flash on actual playhead wraps,
      // even after a pause or tempo change. This never clears a held roll.
      const barRepeats = engine?.barLoopRepeats(d) ?? null
      if (live.active && barRepeats !== null && w.barRepeats !== null && barRepeats < w.barRepeats) {
        w.flash = Math.max(w.flash, 0.45)
      }
      w.barRepeats = barRepeats
      // A held roll repeats the same stretch of colors, with a flash on
      // each repeat.
      if (w.loop) {
        const l = w.loop
        const n = Math.floor((w.sweep - l.from) / l.len)
        if (n !== l.n) {
          l.n = n
          // Short rolls repeat too fast to flash in full.
          w.flash = Math.max(w.flash, l.len >= STEPS / 4 ? 0.45 : 0.15)
        }
        sweep += l.from + ((((w.sweep - l.from) % l.len) + l.len) % l.len) - w.sweep
      }
      w.shown = sweep
      w.flash = w.flash < 0.01 ? 0 : w.flash * Math.exp(-dt / FLASH)
      w.cueFlash = w.cueFlash < 0.01 ? 0 : w.cueFlash * Math.exp(-dt / FLASH)

      // Filter: the channel filter, plus the filter fx swinging on its beat.
      let f = live.filter
      if (fx?.type === "filter") f += Math.sin(phase * 2 * Math.PI) * 0.6 * wet
      w.filter += (Math.max(-1, Math.min(1, f)) - w.filter) * s

      // Hits. Reverb lengthens their fall. Stay dark until this deck is heard.
      const heard = live.active && audible[d] > 0.01 && !reduceMotion() ? bands(d) : null
      const tail = fx?.type === "reverb" ? 0.9 * wet : 0
      for (const b of BAND_NAMES) {
        const rise = onsetStep(w.hits[b], heard ? heard[b] : 0, dt, RELEASES[b] + tail)
        if (b === "hat" && rise > 0.25) {
          const spots = TOPS
          const n = 2 + Math.round(6 * w.hits.hat.level)
          for (let i = 0; i < n; i++) w.sparks.push({ ...spots[Math.floor(Math.random() * spots.length)]!, age: 0 })
        }
      }
      w.sparks = w.sparks.filter((sp) => (sp.age += dt) < SPARK_LIFE + tail * 0.3)
    }

    if (playing && engine) {
      const an = engine.masterAnalyser()
      if (!masterTime || masterTime.length !== an.fftSize) masterTime = new Float32Array(an.fftSize)
      an.getFloatTimeDomainData(masterTime)
      volumeMeter = stepVolumeMeter(volumeMeter, rmsLevel(masterTime), dt)
    } else volumeMeter = newVolumeMeter()

    acc += dt * 1000
    if (acc < FRAME_MS) return
    acc = 0
    draw()
    if (settled()) stop()
  }

  const start = () => {
    if (!alive || frame || !image || !onScreen || document.hidden) return
    if (reduceMotion()) {
      for (const d of DECKS) {
        const w = word[d]
        w.ramp = w.target.slice()
        w.filter = 0
        w.sparks = []
        w.flash = 0
        w.cueFlash = 0
        w.hop = 0
        w.loop = null
        for (const b of BAND_NAMES) w.hits[b].level = 0
      }
      dim = 0
    }
    if (!playing && !DECKS.some(isWorked) && audible.a <= 0 && audible.b <= 0 && !DECKS.some((d) => busy(word[d]))) {
      // The last moving frame may still be visible if a stop fell between
      // draws just as the browser hid the wordmark. Repaint once on return.
      draw()
      return
    }
    last = 0
    frame = requestAnimationFrame(tick)
  }
  const stop = () => {
    cancelAnimationFrame(frame)
    frame = 0
  }
  const onVisibility = () => (document.hidden ? stop() : start())
  const motion = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null
  const onMotion = () => {
    stop()
    start()
  }

  redraw = draw
  wake = start
  raf = () => frame !== 0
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

  const onLayout = () => {
    layout()
    draw()
  }
  const ro =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(onLayout)
      : null
  ro?.observe(text)
  const io =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver((entries) => {
          // One target can enter and exit in the same delivery. The last
          // notification, not any earlier entry, reflects its current state.
          const latest = entries.at(-1)
          if (!latest) return
          onScreen = latest.isIntersecting
          onScreen ? start() : stop()
        })
      : null
  io?.observe(h1)
  document.addEventListener("visibilitychange", onVisibility)
  wide?.addEventListener?.("change", onLayout)
  xl?.addEventListener?.("change", onLayout)
  if (typeof window.addEventListener === "function") window.addEventListener("resize", onLayout)
  motion?.addEventListener?.("change", onMotion)

  return () => {
    alive = false
    document.documentElement?.style?.removeProperty("--cc-light")
    redraw = () => {}
    wake = () => {}
    raf = () => false
    h1.removeEventListener("click", onWordClick)
    stop()
    ro?.disconnect()
    io?.disconnect()
    document.removeEventListener("visibilitychange", onVisibility)
    wide?.removeEventListener?.("change", onLayout)
    xl?.removeEventListener?.("change", onLayout)
    if (typeof window.removeEventListener === "function") window.removeEventListener("resize", onLayout)
    motion?.removeEventListener?.("change", onMotion)
  }
}

export const installColorCycle = () => {
  onPlayerChange(retarget)
  // The animated canvas reads gain every frame. A still canvas must redraw on
  // fader-only changes as well, without starting a loop.
  onMixChange(() => {
    if (reduceMotion()) wake()
  })
  // A scratch or a fling on a paused deck wakes the word too.
  onDeckMove(onMove)
  onPlatterWork(() => {
    askDj()
    wake()
  })
  retarget()
  document.addEventListener("click", (e) => {
    if ((e.target as Element | null)?.closest?.(".cc-palette")) nextPalette()
  })
  document.addEventListener("input", (e) => {
    if ((e.target as Element | null)?.closest?.(".dj-pitch")) maybeUnlockDblcup()
  })

  // The wordmark only exists on the home page, and client-side navigation
  // replaces it, so (re)bind whenever a new one appears.
  let current: HTMLElement | null = null
  let unbind = () => {}
  const check = () => {
    label()
    syncPalette()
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
