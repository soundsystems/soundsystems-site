// Lake Effect: Lake Michigan in the middle of the home page, as color-cycling
// pixel art in the spirit of Mark Ferrari's 8-bit scenes.
//
// A sound system set up on a raft off Oak Street Beach: two studio monitors and a
// mastering rack, with the open lake on one side and Chicago standing over it on
// the other (src/lake-raft.ts), and boats going by. The rig, skyline and yacht come
// from the first Lake Effect mural (PR 95), redrawn here on one pixel grid.
//
// The picture is drawn once per width as palette indices and never
// redrawn. Everything that moves is the palette moving: waves run
// down a ramp, rings run out from the raft, windows and stars
// have their own entries. The same picture is dawn, day, sunset, dusk or
// night depending only on the colors looked up.
//
// Light that falls across many colors at once (moon, beam, aurora, stars) is
// a second set of maps, also drawn once, added on top.
//
// No DOM in here, so frames can be rendered outside a browser.
// src/lake.ts puts it on a canvas and drives the clock.

import { clamp, fbm, hash, lerp, noise, smooth } from "./lake-noise.ts"
import type { Crowd } from "./lake-crowd.ts"
import { brushOf, type Place, type Spot } from "./lake-view.ts"

export { clamp, fbm, hash, lerp, noise, smooth }

export type RGB = readonly [number, number, number]

// ---------------------------------------------------------------- palette map

export const CYCLE = 16
export const ZONES = 4
export const SKY = 1, SKY_N = 24
export const CLOUD = SKY + SKY_N, CLOUD_N = 8
export const CITY = CLOUD + CLOUD_N
export const PANES = CITY + 3 // 6 kinds of window that keep their own hours
export const METER = PANES + 6, METER_N = 8 // windows that climb with the music, 3 bands
export const WHEEL = METER + 3 * METER_N, WHEEL_N = 12
export const BEACON = WHEEL + WHEEL_N // 2, on the masts
export const BLOCK = BEACON + 2 // 3: buildings nearer than the haze
export const STEEL = BLOCK + 3 // 3: the Hancock and its like, dark even in the haze
export const STREAK = STEEL + 3, STREAK_N = 8 // the city's lights on the water
export const CITY_N = STREAK + STREAK_N - CITY
export const WATER = CITY + CITY_N
export const GLINT = WATER + ZONES * CYCLE
export const RING = GLINT + ZONES * CYCLE, RING_N = 34 // how far from the raft
export const HULL = RING + RING_N, HULL_N = 12 // heights up the raft's barrels, then the same in their shade
// On the beach the same entries are the surf, by how far up the sand, and the foam it leaves.
export const SURF = RING, SURF_N = RING_N, LACE = HULL, LACE_N = HULL_N
export const SAND = HULL + HULL_N, SAND_N = 10 // sand, or the deck's boards
export const DUNE = SAND + SAND_N, DUNE_N = 8 // the beach across the water
export const GRASS = DUNE + DUNE_N, GRASS_N = 5
export const PIER = GRASS + GRASS_N, PIER_N = 6
export const HOUSE = PIER + PIER_N, HOUSE_N = 9
export const LAMP = HOUSE + HOUSE_N // the lamp, then its reflection
export const LAMP_N = 3
// The rig. Each material is a few shades, lit by the hour; the rest glows.
export const WOOD = LAMP + LAMP_N, WOOD_N = 5
export const BLACKS = WOOD + WOOD_N, BLACKS_N = 4
export const GREY = BLACKS + BLACKS_N, GREY_N = 5
export const NAVY = GREY + GREY_N, NAVY_N = 3
export const SILVER = NAVY + NAVY_N, SILVER_N = 3
export const CONE = SILVER + SILVER_N, CONE_N = 12 // rings, center to surround
export const LED = CONE + CONE_N, LED_N = 8
export const TUBE = LED + LED_N
export const NEON = TUBE + 2, NEON_N = 12 // the strip of lamps round the raft, then their light on the water
export const FLOAT = NEON + 2 * NEON_N // 4 pinks
export const VOID = FLOAT + 4 // the page's black
export const DIM = VOID + 1, DIM_N = 4 // a wall on its way into that black
export const COLORS = DIM + DIM_N

// ---------------------------------------------------------------------- noise



// 4x4 ordered dither, the checker look of old hand-dithered skies.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
const bayer = (x: number, y: number) => (BAYER[(y & 3) * 4 + (x & 3)]! + 0.5) / 16

// -------------------------------------------------------------------- picture

export const HEIGHT = 240
export const SINK = 16 // rows below the picture's own floor, where the lake sinks into the page
export const DISSOLVE = 24 // rows it takes to go
export const HORIZON = 106
export const SUN_R = 30
export const MOON_R = 9

// A place in the picture, in its own pixels.
export type Box = { x: number; y: number; w: number; h: number }
export type Star = { at: number; phase: number; size: number }
export type Scene = {
  w: number
  h: number
  px: Uint16Array // the picture, one palette index a pixel
  sky: Uint8Array // 1 where the open sky shows (lights fall only there)
  sun: Uint8Array // 1 to 6 bands of its face, 7 and up rings of glow
  moon: Uint8Array // 1 or 2 its face, 7 and up rings of glow
  beam: Uint8Array // the lamp's light: 1..16 shells to the left, 17..32 right
  aurora: Uint8Array // column phase (0..31) * 8 + brightness step (1..7), 0 none
  stars: Star[]
  before: Uint8Array // how near a boat has to be to show here, in rows under the horizon: 0 any, 255 none
  place: Place["name"]
  spot: Spot
  screens: [Box, Box, Box] // the rack's: the window, the meter, the wide display
}

export const buildScene = (w: number, place: Place, bearing = 286, h = HEIGHT): Scene => {
  const n = w * h
  const px = new Uint16Array(n)
  const sky = new Uint8Array(n)
  const sun = new Uint8Array(n)
  const moon = new Uint8Array(n)
  const beam = new Uint8Array(n)
  const aurora = new Uint8Array(n)
  const stars: Star[] = []
  const put = (x: number, y: number, c: number) => {
    x = Math.round(x)
    y = Math.round(y)
    if (x < 0 || y < 0 || x >= w || y >= h) return
    px[y * w + x] = c
    sky[y * w + x] = 0
  }
  const rect = (x: number, y: number, rw: number, rh: number, c: number) => {
    for (let j = 0; j < rh; j++) for (let i = 0; i < rw; i++) put(x + i, y + j, c)
  }

  const small = w < 280
  // Where things stand. Sizes are fixed in pixels, places follow the width.
  const view = place.view(w, bearing)
  const { mid } = view
  const discX = Math.floor(view.discX), sunX = Math.floor(view.sunX)
  const sunY = HORIZON - 12
  const moonY = HORIZON - 64

  // --- sky
  for (let y = 0; y < HORIZON; y++) {
    const v = (y / (HORIZON - 1)) * (SKY_N - 1)
    for (let x = 0; x < w; x++) {
      const i = Math.min(SKY_N - 1, Math.floor(v + bayer(x, y)))
      px[y * w + x] = SKY + i
      sky[y * w + x] = 1
    }
  }

  // --- clouds: long low bars, lit from under by whatever sits on the horizon
  const cloudAt = (x: number, y: number) => {
    const d = (HORIZON - y) / 52
    const window = clamp(1 - Math.abs(d - 0.5) * 2.1)
    return fbm(x / 46 + 9, y / 4.6, 40) - 0.71 + window * 0.24
  }
  for (let y = HORIZON - 50; y < HORIZON - 3; y++) {
    for (let x = 0; x < w; x++) {
      if (cloudAt(x, y) <= 0) continue
      // Whole runs only: a wisp under six pixels would read as a stray dot.
      let end = x
      while (end < w && cloudAt(end, y) > 0) end++
      for (let q = x; end - x >= 6 && q < end; q++) {
        const here = cloudAt(q, y), below = cloudAt(q, y + 1)
        // The bottom row or two of each bar catches the light.
        const lit = clamp((here - below) * 16 + (below <= 0 ? 0.75 : 0))
        const by = Math.max(Math.exp(-(((q - discX) / (w * 0.26)) ** 2)), Math.exp(-(((q - sunX) / (w * 0.26)) ** 2)))
        const k = clamp(lit * (0.45 + 0.75 * by)) * (CLOUD_N - 1)
        px[y * w + q] = CLOUD + Math.min(CLOUD_N - 1, Math.floor(k + bayer(q, y) * 0.99))
        sky[y * w + q] = 2
      }
      x = end
    }
  }

  // --- stars, thinning toward the horizon
  for (let y = 2; y < HORIZON - 14; y++) {
    for (let x = 0; x < w; x++) {
      if (hash(x, y, 77) > 0.0105 * (1 - y / HORIZON) ** 0.8) continue
      if (Math.hypot(x - discX, y - moonY) < MOON_R + 9) continue
      stars.push({ at: y * w + x, phase: Math.floor(hash(x, y, 78) * 32), size: hash(x, y, 79) })
    }
  }

  // --- the sun, wide and low behind the towers, and the moon well above them
  for (let y = 0; y < HORIZON; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - discX
      const at = y * w + x
      const rs = Math.hypot(x < view.split ? dx : x - sunX, y - sunY)
      if (rs <= SUN_R + 0.3) sun[at] = 1 + clamp(Math.floor(((y - sunY + SUN_R) / (SUN_R + 12)) * 6 + (bayer(x, y) - 0.5) * 0.9), 0, 5)
      else if (rs < SUN_R + 44) sun[at] = 7 + Math.min(7, Math.floor(((rs - SUN_R) / 44) * 7 + bayer(x, y)))
      const rm = Math.hypot(dx, y - moonY)
      if (rm <= MOON_R + 0.35) {
        const mare = noise(dx / 4 + 30, (y - moonY) / 4 + 30, 5) * 0.75 + noise(dx / 2 + 9, (y - moonY) / 2, 6) * 0.25
        moon[at] = mare > 0.58 && rm < MOON_R - 1 ? 2 : 1
      } else if (rm < MOON_R + 30) moon[at] = 7 + Math.min(7, Math.floor(((rm - MOON_R) / 30) * 7 + bayer(x, y)))
    }
  }

  // --- aurora: two hanging curtains, broken into folds, with soft hems
  const veil = new Float32Array(n)
  const curtain = (x: number, hem: number, tall: number, v: number) => {
    for (let y = Math.max(0, Math.floor(hem - tall)); y < Math.min(HORIZON - 6, hem + 15); y++) {
      const t = (hem - y) / tall
      const at = y * w + x
      veil[at] = Math.max(veil[at]!, v * (t < 0 ? Math.exp(-(((hem - y) / 6.5) ** 2)) : Math.max(0, 1 - t) ** 1.5))
    }
  }
  for (let x = 0; x < w; x++) {
    const u = x / 60 + 0.4
    // Rays: neighboring columns differ in height and brightness.
    const ray = 0.4 * noise(x / 2.4, 1, 91) + 0.6 * noise(x / 8, 2, 92)
    const fold = clamp((noise(x / 34, 3, 94) - 0.16) * 2.4)
    curtain(x, 44 + 11 * Math.sin(u * 0.9 + 0.6) + 5 * Math.sin(u * 2.3 + 2) + 5 * ray, 22 + 36 * ray, fold * (0.45 + 0.65 * ray))
    const back = clamp((noise(x / 41 + 20, 6, 95) - 0.4) * 2.4)
    curtain(x, 63 + 6 * Math.sin(u * 1.3 + 3.4) + 4 * ray, 16 + 22 * ray, back * (0.25 + 0.4 * ray))
  }
  for (let y = 0; y < HORIZON; y++) {
    for (let x = 0; x < w; x++) {
      const s = Math.min(7, Math.floor(veil[y * w + x]! * 7.6 + bayer(x, y) - 0.35))
      const phase = Math.floor((x / 74 + 0.5 * noise(x / 43, 5, 93)) * 32) % 32
      if (s > 0) aurora[y * w + x] = phase * 8 + s
    }
  }

  // --- the view itself, painted at one pixel to a unit
  const brush = brushOf(px, sky, w, 1)
  const kept = place.back(brush, view)

  // --- the beam: shells of a narrow cone each way from the lamp
  for (let yy = 0; yy < HORIZON; yy++) {
    for (let x = 0; x < w; x++) {
      const at = yy * w + x
      if (!sky[at] || (moon[at] && moon[at]! < 3)) continue
      const dx = x + 0.5 - view.lamp.x
      const r = Math.abs(dx)
      if (r < view.lamp.wide) continue
      const half = 0.8 + r * 0.055
      const off = Math.abs(yy + 0.5 - view.lamp.y + r * 0.075) / half
      if (off > 1) continue
      const s = Math.floor((r / view.lamp.reach) * 16 + (bayer(x, yy) - 0.5) * 0.9)
      if (s > 15 || bayer(x, yy) > 2.1 - off * 1.3) continue
      beam[at] = 1 + Math.max(0, s) + (dx > 0 ? 16 : 0)
    }
  }

  // --- the rig: two monitors and a mastering rack, standing on the deck or the sand
  const ground = view.ground
  const gap = small ? 3 : 13
  const rackW = 54
  const boxW = 50
  // Its shade falls toward us, with the light behind it.
  const shade = (x0: number, x1: number) => {
    for (let k = 0; k < 11; k++) {
      for (let x = Math.round(x0 - k * 0.7); x < x1 + k * 0.7; x++) {
        const at = (ground + k) * w + x
        if (x < 0 || x >= w || px[at]! < SAND || px[at]! >= SAND + SAND_N) continue
        px[at] = SAND + Math.max(0, px[at]! - SAND - (k < 4 || bayer(x, k) < 1 - (k - 3) / 8 ? 5 : 0))
      }
    }
  }
  const boxX = (side: number) => (side < 0 ? mid - rackW / 2 - gap - boxW : mid + rackW / 2 + gap)
  shade(boxX(-1), boxX(-1) + boxW)
  shade(boxX(1), boxX(1) + boxW)
  shade(mid - rackW / 2, mid + rackW / 2)
  const monitor = (side: number) => {
    const x0 = boxX(side), y0 = ground - 47
    // Drawn once, facing right, and mirrored for the other side.
    const q = (x: number, y: number, c: number) => put(side < 0 ? x0 + x : x0 + boxW - 1 - x, y0 + y, c)
    const box = (x: number, y: number, bw: number, bh: number, c: number) => {
      for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) q(x + i, y + j, c)
    }
    // Cabinet: top catching the sky, grain along the wood, a dark baffle.
    for (let k = 0; k < 4; k++) for (let i = 4 - k; i < boxW - 4 + k; i++) q(i, k, WOOD + (noise(i / 9, k, 100) > 0.52 ? 4 : 3))
    box(0, 4, boxW, 43, WOOD + 1)
    for (let i = 0; i < boxW; i++) {
      q(i, 4, WOOD + 4)
      for (let k = 5; k < 47; k++) if ((i < 3 || i > boxW - 4 || k > 43) && noise(i / 7, k / 1.4, 101) > 0.55) q(i, k, WOOD + 2)
    }
    box(3, 6, boxW - 6, 38, BLACKS + 1)
    box(3, 6, boxW - 6, 1, BLACKS)
    box(3, 6, 1, 38, BLACKS)
    box(0, 46, boxW, 1, WOOD)
    // Horn: a flared grey mouth with vanes.
    for (let k = 0; k < 13; k++) {
      const inset = Math.round(k * 0.5)
      for (let i = 11 + inset; i < boxW - 11 - inset; i++) {
        const rim = k === 0 || i === 11 + inset || i === boxW - 12 - inset || k === 12
        q(i, 9 + k, rim ? GREY + (k === 0 ? 4 : 3) : k < 3 ? GREY + 2 : GREY + 1)
      }
    }
    box(17, 13, 16, 6, BLACKS)
    for (let i = 19; i < 32; i += 3) box(i, 13, 1, 6, GREY + 2)
    box(17, 12, 16, 1, GREY)
    // Two woofers: rings of color from the dust cap to the surround.
    for (const cx of [13.5, 35.5]) {
      for (let y = -10; y <= 10; y++) for (let x = -10; x <= 10; x++) {
        const d = Math.hypot(x, y)
        if (d > 10.2) continue
        if (d > 9.2) q(cx - 0.5 + x, 33 + y, y < -3 ? GREY + 3 : GREY + 1)
        else q(cx - 0.5 + x, 33 + y, CONE + Math.min(CONE_N - 1, Math.floor((d / 9.2) * CONE_N + (x + y) * 0.05)))
      }
    }
    for (const [x, y] of [[4, 8], [45, 8], [4, 42], [45, 42]] as const) q(x, y, GREY + 3)
    box(5, 10, 4, 2, SILVER + 1)
  }
  monitor(-1)
  monitor(1)

  const rx = mid - rackW / 2, ry = ground - 62
  const knob = (x: number, y: number) => {
    put(rx + x, ry + y, SILVER + 2)
    put(rx + x + 1, ry + y, GREY + 3)
    put(rx + x, ry + y + 1, GREY + 2)
    put(rx + x + 1, ry + y + 1, BLACKS)
  }
  // The mixer on top, tilted toward us: strips of faders and small lamps.
  for (let k = 0; k < 9; k++) {
    for (let i = 5 - Math.floor(k * 0.6); i < rackW - 5 + Math.floor(k * 0.6); i++) put(rx + i, ry + k, k === 0 ? GREY + 4 : k === 8 ? GREY : GREY + 1)
  }
  for (let i = 0; i < 9; i++) {
    const x = 8 + i * 4 + (i > 4 ? 2 : 0)
    put(rx + x, ry + 2, LED + (i % LED_N))
    for (let k = 3; k < 7; k++) put(rx + x, ry + k, BLACKS)
    put(rx + x, ry + 4 + (Math.floor(hash(i, 1, 102) * 3)), SILVER + 2)
    if (i % 2) put(rx + x + 2, ry + 5, GREY + 3)
  }
  rect(rx, ry + 9, rackW, 53, BLACKS)
  const unit = (y: number, uh: number, dark: number, face: number, lip: number) => {
    rect(rx + 1, ry + y, rackW - 2, uh, face)
    rect(rx + 1, ry + y, rackW - 2, 1, lip)
    rect(rx + 1, ry + y + uh - 1, rackW - 2, 1, dark)
    for (const x of [2, rackW - 3]) put(rx + x, ry + y + (uh >> 1), SILVER + 1)
  }
  // The screens are left dark here. src/lake-screens.ts draws them smoothly, at
  // the display's own resolution, on a canvas laid over these openings.
  const screens = [] as unknown as Scene["screens"]
  const screen = (x: number, y: number, sw: number, sh: number, frame: number, sill: number) => {
    rect(rx + x - 1, ry + y - 1, sw + 2, sh + 2, frame)
    rect(rx + x - 1, ry + y + sh, sw + 2, 1, sill)
    rect(rx + x, ry + y, sw, sh, BLACKS)
    screens.push({ x: Math.round(rx + x), y: Math.round(ry + y), w: sw, h: sh })
  }
  // 1: a deep blue box with a window onto something turning.
  unit(10, 14, NAVY, NAVY + 1, NAVY + 2)
  for (const [x, y] of [[5, 13], [11, 13], [17, 13], [8, 18], [14, 18]] as const) knob(x, y)
  put(rx + 19, ry + 19, LED)
  screen(23, 12, 27, 10, WOOD + 4, WOOD + 2)
  // 2: black, with one wide warm meter.
  unit(25, 13, BLACKS, BLACKS + 2, BLACKS + 3)
  for (const [x, y] of [[5, 28], [11, 28], [8, 33], [14, 33]] as const) knob(x, y)
  for (let k = 0; k < 7; k++) put(rx + 19, ry + 34 - k, LED + k + 1)
  screen(23, 27, 27, 9, BLACKS, GREY)
  // 3: two tubes glowing either side of a pair of small ladders.
  unit(39, 7, BLACKS, BLACKS + 3, GREY)
  for (const x of [6, 11, 40, 45]) knob(x, 41)
  for (const x of [17, 33]) {
    rect(rx + x, ry + 40, 4, 5, BLACKS)
    rect(rx + x + 1, ry + 41, 2, 3, TUBE)
    put(rx + x + 1, ry + 41, TUBE + 1)
  }
  for (const x of [25, 28]) for (let k = 0; k < 4; k++) put(rx + x, ry + 44 - k, LED + k * 2 + (x === 28 ? 1 : 0))
  // 4: brushed silver, with a wide display: the spectrum, and a scope beside it.
  unit(47, 14, GREY + 2, SILVER + 1, SILVER + 2)
  screen(5, 49, 33, 10, BLACKS, GREY + 1)
  for (const [x, y] of [[41, 50], [46, 50], [41, 55], [46, 55]] as const) knob(x, y)
  rect(rx, ry + 61, rackW, 1, BLACKS)
  // Leads, half buried.
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? rx - 1 : rx + rackW
    for (let k = 0; k < gap + 5; k++) put(x0 + side * k, ground - 1 + Math.round(1.5 * Math.sin(k / 3)) + (k > 1 ? 1 : 0), BLACKS)
  }
  place.front(brush, view)

  const nearer = place.before(brush, view, kept)
  const before = Uint8Array.from({ length: n }, (_, i) => nearer(i))

  // The page carries on underneath, so the picture breaks up into its black, the way
  // the sky comes out of it at the top.
  for (let yy = h - DISSOLVE; yy < h; yy++) {
    const t = (yy - (h - DISSOLVE) + 1) / DISSOLVE
    for (let x = 0; x < w; x++) {
      const at = yy * w + x
      if (bayer(x, yy) >= t ** 0.85) continue
      px[at] = VOID
      before[at] = 255
    }
  }

  return { w, h, px, sky, sun, moon, beam, aurora, stars, before, place: place.name, spot: view, screens }
}

// ------------------------------------------------------------------- the hours

export type Hour = Record<
  | "zenith" | "high" | "low" | "horizon"
  | "cloud" | "cloudLit"
  | "sun" | "sunLow" | "glow" | "moon" | "mare" | "halo"
  | "city" | "window"
  | "far" | "mid" | "near" | "shore" | "crest" | "trough" | "glint"
  | "foam" | "wet" | "sandDark" | "sand"
  | "duneDark" | "dune" | "grass" | "grassTip"
  | "stone" | "stoneDark" | "iron" | "ironLit"
  | "light" // what the rig stands in
  | "wall" | "wallDark" | "roof" | "roofDark" | "lamp",
  RGB
> & Record<"west" | "sunA" | "glowA" | "moonA" | "haloA" | "windowA" | "glintA" | "crestA" | "starA" | "beamA" | "auroraA", number>

const c = (s: string): RGB => [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)]

export const HOURS = {
  dawn: {
    zenith: c("0d1536"), high: c("33457f"), low: c("b98bb0"), horizon: c("ffcdb4"),
    cloud: c("6a6596"), cloudLit: c("ffc3b8"),
    sun: c("ffd9c8"), sunLow: c("ffd9c8"), glow: c("ffb7a6"), moon: c("fff0e2"), mare: c("e8c4c0"), halo: c("ffd9d0"),
    city: c("7d6f9c"), window: c("ffe2ae"),
    far: c("c39ab4"), mid: c("7079ab"), near: c("3b5789"), shore: c("3f6f93"), crest: c("ffd6cc"), trough: c("2b3f72"), glint: c("ffe9dc"),
    foam: c("ffeae4"), wet: c("6d6386"), sandDark: c("8d7787"), sand: c("cfa99c"),
    duneDark: c("4f486e"), dune: c("b08e98"), grass: c("2f3a50"), grassTip: c("8d9a80"),
    stone: c("a898b0"), stoneDark: c("3f4068"), iron: c("2b2b4c"), ironLit: c("8a7c9c"),
    light: c("d6bcc4"), wall: c("f3dcd8"), wallDark: c("7d759c"), roof: c("c4504e"), roofDark: c("6e2f4b"), lamp: c("fff1c4"),
    west: 0, sunA: 0, glowA: 0.2, moonA: 0.7, haloA: 0.08, windowA: 0.5, glintA: 0.55, crestA: 0.6, starA: 0.25, beamA: 0.18, auroraA: 0
  },
  day: {
    zenith: c("0b3f86"), high: c("2b83cc"), low: c("86c6ea"), horizon: c("dcf0f4"),
    cloud: c("b9d4e6"), cloudLit: c("ffffff"),
    sun: c("ffffff"), sunLow: c("ffffff"), glow: c("ffffff"), moon: c("ffffff"), mare: c("a4c8ea"), halo: c("ffffff"),
    city: c("8fb2cc"), window: c("b4cfe0"),
    far: c("3d86bd"), mid: c("2173ae"), near: c("1a86a8"), shore: c("4fb8b2"), crest: c("c9f1f2"), trough: c("125a92"), glint: c("f4ffff"),
    foam: c("ffffff"), wet: c("b39a72"), sandDark: c("cdb07e"), sand: c("f3dfae"),
    duneDark: c("b0915f"), dune: c("f0d9a2"), grass: c("3f6a35"), grassTip: c("b4c46a"),
    stone: c("d5d6cc"), stoneDark: c("6d7f8b"), iron: c("33434f"), ironLit: c("8496a0"),
    light: c("fff8ec"), wall: c("fffaf0"), wallDark: c("a9bccb"), roof: c("d8372b"), roofDark: c("94221f"), lamp: c("e8f4f4"),
    west: 0, sunA: 0, glowA: 0.06, moonA: 0.3, haloA: 0, windowA: 0.35, glintA: 0.4, crestA: 0.55, starA: 0, beamA: 0, auroraA: 0
  },
  sunset: {
    zenith: c("1a1242"), high: c("6a2a72"), low: c("e2583c"), horizon: c("ffc04f"),
    cloud: c("6e2c5e"), cloudLit: c("ffb25a"),
    sun: c("fff3b8"), sunLow: c("ff9440"), glow: c("ff8a34"), moon: c("ffffff"), mare: c("ffffff"), halo: c("ffffff"),
    city: c("4b1d47"), window: c("ffcf6a"),
    far: c("e8894a"), mid: c("9a4a68"), near: c("43366f"), shore: c("2d3a68"), crest: c("ffc27a"), trough: c("2c1f52"), glint: c("ffe58a"),
    foam: c("ffe0bd"), wet: c("7a4456"), sandDark: c("7c4a52"), sand: c("dc9a62"),
    duneDark: c("4d2a4c"), dune: c("dd8f58"), grass: c("241a36"), grassTip: c("b8803e"),
    stone: c("b86a58"), stoneDark: c("341f44"), iron: c("1c1230"), ironLit: c("a85a4a"),
    light: c("f0b08c"), wall: c("ffd09a"), wallDark: c("6b3c66"), roof: c("d83a2c"), roofDark: c("6a1b36"), lamp: c("fff0a8"),
    west: 1, sunA: 1, glowA: 0.36, moonA: 0, haloA: 0, windowA: 0.55, glintA: 0.1, crestA: 0.75, starA: 0.1, beamA: 0.12, auroraA: 0
  },
  dusk: {
    zenith: c("090b2c"), high: c("221f60"), low: c("6e3380"), horizon: c("ef6f62"),
    cloud: c("2a2154"), cloudLit: c("d4567a"),
    sun: c("ff8a66"), sunLow: c("ff8a66"), glow: c("ff7a5c"), moon: c("f6d3cb"), mare: c("cf9fae"), halo: c("e8a0b8"),
    city: c("2e1c4c"), window: c("ffd27a"),
    far: c("a24d78"), mid: c("4a2f74"), near: c("1d2452"), shore: c("182a50"), crest: c("e88a92"), trough: c("121540"), glint: c("ff9a86"),
    foam: c("d8bed2"), wet: c("33284e"), sandDark: c("3a2e50"), sand: c("7a5a72"),
    duneDark: c("1d1838"), dune: c("6b4a68"), grass: c("0e0c22"), grassTip: c("5a4a5c"),
    stone: c("6a4e74"), stoneDark: c("17142f"), iron: c("0c0a1e"), ironLit: c("5c426a"),
    light: c("8a6c92"), wall: c("b893b0"), wallDark: c("3a2f5c"), roof: c("8f2c42"), roofDark: c("3c1536"), lamp: c("fff0b0"),
    west: 1, sunA: 0, glowA: 0.24, moonA: 0.92, haloA: 0.12, windowA: 0.95, glintA: 0.7, crestA: 0.55, starA: 0.6, beamA: 0.42, auroraA: 0.7
  },
  night: {
    zenith: c("03061a"), high: c("081434"), low: c("10305c"), horizon: c("245a80"),
    cloud: c("0d1f42"), cloudLit: c("3b6c92"),
    sun: c("3f7fa8"), sunLow: c("3f7fa8"), glow: c("4a86b4"), moon: c("fbf7e2"), mare: c("cfcab4"), halo: c("8fc0dc"),
    city: c("0a1a38"), window: c("ffcf74"),
    far: c("1f4f78"), mid: c("0f3056"), near: c("081d3c"), shore: c("0c2a44"), crest: c("5d9cc2"), trough: c("050f28"), glint: c("f2f0d4"),
    foam: c("b4d4e4"), wet: c("142640"), sandDark: c("1a2840"), sand: c("46566e"),
    duneDark: c("0a142a"), dune: c("3f526c"), grass: c("050a18"), grassTip: c("3c5560"),
    stone: c("3e5876"), stoneDark: c("0a1630"), iron: c("040916"), ironLit: c("34506c"),
    light: c("6b86a8"), wall: c("93adc2"), wallDark: c("223a5a"), roof: c("6c2434"), roofDark: c("2a1026"), lamp: c("fff4d6"),
    west: 1, sunA: 0, glowA: 0.14, moonA: 1, haloA: 0.17, windowA: 1, glintA: 0.95, crestA: 0.5, starA: 1, beamA: 0.5, auroraA: 1
  }
} as const satisfies Record<string, Hour>
export type HourName = keyof typeof HOURS

export const mixHours = (a: Hour, b: Hour, t: number): Hour => {
  if (t <= 0) return a
  if (t >= 1) return b
  const out = {} as Record<string, unknown>
  for (const k of Object.keys(a) as (keyof Hour)[]) {
    const x = a[k] as RGB | number, y = b[k] as RGB | number
    // A sun on its way in or out keeps the color of the hour it shines in.
    const own = (k === "sun" || k === "sunLow") && a.sunA + b.sunA > 0
    const u = own ? (t * b.sunA) / ((1 - t) * a.sunA + t * b.sunA) : t
    out[k] = typeof x === "number" ? lerp(x, y as number, t) : x.map((v, i) => lerp(v, (y as RGB)[i]!, u))
  }
  return out as Hour
}

// Sunrise and sunset at Michigan City, at the south end of the lake, in hours after midnight UTC
// (the usual low-precision solar formula, good to a couple of minutes).
const LAT = 41.72, LON = -86.91
export const sunTimes = (now: Date) => {
  const day = (Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - Date.UTC(now.getUTCFullYear(), 0, 1)) / 864e5
  const g = (2 * Math.PI * (day + 0.5)) / 365
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g))
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
  const lat = (LAT * Math.PI) / 180
  const ha = (Math.acos(Math.cos((90.833 * Math.PI) / 180) / (Math.cos(lat) * Math.cos(dec)) - Math.tan(lat) * Math.tan(dec)) * 180) / Math.PI
  const noon = 12 - LON / 15 - eq / 60
  return { rise: noon - ha / 15, set: noon + ha / 15 }
}

// Where on the horizon the sun goes down today, in degrees from north.
export const sunsetBearing = (now: Date) => {
  const day = (Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - Date.UTC(now.getUTCFullYear(), 0, 1)) / 864e5
  const g = (2 * Math.PI * (day + 0.5)) / 365
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
  const lat = (LAT * Math.PI) / 180, up = (-0.833 * Math.PI) / 180
  return 360 - (Math.acos((Math.sin(dec) - Math.sin(lat) * Math.sin(up)) / (Math.cos(lat) * Math.cos(up))) * 180) / Math.PI
}

// The colors at the lake right now.
export const hourAt = (now: Date): Hour => {
  const { rise, set } = sunTimes(now)
  let u = now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600
  // Put the clock on the same day as this sunrise.
  while (u < rise - 6) u += 24
  while (u >= rise + 18) u -= 24
  const keys: [number, HourName][] = [
    [rise - 1.6, "night"], [rise - 0.3, "dawn"], [rise + 0.2, "dawn"], [rise + 1.5, "day"],
    [set - 2, "day"], [set - 0.5, "sunset"], [set, "sunset"], [set + 0.45, "dusk"], [set + 0.7, "dusk"], [set + 1.7, "night"]
  ]
  if (u <= keys[0]![0] || u >= keys.at(-1)![0]) return HOURS.night
  for (let i = 1; i < keys.length; i++) {
    const [b, to] = keys[i]!
    if (u > b) continue
    const [a, from] = keys[i - 1]!
    const hour = mixHours(HOURS[from], HOURS[to], (u - a) / (b - a))
    // The sun is up or it isn't: it spends little of the evening see-through.
    const up = clamp((hour.sunA - 0.45) / 0.3)
    return { ...hour, sunA: up * up * (3 - 2 * up) }
  }
  return HOURS.night
}

// ---------------------------------------------------------------------- frames

export type Frame = {
  place?: Place["name"] // which view these colors are for, the raft when left out
  hour: Hour // the colors of the time of day
  waves: number // steps the waves have run (16 to a cycle)
  bend?: number // how much the water bends its reflections, where a GPU draws it; 1 when left out
  surf: number // the slow swell running out from the raft, a whole number each
  beam: number // turns of the lamp
  wheel: number // steps of the ferris wheel (12 to a turn of its colors)
  sway: number // the boats' rock, in half beats
  sail: number // how far through a round of passing boats, 0 to 1, then again
  drift: number // seconds, for the stars' twinkle and the windows
  aurora: number // 0 off, 1 full
  curtain: number // steps the aurora's folds have run (32 to a cycle)
  ramp: Float32Array | null // the aurora's colors, r g b in a loop
  low: number // music, 0 to 1 each: kick, snare, hat
  mid: number
  high: number
  crowd?: Crowd // what the people on the party boat are up to
  party?: number // where that boat is, in units from the left, when it isn't on its round
  heat: number // how warm the rack's tubes have got, 0 to 1
  dark: number // how far the trans gate dims the rack's lamps, 0 to 1
}

export const pal = new Float32Array(COLORS * 3)
export const words = new Uint32Array(COLORS)
export const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const pack = (r: number, g: number, b: number) =>
  ((255 << 24) | (Math.min(255, b) << 16) | (Math.min(255, g) << 8) | Math.min(255, r)) >>> 0
const set = (i: number, v: RGB) => pal.set(v, i * 3)
export const loop = (a: number, n: number) => ((a % n) + n) % n
export const near = (a: number, b: number, n: number) => {
  const d = Math.abs(loop(a - b, n))
  return Math.min(d, n - d)
}
const BLACK: RGB = [0, 0, 0]

// A color from a looping r, g, b ramp, at a place from 0 to 1.
export const rampAt = (ramp: Float32Array, at: number): RGB => {
  const n = ramp.length / 3
  const j = Math.floor(loop(at, 1) * n) * 3
  return [ramp[j]!, ramp[j + 1]!, ramp[j + 2]!]
}

export const buildColors = (f: Frame) => {
  const o = f.hour

  // Sky, out of the page's black.
  const stops: [number, RGB][] = [[0, BLACK], [0.34, o.zenith], [0.66, o.high], [0.88, o.low], [1, o.horizon]]
  for (let i = 0; i < SKY_N; i++) {
    const v = i / (SKY_N - 1)
    let k = 1
    while (k < stops.length - 1 && v > stops[k]![0]) k++
    const [a, ca] = stops[k - 1]!, [b, cb] = stops[k]!
    set(SKY + i, mix(ca, cb, clamp((v - a) / (b - a))))
  }
  for (let i = 0; i < CLOUD_N; i++) set(CLOUD + i, mix(o.cloud, o.cloudLit, (i / (CLOUD_N - 1)) ** 1.2))

  // The aurora's own color, laid along the shoulders of the waves.
  const sheen = clamp(f.aurora * o.auroraA) * 0.42
  const north: RGB = f.ramp ? rampAt(f.ramp, f.curtain / 64) : [60, 230, 150]

  // City. Some windows keep their own hours; the rest climb with the music,
  // one band to a tower: kick, snare, hat.
  set(CITY, o.city)
  set(CITY + 1, mix(o.city, o.horizon, 0.13))
  set(CITY + 2, mix(o.city, o.low, 0.42))
  // Nearer walls: brick and stone, less of the haze.
  const brick = mix(o.city, o.duneDark, 0.6)
  set(BLOCK, mix(brick, o.trough, 0.12))
  set(BLOCK + 1, mix(brick, o.dune, 0.3))
  set(BLOCK + 2, mix(brick, o.low, 0.42))
  const steel = mix(o.city, o.iron, f.place === "beach" ? 0.5 : 0.74)
  set(STEEL, steel)
  set(STEEL + 1, mix(steel, o.city, 0.42))
  set(STEEL + 2, mix(steel, o.low, 0.42))
  for (let i = 0; i < 6; i++) {
    const v = o.windowA * (0.5 + 0.14 * Math.sin(f.drift * (0.23 + i * 0.07) + i * 2.1))
    // By day the glass is a little darker than the walls.
    set(PANES + i, mix(mix(o.city, o.trough, 0.2 * (1 - o.windowA)), i === 5 ? mix(o.window, [255, 255, 255], 0.4) : o.window, v))
  }
  const heard = [f.low, f.mid, f.high]
  for (let b = 0; b < 3; b++) {
    for (let i = 0; i < METER_N; i++) {
      const rise = clamp(heard[b]! * (METER_N + 1.5) - i)
      const own = 0.14 + 0.2 * hash(i, b, 120)
      const color = mix(o.window, north, i / METER_N)
      set(METER + b * METER_N + i, mix(mix(o.city, o.trough, 0.2 * (1 - o.windowA)), color, clamp(o.windowA * own + rise * (0.35 + 0.65 * o.windowA))))
    }
  }
  for (let i = 0; i < WHEEL_N; i++) {
    const v = Math.exp(-((near(i, f.wheel, WHEEL_N) / 1.6) ** 2)) + 0.8 * Math.exp(-((near(i, f.wheel + 6, WHEEL_N) / 1.6) ** 2))
    set(WHEEL + i, mix(mix(o.city, o.horizon, 0.3), mix(o.window, north, 0.35 + 0.35 * Math.sin(i)), clamp(o.windowA * (0.25 + v))))
  }
  for (let i = 0; i < 2; i++) set(BEACON + i, mix(o.city, [255, 74, 60], clamp(0.2 + 0.8 * Math.max(0, Math.sin(f.drift * 2.1 + i * Math.PI)) ** 2)))
  for (let i = 0; i < STREAK_N; i++) {
    const v = Math.max(0, Math.sin((2 * Math.PI * (i + f.waves)) / STREAK_N)) ** 1.5
    set(STREAK + i, mix(mix(o.mid, o.trough, 0.35), mix(o.window, north, sheen * 0.8), clamp(o.windowA * (0.12 + 0.55 * v) + 0.2 * f.low * v)))
  }

  // Water: a thin bright crest, a shoulder, a dark trough.
  const zones = [o.far, o.mid, o.near, o.shore]
  for (let z = 0; z < ZONES; z++) {
    for (let i = 0; i < CYCLE; i++) {
      const crest = Math.exp(-((near(i, f.waves, CYCLE) / 1.25) ** 2))
      const shoulder = Math.exp(-((near(i, f.waves + 2.6, CYCLE) / 2.6) ** 2))
      const trough = Math.exp(-((near(i, f.waves - 5, CYCLE) / 3) ** 2))
      let v = mix(zones[z]!, o.trough, 0.62 * trough)
      v = mix(v, z ? zones[z - 1]! : o.horizon, 0.45 * shoulder)
      v = mix(v, north, sheen * shoulder * (0.75 - 0.15 * z))
      set(WATER + z * CYCLE + i, mix(v, mix(o.crest, north, sheen * 0.8), o.crestA * crest * (0.62 + 0.14 * z)))
      // The path of light flickers faster than the waves it lies on.
      const g = Math.exp(-((near(i, f.waves * 2, CYCLE) / 2.3) ** 2)) + 0.55 * Math.exp(-((near(i, f.waves * 2 + 7, CYCLE) / 1.6) ** 2))
      const lit = o.glintA * clamp(g * (1 - 0.1 * z) + 0.16 + 0.5 * f.high * g + 0.2 * f.low)
      set(GLINT + z * CYCLE + i, mix(v, o.glint, clamp(lit)))
    }
  }

  // The rig, in the light of the hour, and warmer on its top edges.
  const lit = (v: RGB, up = 0): RGB => {
    const l = (k: 0 | 1 | 2) => v[k] * (o.light[k] / 255)
    return mix([l(0), l(1), l(2)], o.horizon, up)
  }
  const shades = (at: number, list: RGB[], up = 0) => list.forEach((v, i) => set(at + i, lit(v, up * (i / Math.max(1, list.length - 1)))))

  if (f.place === "beach") {
    // Surf. Entries are contours, from out in the water to the top of the wash.
    // A line of foam comes in along them, runs up the sand and drains back.
    const edge = SURF_N - 14 // the contour of the still waterline
    const wash = loop(f.surf, 1)
    for (let i = 0; i < SURF_N; i++) {
      const out = i - edge
      const sandy = mix(o.wet, o.sandDark, clamp((out - 6) / 9))
      // The next wave on its way in, still among the waves.
      const incoming = -20 + 20 * wash
      // This one: up quickly, back slowly.
      const reach = wash < 0.34 ? 11.5 * Math.sin((wash / 0.34) * (Math.PI / 2)) : 11.5 * (1 - smooth((wash - 0.34) / 0.66)) - 1.5 * wash
      const under = clamp(reach - out + 0.5)
      let v = out < 0 ? mix(o.shore, o.near, clamp(-out / 24) * 0.7) : mix(sandy, o.shore, under * clamp(0.72 - out * 0.035))
      // Wet sand keeps a shine until the next wave.
      if (out >= 0) v = mix(v, o.horizon, 0.16 * (1 - under) * clamp(1 - out / 12))
      const front = Math.exp(-(((out - reach) / (wash < 0.34 ? 1.5 : 1.05)) ** 2)) * (wash < 0.34 ? 1 : 0.85 - 0.6 * wash)
      const roll = Math.exp(-(((out - incoming) / (1 + wash * 0.9)) ** 2)) * (0.25 + 0.75 * wash)
      const roll2 = 0.3 * Math.exp(-(((out + 17 - 8 * wash) / 0.9) ** 2)) * wash
      set(SURF + i, mix(v, o.foam, clamp(front + roll + roll2) * (0.9 + 0.1 * f.low)))
      // The net of foam shows where the wash has been, and thins as it drains.
      if (out >= -2 && out < LACE_N - 2) {
        const net = clamp(under + 0.4 * (1 - under)) * (wash < 0.34 ? 0.35 + wash * 1.3 : 0.8 * (1 - (wash - 0.34) / 0.66) ** 1.3)
        set(LACE + out + 2, mix(v, o.foam, clamp(Math.max(front, net * 0.85))))
      }
    }
    for (let i = 0; i < SAND_N; i++) set(SAND + i, mix(o.sandDark, o.sand, i / (SAND_N - 1)))
  } else {
    // Rings on the water, by how far from the raft they are. One runs out every
    // two beats, and a slow one with the swell.
    const calm = mix(o.near, o.trough, 0.34)
    for (let i = 0; i < RING_N; i++) {
      const ring = (at: number, wide: number) => Math.exp(-(((i - at * RING_N) / wide) ** 2)) * (1 - at)
      const beat = ring(loop(f.sway / 2, 1), 1.5) * (0.16 + 0.84 * clamp(f.aurora)), swell = 0.3 * ring(loop(f.surf, 1), 2.4)
      set(RING + i, mix(calm, mix(o.crest, north, sheen), clamp(beat + swell) * (0.45 + 0.4 * o.crestA)))
    }
    // The deck is weathered timber, warmer where it is worn.
    for (let i = 0; i < SAND_N; i++) set(SAND + i, mix(mix(o.sandDark, lit([70, 50, 42]), 0.72), mix(o.sand, lit([204, 172, 138]), 0.62), i / (SAND_N - 1)))
    // The raft drops on the kick and the lake climbs its barrels.
    const deep = 1.5 + 0.7 * Math.sin(Math.PI * f.sway) + 2.7 * f.low * clamp(f.aurora)
    for (let i = 0; i < HULL_N; i++) {
      const row = i % (HULL_N / 2), shade = i >= HULL_N / 2 ? 0.45 : 1
      const drum = lit([58 * shade, 92 * shade, 150 * shade]), above = row + 0.5 - deep
      set(HULL + i, above < -0.55 ? mix(calm, o.trough, 0.35) : above < 0.45 ? mix(calm, o.foam, 0.62) : mix(drum, [0, 0, 0], above < 1.6 ? 0.32 : 0.1))
    }
    // Its lamps, chasing round the edge, and their light on the water.
    for (let i = 0; i < NEON_N; i++) {
      const own: RGB = [150 + 105 * Math.sin(i * 0.52), 90 + 80 * Math.sin(i * 0.52 + 2.4), 170 + 85 * Math.sin(i * 0.52 + 4.4)]
      const color = f.ramp ? rampAt(f.ramp, i / NEON_N + f.curtain / 64) : own
      const chase = Math.max(0, Math.sin(2 * Math.PI * ((2 * i) / NEON_N - f.waves / CYCLE))) ** 1.5
      const b = clamp((0.3 + 0.5 * chase) * (0.55 + 0.45 * f.aurora) + 0.5 * f.low * f.aurora) * (1 - f.dark)
      set(NEON + i, mix(lit([60, 58, 70]), mix(color, [255, 255, 255], 0.3 * b), clamp(b * (0.35 + 0.75 * o.windowA))))
      set(NEON + NEON_N + i, mix(calm, color, clamp(b * 0.85 * (o.windowA - 0.3))))
    }
  }

  for (let i = 0; i < DUNE_N; i++) set(DUNE + i, mix(o.duneDark, o.dune, i / (DUNE_N - 1)))
  for (let i = 0; i < GRASS_N; i++) {
    const gust = 0.16 * Math.max(0, Math.sin(f.drift * 1.1 - i * 0.9))
    set(GRASS + i, mix(o.grass, o.grassTip, clamp((i / (GRASS_N - 1)) ** 1.3 + gust * (i / GRASS_N))))
  }
  set(PIER, o.stone)
  set(PIER + 1, mix(o.stoneDark, o.stone, 0.45))
  set(PIER + 2, mix(o.stoneDark, o.stone, 0.18))
  set(PIER + 3, o.stoneDark)
  set(PIER + 4, o.iron)
  set(PIER + 5, o.ironLit)

  // The lamp flares as it turns to face us.
  const flash = Math.max(0, Math.cos(2 * Math.PI * f.beam)) ** 14
  const lamp = o.beamA * clamp(0.35 + flash + 0.4 * f.low)
  set(HOUSE, o.wall)
  set(HOUSE + 1, mix(o.wallDark, o.wall, 0.55))
  set(HOUSE + 2, o.wallDark)
  set(HOUSE + 3, o.roof)
  set(HOUSE + 4, mix(o.roofDark, o.roof, 0.6))
  set(HOUSE + 5, o.roofDark)
  set(HOUSE + 6, o.stoneDark)
  set(HOUSE + 7, mix(o.stoneDark, o.window, o.windowA * 0.85))
  set(HOUSE + 8, o.iron)
  if (f.place !== "beach") {
    // Off the city the same entries are its brick, its floodlit stone, and the
    // red sign on the Drake.
    const tan = mix(mix(o.city, o.dune, 0.42), o.roof, 0.1)
    set(HOUSE, mix(tan, o.trough, 0.3))
    set(HOUSE + 1, mix(tan, o.low, 0.16))
    set(HOUSE + 2, mix(tan, o.horizon, 0.4))
    for (let i = 0; i < 3; i++) set(HOUSE + 3 + i, mix(mix(o.wallDark, o.wall, 0.3 + 0.35 * i), [255, 236, 204], o.windowA * (0.12 + 0.3 * i)))
    set(HOUSE + 6, mix(mix(o.city, o.roof, 0.7), [255, 92, 112], clamp(o.windowA * 1.1)))
    // Traffic: white lamps coming, red ones going.
    for (let i = 0; i < WHEEL_N; i++) {
      const v = Math.exp(-((near(i % 6, loop(f.wheel, 6), 6) / 0.8) ** 2))
      set(WHEEL + i, mix(mix(o.stoneDark, o.stone, 0.12), i < 6 ? [255, 240, 206] : [255, 62, 48], clamp((0.18 + 0.82 * o.windowA) * v)))
    }
  }
  set(LAMP, mix(mix(o.stoneDark, o.lamp, 0.45), o.lamp, clamp(lamp * 1.8)))
  for (let k = 0; k < 2; k++) {
    const flick = 0.5 + 0.5 * Math.sin((Math.PI * f.waves) / 4 + k * 2.6)
    set(LAMP + 1 + k, mix(f.place === "beach" ? (k ? o.near : o.mid) : k ? o.mid : o.far, o.lamp, clamp(o.beamA * (0.18 + 0.28 * flick + 0.75 * flash))))
  }

  shades(FLOAT, [[146, 36, 92], [226, 82, 136], [252, 134, 172], [255, 198, 214]], 0.1)
  shades(WOOD, [[58, 30, 26], [112, 62, 46], [142, 82, 58], [186, 118, 82], [226, 160, 112]], 0.22)
  shades(BLACKS, [[12, 11, 18], [30, 28, 38], [40, 38, 50], [70, 68, 84]], 0.06)
  shades(GREY, [[52, 50, 66], [88, 84, 104], [120, 116, 136], [164, 160, 176], [206, 200, 210]], 0.14)
  shades(NAVY, [[24, 32, 62], [44, 60, 108], [92, 116, 172]], 0.1)
  shades(SILVER, [[128, 124, 134], [190, 184, 184], [240, 236, 228]], 0.1)

  // Woofers: the cone sinks and a bright rim runs out from the middle.
  const push = clamp(f.low)
  for (let i = 0; i < CONE_N; i++) {
    const t = i / (CONE_N - 1)
    const base = i < 3 ? 46 + i * 8 : i > CONE_N - 3 ? 104 : 62 + 30 * Math.sin(t * Math.PI) - (i % 3 === 0 ? 14 : 0)
    const ring = push * Math.exp(-(((t - 0.1 - 0.95 * (1 - push)) / 0.16) ** 2))
    const v = lit([base, base * 0.95, base * 1.12])
    const sunk = mix(v, [10, 8, 16], push * 0.5 * (1 - t))
    set(CONE + i, mix(sunk, mix(north, [255, 255, 255], 0.35), clamp(ring * 1.1)))
  }
  // Rack. Its lamps are their own light, a little brighter after dark.
  const glowing = (0.62 + 0.38 * f.aurora) * (1 - f.dark)
  const led = clamp(0.1 + 0.6 * f.low + 0.5 * f.mid) * LED_N
  for (let i = 0; i < LED_N; i++) {
    const color: RGB = i > 5 ? [255, 84, 70] : i > 3 ? [255, 200, 80] : [96, 240, 140]
    set(LED + i, mix([30, 26, 38], color, clamp(led - i) * glowing + (i ? 0 : 0.35)))
  }
  // The tubes warm up over a loud stretch, and take their time cooling.
  set(TUBE, mix([70, 26, 18], [255, 132 + 40 * f.heat, 46 + 40 * f.heat], clamp(glowing * (0.42 + 0.3 * f.low + 0.34 * f.heat + 0.06 * Math.sin(f.drift * 7)))))
  set(TUBE + 1, mix([110, 50, 30], [255, 226, 160 + 60 * f.heat], clamp(glowing * (0.5 + 0.35 * f.low + 0.3 * f.heat))))

  set(VOID, BLACK)
  for (let i = 0; i < DIM_N; i++) set(DIM + i, mix(mix(o.city, o.duneDark, 0.4), BLACK, [0.42, 0.62, 0.78, 0.9][i]!))

  for (let i = 0; i < COLORS; i++) words[i] = pack(pal[i * 3]!, pal[i * 3 + 1]!, pal[i * 3 + 2]!)
}

// Lamp light by shell: longest side on, nothing as it points at us or away.
export const beamLight = (f: Frame) => {
  const o = f.hour
  const swing = Math.sin(2 * Math.PI * f.beam)
  const flash = Math.max(0, Math.cos(2 * Math.PI * f.beam)) ** 14
  const shell = new Float32Array(33)
  for (let k = 0; k < 16; k++) {
    const reach = Math.abs(swing) * 16
    const a = clamp((reach - k) / 3) * (1 - k / 16) ** 2 * (0.35 + 0.3 * Math.abs(swing))
    const halo = k < 2 ? flash * (0.8 - k * 0.35) : 0
    shell[1 + k] = o.beamA * Math.max(swing > 0 ? a : 0, halo) * (1 + 0.5 * f.low)
    shell[17 + k] = o.beamA * Math.max(swing < 0 ? a : 0, halo) * (1 + 0.5 * f.low)
  }
  return shell
}

// The aurora: color and strength for each fold and brightness step.
export const auroraLight = (f: Frame) => {
  const curtain = f.aurora * f.hour.auroraA
  const cur = new Float32Array(256 * 3)
  if (curtain > 0.01) {
    for (let p = 0; p < 32; p++) {
      const q = loop(p - f.curtain, 32) / 32
      // Two bright folds travel along; the kick swells all of it.
      const fold = 0.42 + 0.6 * Math.max(0, Math.sin(2 * Math.PI * q)) ** 2 + 0.35 * Math.max(0, Math.sin(4 * Math.PI * q + 1)) ** 3
      const gain = curtain * fold * (0.62 + 0.5 * f.low + 0.15 * f.mid)
      for (let k = 1; k < 8; k++) {
        const at = (p * 8 + k) * 3
        // Colors run along the folds and turn with height, green to violet
        // when there is no cover to take them from.
        const [r, g, b] = f.ramp ? rampAt(f.ramp, q * 0.5 + (7 - k) * 0.035) : mix([140, 70, 255], [60, 255, 160], clamp(k / 5))
        const a = (k / 7) ** 1.25 * gain * 1.05
        cur[at] = r * a
        cur[at + 1] = g * a
        cur[at + 2] = b * a
      }
    }
  }
  return cur
}

// Draw one frame as 32-bit RGBA words (little-endian, as ImageData reads them).
export const renderScene = (s: Scene, given: Frame, dst: Uint32Array) => {
  const f = { ...given, place: s.place }
  buildColors(f)
  const o = f.hour
  const { px, sky, sun, moon, beam, aurora } = s
  for (let i = 0; i < px.length; i++) dst[i] = words[px[i]!]!

  const night = o.starA
  // The kick warms the horizon behind the towers.
  const glow = o.glowA * (1 + 0.5 * f.low * f.aurora)
  const curtain = f.aurora * o.auroraA

  const shell = beamLight(f)
  const cur = auroraLight(f)

  const end = s.w * HORIZON
  const { split } = s.spot, west = split < 0 ? 1 : o.west
  for (let i = 0; i < end; i++) {
    const at = sky[i]
    if (!at) continue
    const e = px[i]! * 3
    let r = pal[e]!, g = pal[e + 1]!, b = pal[e + 2]!
    let touched = false
    const au = aurora[i]
    if (au && curtain > 0.01) {
      const j = au * 3
      const veil = at === 2 ? 0.45 : 1
      r += cur[j]! * veil
      g += cur[j + 1]! * veil
      b += cur[j + 2]! * veil
      touched = true
    }
    const thin = at === 2 ? 0.4 : 1 // clouds pass in front
    const d = sun[i]!
    // The sun comes up over the lake and goes down behind the city.
    // Only the glow comes up out there: the disc itself shows in the evening.
    const east = i % s.w < split
    const side = east ? 1 - west : west, disc = east ? 0 : o.sunA * side
    if (d && glow > 0.01) {
      const a = glow * side * (d < 7 ? 1 - disc : (1 - (d - 7) / 7.5) ** 1.6)
      r += o.glow[0] * a
      g += o.glow[1] * a
      b += o.glow[2] * a
      touched = true
    }
    if (d && d < 7 && disc > 0.01) {
      const t = at === 2 ? 1 : (d - 1) / 5
      r = lerp(r, lerp(o.sun[0], o.sunLow[0], t), disc * thin)
      g = lerp(g, lerp(o.sun[1], o.sunLow[1], t), disc * thin)
      b = lerp(b, lerp(o.sun[2], o.sunLow[2], t), disc * thin)
      touched = true
    }
    const e2 = moon[i]!
    if (e2 >= 7 && o.haloA > 0.01) {
      const a = o.haloA * (1 - (e2 - 7) / 7.5) ** 1.6
      r += o.halo[0] * a
      g += o.halo[1] * a
      b += o.halo[2] * a
      touched = true
    } else if (e2 && e2 < 7 && o.moonA > 0.01) {
      const v = e2 === 1 ? o.moon : o.mare
      const a = o.moonA * thin
      r = lerp(r, v[0], a)
      g = lerp(g, v[1], a)
      b = lerp(b, v[2], a)
      touched = true
    }
    const m = beam[i]
    if (m && shell[m]! > 0.01) {
      const a = shell[m]!
      r += o.lamp[0] * a
      g += o.lamp[1] * a
      b += o.lamp[2] * a
      touched = true
    }
    if (touched) dst[i] = pack(r, g, b)
  }

  if (night > 0.01) {
    for (const st of s.stars) {
      if (sky[st.at] !== 1) continue
      const tw = 0.62 + 0.38 * Math.sin(f.drift * (0.7 + (st.phase % 5) * 0.31) + st.phase)
      const a = night * (0.22 + 0.78 * st.size ** 2.2) * tw * (1 - 0.35 * curtain)
      const v = dst[st.at]!
      const r = v & 255, g = (v >> 8) & 255, b = (v >> 16) & 255
      dst[st.at] = pack(lerp(r, st.phase % 3 ? 226 : 255, a), lerp(g, 236, a), lerp(b, st.phase % 3 ? 255 : 220, a))
    }
  }

  sail(s, f, dst)
}

// Boats: the only things that really cross the picture. They take turns, with
// open water in between. `sail` runs through one round of this:
//
//   0.00 to 0.38  the party boat, left to right, close enough to see who's on it
//   0.15 to 0.21  a jet ski overtakes it, closer still
//   0.42 to 0.72  the yacht, far out
//   0.76 to 0.98  a sailboat comes back the other way
//   0.86 to 0.92  the jet ski, home again
export const BOATS = [
  { kind: "party", from: 0, to: 0.38, way: 1 },
  { kind: "ski", from: 0.15, to: 0.21, way: 1 },
  { kind: "yacht", from: 0.42, to: 0.72, way: 1 },
  { kind: "sail", from: 0.76, to: 0.98, way: -1 },
  { kind: "ski", from: 0.86, to: 0.92, way: -1 }
] as const

// Where each meets the water, in rows under the horizon.
export const LINE = { yacht: 8, party: 20, sail: 15, ski: 27 } as const

const YACHT = [
  "...............k..................",
  "...............k..................",
  "............hhhkhh................",
  ".........hhhhhhhhhhh..............",
  "........wdwdwdwdwdwww.............",
  "......hhhhhhhhhhhhhhhhhh..........",
  "....wwdwwdwwdwwdwwdwwdwwww........",
  "hhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhh",
  ".wwwwwwwwwwwwwwwwwwwwwwwwwwwwwww..",
  "..sssssssssssssssssssssssssssss...",
  "....sssssssssssssssssssssssss....."
]
// The jet ski, heading right: a rider leaning in over the bars.
const SKI = [
  "......oo......",
  "......ov......",
  ".....vvv......",
  ".....vvaa.k...",
  ".....vv..ak...",
  "....pppkkkk...",
  ".cc.ppcccccc..",
  "cccccccccccccc",
  ".wwwwwwwwwwww.",
  "..ddddddddd..."
]

type Dot = (x: number, y: number, v: RGB, a?: number) => void
type Light = { of: (v: RGB) => RGB; hull: RGB; side: RGB; low: RGB; north: RGB; night: number }

const sail = (s: Scene, f: Frame, dst: Uint32Array) => {
  const o = f.hour
  let row = 0 // where the boat being drawn meets the water, under the horizon
  const dot: Dot = (x, y, v, a = 1) => {
    x = Math.round(x)
    y = Math.round(y)
    if (x < 0 || x >= s.w || y < 0 || y >= s.h || a <= 0) return
    const at = y * s.w + x
    if (s.before[at]! >= row) return
    const q = dst[at]!
    dst[at] = pack(lerp(q & 255, v[0], a), lerp((q >> 8) & 255, v[1], a), lerp((q >> 16) & 255, v[2], a))
  }
  const of = (v: RGB): RGB => [v[0] * (o.light[0] / 255), v[1] * (o.light[1] / 255), v[2] * (o.light[2] / 255)]
  const light: Light = {
    of,
    hull: mix(of([250, 246, 238]), [255, 255, 255], 0.22),
    side: mix(of([190, 186, 200]), o.trough, 0.12),
    low: of([110, 96, 130]),
    north: f.ramp ? rampAt(f.ramp, f.curtain / 64) : [60, 230, 150],
    night: clamp(o.windowA)
  }
  const at = loop(f.sail, 1)
  // Far boats first.
  for (const kind of ["yacht", "sail", "party", "ski"] as const) {
    for (const b of BOATS) {
      const t = (at - b.from) / (b.to - b.from)
      const held = kind === "party" ? f.party : undefined
      if (b.kind !== kind || (held === undefined && (t <= 0 || t >= 1))) continue
      row = LINE[kind]
      const room = kind === "ski" || kind === "party" ? 80 : 40 // to clear the edge, wake and all
      const x = held !== undefined ? held : b.way > 0 ? lerp(-room / 2, s.w + room, t) : lerp(s.w + room / 2, -room, t)
      if (kind === "yacht") yacht(f, x, dot, light)
      else if (kind === "sail") sloop(f, x, b.way, dot, light)
      else if (kind === "party") party(f, x, dot, light)
      else ski(f, x, b.way, dot, light)
    }
  }
}

// Light and dark hull, cabin windows, party lights, and people on deck once
// there is music. `xc` is its middle.
const yacht = (f: Frame, xc: number, dot: Dot, { of, hull, side, low, north }: Light) => {
  const o = f.hour
  const long = YACHT[0]!.length
  const x0 = Math.round(xc) - (long >> 1)
  const y0 = HORIZON + 8
  const roll = Math.sin(Math.PI * f.sway) * (0.5 + 1.3 * f.aurora)
  const bob = Math.cos(2 * Math.PI * f.sway) * 0.55
  const tilt = (x: number) => Math.round(bob + (roll * (x - long / 2)) / (long / 2))
  YACHT.forEach((row, y) => {
    for (let x = 0; x < long; x++) {
      const k = row[x]
      if (k === ".") continue
      const v = k === "h" ? hull : k === "w" ? side : k === "s" ? low : k === "k" ? low : mix(low, o.window, clamp(o.windowA * 0.9 + 0.1))
      dot(x0 + x, y0 - 11 + y + tilt(x), v)
    }
  })
  // Guests, dancing in time, and a string of lights.
  if (f.aurora > 0.05) {
    for (let i = 0; i < 5; i++) {
      const x = 25 + i * 2 - (i > 2 ? 18 : 0)
      const up = Math.sin(Math.PI * (f.sway * 2 + i * 0.7)) > 0 ? 1 : 0
      const y = y0 - 11 + (x > 22 ? 6 : 4) + tilt(x) - up
      dot(x0 + x, y - 1, mix(north, [255, 220, 190], 0.4), f.aurora)
      dot(x0 + x, y, of([60, 40, 80]), f.aurora)
    }
    for (let i = 0; i < 8; i++) {
      const on = Math.floor(f.waves / 2 + i) % 3 === 0
      dot(x0 + 3 + i * 4, y0 - 4 + tilt(3 + i * 4), mix(north, [255, 240, 200], (i % 3) / 2), f.aurora * (on ? 0.95 : 0.4))
    }
  }
  // Its reflection and wake.
  for (let y = 0; y < 7; y++) {
    for (let x = 2 + y; x < long - 2 - y; x++) {
      if (hash(Math.floor((x + Math.floor(f.waves / 2)) / 2), y, 130) < 0.34 + y * 0.08) continue
      dot(x0 + x + (y & 1), y0 + y, y < 3 ? low : side, 0.42 - y * 0.045)
    }
  }
  for (let k = 0; k < 26; k++) if (hash(k + Math.floor(f.waves), 1, 131) > 0.35 + k * 0.02) dot(x0 - k, y0 - 1 + (k > 9 ? 1 : 0), o.foam, 0.6 * (1 - k / 26))
}

// A sailboat, heeling with the wind behind the beam. Its sails take the light of
// the hour; after dark with music on, they glow in the cover's colors.
const sloop = (f: Frame, xc: number, way: number, dot: Dot, { of, hull, side, low, north, night }: Light) => {
  const o = f.hour
  const y0 = HORIZON + 15
  const heel = 0.13 + 0.035 * Math.sin(Math.PI * f.sway) * (1 + f.aurora)
  const bob = Math.cos(Math.PI * f.sway) * 0.6
  // u runs forward from the mast, v up from the deck.
  const plot = (u: number, v: number, c: RGB, a = 1) => dot(xc + way * u + heel * v * 1.1, y0 - v + bob - way * u * 0.02, c, a)
  const cloth = mix(of([255, 250, 238]), [255, 255, 255], 0.12)
  const shade = mix(of([206, 196, 214]), o.trough, 0.16)
  const glow = f.aurora * night * (0.34 + 0.4 * f.mid + 0.2 * f.low)
  const bright = Math.max(...cloth)
  const tint = (c: RGB, v: number) => {
    if (glow < 0.01) return c
    const g = f.ramp ? rampAt(f.ramp, f.curtain / 64 + v / 90) : north
    const k = (Math.max(...c) / bright) ** 2.4 // keep the folds
    return mix(c, [g[0] * k, g[1] * k, g[2] * k], glow)
  }
  const TALL = 34
  for (let v = 4; v < TALL; v++) {
    const t = (v - 4) / (TALL - 4)
    // Mainsail aft of the mast, full in the middle, with a batten or two.
    const main = 14 * (1 - t) ** 0.86 + 1.4 * Math.sin(Math.PI * t)
    for (let u = 1; u < main; u++) plot(-u, v, tint(v % 9 === 0 ? shade : mix(cloth, shade, clamp(u / main) ** 1.6 * 0.75), v))
    // Jib ahead of it, lower and leaner.
    const j = (v - 3) / (TALL * 0.8)
    const jib = 12 * (1 - j)
    if (j < 1) for (let u = 2 + j * 1.5; u < jib; u++) plot(u, v, tint(mix(shade, cloth, clamp(u / jib) * 0.7), v + 12))
    plot(0, v, low)
  }
  for (let u = -14; u < 1; u++) plot(u, 3.4, low)
  // Hull: a raked bow, a white topside, a dark foot.
  for (let u = -14; u <= 15; u++) plot(u, 2, hull)
  for (let u = -14; u <= 14; u++) plot(u, 1, u % 5 === 0 && u > -9 && u < 6 ? mix(low, o.window, night) : side)
  for (let u = -13; u <= 12; u++) plot(u, 0, of([150, 58, 62]))
  for (let u = -11; u <= 9; u++) plot(u, -1, low, 0.8)
  // Someone at the tiller.
  plot(-10, 3, of([60, 80, 120]))
  plot(-10, 4, of([230, 180, 150]))
  if (night > 0.2) {
    plot(0, TALL, [255, 250, 230], night)
    plot(15, 3, [255, 90, 70], night * 0.9)
  }
  // Sails and hull again, broken up on the water.
  for (let y = 1; y < 15; y++) {
    const wide = y < 4 ? 13 : 11 * (1 - y / 17)
    const off = (hash(y, Math.floor(f.waves / 3), 132) - 0.5) * (1 + y * 0.3)
    for (let u = -wide; u < wide * 0.8; u++) {
      if (hash(Math.floor((u + 40 + Math.floor(f.waves / 2)) / 3), y, 133) < 0.38 + y * 0.03) continue
      dot(xc + way * u + off, y0 + 1 + y, tint(y < 3 ? side : cloth, y), 0.46 - y * 0.026)
    }
  }
  for (let k = 0; k < 20; k++) if (hash(k + Math.floor(f.waves), 2, 134) > 0.4 + k * 0.02) dot(xc - way * (14 + k), y0 + 1 + (k > 8 ? 1 : 0), o.foam, 0.5 * (1 - k / 20))
}

// Everyone on the party boat, as they stand and as they dance: head, arms and
// top, legs. The dancers go from one of the last three to the next on the beat.
const FOLK = {
  stand: ["..hh..", "..hh..", "..tt..", ".attd.", ".att..", "..pp..", "..pp..", "..pp.."],
  up: ["a.hh.a", "a.hh.a", ".atta.", "..tt..", "..tt..", "..pp..", ".p..p.", ".p..p."],
  left: ["a.hh..", ".ahh..", "..tta.", "..tt.a", ".tt...", ".ppp..", ".p.p..", "p..p.."],
  right: ["..hh.a", "..hha.", ".att..", "a.tt..", "...tt.", "..ppp.", "..p.p.", "..p..p"]
} as const
const MOVES = [["left", "right"], ["up", "stand"], ["up", "left"], ["right", "up"]] as const
export const TOPS: RGB[] = [[255, 92, 122], [84, 214, 255], [255, 210, 84], [172, 116, 255], [96, 236, 160], [255, 150, 72], [244, 240, 250]]
export const SKIN: RGB[] = [[240, 190, 156], [150, 98, 72], [206, 150, 112], [104, 66, 50]]
export const JEANS: RGB[] = [[92, 104, 168], [178, 168, 190], [66, 62, 96]]
export const LAMPS: RGB[] = [[255, 74, 150], [70, 200, 255], [255, 196, 74], [146, 92, 255], [70, 240, 160]]

// The party boat: two decks of people, a DJ up top, and lamps in the colors of
// the cover. It is slow and close in. With nothing playing they stand about with
// a drink under plain warm bulbs; when a deck starts, they dance to it, hop on
// its kicks, and the lamps go round.
const party = (f: Frame, xc: number, dot: Dot, { of, hull, side, low, night }: Light) => {
  const o = f.hour
  const x0 = Math.round(xc), y0 = HORIZON + 24
  const on = clamp(f.aurora)
  const rock = Math.sin((Math.PI * f.sway) / 2) * (0.35 + 0.65 * on)
  const bob = Math.cos((Math.PI * f.sway) / 2) * 0.55
  const LONG = 35 // from the middle to either end
  const plot = (u: number, v: number, c: RGB, a = 1) => dot(x0 + u, y0 - v + Math.round(bob + (rock * u) / LONG), c, a)
  const bar = (u0: number, u1: number, v: number, c: RGB, a = 1) => {
    for (let u = u0; u <= u1; u++) plot(u, v, c, a)
  }
  // One of the party's colors, from the cover if there is one.
  const hue = (i: number): RGB => (f.ramp ? mix(rampAt(f.ramp, f.curtain / 64 + i * 0.17), [255, 255, 255], 0.12) : LAMPS[loop(i, LAMPS.length)]!)
  const warm: RGB = [255, 206, 132]
  const beat = Math.floor(f.sway)
  const pulse = clamp(0.3 + 0.7 * f.low)
  // People stand in the boat's own light, so they show after dark.
  const seen = (v: RGB, tint: RGB): RGB => mix(of(v), mix(v, tint, 0.22 * on), night * (0.72 + 0.26 * on * pulse))

  // Lights over the top deck, sweeping the sky.
  if (on * night > 0.05) {
    for (let i = 0; i < 4; i++) {
      const lean = Math.sin((Math.PI * f.sway) / 4 + i * 1.7) * 0.75 + (i - 1.5) * 0.28
      const v = hue(i)
      for (let r = 2; r < 46; r++) {
        const wide = 0.7 + r * 0.075
        for (let q = -wide; q <= wide; q++) plot(-21 + i * 13 + lean * r + q, 29 + r * 0.8, v, on * night * (0.16 + 0.34 * f.low + 0.12 * f.high) * (1 - r / 46))
      }
    }
  }

  // Inside, behind the lower deck: dark by day, glowing after dark.
  const room = mix(low, o.trough, 0.45)
  for (let v = 6; v < 15; v++) {
    for (let u = -29; u <= 27; u++) {
      const glow = mix(warm, hue(Math.floor((u + 29) / 12) + beat), on)
      plot(u, v, mix(room, glow, night * (0.34 + 0.34 * on * pulse) * (0.78 + 0.22 * Math.sin(u * 0.52)) * (0.72 + 0.045 * (v - 6))))
    }
  }

  const person = (u: number, v: number, i: number, dj = false) => {
    const r = hash(i, 1, 140)
    const move = MOVES[Math.floor(r * MOVES.length)]!
    // Not everyone moves on the same beat, and a few only sway.
    const turn = loop(beat + (hash(i, 2, 140) > 0.6 ? 1 : 0), 2)
    const dancing = on > 0.25 + 0.5 * hash(i, 3, 140)
    const pose = dj ? FOLK[dancing && turn ? "up" : "stand"] : FOLK[dancing ? move[turn]! : "stand"]
    const hop = dancing ? (f.low > 0.45 && hash(i, 4, 140) > 0.35 ? 1 : 0) : 0
    const shift = dancing ? 0 : Math.sin(f.drift * 0.5 + i * 2.4) > 0.8 ? 1 : 0
    const tint = hue(i + beat)
    const top = seen(TOPS[Math.floor(hash(i, 5, 140) * TOPS.length)]!, tint)
    const skin = seen(SKIN[Math.floor(hash(i, 6, 140) * SKIN.length)]!, tint)
    const legs = seen(JEANS[Math.floor(hash(i, 7, 140) * JEANS.length)]!, tint)
    const hair = seen(hash(i, 8, 140) > 0.3 ? [46, 32, 34] : [214, 170, 96], tint)
    pose.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const k = row[x]
        if (k === ".") continue
        if (k === "d" && dj) continue
        plot(u + x - 2 + shift, v + pose.length - 1 - y + hop, k === "h" ? (y ? skin : hair) : k === "a" ? skin : k === "t" ? top : k === "p" ? legs : seen([255, 240, 190], warm))
      }
    })
  }

  // Lower deck: a crowd behind the rail, between the posts.
  for (let i = 0; i < 9; i++) person(-26 + i * 6 + Math.round((hash(i, 9, 140) - 0.5) * 2), 6, i)
  for (let u = -31; u <= 29; u += 12) for (let v = 5; v < 15; v++) plot(u, v, side)
  bar(-32, 30, 8, side, 0.85)

  // Top deck: its floor, the crowd, then the DJ under a small roof at the front.
  bar(-32, 30, 15, hull)
  bar(-32, 30, 14, side)
  for (let i = 0; i < 7; i++) person(-27 + i * 6 + Math.round((hash(i, 9, 141) - 0.5) * 2), 16, i + 20)
  person(21, 17, 40, true)
  const booth = mix(of([52, 44, 72]), hue(beat), on * night * (0.25 + 0.5 * f.low))
  for (let v = 16; v < 20; v++) bar(17, 26, v, v === 19 ? side : booth)
  for (const u of [14, 28]) {
    for (let v = 16; v < 22; v++) bar(u - 1, u + 1, v, of([34, 30, 44]))
    // The speakers' cones, on the kick.
    for (const v of [17, 20]) plot(u, v, mix(of([110, 104, 122]), hue(1), on * f.low))
  }
  bar(-32, 12, 18, side, 0.7)
  for (let u = -32; u <= 12; u += 4) plot(u, 17, side, 0.8)
  for (const u of [-32, -9, 13, 30]) for (let v = 16; v < 29; v++) plot(u, v, low)
  bar(13, 30, 27, mix(of([255, 120, 92]), hue(0), on * night * 0.6))
  bar(13, 30, 28, hull)

  // Bulbs strung between the masts: plain and steady, or running with the beat.
  for (let u = -31; u < 13; u++) {
    const span = u < -9 ? (u + 32) / 23 : (u + 9) / 22
    const v = 28 - 3.4 * 4 * span * (1 - span) * 0.8
    if (loop(u, 3)) {
      plot(u, v, low, 0.55)
      continue
    }
    const i = Math.round((u + 32) / 3)
    const lit = loop(i - beat, 3) === 0 ? 1 : 0.45
    plot(u, v - 0.6, mix(mix(low, warm, 0.35 + 0.65 * night), hue(i), on * 0.85), 1 - 0.55 * on * (1 - lit))
  }
  // Chicago's flag at the stern.
  for (let u = 1; u < 10; u++) for (let v = 0; v < 7; v++) {
    const star = v === 3 && u % 2 === 0
    plot(-32 - u, 34 - v + Math.round(Math.sin(f.drift * 4 - u * 0.8) * 0.6), of(star ? [226, 24, 48] : v === 1 || v === 5 ? [120, 200, 240] : [250, 246, 240]))
  }

  // Hull: a raked bow, a stripe that glows, a dark foot.
  bar(-LONG + 1, LONG - 3, 5, hull)
  for (let v = 1; v < 5; v++) bar(-LONG + 1, LONG - 5 + v, v, v === 4 ? hull : v === 3 ? mix(of([232, 74, 92]), hue(beat), on * night * (0.55 + 0.45 * f.low)) : v === 2 ? hull : side)
  bar(-LONG + 2, LONG - 6, 0, low)
  if (night > 0.2) {
    plot(LONG - 3, 6, [120, 255, 150], night * 0.9)
    plot(-LONG + 1, 6, [255, 250, 230], night)
  }

  // Its colors on the water, broken into dashes, and a lazy wake.
  for (let y = 1; y < 17; y++) {
    const wide = LONG - 3 - y * 0.6
    for (let u = -wide; u < wide; u++) {
      const cell = Math.floor((u + 60 + Math.floor(f.waves / 2) * (y & 1 ? 1 : -1)) / 3)
      if (hash(cell, y, 142) < 0.36 + y * 0.03) continue
      const lamp = mix(warm, hue(Math.floor((u + LONG) / 12) + beat), on)
      dot(x0 + u, y0 + y, y < 3 ? mix(side, lamp, night * 0.5) : mix(low, lamp, night * 0.9), (0.44 + 0.2 * night * pulse) * (1 - y / 18))
    }
  }
  for (let k = 0; k < 30; k++) {
    if (hash(k + Math.floor(f.waves), 3, 143) > 0.36 + k * 0.018) dot(x0 - LONG - k, y0 + (k > 11 ? 1 : 0), o.foam, 0.6 * (1 - k / 30))
    if (k < 7 && hash(k + Math.floor(f.waves), 4, 143) > 0.3) dot(x0 + LONG - 4 + k * 0.6, y0 + 1, o.foam, 0.6)
  }
}

// The jet ski, close in and quick. It takes off from a wave every other beat,
// throws up a tail of spray, and leaves a wake that spreads and fades.
const ski = (f: Frame, xc: number, way: number, dot: Dot, { of, hull, low, north, night }: Light) => {
  const o = f.hour
  const y0 = HORIZON + 27
  const beat = loop(f.sway, 2) / 2
  const air = beat < 0.62 ? Math.sin((Math.PI * beat) / 0.62) : 0
  const jump = air * (2.5 + 4 * f.aurora)
  const nose = beat < 0.62 ? Math.cos((Math.PI * beat) / 0.62) * 1.9 : -0.5 + Math.sin(beat * 30) * 0.4
  const long = SKI[0]!.length, tall = SKI.length
  const x0 = Math.round(xc)
  const paint = mix(of([255, 86, 70]), north, f.aurora * 0.85)
  const spray = mix(o.foam, [255, 255, 255], 0.35)

  // The wake: two lines of foam drawing apart, and churned water between.
  for (let k = 0; k < 64; k++) {
    const old = k / 64
    const n = Math.floor(f.waves * 1.5)
    const x = x0 - way * (6 + k)
    if (hash(k + n, 3, 135) > 0.18 + old * 0.55) dot(x, y0 + 1 + k * 0.1, o.foam, 0.85 * (1 - old))
    if (hash(k + n, 4, 135) > 0.3 + old * 0.55) dot(x, y0 - 1 - k * 0.045, o.foam, 0.7 * (1 - old))
    if (k < 34 && hash(k + n, 5, 135) > 0.5) dot(x, y0 + (hash(k, n, 136) > 0.5 ? 1 : 0), spray, 0.6 * (1 - k / 34))
  }
  // Its shadow stays on the water when it leaves.
  for (let u = -6; u < 7; u++) dot(x0 + u, y0 + 1, o.trough, 0.35 + 0.3 * air)
  // Spray, each drop on its own arc: a tail behind, and a burst where it lands.
  const landed = beat > 0.6 ? 1 - (beat - 0.6) / 0.4 : 0
  for (let i = 0; i < 70; i++) {
    const age = loop(f.drift * (1.5 + hash(i, 1, 137) * 0.9) + hash(i, 2, 137), 1)
    const burst = i > 44
    if (burst && landed <= 0) break
    const reach = burst ? (hash(i, 3, 137) - 0.35) * 20 : -4 - 26 * age * (0.5 + hash(i, 3, 137))
    const high = (burst ? 9 * landed : 11) * (0.35 + 0.65 * hash(i, 4, 137))
    const t = burst ? 1 - landed : age
    const y = y0 - 4 * high * t * (1 - t)
    dot(x0 + way * (reach * (burst ? 0.5 + t : 1)), y, spray, (1 - t) * (burst ? 0.9 : 0.8))
  }
  for (let y = 0; y < tall; y++) for (let x = 0; x < long; x++) {
    const k = SKI[y]![x]
    if (k === "." || !k) continue
    const u = x - long / 2
    const c =
      k === "c" ? paint : k === "w" ? hull : k === "o" ? of([250, 214, 80]) : k === "v" ? of([50, 90, 170]) : k === "a" || k === "p" ? of([226, 172, 138]) : k === "k" ? of([44, 40, 60]) : low
    dot(x0 + way * u, y0 - tall + 2 + y - jump - (nose * u) / 7, c)
  }
  if (night > 0.2) {
    dot(x0 + way * 7, y0 - 2 - jump - nose, [255, 246, 210], night)
    for (let u = 9; u < 26; u++) if (hash(u, Math.floor(f.waves), 138) > 0.35) dot(x0 + way * u, y0 + 1 + (u & 1), o.window, night * 0.5 * (1 - u / 26))
    for (let u = -7; u < 8; u++) dot(x0 + u, y0 + 2, north, f.aurora * night * (0.5 - 0.25 * air))
  }
}
