// The view from a raft in the Playpen, off Oak Street Beach, looking south: the
// lake open on the left with the harbor light far out, and Chicago down the
// shore on the right, the Hancock first and the high-rises of the Gold Coast
// growing toward us. Both pictures are painted from here, the small one at one
// pixel to a unit and the fine one at several (src/lake-fine.ts).

import { clamp, hash, lerp, noise } from "./lake-noise.ts"
import {
  BEACON, BLACKS, BLOCK, CITY, CLOUD, CLOUD_N, CYCLE, DUNE, FLOAT, GLINT, GRASS, GRASS_N, HEIGHT, HORIZON, HOUSE, HULL, HULL_N, LAMP, METER, METER_N,
  NEON, NEON_N, PANES, PIER, RING, RING_N, SAND, SAND_N, SINK, STEEL, STREAK, STREAK_N, WATER, WHEEL, WHEEL_N, WOOD, ZONES
} from "./lake-scene.ts"

const mod = (a: number, n: number) => ((a % n) + n) % n

// 8x8 ordered dither. At the fine size it reads as a smooth blend.
const DITHER = (() => {
  const m = new Float32Array(64)
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    let v = 0
    for (let b = 0; b < 3; b++) {
      const xb = (x >> b) & 1, yb = (y >> b) & 1
      v |= ((xb ^ yb) << (5 - 2 * b)) | (yb << (4 - 2 * b))
    }
    m[y * 8 + x] = (v + 0.5) / 64
  }
  return m
})()
export const dith = (x: number, y: number) => DITHER[(y & 7) * 8 + (x & 7)]!

// ---------------------------------------------------------------- where it all is

export const viewOf = (w: number) => {
  const small = w < 280
  const mid = Math.round(w / 2)
  // The moon, and the sun as it comes up, stand over the open lake. The sun goes
  // down behind the city.
  const discX = Math.round(w * (small ? 0.2 : 0.19)) + 0.5
  const sunX = Math.round(w * (small ? 0.72 : 0.7)) + 0.5
  const landX = w * (small ? 0.24 : 0.3)
  const inland = (x: number) => clamp((x - landX) / (w - landX))
  // Where the shore meets the lake, in rows under the horizon.
  const foot = (x: number) => (x < landX ? 0 : 0.8 + 5.4 * inland(x) ** 1.8)
  const ground = HEIGHT - SINK - 22 // what the rig stands on
  const front = ground + 11, face = 8.5 // the raft's near edge, and how much of it shows
  const half = (y: number) => ((small ? 93 : 124) * (y - HORIZON)) / (front - HORIZON)
  return { small, mid, discX, sunX, split: (discX + sunX) / 2, lightX: Math.round(w * (small ? 0.055 : 0.07)), landX, inland, foot, ground, front, face, back: ground - 13, half }
}
export type View = ReturnType<typeof viewOf>

// ------------------------------------------------------------------------ brush

type Paint = (x: number, y: number, X: number, Y: number) => number // an index, or -1 to leave it
export const brushOf = (px: Uint16Array, sky: Uint8Array, w: number, k: number) => {
  const W = w * k, H = px.length / W, rows = HORIZON * k
  const lay = (X: number, Y: number, c: number) => {
    if (c < 0 || X < 0 || Y < 0 || X >= W || Y >= H) return
    px[Y * W + X] = c
    if (Y < rows) sky[Y * W + X] = 0
  }
  const fill = (x0: number, y0: number, x1: number, y1: number, paint: Paint | number) => {
    const X0 = Math.max(0, Math.round(x0 * k)), X1 = Math.min(W, Math.round(x1 * k))
    const Y0 = Math.max(0, Math.round(y0 * k)), Y1 = Math.min(H, Math.round(y1 * k))
    for (let Y = Y0; Y < Y1; Y++) {
      for (let X = X0; X < X1; X++) lay(X, Y, typeof paint === "number" ? paint : paint((X + 0.5) / k, (Y + 0.5) / k, X, Y))
    }
  }
  // A shade of one material, blended between its steps.
  const tone = (at: number, count: number, v: number, X: number, Y: number) => at + clamp(Math.floor(v + dith(X, Y)), 0, count - 1)
  // A tapering stroke along a curve, widths in units.
  const stroke = (at: (t: number) => readonly [number, number], long: number, w0: number, w1: number, paint: number | ((t: number, X: number, Y: number) => number)) => {
    const steps = Math.max(2, Math.ceil(long * k * 1.3))
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const [x, y] = at(t)
      const r = Math.max(0.5, (lerp(w0, w1, t) * k) / 2)
      const cx = x * k, cy = y * k
      for (let Y = Math.ceil(cy - r - 0.5); Y <= cy + r - 0.5; Y++) {
        for (let X = Math.ceil(cx - r - 0.5); X <= cx + r - 0.5; X++) {
          if ((X + 0.5 - cx) ** 2 + (Y + 0.5 - cy) ** 2 <= r * r + 0.3) lay(X, Y, typeof paint === "number" ? paint : paint(t, X, Y))
        }
      }
    }
  }
  const line = (x0: number, y0: number, x1: number, y1: number, wide: number, paint: number | ((t: number, X: number, Y: number) => number)) =>
    stroke((t) => [lerp(x0, x1, t), lerp(y0, y1, t)], Math.hypot(x1 - x0, y1 - y0), wide, wide, paint)
  const disc = (cx: number, cy: number, r: number, paint: (d: number, dx: number, dy: number, X: number, Y: number) => number) =>
    fill(cx - r, cy - r, cx + r + 1 / k, cy + r + 1 / k, (x, y, X, Y) => {
      const d = Math.hypot(x - cx, y - cy) / r
      return d <= 1 ? paint(d, (x - cx) / r, (y - cy) / r, X, Y) : -1
    })
  return { px, w, k, W, H, rows, lay, fill, tone, stroke, line, disc }
}
export type Brush = ReturnType<typeof brushOf>

// ------------------------------------------------------------------------- water

// Swell, chop and ripples in perspective. Each is a place in the cycle, so a
// crest is a line that wanders and breaks, and runs when the colors do.
export const paintWater = ({ px, W, H, k, rows }: Brush, { discX }: View) => {
  for (let Y = rows; Y < H; Y++) {
    const y = (Y + 0.5) / k, d = y - HORIZON
    const q = Math.log(1 + d * 0.16)
    const zoneAt = clamp(d / (HEIGHT - HORIZON)) * 2.7 - 0.15
    for (let X = 0; X < W; X++) {
      const x = (X + 0.5) / k - discX
      const swell = noise(x / (13 + d * 1.1), q * 8, 12)
      const chop = noise(x / (4.6 + d * 0.42) + swell * 1.5, q * 21, 17)
      const ripple = noise(x / (1.7 + d * 0.16) + chop, q * 52, 18)
      const run = q * 30 + swell * 26 + chop * 15 + ripple * 7
      const zone = clamp(Math.floor(zoneAt + swell * 0.9 + (dith(X, Y) - 0.5) * 0.5), 0, ZONES - 1)
      const spread = 3.5 + d * 0.34
      const dash = 0.6 * noise(x / (1.6 + d * 0.13), q * 34, 15) + 0.4 * noise(x / (0.7 + d * 0.06), q * 70, 16)
      const lit = Math.exp(-((x / spread) ** 2)) > dash * 1.25 + 0.02
      px[Y * W + X] = lit ? GLINT + zone * CYCLE + mod(Math.floor(run * 1.4 + dith(X, Y)), CYCLE) : WATER + zone * CYCLE + mod(Math.floor(run + dith(X, Y)), CYCLE)
    }
  }
}

// ------------------------------------------------------------------------- city

export const paintCity = (b: Brush, v: View) => {
  const { px, w, k, W, H, rows, fill, tone, stroke, line, disc } = b
  const { small, inland, foot, landX } = v
  const fine = k > 1
  const tops = new Float32Array(w)
  const at = (t: number) => Math.round(t * w)
  const reach = (x: number, up: number) => {
    const i = Math.floor(x)
    if (i >= 0 && i < w) tops[i] = Math.max(tops[i]!, up)
  }
  // One tower: floors of small windows between piers, a lit corner, a parapet.
  // `band` turns most of its lit windows into a meter for that band of the
  // music. `close` ones are nearer than the haze.
  type Look = { band?: number; base?: number; bay?: number; storey?: number; ribs?: boolean; face?: number; close?: boolean; dark?: boolean; roof?: boolean }
  const slab = (x0: number, tw: number, th: number, seed: number, { band = -1, base = -0.6 * foot(x0), bay = 1, storey = 1.25, ribs = false, face = 0.26, close = false, dark = false, roof = true }: Look = {}) => {
    for (let i = 0; i < tw; i++) reach(x0 + i, th)
    if (!fine) {
      bay = 2
      storey = 2
    }
    const wall = close ? BLOCK : dark ? STEEL : CITY
    const corner = x0 + tw * (1 - face)
    fill(x0, HORIZON - th, x0 + tw, HORIZON - base, (x, y, X, Y) => {
      const up = HORIZON - y
      const shaded = x > corner ? 0.75 : 0.06
      if (th - up < (fine ? 0.45 : 1)) return wall + 2
      const col = (x - x0) / bay, row = up / storey
      const c = Math.floor(col), r = Math.floor(row)
      const inX = col - c, inY = row - r
      const edge = x - x0 < 0.5 || x0 + tw - x < 0.4 || Math.abs(x - corner) < 0.12
      const pane = fine ? inX > 0.2 && inX < 0.8 && inY > 0.24 && inY < (ribs ? 1 : 0.78) : inX > 0.5 && inY > 0.5 && x0 + tw - x > 1
      if (pane && !edge && up > 1.6 && th - up > 1.4) {
        const on = hash(c, r, seed)
        if (band >= 0 && on > 0.4) return METER + band * METER_N + Math.min(METER_N - 1, Math.floor((up / 56) * METER_N))
        if (on > (close ? 0.6 : 0.68)) return PANES + Math.floor(hash(r, c, seed + 1) * 6)
        return wall + (dith(X, Y) < shaded + 0.2 ? 1 : 0) // dark glass
      }
      return wall + (dith(X, Y) < shaded ? 1 : 0)
    })
    if (!roof) return
    // Plant rooms and pipes on the roof.
    if (tw > 5 && hash(seed, 1, 66) > 0.35) fill(x0 + tw * 0.25, HORIZON - th - (close ? 1.8 : 0.9), x0 + tw * 0.6, HORIZON - th, wall)
    if (tw > 4 && hash(seed, 1, 67) > 0.6) line(x0 + tw * 0.7, HORIZON - th, x0 + tw * 0.7, HORIZON - th - 2.4, 0.22, wall)
  }
  const mast = (x: number, from: number, to: number, lamp = -1) => {
    stroke((t) => [x, HORIZON - lerp(from, to, t)], to - from, 0.85, 0.28, CITY)
    if (fine) for (let u = from + 1; u < to - 1; u += 1.6) line(x - 0.4, HORIZON - u, x + 0.4, HORIZON - u, 0.16, CITY + 1)
    if (lamp >= 0) disc(x, HORIZON - to - 0.4, fine ? 0.5 : 0.7, () => BEACON + lamp)
  }

  // Navy Pier: a long low line out into the lake, with the wheel on it.
  const fx = at(small ? 0.21 : 0.262) + 0.5, wheelR = small ? 6 : 7
  fill(fx - wheelR * 2.2, HORIZON - 1.7, landX + 12, HORIZON + 0.8, (x, y, X, Y) => (y > HORIZON ? PIER + 3 : mod(x, 5.5) < 0.4 ? CITY + 1 : dith(X, Y) < 0.2 ? CITY + 1 : hash(Math.floor(x * 1.5), 1, 190) > 0.55 && y > HORIZON - 1.1 ? PANES + Math.floor(hash(Math.floor(x * 1.5), 2, 190) * 6) : CITY))
  const fy = HORIZON - wheelR - 2.4
  for (const o of [-1, 1]) line(fx, fy, fx + o * wheelR * 0.55, HORIZON - 1, 0.42, CITY + 1)
  const wheelAt = (a: number) => WHEEL + mod(Math.floor((a / (2 * Math.PI)) * 24), WHEEL_N)
  const spokes = fine ? 20 : 8
  for (let a = 0; a < spokes; a++) {
    const q = (a / spokes) * 2 * Math.PI
    line(fx, fy, fx + Math.cos(q) * wheelR, fy + Math.sin(q) * wheelR, 0.16, (t) => (mod(t * 6, 1) < 0.22 ? wheelAt(q) : CITY + 1))
  }
  stroke((t) => [fx + Math.cos(t * 2 * Math.PI) * wheelR, fy + Math.sin(t * 2 * Math.PI) * wheelR], 2 * Math.PI * wheelR, 0.34, 0.34, (t) => (mod(t * 60, 1) < 0.55 ? wheelAt(t * 2 * Math.PI) : CITY + 1))
  if (fine) for (let a = 0; a < 20; a++) {
    const q = (a / 20) * 2 * Math.PI
    disc(fx + Math.cos(q) * (wheelR + 0.3), fy + Math.sin(q) * (wheelR + 0.3) + 0.4, 0.5, () => wheelAt(q))
  }
  disc(fx, fy, 0.8, () => WHEEL)

  // Lake Point Tower, on its own by the pier: dark glass, three rounded wings.
  {
    const x = at(small ? 0.29 : 0.322), th = 26, r = 3.9
    for (let i = -4; i <= 4; i++) reach(x + i, th)
    fill(x - r, HORIZON - th - 1.6, x + r, HORIZON + 1, (px0, y, X, Y) => {
      const u = (px0 - x) / r, up = HORIZON - y
      if (up > th) return Math.abs(u) < 0.42 ? STEEL : -1
      const wing = Math.abs(Math.sin((u + 1) * Math.PI * 0.75 + 0.4))
      if (fine && mod(up, 0.95) > 0.3 && mod(px0, 0.8) > 0.2 && up > 1.5 && hash(Math.floor(px0 / 0.8), Math.floor(up / 0.95), 191) > 0.74) return PANES + Math.floor(hash(Math.floor(px0 / 0.8), Math.floor(up / 0.95), 192) * 6)
      return STEEL + (dith(X, Y) < wing * 0.6 - 0.1 ? 1 : 0)
    })
  }

  // The city behind: a low wall of blocks along the shore, rising to the right.
  for (let x = at(small ? 0.34 : 0.352), i = 0; x < w; i++) {
    const s = inland(x)
    const tw = 4 + Math.floor(hash(i, 1, 61) * 5 + s * 3)
    slab(x, tw, 7 + 11 * hash(i, 2, 61) + 9 * s, 262 + i, { bay: 0.8 + 0.5 * hash(i, 4, 61), storey: 1 + 0.5 * hash(i, 5, 61), ribs: hash(i, 6, 61) > 0.75 })
    x += tw + (hash(i, 3, 61) > 0.8 ? 1 : 0)
  }
  // Far towers of the Loop, over the roofs. St. Regis first, in three stems.
  const regis = at(small ? 0.385 : 0.4)
  slab(regis - 5, 11, 21, 74, { roof: false })
  for (const [o, th, seed] of [[-4.6, 25, 75], [3.4, 30, 77], [-0.6, 37, 76]] as const) {
    for (let i = -2; i <= 2; i++) reach(regis + o + i, th)
    fill(regis + o - 3.4, HORIZON - th, regis + o + 3.4, HORIZON, (x, y, X, Y) => {
      const up = HORIZON - y
      const u = (x - (regis + o)) / (2.2 + 0.6 * Math.sin((up / 9) * Math.PI))
      if (Math.abs(u) > 1) return -1
      if (th - up < 0.4) return CITY + 2
      const c = Math.floor((u + 1) * 2.8), r = Math.floor(up / 0.9)
      if ((fine ? mod(up, 0.9) > 0.28 && mod((u + 1) * 2.8, 1) > 0.2 : mod(Math.floor(up) + Math.floor(x), 2) === 0) && up > 2) {
        const on = hash(c, r, seed)
        if (on > 0.72) return METER + METER_N + Math.min(METER_N - 1, Math.floor((up / 44) * METER_N))
        if (on > 0.54) return PANES + (Math.floor(on * 60) % 6)
      }
      return CITY + (dith(X, Y) < (u > 0.5 ? 0.85 : 0.1) ? 1 : 0)
    })
  }
  // Aon Center, plain and ribbed.
  if (!small) slab(at(0.446), 7, 33, 74, { band: 1, bay: 0.62, storey: 1, ribs: true })
  // Willis Tower, farther off than the Hancock, so it looks the shorter one.
  {
    const x = at(small ? 0.68 : 0.655), look: Look = { band: 0, bay: 0.72, storey: 0.95, face: 0.2, dark: true, roof: false }
    slab(x - 6, 12, 29, 70, look)
    slab(x - 6, 9, 36, 71, { ...look, base: 28.6 })
    slab(x - 3, 6, 42, 72, { ...look, base: 35.6 })
    slab(x - 2, 4, 47, 73, { ...look, base: 41.6 })
    if (fine) for (const [a, c, up] of [[-6, 6, 13], [-6, 6, 27], [-3, 3, 40], [-2, 2, 45.4]] as const) fill(x + a, HORIZON - up - 0.9, x + c, HORIZON - up, (_x, _y, X, Y) => STEEL + (dith(X, Y) < 0.1 ? 1 : 0))
    mast(x - 1, 47, 54, 0)
    mast(x + 1, 47, 56, 1)
  }
  // Trump Tower's rounded steps and spire.
  if (!small) {
    const x = at(0.575)
    slab(x - 4, 9, 27, 180, { bay: 0.75, storey: 1, roof: false })
    slab(x - 3, 7, 34, 181, { base: 26.6, bay: 0.75, storey: 1, roof: false })
    slab(x - 1.6, 4, 38, 182, { base: 33.6, bay: 0.75, storey: 1, roof: false })
    stroke((t) => [x + 0.4, HORIZON - 38 - 8 * t], 8, 0.5, 0.14, CITY)
  }
  // Water Tower Place's tall slab, behind the Hancock's shoulder.
  const kx = at(small ? 0.5 : 0.51) + 0.5
  slab(kx - 16, 10, 38, 193, { band: 1, bay: 0.7, storey: 1, ribs: true })
  slab(kx - 21, 6, 28, 194, { bay: 0.8 })
  // The Hancock: tapered, cross-braced, a crown of light and two masts.
  const tall = 59
  for (let i = -9; i <= 9; i++) reach(kx + i, tall)
  fill(kx - 11, HORIZON - tall, kx + 11, HORIZON + 1, (x, y, X, Y) => {
    const up = HORIZON - y
    const half = 10.4 - (up / tall) * 4.6, u = x - kx
    if (Math.abs(u) > half) return -1
    if (tall - up < (fine ? 0.4 : 1)) return STEEL + 2
    if (up > tall - 4.4 && up < tall - (fine ? 3 : 3.4)) return PANES + 5
    const floor = 11.2, high = mod(up, floor)
    const cross = Math.abs(Math.abs((high / floor) * 2 - 1) * half - Math.abs(u))
    if (half - Math.abs(u) < (fine ? 0.45 : 0.9) || cross < (fine ? 0.36 : 0.62) || (fine && high < 0.35)) return STEEL + 1
    const c = Math.floor((u + 12) / 0.85), r = Math.floor(up)
    const pane = fine ? mod((u + 12) / 0.85, 1) > 0.22 && mod(up, 1) > 0.26 && mod(up, 1) < 0.8 : Math.floor(up) % 2 === 0 && mod(Math.floor(u + 20), 2) === 0
    if (up > 2 && up < tall - 5 && pane && hash(c, r, 78) > 0.42) return METER + Math.min(METER_N - 1, Math.floor((up / tall) * METER_N))
    return STEEL + (dith(X, Y) < (u > half * 0.45 ? 0.5 : 0.04) ? 1 : 0)
  })
  mast(kx - 3, tall, tall + 13, 1)
  mast(kx + 3, tall, tall + 16, 0)
  // The Palmolive Building in front of it, stone, stepping up to its beacon.
  {
    const x = kx + 11
    for (const [half, th, base] of [[6.5, 13, -0.5], [4.8, 19, 12.6], [3.2, 25, 18.6]] as const) {
      slab(x - half, half * 2, th, 195 + th, { base, bay: 0.9, storey: 1.1, ribs: true, close: true, roof: false })
      fill(x - half, HORIZON - th - 0.5, x + half, HORIZON - th + 0.4, PANES + 5)
    }
    line(x, HORIZON - 25, x, HORIZON - 29, 0.5, BLOCK + 1)
    disc(x, HORIZON - 29.4, 0.6, () => BEACON + 1)
  }
  // 900 North Michigan, with a lantern on each corner of its roof.
  {
    const x = at(small ? 0.6 : 0.615)
    slab(x - 5, 11, 41, 196, { band: 1, bay: 0.8, storey: 1, roof: false })
    for (const o of small ? [-3.6, 3.6] : [-4, -1.3, 1.6, 4.4]) {
      fill(x + 0.5 + o - 0.9, HORIZON - 43.4, x + 0.5 + o + 0.9, HORIZON - 41, PANES + 5)
      line(x + 0.5 + o, HORIZON - 43.4, x + 0.5 + o, HORIZON - 45.4, 0.5, CITY + 1)
    }
  }

  // The Gold Coast: apartment towers along the drive, larger the nearer they are.
  const blocks = small
    ? ([[0.735, 9, 27, -1], [0.79, 11, 33, 2], [0.86, 12, 29, -1], [0.915, 15, 46, 2], [0.985, 9, 38, -1]] as const)
    : ([[0.69, 9, 27, -1], [0.715, 10, 37, 2], [0.742, 8, 24, -1], [0.763, 12, 31, -1], [0.793, 13, 39, 2], [0.825, 11, 28, -1], [0.85, 15, 42, -1], [0.886, 12, 34, 2], [0.93, 19, 54, -1], [0.955, 13, 63, 2], [0.99, 14, 36, -1]] as const)
  const order = [...blocks].sort((p, q) => p[2] % 7 - (q[2] % 7))
  order.forEach(([t, tw, th, band], i) => {
    const s = inland(t * w)
    slab(at(t) - Math.round(tw / 2), tw, th, 320 + i, { band, bay: 1 + s * 0.45, storey: 1.2 + s * 0.5, face: 0.24 + 0.2 * hash(i, 1, 197), ribs: hash(i, 2, 197) > 0.6, close: true })
  })

  // The shore: trees along the drive, its lamps, and the stone edge of the lake.
  const edge = (x: number) => HORIZON + foot(x)
  for (let X = Math.max(0, Math.floor((landX + 8) * k)); X < W; X++) {
    const x = (X + 0.5) / k, s = inland(x)
    const crown = (0.8 + 6.4 * s ** 1.4) * (0.55 + 0.75 * lerp(noise(x / 1.6, 1, 198), noise(x / 4.2, 1, 204), s) + 0.25 * noise(x / 0.7, 2, 198))
    const wall = 0.5 + 1.5 * s, sand = 0.3 + 1.2 * s
    const low = edge(x)
    for (let Y = Math.floor((low - wall - sand - crown) * k); Y < low * k; Y++) {
      const y = (Y + 0.5) / k, up = low - y
      if (up < wall) b.lay(X, Y, up > wall - 0.4 ? PIER : tone(PIER, 4, 2 + (mod(x + Math.floor(up) * 1.3, 2 + s * 2) < 0.25 ? 1 : 0) + (up < 0.5 ? 0.8 : 0), X, Y))
      else if (up < wall + sand) b.lay(X, Y, tone(DUNE, 8, 5 + noise(x / 2, y, 199), X, Y))
      else {
        const r = (up - wall - sand) / crown
        b.lay(X, Y, tone(GRASS, GRASS_N, -0.2 + r * 1.5 + 1.5 * (lerp(noise(x / 0.8, y / 0.55, 200), noise(x / 2.1, y / 1.3, 203), s) - 0.42), X, Y))
      }
    }
  }
  for (let x = landX + 14; x < w; x += 6 + inland(x) * 9) {
    const s = inland(x), y = edge(x) - 0.8 - 2.7 * s
    line(x, y, x, y - 1 - 5.5 * s, 0.2 + 0.2 * s, PIER + 4)
    disc(x, y - 1.2 - 5.6 * s, (fine ? 0.4 : 0.6) + 0.5 * s, () => PANES + 5)
  }

  // The harbor light, far out on the end of its breakwater.
  {
    const x = v.lightX, y = HORIZON - 0.4
    fill(x - 9, HORIZON - 0.6, x + (small ? 13 : 24), HORIZON + 1.3, (px0, py, X, Y) => (py < HORIZON - 0.6 + 0.9 * noise(px0 / 1.3, 3, 201) ? -1 : tone(PIER, 4, 0.8 + (py - HORIZON) * 1.2 + 1.2 * noise(px0, py * 2, 202), X, Y)))
    fill(x - 4.4, y - 1.6, x + 4.4, y, PIER + 1)
    for (const [o, wide, high] of [[-3, 2.6, 2.8], [2.9, 3, 3.2]] as const) {
      fill(x + o - wide / 2, y - 1.6 - high, x + o + wide / 2, y - 1.6, (px0) => (px0 > x + o + wide * 0.2 ? HOUSE + 2 : HOUSE))
      if (fine) fill(x + o - 0.4, y - 1.6 - high * 0.72, x + o + 0.3, y - 1.6 - high * 0.36, HOUSE + 7)
      fill(x + o - wide / 2 - 0.3, y - 3.2 - high, x + o + wide / 2 + 0.3, y - 1.6 - high, (px0, py) => (Math.abs(px0 - x - o) > (wide / 2 + 0.3) * (1 - ((y - 1.6 - high - py) / 1.6) * 0.7) ? -1 : px0 > x + o ? HOUSE + 5 : HOUSE + 3))
    }
    fill(x - 2, y - 9, x + 2, y - 1.6, (px0, py, X, Y) => {
      const u = (px0 - x) / lerp(1.9, 1.25, (y - 1.6 - py) / 7.4)
      return Math.abs(u) > 1 ? -1 : tone(HOUSE, 3, 0.7 + u * 1.2, X, Y)
    })
    fill(x - 1.8, y - 9.5, x + 1.8, y - 9, HOUSE + 8)
    fill(x - 1, y - 11.2, x + 1, y - 9.5, LAMP)
    fill(x - 1.4, y - 12.2, x + 1.4, y - 11.2, (px0, py) => (Math.abs(px0 - x) > 1.4 - (y - 11.2 - py) * 0.7 ? -1 : HOUSE + 3))
    line(x, y - 12, x, y - 13.4, 0.2, HOUSE + 8)
  }

  // All of it on the water: its dark, then its lights in streaks.
  for (let Y = rows; Y < Math.min(H, rows + 56 * k); Y++) {
    const y = (Y + 0.5) / k
    const row = Math.floor(Math.log(1 + (y - HORIZON) * 0.16) * 42)
    for (let X = 0; X < W; X++) {
      const i = px[Y * W + X]!
      if (i < WATER || i >= WATER + ZONES * CYCLE) continue
      const x = (X + 0.5) / k, d = y - HORIZON - foot(x)
      const off = (hash(row, 4, 64) - 0.5) * (1 + d * 0.16)
      const high = tops[clamp(Math.floor(x + off + (noise(x / 2, y * 2, 67) - 0.5) * 2), 0, w - 1)]!
      const run = 0.6 * hash(Math.floor((x + hash(row, 1, 65) * 9) / (1.3 + d * 0.09)), row, 66) + 0.4 * noise(x / (0.8 + d * 0.06), y * 3, 68)
      if (high > 14 && d < high * 0.8 && run > 0.67 + d * 0.0045) px[Y * W + X] = STREAK + (Math.floor(run * 97 + row * 1.7) % STREAK_N)
      else if (d * 1.5 < high && i < WATER + 2 * CYCLE && run > 0.24) px[Y * W + X] = i + CYCLE
    }
  }
  // The lamp's own reflection, under the light.
  for (let y = HORIZON + 1.8; y < HORIZON + 40; y += 0.5) {
    const d = y - HORIZON, i = Math.round(y * 2)
    const cx = v.lightX + (hash(i, 1, 70) - 0.5) * d * 0.16, half = hash(i, 2, 70) * (0.5 + d * 0.06)
    if (hash(i, 3, 70) > 0.3 + d * 0.012) stroke((t) => [cx - half + 2 * half * t, y], 2 * half + 0.2, 0.42, 0.42, LAMP + 1 + (i % 2))
  }
}

// ------------------------------------------------------------------------- raft

// How far a point on the water is from the raft, measured on the water: rows
// count for more than columns, the lower our eye is.
const offRaft = (v: View, x: number, y: number) => {
  const near = clamp((y - HORIZON) / (v.front - HORIZON), 0.2, 1.4)
  const side = Math.max(0, Math.abs(x - v.mid) - v.half(clamp(y, v.back, v.front))) / near
  const over = Math.max(0, v.back - y, (y - v.front - v.face) * 1) * 2.6 / near
  return Math.hypot(side, over)
}

export const paintRaft = (b: Brush, v: View) => {
  const { px, k, W, H, fill, tone, stroke, line } = b
  const { mid, small, back, front, face, half, ground } = v
  const fine = k > 1

  // Rings that run out over the water when the raft drops, and the colors of
  // its strip of lamps, both broken up by the waves.
  for (let Y = Math.floor((back - 22) * k); Y < H; Y++) {
    const y = (Y + 0.5) / k
    for (let X = 0; X < W; X++) {
      const x = (X + 0.5) / k
      const far = offRaft(v, x, y)
      if (far <= 0 || far > 60 || px[Y * W + X]! < WATER || px[Y * W + X]! >= RING) continue // not over the float
      const wob = noise(x / 9, y / 3, 210) * 4
      const ring = Math.floor(((far + wob) / 60) * RING_N)
      const run = 0.55 * noise(x / 5, y * 1.6, 211) + 0.45 * noise(x / 1.6, y * 3.2, 212)
      if (far < 34 && run > 0.5 + far * 0.008) px[Y * W + X] = NEON + NEON_N + mod(Math.floor(((x - mid) / (small ? 16 : 20)) + (noise(x / 3, y, 213) - 0.5) + 40), NEON_N)
      else if (run < 0.4 - far * 0.0016) px[Y * W + X] = RING + clamp(ring, 0, RING_N - 1)
    }
  }

  // The raft's own dark on the water in front of it.
  for (let Y = Math.floor((front + face - 1) * k); Y < Math.min(H, (front + face + 9) * k); Y++) {
    const y = (Y + 0.5) / k, d = y - front - face
    for (let X = Math.max(0, Math.floor((mid - half(front)) * k)); X < Math.min(W, (mid + half(front)) * k); X++) {
      const x = (X + 0.5) / k, is = px[Y * W + X]!
      if (is >= WATER && is < WATER + (ZONES - 1) * CYCLE && noise(x / 4, y * 1.7, 223) > 0.12 + d * 0.075) px[Y * W + X] = is + CYCLE
    }
  }

  // The deck: boards that run away from us, grey where feet have been.
  fill(0, back, b.w, front, (x, y, X, Y) => {
    const wide = half(y), u = (x - mid) / wide
    if (Math.abs(u) > 1) return -1
    const boards = small ? 26 : 34
    const c = Math.floor((u + 1) * 0.5 * boards), f = (u + 1) * 0.5 * boards - c
    const gap = fine ? f < 0.09 : f < 0.16
    const butt = Math.abs(y - (back + (front - back) * (0.25 + 0.6 * hash(c, 1, 214)))) < (fine ? 0.16 : 0.3)
    if (gap || butt) return SAND + (dith(X, Y) > 0.5 ? 1 : 0)
    const grain = (noise(x * 2.4, y * 0.5 + c * 7, 215) - 0.5) * 2.4
    const worn = 1.4 * (noise(x / 14, y / 6, 216) - 0.5)
    return tone(SAND, SAND_N, 5.4 + 2.6 * (hash(c, 2, 214) - 0.5) + grain + worn + (y - back) * 0.05, X, Y)
  })
  // A frame of darker timber round it.
  for (const s of [-1, 1]) line(mid + s * half(back), back, mid + s * half(front), front, 1.4, (_t, X, Y) => tone(WOOD, 5, 1.6, X, Y))
  fill(mid - half(back), back - 0.5, mid + half(back), back + 0.5, WOOD + 1)
  const L = mid - half(front), R = mid + half(front)
  fill(L - 0.6, front - 1, R + 0.6, front + 2.4, (x, y, X, Y) => {
    if (y < front - 0.4) return WOOD + 4
    if (mod(x - mid + 400, 24) < 0.3) return WOOD
    return tone(WOOD, 5, 2.3 - (y - front) * 0.5 + (noise(x / 5, y * 2, 217) - 0.5) * 1.6, X, Y)
  })
  // The strip of lamps under the lip.
  fill(L, front + 2.4, R, front + 3.3, (x) => (mod(x, 1.6) < 0.4 && fine ? BLACKS : NEON + mod(Math.floor((x - mid) / (small ? 16 : 20) + 40), NEON_N)))
  // Barrels underneath, and the lake climbing them as the raft drops. Each row
  // of HULL is a height: src/lake-scene.ts colors it wet or dry.
  fill(L + 1, front + 3.3, R - 1, front + face, (x, y) => {
    if (front + face - y < 1.6 * noise(x / 2.6, 5, 222)) return -1
    const pitch = small ? 15 : 17, u = (mod(x - mid, pitch) / pitch) * 2 - 1
    // The waterline is never quite straight.
    const lap = 1.7 * (noise(x / 5, 2, 222) - 0.5) + 0.9 * (noise(x / 1.4, 3, 222) - 0.5)
    const high = (front + face - y) / (face - 3.3), row = clamp(Math.floor(high * (HULL_N / 2) + lap), 0, HULL_N / 2 - 1)
    return HULL + row + (Math.abs(u) > 0.86 ? HULL_N / 2 : 0)
  })
  // Cleats, a fender on each corner, and a ladder down into the lake.
  for (const s of [-1, 1]) {
    const x = mid + s * (half(front) - 7)
    line(x - 1.6, front - 1.7, x + 1.6, front - 1.7, 0.7, PIER)
    line(x, front - 1.7, x, front - 0.7, 0.8, PIER + 2)
    fill(mid + s * (half(front) - 1) - 1.3, front + 0.6, mid + s * (half(front) - 1) + 1.3, front + 6, (px0, y, X, Y) => {
      const u = (px0 - mid - s * (half(front) - 1)) / 1.3, e = Math.min(y - front - 0.6, front + 6 - y)
      return e < 1 && Math.abs(u) > Math.sqrt(clamp(1 - (1 - e) ** 2)) ? -1 : tone(HOUSE, 3, 0.6 + u * 1.2, X, Y)
    })
  }
  if (!small) {
    const x = mid - half(front) * 0.86
    for (const o of [0, 4]) stroke((t) => [x + o, front - 6 + 13 * t - 3 * Math.sin(Math.PI * Math.min(1, t * 2)) * (1 - t)], 14, 0.55, 0.55, PIER)
    for (const y of [front + 1.4, front + 4]) line(x, y, x + 4, y, 0.5, PIER + 1)
  }

  // A cooler, and a couple of bottles out beside it.
  if (!small) {
    const cx = mid + half(ground) - 11, y = ground + 3
    fill(cx - 8, y - 0.5, cx + 11, y + 1.5, (x, py, X, Y) => (((x - cx - 1.5) / 9.4) ** 2 + ((py - y - 0.4) / 1.1) ** 2 > 1 ? -1 : tone(SAND, SAND_N, 1.6, X, Y)))
    fill(cx - 6, y - 5.4, cx + 6, y + 0.6, (x, py, X, Y) => (py > y - 1.9 && py < y - 1.3 ? HOUSE + (x > cx + 3 ? 2 : 1) : tone(HOUSE + 3, 3, (x > cx + 3 ? 1.3 : 0.15) + (py - y + 5) * 0.12, X, Y)))
    fill(cx - 6.4, y - 7.4, cx + 6.4, y - 5.4, (x, py, X, Y) => tone(HOUSE, 3, (x > cx + 3.2 ? 1.1 : 0) + (py > y - 5.8 ? 0.9 : 0.1), X, Y))
    stroke((t) => [cx - 4.4 + 8.8 * t, y - 4.4 + 2.2 * Math.sin(Math.PI * t)], 10, 0.4, 0.4, HOUSE + 1)
    for (const [o, tint] of [[8, GRASS + 2], [10, WOOD + 1]] as const) {
      fill(cx + o - 0.7, y - 2.6, cx + o + 0.7, y + 0.6, (x) => (x > cx + o + 0.2 ? tint : tint + 1))
      fill(cx + o - 0.3, y - 4.2, cx + o + 0.3, y - 2.6, tint + 1)
    }
  }
}

// An inflatable flamingo, tied to the raft and riding beside it. A phone has no
// room beside, so there it has drifted off behind.
export const paintFloat = (b: Brush, v: View) => {
  const { fill, tone, stroke, disc, px, W, k } = b
  // Tied up beside the raft where there is room for it, else adrift behind.
  const beside = v.mid - v.half(v.front) - 27, adrift = v.small || beside < 20
  const z = v.small ? 0.56 : adrift ? 0.64 : 1
  const x = adrift ? v.discX - 2 : beside, y = adrift ? v.ground - 53 : v.front - 12
  // Its dark on the water first.
  fill(x - 17 * z, y, x + 17 * z, y + 6 * z, (px0, py, X, Y) => {
    const d = ((px0 - x) / (16 * z)) ** 2 + ((py - y - 1.4 * z) / (4.4 * z)) ** 2
    const is = px[Y * W + X]!
    return d < 1 - 0.7 * noise(px0 / 3, py * 1.6, 220) && is >= WATER && is < WATER + (ZONES - 1) * CYCLE ? is + CYCLE : -1
  })
  const pink = (l: number) => (_d: number, dx: number, dy: number, X: number, Y: number) => tone(FLOAT, 4, l - dy * 1.5 - dx * 0.5, X, Y)
  // The ring, back half first, then the near half over it.
  const ring = (from: number, to: number, lift: number) => {
    for (let a = from; a <= to; a += 0.05 / Math.max(1, k / 3)) disc(x + Math.cos(a) * 10.5 * z, y + (Math.sin(a) * 3.2 - 2) * z, 3.1 * z, pink(lift))
  }
  ring(Math.PI, 2 * Math.PI, 1.1)
  // Neck, head and bill, and a tail at the other end.
  const neck = (t: number) => [x + (10.5 + 3.4 * Math.sin(t * Math.PI * 1.15)) * z, y - (4 + 15 * t) * z] as const
  for (let t = 0; t <= 1; t += 0.02) disc(...neck(t), lerp(2.7, 1.7, t) * z, pink(1.5))
  const [hx, hy] = neck(1.03)
  disc(hx + z, hy, 2.7 * z, pink(1.7))
  stroke((t) => [hx + (3 + 2.8 * t) * z, hy + (0.4 + 2.6 * t * t) * z], 4 * z, 1.9 * z, 0.6 * z, (t) => (t > 0.5 ? BLACKS : HOUSE))
  disc(hx + 1.7 * z, hy - 0.6 * z, 0.5 * z, () => BLACKS)
  ring(0, Math.PI, 1.4)
  stroke((t) => [x - (12 + 3.4 * t) * z, y - (4 + 5 * t) * z], 6 * z, 3.4 * z, 0.8 * z, (_t, X, Y) => tone(FLOAT, 4, 2, X, Y))
  // Foam where it sits in the water, and its rope.
  fill(x - 14 * z, y - z, x + 14 * z, y + 3 * z, (px0, py) => {
    const edge = y + (1.2 + 3.2 * Math.sqrt(clamp(1 - ((px0 - x) / (13.4 * z)) ** 2)) - 2.6) * z
    return Math.abs(py - edge - 0.5 * z) < 0.28 && noise(px0, 1, 221) > 0.42 ? CLOUD + CLOUD_N - 2 : -1
  })
  if (adrift) return
  const rx = v.mid - v.half(v.front) + 7
  stroke((t) => [lerp(x + 11, rx, t), lerp(y - 3, v.front - 1.7, t) + 5 * Math.sin(Math.PI * t)], rx - x - 8, 0.4, 0.4, PIER)
}
