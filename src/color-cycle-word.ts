// The "sound systems" wordmark as color-cycling pixel art, in the spirit of
// Mark Ferrari's 8-bit palette cycling.
//
// The letters are the wordmark's own font (Geist Pixel Grid, SIL OFL 1.1):
// every glyph in it is a grid of square dots, 30 units wide on a 38 unit
// pitch, so the word below is that grid read straight out of the font, one
// character per dot. The word is drawn once as palette indices and never
// redrawn. A separate palette rotates over the whole mark for each deck.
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
// Keep one leading column before “systems”; the split sits in the original space.
export const STACK_SPLIT_COL = 81
// The dot row the letters stand on (the font's baseline row). Rows below it
// are the y's descender.
export const BASELINE_ROW = 18

export type RGB = readonly [number, number, number]

// Entries 1..STEPS index a full-word ramp; 0 is transparent.
export const STEPS = 48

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
  syst: ["#00e5ff", "#c04dff", "#ff4fa3", "#ffd4c2"],
  earth: ["#5fa83a", "#b5d67a", "#b07a40", "#6f4624", "#8fa33a"],
  rain: ["#1f6696", "#2e8fd1", "#5fd0ef", "#c4f1f8", "#2a7aa0"],
  rust: ["#c0491a", "#e8b511", "#e0702a", "#9c3b17", "#d0a236"],
  // Secret syrup ramp: deep purple, violet, amethyst, lilac, a little pink.
  dblcup: ["#6d28d9", "#9333ea", "#c084fc", "#e9d5ff", "#f472b6"]
} as const
export type PaletteName = keyof typeof PALETTES

// A soft peak on a looping ramp of n steps, centered at c, width w.
const bump = (i: number, c: number, w: number, n: number) => {
  let d = Math.abs(i - c)
  d = Math.min(d, n - d)
  return Math.max(0, 1 - (d / w) ** 2)
}

// A looping ramp through `stops` (hex or RGB), STEPS colors as r, g, b.
export const buildRamp = (stops: readonly (string | RGB)[]): Float32Array => {
  const cs = stops.map((c) => (typeof c === "string" ? hex(c) : c))
  const out = new Float32Array(STEPS * 3)
  for (let i = 0; i < STEPS; i++) {
    const t = (i / STEPS) * cs.length
    const a = Math.floor(t)
    const f = t - a
    // Smoothstep between stops, so each color holds a moment before it turns.
    const c = mix(mix(cs[a % cs.length]!, cs[(a + 1) % cs.length]!, f * f * (3 - 2 * f)), [255, 255, 255], 0.9 * bump(i, 0, 2.6, STEPS))
    out.set(c, i * 3)
  }
  return out
}
export const buildPalette = (name: PaletteName) => buildRamp(PALETTES[name])

// The indexed picture: COLS x ROWS, one byte per dot, 0 where there is none.
export const buildWord = (): Uint8Array => {
  const px = new Uint8Array(COLS * ROWS)
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (WORD[y]![x] !== "#") continue
      // A dot's place on the ramp: its position along a slanted line, so the
      // bands lean like italics as they sweep left to right.
      const i = Math.floor(((x - y * 0.55) * STEPS) / PERIOD)
      px[y * COLS + x] = 1 + (((i % STEPS) + STEPS) % STEPS)
    }
  }
  return px
}

// One deck's full-word palette, as 32-bit RGBA words (little-endian, as
// ImageData reads them). Fractional rotation blends between neighbors.
export const frameWord = (ramp: Float32Array, sweep: number, color: number, neutral: RGB, words: Uint32Array) => {
  words[0] = 0
  const offset = ((sweep % STEPS) + STEPS) % STEPS
  const whole = Math.floor(offset)
  const frac = offset - whole
  for (let i = 0; i < STEPS; i++) {
    const a = ((i - whole + STEPS) % STEPS) * 3
    const b = ((i - whole - 1 + STEPS) % STEPS) * 3
    const ch = (j: number) => {
      const v = ramp[a + j]! * (1 - frac) + ramp[b + j]! * frac
      return Math.round(neutral[j]! + (v - neutral[j]!) * color) & 255
    }
    words[1 + i] = ((255 << 24) | (ch(2) << 16) | (ch(1) << 8) | ch(0)) >>> 0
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

// Dash-row dots keep 66% of the square height, centered in the same cell, so
// the playing mark reads as horizontal bars without changing the grid.
export const TITLEMARK_DASH = 0.66

export type TitlemarkLook = "" | "a" | "b" | "c"

/** Temporary preview looks. `?tm=a|b|c` only; anything else stays on the default. */
export const readTitlemarkLook = (search = ""): TitlemarkLook => {
  const tm = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search).get("tm")
  return tm === "a" || tm === "b" || tm === "c" ? tm : ""
}

export const titlemarkUsesDblcup = (look: TitlemarkLook) => look === "" || look === "a" || look === "b" || look === "c"

export const titlemarkUsesDash = (look: TitlemarkLook) => look === "b" || look === "c"

export const titlemarkKeepsStretch = (look: TitlemarkLook) => look !== "b"

// Scale the word up to a canvas of `cell` device pixels per dot. Each dot
// becomes a square with a gap after it, like the font, and positions are
// rounded per dot, so the canvas matches the text's size at any zoom.
// `dash` flattens each square into a horizontal bar for the 3hunna dash rows.
export const scaleWord = (px: Uint8Array, cell: number, dot: number, dash = false) => {
  const w = Math.ceil(COLS * cell)
  const h = Math.ceil(ROWS * cell)
  const map = new Uint8Array(w * h)
  for (let r = 0; r < ROWS; r++) {
    const y0 = Math.round(r * cell)
    const y1 = Math.min(h, Math.max(y0 + 1, Math.round(r * cell + dot)))
    const span = y1 - y0
    const dashH = dash ? Math.max(1, Math.round(span * TITLEMARK_DASH)) : span
    const top = y0 + Math.floor((span - dashH) / 2)
    const bot = Math.min(h, top + dashH)
    for (let c = 0; c < COLS; c++) {
      const v = px[r * COLS + c]!
      if (!v) continue
      const x0 = Math.round(c * cell)
      const x1 = Math.min(w, Math.max(x0 + 1, Math.round(c * cell + dot)))
      for (let y = top; y < bot; y++) map.fill(v, y * w + x0, y * w + x1)
    }
  }
  return { w, h, map }
}
