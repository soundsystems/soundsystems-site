// Lake Michigan at the foot of the home page, as color-cycling pixel art in
// the spirit of Mark Ferrari's 8-bit scenes.
//
// The view is west from the Indiana end of the lake: a dune, the harbor pier
// with its catwalk and red-roofed light, and Chicago low on the horizon.
//
// The picture is drawn once per width as palette indices (one byte a pixel)
// and never redrawn. Everything that moves is the palette moving: waves run
// down a ramp, surf climbs a set of contours up the sand, windows and stars
// have their own entries. The same picture is dawn, day, sunset, dusk or
// night depending only on the colors looked up.
//
// Light that falls across many colors at once (moon, beam, aurora, stars) is
// a second set of maps, also drawn once, added on top.
//
// No DOM in here, so frames can be rendered outside a browser.
// src/lake.ts puts it on a canvas and drives the clock.

export type RGB = readonly [number, number, number]

// ---------------------------------------------------------------- palette map

export const CYCLE = 16
const ZONES = 4
const SKY = 1, SKY_N = 24
const CLOUD = SKY + SKY_N, CLOUD_N = 8
const CITY = CLOUD + CLOUD_N, CITY_N = 8 // 2 of body, 6 of windows
const WATER = CITY + CITY_N
const GLINT = WATER + ZONES * CYCLE
const SURF = GLINT + ZONES * CYCLE, SURF_N = 34
const LACE = SURF + SURF_N, LACE_N = 12 // foam left behind on the wash
const SAND = LACE + LACE_N, SAND_N = 10
const DUNE = SAND + SAND_N, DUNE_N = 8
const GRASS = DUNE + DUNE_N, GRASS_N = 5
const PIER = GRASS + GRASS_N, PIER_N = 6
const HOUSE = PIER + PIER_N, HOUSE_N = 9
const LAMP = HOUSE + HOUSE_N // the lamp, then its reflection
const LAMP_N = 3
export const COLORS = LAMP + LAMP_N // 256 at most

// ---------------------------------------------------------------------- noise

const hash = (x: number, y: number, s = 0) => {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h = Math.imul(h ^ (h >>> 16), 2246822519)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}
const smooth = (t: number) => t * t * (3 - 2 * t)
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const noise = (x: number, y: number, s = 0) => {
  const xi = Math.floor(x), yi = Math.floor(y)
  const u = smooth(x - xi), v = smooth(y - yi)
  return lerp(
    lerp(hash(xi, yi, s), hash(xi + 1, yi, s), u),
    lerp(hash(xi, yi + 1, s), hash(xi + 1, yi + 1, s), u),
    v
  )
}
const fbm = (x: number, y: number, s = 0) =>
  noise(x, y, s) * 0.55 + noise(x * 2.1, y * 2.1, s + 1) * 0.3 + noise(x * 4.3, y * 4.3, s + 2) * 0.15

// 4x4 ordered dither, the checker look of old hand-dithered skies.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
const bayer = (x: number, y: number) => (BAYER[(y & 3) * 4 + (x & 3)]! + 0.5) / 16

// -------------------------------------------------------------------- picture

export const HEIGHT = 184
const HORIZON = 92
const DISC_R = 10

export type Star = { at: number; phase: number; size: number }
export type Scene = {
  w: number
  h: number
  px: Uint8Array // the picture, one palette index a pixel
  sky: Uint8Array // 1 where the open sky shows (lights fall only there)
  disc: Uint8Array // sun or moon: 1 to 3 its face, 4 and up rings of glow
  beam: Uint8Array // the lamp's light: 1..16 shells to the left, 17..32 right
  aurora: Uint8Array // column phase (0..31) * 8 + brightness step (1..7), 0 none
  stars: Star[]
}

export const buildScene = (w: number, h = HEIGHT): Scene => {
  const n = w * h
  const px = new Uint8Array(n)
  const sky = new Uint8Array(n)
  const disc = new Uint8Array(n)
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
  const discX = Math.round(w * (small ? 0.62 : 0.56))
  const discY = HORIZON - DISC_R - 5
  const cityX = Math.round(w * (small ? 0.385 : 0.33))
  const lightX = Math.round(w * (small ? 0.83 : 0.77))
  const duneW = small ? w * 0.37 : Math.min(w * 0.36, 230)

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
        const by = Math.exp(-(((q - discX) / (w * 0.3)) ** 2))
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
      if (Math.hypot(x - discX, y - discY) < DISC_R + 14) continue
      stars.push({ at: y * w + x, phase: Math.floor(hash(x, y, 78) * 32), size: hash(x, y, 79) })
    }
  }

  // --- sun or moon, and its glow
  for (let y = 0; y < HORIZON; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - discX, dy = y - discY
      const r = Math.hypot(dx, dy)
      const at = y * w + x
      if (r <= DISC_R + 0.35) {
        const mare = noise(dx / 4 + 30, dy / 4 + 30, 5) * 0.75 + noise(dx / 2 + 9, dy / 2, 6) * 0.25
        disc[at] = mare > 0.6 && r < DISC_R - 1 ? 2 : dy > 2 + (bayer(x, y) - 0.5) * 5 ? 3 : 1
      } else {
        const g = 1 - (r - DISC_R) / 34
        if (g > 0) disc[at] = 4 + Math.min(7, Math.floor((1 - g) * 7 + bayer(x, y)))
      }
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

  // --- the shoreline, a slack curve that runs away toward the dune
  const nearY = h - 43
  const farY = HORIZON + 6
  const footX = duneW * 0.72
  const shoreY = (x: number) => {
    const u = (x - footX * 0.55) / (w - footX * 0.55)
    if (u < 0) return farY + u * 30
    return farY + (nearY - farY) * (1 - Math.exp(-u * (small ? 3.4 : 4.6))) + 3 * Math.sin(u * 6.2 + 0.8) * clamp(u * 3)
  }
  const depth = (y: number) => clamp((y - HORIZON) / (nearY - HORIZON), 0, 1.3)

  // --- water: rows of short dashes, longer and thicker toward the viewer
  let y = HORIZON
  let slab = 0
  while (y < h) {
    const d = y - HORIZON + 0.5
    const thick = 1 + Math.floor(d / 17)
    // Crests crowd together at the horizon and open out toward the shore.
    const front = Math.log(1 + d * 0.16) * 30
    let x = -Math.floor(hash(slab, 1, 10) * 12)
    while (x < w) {
      const len = Math.max(2, Math.round((2.5 + d * 0.2) * (0.45 + hash(x, slab, 11) * 1.5)))
      const mid = x + len / 2
      const wobble = noise(mid / (9 + d * 0.9), slab * 0.45, 12) * 17 + hash(x, slab, 13) * 3.2
      const zone = clamp(Math.floor(depth(y) * (ZONES - 0.6) + hash(x, slab, 14) * 0.9 - 0.15), 0, ZONES - 1)
      const spread = 3.5 + d * 0.34
      const inPath = Math.exp(-(((mid - discX) / spread) ** 2)) > hash(x, slab, 15) * 0.9 + 0.08
      const i = inPath
        ? GLINT + zone * CYCLE + (Math.floor(front * 1.5 + hash(x, slab, 16) * CYCLE) % CYCLE)
        : WATER + zone * CYCLE + (((Math.floor(front + wobble) % CYCLE) + CYCLE) % CYCLE)
      for (let k = 0; k < thick; k++) {
        // Lower rows of a dash start a pixel early, which rounds its ends. Every
        // pixel up to its end is laid, so no gap is left between two dashes.
        const early = k > 0 && k === thick - 1 ? 1 : 0
        for (let q = x - early; q < x + len; q++) {
          if (q >= 0 && q < w && y + k < h) px[(y + k) * w + q] = i
        }
      }
      x += len
    }
    y += thick
    slab++
  }

  // --- beach and surf
  const lace = new Uint8Array(n)
  for (let x = 0; x < w; x++) {
    const s = shoreY(x)
    for (let yy = Math.max(HORIZON + 2, Math.floor(s) - 26); yy < h; yy++) {
      const scale = 0.2 + 0.8 * depth(yy)
      // Scalloped edges: each contour is a slightly different lobe.
      const lobe = (noise(x / 21, 7, 20) - 0.5) * 7 + (noise(x / 7, yy / 9, 21) - 0.5) * 3.4
      const t = (yy - s) / scale + lobe
      if (t > 14) {
        // Dry sand: soft ripples, a darker band where it is still damp.
        const dry = clamp((t - 14) / 16)
        const ripple = noise(x / 11 + yy * 0.25, yy / 1.6, 22) - 0.5
        const v = 1 + dry * 5.6 + ripple * 3.4
        px[yy * w + x] = SAND + clamp(Math.floor(v + bayer(x, yy) - 0.5), 0, SAND_N - 1)
      } else if (t > 14 - SURF_N) {
        const out = t + (hash(x, yy, 23) - 0.5) * 0.9
        // Offshore the contours only show as broken lines among the waves.
        if (t < -3) {
          const run = 3 + Math.floor(scale * 6)
          if (hash(Math.floor((x + hash(yy, 1, 25) * run) / run), yy, 24) > 0.62 + (t + 3) * 0.028) continue
        }
        // Foam breaks into a net of threads, stretched along the shore.
        const net = Math.abs(noise(x / 8 + noise(x / 15, yy / 6, 28) * 1.5, yy / 2.3, 26) - 0.5)
        const net2 = Math.abs(noise(x / 4.5 + 40, yy / 1.9, 27) - 0.5)
        if (t > -2 && t < 10 && Math.min(net, net2 * 1.8) < 0.03 + 0.012 * scale) lace[yy * w + x] = LACE + clamp(Math.floor(t + 2), 0, LACE_N - 1)
        px[yy * w + x] = SURF + clamp(Math.floor(out + (SURF_N - 14)), 0, SURF_N - 1)
      }
    }
  }

  // Lay the foam net, leaving out threads too short to read as foam.
  for (let i = w + 1; i < n - w - 1; i++) {
    if (!lace[i]) continue
    let kin = 0
    for (const d of [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1]) if (lace[i + d]) kin++
    if (kin >= 2) px[i] = lace[i]!
  }

  // --- Chicago, sixty-odd kilometers off: only the tops clear the horizon
  const base = HORIZON - 1
  const tower = (x: number, tw: number, th: number, group: number, tone = 0) => {
    for (let i = 0; i < tw; i++) {
      for (let k = 0; k < th; k++) {
        const lit = k > 0 && k < th - 1 && hash(cityX + x + i, k, 60) > 0.76
        put(cityX + x + i, base - k, lit ? CITY + 2 + (group % 6) : CITY + tone)
      }
    }
  }
  // A low hem of blocks, then the towers.
  for (let i = -26; i < 32; i++) {
    const m = 1 + Math.floor(3.4 * noise(i / 2.4, 1, 61) * Math.exp(-((i / 20) ** 2)) + 0.4)
    tower(i, 1, Math.max(1, m), i + 60, 0)
  }
  tower(-15, 3, 5, 0, 1)
  tower(-11, 3, 8, 1)
  // The tall stepped one, with its two masts.
  tower(-7, 5, 9, 2, 1)
  tower(-6, 4, 12, 2, 1)
  tower(-6, 2, 15, 2, 1)
  put(cityX - 6, base - 15, CITY)
  put(cityX - 6, base - 16, CITY)
  put(cityX - 5, base - 15, CITY)
  put(cityX - 5, base - 16, CITY)
  put(cityX - 5, base - 17, CITY)
  tower(0, 3, 7, 3)
  tower(4, 2, 10, 4, 1)
  put(cityX + 4, base - 10, CITY)
  tower(7, 3, 12, 5) // the plain white slab
  tower(11, 2, 6, 0, 1)
  tower(14, 3, 8, 1)
  // The tapered one, two masts again.
  tower(18, 5, 5, 3, 1)
  tower(19, 4, 9, 3, 1)
  tower(19, 3, 12, 3, 1)
  put(cityX + 19, base - 12, CITY)
  put(cityX + 19, base - 13, CITY)
  put(cityX + 21, base - 12, CITY)
  put(cityX + 21, base - 13, CITY)
  put(cityX + 21, base - 14, CITY)
  tower(25, 2, 5, 4)

  // --- the dune
  const ridge = (x: number) => {
    const u = clamp(1 - x / duneW)
    return HORIZON + 5 - (small ? 40 : 50) * smooth(u) ** 0.85 - 3.5 * Math.sin(x / 17 + 1) * u + (noise(x / 5, 1, 30) - 0.5) * 2.2 * u
  }
  const foot = (x: number) => {
    const u = clamp(1 - x / duneW)
    return HORIZON + 5 + 36 * u ** 1.25 + (noise(x / 9, 4, 31) - 0.5) * 5 * u
  }
  for (let x = 0; x < duneW; x++) {
    const top = ridge(x), bot = foot(x)
    if (bot - top < 1.5) continue
    for (let yy = Math.ceil(top); yy <= bot; yy++) {
      const t = (yy - top) / Math.max(1, bot - top)
      // Wind-cut faces: light on slopes that lean toward the lake.
      const slope = fbm(x / 26 - t * 1.7, t * 3.1 + x / 60, 32) - fbm(x / 26 - t * 1.7 + 0.14, t * 3.1 + x / 60, 32)
      const v = 2.6 + (1 - t) * 1.4 + slope * 26 + (x / duneW) * 1.8
      put(x, yy, DUNE + clamp(Math.floor(v + bayer(x, yy) - 0.5), 0, DUNE_N - 1))
    }
  }

  // Marram grass: thin blades that bend together, lighter toward the tips.
  const blade = (bx: number, by: number, tall: number, lean: number, tone: number) => {
    for (let k = 0; k < tall; k++) {
      const t = k / Math.max(1, tall - 1)
      put(bx + lean * t * t, by - k, GRASS + Math.min(GRASS_N - 1, tone + (t > 0.55 ? 1 : 0) + (t > 0.85 ? 1 : 0)))
    }
  }
  const tuft = (bx: number, by: number, size: number, seed: number) => {
    const count = Math.round(3 + size * 0.9)
    for (let i = 0; i < count; i++) {
      const o = (i / (count - 1) - 0.5) * 2
      const r = hash(i, seed, 50)
      blade(bx + o * size * 0.28, by, Math.max(2, Math.round(size * (0.55 + r * 0.5) * (1 - Math.abs(o) * 0.3))), o * size * 0.4 + size * 0.2, r > 0.6 ? 1 : 0)
    }
  }
  for (let x = 1; x < duneW * 0.9; x += 2 + Math.floor(hash(x, 1, 51) * 5)) {
    const u = 1 - x / duneW
    if (hash(x, 2, 52) < 0.25 + (1 - u) * 0.4) continue
    tuft(x, ridge(x) + 1, 2.5 + u * 5 * hash(x, 3, 53) + 1, x)
  }
  // On the face it grows in drifts, not evenly.
  for (let i = 0; i < duneW * 0.75; i++) {
    const x = hash(i, 1, 54) * duneW * 0.86
    const t = hash(i, 2, 54) ** 1.3
    const y0 = lerp(ridge(x), foot(x), 0.1 + t * 0.84)
    if (noise(x / 24, y0 / 9, 55) < 0.56) continue
    const u = 1 - x / duneW
    tuft(x, y0, 1.6 + (0.4 + t) * 4.5 * u + hash(i, 3, 54) * 1.6, i + 400)
  }

  // --- the pier and catwalk, running in from the right edge to the light
  const endX = lightX - 9
  const pierTop = (x: number) => HORIZON + 5 + ((x - endX) / (w + 14 - endX)) ** 1.35 * (small ? 13 : 19)
  for (let x = endX; x < w; x++) {
    const u = (x - endX) / (w + 14 - endX)
    const top = Math.round(pierTop(x))
    const deep = Math.round(4 + u * 6)
    for (let k = 0; k < deep; k++) {
      const joint = (x + Math.floor(k / 3) * 5) % (7 + Math.floor(u * 7)) === 0
      put(x, top + k, k === 0 ? PIER : k === 1 ? PIER + 1 : k > deep - 2 ? PIER + 3 : joint ? PIER + 3 : PIER + 2)
    }
  }
  // Catwalk: a deck on tall frames, with a rail.
  let post = 0
  for (let x = lightX + 7; x < w + 4; x++) {
    const u = (x - endX) / (w + 14 - endX)
    const top = Math.round(pierTop(x))
    const up = Math.round(9 + u * 9)
    put(x, top - up, PIER + 5)
    put(x, top - up + 1, PIER + 4)
    put(x, top - up - 3 - Math.round(u * 2), PIER + 4)
    const gap = Math.round(8 + u * 9)
    if (post-- <= 0) {
      post = gap
      for (let k = 1; k < up; k++) put(x, top - k, PIER + 4)
      for (let k = 1; k <= 3 + Math.round(u * 2); k++) put(x, top - up - k, PIER + 4)
      // Cross brace.
      for (let k = 1; k < up - 1; k++) if (k < gap) put(x + k * 0.8, top - k, PIER + 4)
    }
  }

  // --- the light: a square house, red hip roof, octagonal lantern
  const lb = Math.round(HORIZON + 5)
  const hx = lightX - 7
  // House, lake side lit, landward side in shade.
  rect(hx, lb - 13, 15, 13, HOUSE + 1)
  rect(hx, lb - 13, 5, 13, HOUSE)
  rect(hx + 11, lb - 13, 4, 13, HOUSE + 2)
  for (let k = 0; k < 13; k += 3) for (let x = hx + 5; x < hx + 11; x++) if ((x + k) % 4 !== 0) put(x, lb - 13 + k, HOUSE + 1)
  // Doors and windows.
  rect(hx + 7, lb - 5, 2, 5, HOUSE + 6)
  rect(hx + 2, lb - 10, 2, 3, HOUSE + 7)
  rect(hx + 7, lb - 10, 2, 3, HOUSE + 7)
  rect(hx + 12, lb - 10, 2, 3, HOUSE + 6)
  // Hip roof.
  for (let k = 0; k < 7; k++) {
    const inset = Math.round(k * 0.75)
    for (let x = hx - 1 + inset; x < hx + 16 - inset; x++) {
      put(x, lb - 14 - k, x < hx + 4 ? HOUSE + 3 : x > hx + 10 ? HOUSE + 5 : HOUSE + 4)
    }
  }
  // Tower, gallery, lantern, cap.
  const tx = lightX
  rect(tx - 3, lb - 25, 7, 6, HOUSE + 1)
  rect(tx - 3, lb - 25, 2, 6, HOUSE)
  rect(tx + 2, lb - 25, 2, 6, HOUSE + 2)
  put(tx, lb - 22, HOUSE + 7)
  put(tx, lb - 23, HOUSE + 7)
  rect(tx - 4, lb - 26, 9, 1, HOUSE + 8)
  for (let x = tx - 4; x <= tx + 4; x += 2) put(x, lb - 27, HOUSE + 8)
  rect(tx - 2, lb - 30, 5, 4, LAMP)
  put(tx - 2, lb - 30, HOUSE + 8)
  put(tx + 2, lb - 30, HOUSE + 8)
  put(tx - 2, lb - 27, HOUSE + 8)
  put(tx + 2, lb - 27, HOUSE + 8)
  rect(tx - 3, lb - 31, 7, 1, HOUSE + 3)
  rect(tx - 2, lb - 32, 5, 1, HOUSE + 4)
  rect(tx - 1, lb - 33, 3, 1, HOUSE + 4)
  rect(tx, lb - 36, 1, 3, HOUSE + 8)

  // Its lamp, broken up on the water below the pier.
  for (let yy = lb + 5; yy < shoreY(tx) - 8; yy++) {
    const d = yy - HORIZON
    const c = tx + Math.round((hash(yy, 1, 70) - 0.5) * d * 0.16)
    const half = Math.round(hash(yy, 2, 70) * (1 + d * 0.09))
    if (hash(yy, 3, 70) > 0.3) for (let x = c - half; x <= c + half; x++) put(x, yy, LAMP + 1 + (yy % 2))
  }

  // --- the beam: shells of a narrow cone each way from the lamp
  const ly = lb - 28.5
  for (let yy = 0; yy < HORIZON; yy++) {
    for (let x = 0; x < w; x++) {
      const at = yy * w + x
      if (!sky[at] || (disc[at] && disc[at]! < 4)) continue
      const dx = x - tx
      const r = Math.abs(dx)
      if (r < 4) continue
      const half = 0.8 + r * 0.055
      const off = Math.abs(yy + 0.5 - ly + r * 0.075) / half
      if (off > 1) continue
      const reach = Math.min(w * 0.5, 170)
      const s = Math.floor((r / reach) * 16 + (bayer(x, yy) - 0.5) * 0.9)
      if (s > 15 || bayer(x, yy) > 2.1 - off * 1.3) continue
      beam[at] = 1 + Math.max(0, s) + (dx > 0 ? 16 : 0)
    }
  }

  // --- foreground: a run of snow fence, a drift log, and grass in the corners
  const fenceX0 = Math.round(w * (small ? 0.6 : 0.72))
  let prev: [number, number] | null = null
  for (let x = fenceX0; x < w + 6; ) {
    const u = (x - fenceX0) / (w - fenceX0)
    const by = h - 21 + u * 19 + Math.sin(u * 8 + 1) * 1.6
    const tall = 7 + u * 13
    const lean = Math.sin(x * 0.13) * 1.6 + (hash(x, 1, 80) - 0.5) * 1.2
    const rail = (f: number): [number, number] => [x + lean * f, by - tall * f]
    if (prev) {
      // Two runs of wire, sagging a little between slats.
      const px0 = prev[0], py0 = prev[1]
      for (const f of [0.28, 0.76]) {
        const [qx, qy] = rail(f)
        for (let q = Math.round(px0); q <= qx; q++) put(q, lerp(py0 - tall * f, qy, (q - px0) / Math.max(1, qx - px0)), PIER + 4)
      }
    }
    if (hash(x, 2, 80) > 0.06) {
      const wide = u > 0.5 ? 2 : 1
      for (let k = 0; k < tall; k++) {
        const sx = x + (lean * k) / tall
        put(sx, by - k, PIER + 4)
        if (wide > 1) put(sx + 1, by - k, PIER + 5)
      }
      put(x + lean, by - tall, PIER + 5)
    }
    prev = [x, by]
    x += Math.round(3 + u * 3)
  }
  // Tall grass closest to us: loose clumps, high at the edges of the picture.
  const clump = (x: number, size: number, seed: number) => {
    const count = Math.round(5 + size * 0.7)
    for (let i = 0; i < count; i++) {
      const o = hash(i, seed, 84) * 2 - 1
      const r = hash(i, seed, 85)
      const tall = Math.round(size * (0.4 + 0.65 * r) * (1 - 0.35 * Math.abs(o)))
      blade(x + o * size * 0.42, h - 1 + Math.floor(hash(i, seed, 86) * 2), Math.max(3, tall), o * size * 0.32 + size * (0.12 + 0.3 * r), hash(i, seed, 87) > 0.55 ? 1 : 0)
    }
  }
  const patch = small ? w * 0.42 : Math.min(w * 0.33, 230)
  for (let x = -4, i = 0; x < patch; i++) {
    const u = 1 - x / patch
    clump(x, 7 + 23 * u ** 1.5 * (0.55 + 0.6 * hash(i, 1, 88)), i + 1)
    x += 4 + hash(i, 2, 88) * (6 + 16 * (1 - u))
  }
  for (let i = 0; i < (small ? 3 : 6); i++) clump(w - hash(i, 1, 89) * w * 0.07, 10 + hash(i, 2, 89) * 10, i + 60)

  return { w, h, px, sky, disc, beam, aurora, stars }
}

// ------------------------------------------------------------------- the hours

export type Hour = Record<
  | "zenith" | "high" | "low" | "horizon"
  | "cloud" | "cloudLit"
  | "disc" | "discLow" | "mare" | "glow"
  | "city" | "window"
  | "far" | "mid" | "near" | "shore" | "crest" | "trough" | "glint"
  | "foam" | "wet" | "sandDark" | "sand"
  | "duneDark" | "dune" | "grass" | "grassTip"
  | "stone" | "stoneDark" | "iron" | "ironLit"
  | "wall" | "wallDark" | "roof" | "roofDark" | "lamp",
  RGB
> & Record<"discA" | "glowA" | "windowA" | "glintA" | "crestA" | "starA" | "beamA" | "auroraA", number>

const c = (s: string): RGB => [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)]

export const HOURS = {
  dawn: {
    zenith: c("0d1536"), high: c("33457f"), low: c("b98bb0"), horizon: c("ffcdb4"),
    cloud: c("6a6596"), cloudLit: c("ffc3b8"),
    disc: c("fff0e2"), discLow: c("ffd9c8"), mare: c("e8c4c0"), glow: c("ffb7a6"),
    city: c("7d6f9c"), window: c("ffe2ae"),
    far: c("c39ab4"), mid: c("7079ab"), near: c("3b5789"), shore: c("3f6f93"), crest: c("ffd6cc"), trough: c("2b3f72"), glint: c("ffe9dc"),
    foam: c("ffeae4"), wet: c("6d6386"), sandDark: c("8d7787"), sand: c("cfa99c"),
    duneDark: c("4f486e"), dune: c("b08e98"), grass: c("2f3a50"), grassTip: c("8d9a80"),
    stone: c("a898b0"), stoneDark: c("3f4068"), iron: c("2b2b4c"), ironLit: c("8a7c9c"),
    wall: c("f3dcd8"), wallDark: c("7d759c"), roof: c("c4504e"), roofDark: c("6e2f4b"), lamp: c("fff1c4"),
    discA: 0.75, glowA: 0.16, windowA: 0.5, glintA: 0.55, crestA: 0.6, starA: 0.25, beamA: 0.18, auroraA: 0
  },
  day: {
    zenith: c("0b3f86"), high: c("2b83cc"), low: c("86c6ea"), horizon: c("dcf0f4"),
    cloud: c("b9d4e6"), cloudLit: c("ffffff"),
    disc: c("ffffff"), discLow: c("ffffff"), mare: c("ffffff"), glow: c("ffffff"),
    city: c("8fb2cc"), window: c("b4cfe0"),
    far: c("3d86bd"), mid: c("2173ae"), near: c("1a86a8"), shore: c("4fb8b2"), crest: c("c9f1f2"), trough: c("125a92"), glint: c("f4ffff"),
    foam: c("ffffff"), wet: c("b39a72"), sandDark: c("cdb07e"), sand: c("f3dfae"),
    duneDark: c("b0915f"), dune: c("f0d9a2"), grass: c("3f6a35"), grassTip: c("b4c46a"),
    stone: c("d5d6cc"), stoneDark: c("6d7f8b"), iron: c("33434f"), ironLit: c("8496a0"),
    wall: c("fffaf0"), wallDark: c("a9bccb"), roof: c("d8372b"), roofDark: c("94221f"), lamp: c("e8f4f4"),
    discA: 0, glowA: 0, windowA: 0.35, glintA: 0.4, crestA: 0.55, starA: 0, beamA: 0, auroraA: 0
  },
  sunset: {
    zenith: c("1a1242"), high: c("6a2a72"), low: c("e2583c"), horizon: c("ffc04f"),
    cloud: c("6e2c5e"), cloudLit: c("ffb25a"),
    disc: c("fff6c4"), discLow: c("ffd862"), mare: c("fff2b0"), glow: c("ff9a3a"),
    city: c("7e2f4e"), window: c("ffcf6a"),
    far: c("e8894a"), mid: c("9a4a68"), near: c("43366f"), shore: c("2d3a68"), crest: c("ffc27a"), trough: c("2c1f52"), glint: c("ffe58a"),
    foam: c("ffe0bd"), wet: c("7a4456"), sandDark: c("7c4a52"), sand: c("dc9a62"),
    duneDark: c("4d2a4c"), dune: c("dd8f58"), grass: c("241a36"), grassTip: c("b8803e"),
    stone: c("b86a58"), stoneDark: c("341f44"), iron: c("1c1230"), ironLit: c("a85a4a"),
    wall: c("ffd09a"), wallDark: c("6b3c66"), roof: c("d83a2c"), roofDark: c("6a1b36"), lamp: c("fff0a8"),
    discA: 1, glowA: 0.3, windowA: 0.55, glintA: 1, crestA: 0.75, starA: 0.1, beamA: 0.12, auroraA: 0
  },
  dusk: {
    zenith: c("090b2c"), high: c("221f60"), low: c("6e3380"), horizon: c("ef6f62"),
    cloud: c("2a2154"), cloudLit: c("d4567a"),
    disc: c("ef6f62"), discLow: c("ef6f62"), mare: c("ef6f62"), glow: c("ff7a5c"),
    city: c("2e1c4c"), window: c("ffd27a"),
    far: c("a24d78"), mid: c("4a2f74"), near: c("1d2452"), shore: c("182a50"), crest: c("e88a92"), trough: c("121540"), glint: c("ff9a86"),
    foam: c("d8bed2"), wet: c("33284e"), sandDark: c("3a2e50"), sand: c("7a5a72"),
    duneDark: c("1d1838"), dune: c("6b4a68"), grass: c("0e0c22"), grassTip: c("5a4a5c"),
    stone: c("6a4e74"), stoneDark: c("17142f"), iron: c("0c0a1e"), ironLit: c("5c426a"),
    wall: c("b893b0"), wallDark: c("3a2f5c"), roof: c("8f2c42"), roofDark: c("3c1536"), lamp: c("fff0b0"),
    discA: 0, glowA: 0.14, windowA: 0.95, glintA: 0.7, crestA: 0.55, starA: 0.6, beamA: 0.42, auroraA: 0.7
  },
  night: {
    zenith: c("03061a"), high: c("081434"), low: c("10305c"), horizon: c("245a80"),
    cloud: c("0d1f42"), cloudLit: c("3b6c92"),
    disc: c("fbf7e2"), discLow: c("efe8cc"), mare: c("cfcab4"), glow: c("8fc0dc"),
    city: c("0a1a38"), window: c("ffcf74"),
    far: c("1f4f78"), mid: c("0f3056"), near: c("081d3c"), shore: c("0c2a44"), crest: c("5d9cc2"), trough: c("050f28"), glint: c("f2f0d4"),
    foam: c("b4d4e4"), wet: c("142640"), sandDark: c("1a2840"), sand: c("46566e"),
    duneDark: c("0a142a"), dune: c("3f526c"), grass: c("050a18"), grassTip: c("3c5560"),
    stone: c("3e5876"), stoneDark: c("0a1630"), iron: c("040916"), ironLit: c("34506c"),
    wall: c("93adc2"), wallDark: c("223a5a"), roof: c("6c2434"), roofDark: c("2a1026"), lamp: c("fff4d6"),
    discA: 1, glowA: 0.17, windowA: 1, glintA: 0.95, crestA: 0.5, starA: 1, beamA: 0.5, auroraA: 1
  }
} as const satisfies Record<string, Hour>
export type HourName = keyof typeof HOURS

export const mixHours = (a: Hour, b: Hour, t: number): Hour => {
  if (t <= 0) return a
  if (t >= 1) return b
  const out = {} as Record<string, unknown>
  for (const k of Object.keys(a) as (keyof Hour)[]) {
    const x = a[k] as RGB | number, y = b[k] as RGB | number
    out[k] = typeof x === "number" ? lerp(x, y as number, t) : x.map((v, i) => lerp(v, (y as RGB)[i]!, t))
  }
  return out as Hour
}

// Sunrise and sunset at the south end of the lake, in hours after midnight UTC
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
    return mixHours(HOURS[from], HOURS[to], (u - a) / (b - a))
  }
  return HOURS.night
}

// ---------------------------------------------------------------------- frames

export type Frame = {
  hour: Hour // the colors of the time of day
  waves: number // steps the waves have run (16 to a cycle)
  surf: number // the wash up the sand, whole numbers are arrivals
  beam: number // turns of the lamp
  drift: number // seconds, for the stars' twinkle and the windows
  aurora: number // 0 off, 1 full
  curtain: number // steps the aurora's folds have run (32 to a cycle)
  ramp: Float32Array | null // the aurora's colors, r g b in a loop
  low: number // music, 0 to 1 each: kick, snare, hat
  mid: number
  high: number
}

const pal = new Float32Array(256 * 3)
const words = new Uint32Array(256)
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const pack = (r: number, g: number, b: number) =>
  ((255 << 24) | (Math.min(255, b) << 16) | (Math.min(255, g) << 8) | Math.min(255, r)) >>> 0
const set = (i: number, v: RGB) => pal.set(v, i * 3)
const loop = (a: number, n: number) => ((a % n) + n) % n
const near = (a: number, b: number, n: number) => {
  const d = Math.abs(loop(a - b, n))
  return Math.min(d, n - d)
}
const BLACK: RGB = [0, 0, 0]

// A color from a looping r, g, b ramp, at a place from 0 to 1.
const rampAt = (ramp: Float32Array, at: number): RGB => {
  const n = ramp.length / 3
  const j = Math.floor(loop(at, 1) * n) * 3
  return [ramp[j]!, ramp[j + 1]!, ramp[j + 2]!]
}

const buildColors = (f: Frame) => {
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

  // City. Its windows breathe a little, and follow the bands of the music.
  set(CITY, o.city)
  set(CITY + 1, mix(o.city, o.horizon, 0.14))
  const heard = [f.low, f.mid, f.high]
  for (let i = 0; i < 6; i++) {
    const idle = 0.5 + 0.12 * Math.sin(f.drift * (0.23 + i * 0.07) + i * 2.1)
    const v = o.windowA * clamp(idle + 0.6 * heard[i % 3]!)
    set(CITY + 2 + i, mix(o.city, o.window, v))
  }

  // The aurora's own color, laid along the shoulders of the waves.
  const sheen = clamp(f.aurora * o.auroraA) * 0.42
  const north: RGB = f.ramp ? rampAt(f.ramp, f.curtain / 64) : [60, 230, 150]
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
  set(LAMP, mix(mix(o.stoneDark, o.lamp, 0.45), o.lamp, clamp(lamp * 1.8)))
  for (let k = 0; k < 2; k++) {
    const flick = 0.5 + 0.5 * Math.sin((Math.PI * f.waves) / 4 + k * 2.6)
    set(LAMP + 1 + k, mix(k ? o.near : o.mid, o.lamp, clamp(o.beamA * (0.18 + 0.28 * flick + 0.75 * flash))))
  }
  for (let i = 0; i < COLORS; i++) words[i] = pack(pal[i * 3]!, pal[i * 3 + 1]!, pal[i * 3 + 2]!)
}

// Draw one frame as 32-bit RGBA words (little-endian, as ImageData reads them).
export const renderScene = (s: Scene, f: Frame, dst: Uint32Array) => {
  buildColors(f)
  const o = f.hour
  const { px, sky, disc, beam, aurora } = s
  for (let i = 0; i < px.length; i++) dst[i] = words[px[i]!]!

  const night = o.starA
  const glow = o.glowA
  const curtain = f.aurora * o.auroraA

  // Lamp light by shell: longest side on, nothing as it points at us or away.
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

  // Aurora: color and strength for each fold and brightness step.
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

  const end = s.w * HORIZON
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
    const d = disc[i]
    if (d) {
      if (d < 4) {
        if (o.discA > 0.01) {
          const v = d === 1 ? o.disc : d === 2 ? o.mare : o.discLow
          const a = o.discA * (at === 2 ? 0.35 : 1)
          r = lerp(r, v[0], a)
          g = lerp(g, v[1], a)
          b = lerp(b, v[2], a)
          touched = true
        }
        if (o.discA < 0.99 && glow > 0.01) {
          // With nothing in the sky there, the afterglow fills the place.
          const a = glow * (1 - o.discA)
          r += o.glow[0] * a
          g += o.glow[1] * a
          b += o.glow[2] * a
          touched = true
        }
      } else if (glow > 0.01) {
        const a = glow * (1 - (d - 4) / 7.5) ** 1.6
        r += o.glow[0] * a
        g += o.glow[1] * a
        b += o.glow[2] * a
        touched = true
      }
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
}
