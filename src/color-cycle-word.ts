// The "sound systems" wordmark as color-cycling pixel art, in the spirit of
// Mark Ferrari's 8-bit palette cycling.
//
// The letters are the wordmark's own font (Geist Pixel Grid, SIL OFL 1.1):
// every glyph in it is a grid of square dots, 30 units wide on a 38 unit
// pitch, so the word below is that grid read straight out of the font, one
// character per dot. The word is drawn once as palette indices and never
// redrawn. All motion comes from rotating one range of the palette: a band
// of light sweeping across the letters.
//
// No DOM in here, so frames can be rendered outside a browser.
// src/color-cycle.ts puts it on a canvas and drives the clock.

// "sound systems", one row per dot row, top to bottom. # is a dot.
const WORD = [
  "...................................................................##............................................................................................................",
  "...................................................................##............................................................................................................",
  "...................................................................##.......................................................##...................................................",
  "...................................................................##.......................................................##...................................................",
  "...................................................................##.......................................................##...................................................",
  "...#######.......######......##......##....##..#####........#####..##...............#######....##........##....#######....########.....######......##..###...####.......#######..",
  "..#########.....########.....##......##....##.#######......#######.##..............#########...##........##...#########...########....########.....##.#####.######.....#########.",
  "..##......##...###....###....##......##....###.....###....###.....###..............##......##..##........##...##......##....##.......###....###....###...###....###....##......##",
  ".##.......##...##......##....##......##....##.......##....##......###.............##.......##...##......##...##.......##....##.......##......##....##.....##.....##...##.......##",
  ".##...........##........##...##......##....##.......##...##........##.............##............##......##...##.............##......##........##...##.....##.....##...##.........",
  "..##..........##........##...##......##....##.......##...##........##..............##...........##......##....##............##......##........##...##.....##.....##....##........",
  "..######......##........##...##......##....##.......##...##........##..............######........##....##.....######........##......############...##.....##.....##....######....",
  "....#######...##........##...##......##....##.......##...##........##................#######.....##....##.......#######.....##......############...##.....##.....##......#######.",
  "........####..##........##...##......##....##.......##...##........##....................####....##....##...........####....##......##.............##.....##.....##..........####",
  "..........##..##........##...##......##....##.......##...##........##......................##.....##..##..............##....##......##.............##.....##.....##............##",
  ".##.......##...##......##....##......##....##.......##....##......###.............##.......##.....##..##.....##.......##....##.......##.......##...##.....##.....##...##.......##",
  ".###......##...###....###....###....###....##.......##....###.....###.............###......##.....##..##.....###......##....##.......###.....###...##.....##.....##...###......##",
  "..#########.....########......######.##....##.......##.....#######.##..............#########.......####.......#########......#####....#########....##.....##.....##....#########.",
  "...#######.......######........####..##....##.......##......#####..##...............#######........####........#######........####.....######......##.....##.....##.....#######..",
  "....................................................................................................##...........................................................................",
  "....................................................................................................##...........................................................................",
  "................................................................................................#####............................................................................",
  "................................................................................................####............................................................................."

]

export const COLS = WORD[0]!.length
export const ROWS = WORD.length
// The dot row the letters stand on (the font's baseline row). Rows below it
// are the y's descender.
export const BASELINE_ROW = 18

export type RGB = readonly [number, number, number]
export type Cycle = { readonly low: number; readonly high: number }

// Palette ranges. 0 is transparent: the page shows through.
export const FACE: Cycle = { low: 1, high: 48 }

// One period of the sweep, in dots. The word is 177 dots wide, so the whole
// ramp shows on it about one and a half times.
const PERIOD = 104

const hex = (s: string): RGB => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)]
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t
]

// The ramps visitors can switch between, in order. Each loops back to its first color, and gets one
// white-hot band on top: that band is what reads as the sweep.
export const PALETTES = {
  neon: ["#ff2bd6", "#7a3cff", "#1f6bff", "#00e5ff", "#b6ff3b"],
  sunset: ["#ff1f4b", "#ff7a00", "#ffd000", "#ff2e93", "#8a2be2"],
  ice: ["#ffffff", "#7fe7ff", "#2f6bff", "#1a1aa8", "#a46bff"],
  syst: ["#00e5ff", "#c04dff", "#ffc400", "#ff4fa3"],
  earth: ["#5fa83a", "#b5d67a", "#b07a40", "#6f4624", "#8fa33a"],
  rain: ["#1f6696", "#2e8fd1", "#5fd0ef", "#c4f1f8", "#2a7aa0"],
  rust: ["#c0491a", "#e8b511", "#e0702a", "#9c3b17", "#d0a236"]
} as const
export type PaletteName = keyof typeof PALETTES

const ramp = (stops: readonly string[], n: number): RGB[] => {
  const cs = stops.map(hex)
  const out: RGB[] = []
  for (let i = 0; i < n; i++) {
    const t = (i / n) * cs.length
    const a = Math.floor(t)
    const f = t - a
    // Smoothstep between stops, so each color holds a moment before it turns.
    out.push(mix(cs[a % cs.length]!, cs[(a + 1) % cs.length]!, f * f * (3 - 2 * f)))
  }
  return out
}

// A soft peak on a looping ramp of n steps, centered at c, width w.
const bump = (i: number, c: number, w: number, n: number) => {
  let d = Math.abs(i - c)
  d = Math.min(d, n - d)
  return Math.max(0, 1 - (d / w) ** 2)
}

export const buildPalette = (name: PaletteName): Float32Array => {
  const p = new Float32Array(256 * 4)
  const n = FACE.high - FACE.low + 1
  const r = ramp(PALETTES[name], n)
  for (let i = 0; i < n; i++) {
    const c = mix(r[i]!, [255, 255, 255], 0.9 * bump(i, 0, 2.6, n))
    const j = (FACE.low + i) * 4
    p[j] = c[0]
    p[j + 1] = c[1]
    p[j + 2] = c[2]
    p[j + 3] = 255
  }
  return p
}

// The indexed picture: COLS x ROWS, one byte per dot, 0 where there is none.
export const buildWord = (): Uint8Array => {
  const px = new Uint8Array(COLS * ROWS)
  const n = FACE.high - FACE.low + 1
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (WORD[y]![x] !== "#") continue
      // A dot's place on the ramp: its position along a slanted line, so the
      // bands lean like italics as they sweep left to right.
      const i = Math.floor(((x - y * 0.55) * n) / PERIOD)
      px[y * COLS + x] = FACE.low + (((i % n) + n) % n)
    }
  }
  return px
}

// Rotate a range by `offset` steps (fractional), blending between neighbors
// so slow cycles glide instead of stepping.
export const rotate = (base: Float32Array, out: Float32Array, c: Cycle, offset: number) => {
  const n = c.high - c.low + 1
  const o = ((offset % n) + n) % n
  const whole = Math.floor(o)
  const frac = o - whole
  for (let i = 0; i < n; i++) {
    const a = c.low + ((i - whole + n) % n)
    const b = c.low + ((i - whole - 1 + n) % n)
    for (let k = 0; k < 4; k++) out[(c.low + i) * 4 + k] = base[a * 4 + k]! * (1 - frac) + base[b * 4 + k]! * frac
  }
}

export type Offsets = { sweep: number }

// The palette for one frame, as 32-bit RGBA words (little-endian, as an
// ImageData buffer reads them). `color` fades from the plain wordmark color
// (0, `neutral`) to the cycling ramp (1). `work` is scratch.
export const frameWords = (
  base: Float32Array,
  work: Float32Array,
  words: Uint32Array,
  o: Offsets,
  neutral: RGB,
  color: number
) => {
  work.set(base)
  rotate(base, work, FACE, o.sweep)
  words[0] = 0
  for (let i = FACE.low; i <= FACE.high; i++) {
    const r = Math.round(neutral[0] + (work[i * 4]! - neutral[0]) * color) & 255
    const g = Math.round(neutral[1] + (work[i * 4 + 1]! - neutral[1]) * color) & 255
    const b = Math.round(neutral[2] + (work[i * 4 + 2]! - neutral[2]) * color) & 255
    words[i] = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0
  }
}

// Look every pixel of an indexed map up in the frame's palette.
export const paint = (map: Uint8Array, words: Uint32Array, dst: Uint32Array) => {
  for (let i = 0; i < map.length; i++) dst[i] = words[map[i]!]!
}

// The font's geometry, in em: dots are 30 units on a 38 unit pitch, 1000
// units to the em, and the grid starts 4 units in. With line-height 1, the
// top of the tallest dot row sits 0.137em below the top of the line box.
export const EM = { pitch: 0.038, dot: 0.03, left: 0.004, top: 0.137 }

// Scale the word up to a canvas of `cell` device pixels per dot. Each dot
// becomes a square with a gap after it, like the font, and positions are
// rounded per dot, so the canvas matches the text's size at any zoom.
export const scaleWord = (px: Uint8Array, cell: number, dot: number) => {
  const w = Math.ceil(COLS * cell)
  const h = Math.ceil(ROWS * cell)
  const map = new Uint8Array(w * h)
  for (let r = 0; r < ROWS; r++) {
    const y0 = Math.round(r * cell)
    const y1 = Math.min(h, Math.max(y0 + 1, Math.round(r * cell + dot)))
    for (let c = 0; c < COLS; c++) {
      const v = px[r * COLS + c]!
      if (!v) continue
      const x0 = Math.round(c * cell)
      const x1 = Math.min(w, Math.max(x0 + 1, Math.round(c * cell + dot)))
      for (let y = y0; y < y1; y++) map.fill(v, y * w + x0, y * w + x1)
    }
  }
  return { w, h, map }
}
