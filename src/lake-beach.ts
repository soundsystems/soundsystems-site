// The view from Washington Park Beach in Michigan City, Indiana, at the south end
// of the lake, looking west. Mount Baldy, the dune that walks, is down the shore
// on the left; the 1904 East Pierhead Light stands at the end of its pier with
// the iron catwalk running out to it; and Chicago is 39 miles off across the
// water on the right, so far that the lake hides its bottom 700 feet.
//
// Bearings from the sand by the bathhouse: the dune 225 degrees, the light 266,
// Willis Tower 285.5, the Hancock 287.7. The sun goes down at 238 in December
// and 302 in June, and right behind the city in late April and late August.
//
// Three liberties. The dune and the city are drawn larger than they look from
// there, and the power plant that stands in front of the dune is left out.

import { buildDune, farShore, meet } from "./lake-dune.ts"
import { clamp, hash, lerp, noise, smooth } from "./lake-noise.ts"
import {
  BEACON, CITY, CLOUD, CLOUD_N, CYCLE, DUNE, DUNE_N, GLINT, GRASS, GRASS_N, HEIGHT, HORIZON, HOUSE, LACE, LACE_N, LAMP, METER, METER_N, PANES, PIER,
  SAND, SAND_N, SINK, STREAK, STREAK_N, SURF, SURF_N, WATER, WOOD, ZONES
} from "./lake-scene.ts"
import { dith, mod, paintWater, placeOf, type Brush } from "./lake-view.ts"

const step = (a: number, b: number, v: number) => smooth(clamp((v - a) / (b - a)))

const FLOOR = HEIGHT - SINK
const NEAR_Y = FLOOR - 61 // the waterline closest to us
const Z = 0.074 // units to a pixel of the photograph the light was measured on

const view = (w: number, bearing: number) => {
  const small = w < 280
  const mid = Math.round(w / 2)
  const duneW = small ? w * 0.3 : Math.min(w * 0.27, 190)
  const lightX = Math.round(small ? w * 0.42 : Math.max(duneW + 60, w * 0.385))
  // The city, from its south end to the Hancock.
  const cityX = small ? w * 0.6 : w * 0.56, cityW = small ? w * 0.37 : Math.min(w * 0.36, 230)
  // Where the sun goes down, between the things whose bearings we know.
  const marks: [number, number][] = [[225, duneW * 0.4], [266, lightX], [284.5, cityX], [287.8, cityX + cityW], [303, w * 1.04]]
  let i = 1
  while (i < marks.length - 1 && bearing > marks[i]![0]) i++
  const [b0, x0] = marks[i - 1]!, [b1, x1] = marks[i]!
  const sunX = Math.round(lerp(x0, x1, (bearing - b0) / (b1 - b0))) + 0.5
  // The pier: level at the head, a little nearer to us where it leaves the shore.
  const deck = HORIZON + 4.5
  const headX = lightX + 9.5, rootX = duneW * (small ? 0.8 : 0.86)
  const come = (x: number) => clamp((headX - x) / (headX - rootX))
  const pierTop = (x: number) => deck + come(x) ** 1.2 * (small ? 3 : 5)
  const pierFoot = (x: number) => pierTop(x) + 3.4 + come(x) * 1.6
  const rocks = headX + (small ? 9 : 13) // riprap off the end
  // The breakwater past it, and its own small light.
  const wall = [rocks + (small ? 2 : 9), rocks + (small ? 23 : 62)] as const
  const wallY = HORIZON + 2.6
  return {
    small, mid, ground: FLOOR - 15, discX: Math.round(w * (small ? 0.55 : 0.5)) + 0.5, sunX, split: -1,
    lamp: { x: lightX + 0.5, y: deck - 27.6, wide: 2.6, reach: Math.min(w * 0.5, 170) },
    party: Math.round(w * (small ? 0.69 : 0.56)), stand: [rootX, rocks, Math.round(deck + 4)] as const, lake: SURF + SURF_N - 20,
    duneW, lightX, cityX, cityW, deck, headX, rootX, come, pierTop, pierFoot, rocks, wall, wallY
  }
}
type View = ReturnType<typeof view>

const back = (b: Brush, v: View, done?: (part: number) => void) => {
  const { px, w, k, W, H, lay } = b
  const { small, duneW } = v
  paintWater(b, v.discX, 45)
  done?.(0.5)

  // ------------------------------------------------------------------- shore
  const farY = HORIZON + 6
  const footX = duneW * 0.72
  const shoreY = (x: number) => {
    const u = (x - footX * 0.55) / (w - footX * 0.55)
    if (u < 0) return farY + u * 30
    return farY + (NEAR_Y - farY) * (1 - Math.exp(-u * (small ? 5 : 6))) + 3 * Math.sin(u * 6.2 + 0.8) * clamp(u * 3)
  }
  const depth = (y: number) => clamp((y - HORIZON) / (NEAR_Y - HORIZON), 0, 1.3)
  // The beach: the same contours for the wash to climb, with finer lobes. Along
  // the shore they crowd together and spread out again, so the foam is thin in
  // one place and wide in the next, and it draws in to a thread far away.
  for (let X = 0; X < W; X++) {
    const x = (X + 0.5) / k
    const s = shoreY(x)
    const lobeA = (noise(x / 21, 7, 20) - 0.5) * 7
    const crowd = 0.62 + 0.85 * noise(x / 13, 11, 41) * (0.8 + 0.4 * noise(x / 5, 12, 42))
    const bay = x < duneW * 1.5
    for (let Y = Math.max((HORIZON + 2) * k, bay ? 0 : Math.floor((s - 26) * k)); Y < H; Y++) {
      const y = (Y + 0.5) / k
      const scale = 0.2 + 0.8 * depth(y)
      const lobe = lobeA + (noise(x / 7, y / 9, 21) - 0.5) * 3.4 + (noise(x / 2.3, y / 3, 29) - 0.5) * 1.3
      let t = (y - s) / scale + lobe
      if (bay) t = meet(t, farShore(x, y, duneW, HORIZON))
      if (t < 16 && t > -12) t = 5 + (t - 5) / lerp(1, crowd, clamp((16 - Math.abs(t - 5)) / 5))
      const b = dith(X, Y)
      if (t > 14) {
        const dry = clamp((t - 14) / 16)
        // Wind ripples, closer together with distance, then grain by grain.
        const ripple = (noise(x / 11 + y * 0.25, y / 1.6, 22) - 0.5) * clamp(dry * 3.5)
        const comb = Math.sin((y / (0.35 + 0.5 * scale) + 2.6 * noise(x / 6, y / 4, 33)) * 4) * 0.55 * dry
        const grain = (hash(X, Y, 34) - 0.5) * 1.1
        px[Y * W + X] = SAND + clamp(Math.floor(0.5 + 0.5 * clamp(dry * 5) + dry * 5.6 + ripple * 3 + comb + grain + b - 0.5), 0, SAND_N - 1)
        if (hash(X >> 1, Y >> 1, 35) > 0.9993) px[Y * W + X] = SAND + (hash(X >> 1, Y, 36) > 0.5 ? 0 : SAND_N - 1)
      } else if (t > 14 - SURF_N) {
        // Offshore the contours only show as broken lines among the waves.
        if (t < -3) {
          const wisp = 0.65 * noise(x / (3 + scale * 7), y * 1.5, 24) + 0.35 * noise(x / (1 + scale * 2), y * 3.4, 25)
          if (wisp > 0.52 + (t + 3) * 0.013) continue
        }
        // The edge frays, more on the sand than out in the water.
        const fray = (noise(x * 1.7, y * 1.9, 43) - 0.5) * 2.2 * clamp((t + 4) / 6)
        let at = SURF + clamp(Math.floor(t + fray + (SURF_N - 14) + b - 0.5), 0, SURF_N - 1)
        if (scale > 0.3 && t > -2 && t < 10) {
          // What a wave leaves behind: a net of foam that has pulled apart,
          // its holes stretched along the shore and larger toward us.
          const v = t / 3 + 0.9 * (noise(x / 9, y / 5, 44) - 0.5)
          const u = x / (2.2 + 5.2 * scale) + 0.8 * (noise(x / 6, y / 3, 45) - 0.5)
          const uc = Math.floor(u), vc = Math.floor(v)
          let d1 = 9, d2 = 9
          for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
            const cx = uc + i + 0.15 + 0.7 * hash(uc + i, vc + j, 46), cy = vc + j + 0.15 + 0.7 * hash(uc + i, vc + j, 47)
            const d = Math.hypot(u - cx, v - cy)
            if (d < d1) {
              d2 = d1
              d1 = d
            } else if (d < d2) d2 = d
          }
          const whole = noise(x / 7, y / 3.2, 48) - 0.08 * clamp(4 - t, 0, 4)
          const wide = 0.3 / (k * (0.6 + scale)) + 0.09 * clamp((whole - 0.42) * 2.6)
          if (whole > 0.3 && d2 - d1 < wide) at = LACE + clamp(Math.floor(t + 2), 0, LACE_N - 1)
        }
        px[Y * W + X] = at
      }
    }
  }
  done?.(0.62)

  paintCity(b, v)
  done?.(0.7)
  paintWall(b, v)
  paintDune(b, v)
  paintPier(b, v)
  void H
  void lay
  return null
}

// ----------------------------------------------------------------- Chicago

// Every tower that clears the horizon from here, by its true bearing (0 the
// south end, 1 the Hancock) and by how many feet of it show.
const TOWERS: readonly [at: number, feet: number, wide: number, band: number][] = [
  [0, 209, 4, -1], [0.035, 120, 3, -1], [0.1, 95, 4, -1], [0.27, 240, 4, -1], [0.44, 150, 5, -1], [0.475, 116, 4, -1],
  [0.535, 118, 5, -1], [0.585, 293, 4, -1], [0.63, 162, 5, -1], [0.79, 105, 5, -1], [0.86, 251, 4, -1], [0.925, 129, 5, -1], [0.965, 150, 5, -1], [1.03, 154, 5, -1]
]
const FOOT = 0.036 // units to a foot

const paintCity = (b: Brush, v: View) => {
  const { px, w, k, W, H, rows, fill, stroke, line, disc } = b
  const { small, cityX, cityW } = v
  const fine = k > 1
  const tops = new Float32Array(w)
  const reach = (x: number, up: number) => {
    const i = Math.floor(x)
    if (i >= 0 && i < w) tops[i] = Math.max(tops[i]!, up)
  }
  const at = (t: number) => Math.round(cityX + t * cityW)
  type Look = { band?: number; base?: number; bay?: number; storey?: number; ribs?: boolean; tall?: number }
  // One tower: floors of small windows between piers, a lit corner, a parapet.
  // `band` makes a meter of its windows, as tall as the tower is.
  const slab = (cx: number, tw: number, th: number, seed: number, { band = -1, base = 0, bay = 0.8, storey = 1, ribs = false, tall = th }: Look = {}) => {
    const x0 = cx - tw / 2
    if (!fine) {
      bay = 2
      storey = 2
    }
    for (let i = 0; i < tw; i++) reach(x0 + i, th)
    const corner = x0 + tw * 0.74
    fill(x0, HORIZON - th, x0 + tw, HORIZON - base, (x, y, X, Y) => {
      const up = HORIZON - y
      const shaded = x > corner ? 0.75 : 0.06
      if (th - up < (fine ? 0.35 : 1)) return CITY + 2
      const col = (x - x0) / bay, row = up / storey
      const c = Math.floor(col), r = Math.floor(row), inX = col - c, inY = row - r
      const pane = fine ? inX > 0.22 && inX < 0.8 && inY > 0.26 && inY < (ribs ? 1 : 0.8) && x - x0 > 0.4 && x0 + tw - x > 0.35 : inX > 0.5 && inY > 0.5
      if (pane && up > 0.6 && th - up > 1) {
        const on = hash(c, r, seed)
        if (band >= 0 && on > 0.36) return METER + band * METER_N + Math.min(METER_N - 1, Math.floor((up / tall) * METER_N))
        if (on > 0.6) return PANES + Math.floor(hash(r, c, seed + 1) * 6)
        return CITY + (dith(X, Y) < shaded + 0.2 ? 1 : 0)
      }
      return CITY + (dith(X, Y) < shaded ? 1 : 0)
    })
  }
  const mast = (x: number, from: number, to: number, lamp = -1) => {
    stroke((t) => [x, HORIZON - lerp(from, to, t)], to - from, fine ? 0.7 : 0.4, 0.24, CITY)
    if (lamp >= 0) disc(x, HORIZON - to - 0.3, fine ? 0.45 : 0.7, () => BEACON + lamp)
  }

  // Between the towers only the tallest roofs clear the water, in a ragged line.
  for (let x = at(-0.03), i = 0; x < at(1.1); i++) {
    const t = (x - cityX) / cityW, tw = 2 + Math.floor(hash(i, 1, 61) * 4)
    const thick = 0.35 + 0.65 * Math.exp(-(((t - 0.55) / 0.3) ** 2))
    const th = 0.5 + 3.4 * thick * hash(i, 2, 61) ** 1.4
    if (th > 1) slab(x + tw / 2, tw, th, 162 + i)
    x += tw + (hash(i, 3, 61) > 0.6 ? 2 : 0)
  }
  for (const [t, feet, wide] of TOWERS) slab(at(t), wide * (small ? 0.85 : 1), feet * FOOT, 300 + Math.round(t * 100))

  // Willis Tower: nine tubes that step back, dark belts, and its two masts.
  {
    const x = at(0.32), z = small ? 0.86 : 1, top = 728 * FOOT, look: Look = { band: 0, bay: 0.7, storey: 0.95, tall: top }
    slab(x, 10 * z, top * 0.62, 70, look)
    slab(x - 0.8 * z, 8.4 * z, top * 0.74, 71, { ...look, base: top * 0.6 })
    slab(x, 6 * z, top * 0.87, 72, { ...look, base: top * 0.72 })
    slab(x, 3.8 * z, top, 73, { ...look, base: top * 0.85 })
    if (fine) for (const [half, up] of [[5, 0.3], [4.6, 0.6], [3, 0.84], [1.9, 0.965]] as const) fill(x - half * z, HORIZON - top * up - 0.8, x + half * z, HORIZON - top * up, (px0, _y, X, Y) => CITY + (dith(X, Y) < 0.2 + (mod(px0 * 1.4, 1) < 0.4 ? 0.3 : 0) ? 1 : 0))
    mast(x - 1.1 * z, top, top + 9, 0)
    mast(x + 1.1 * z, top, top + 10.6, 1)
  }
  // 311 South Wacker beside it, with its lit crown.
  fill(at(0.27) - 1.2, HORIZON - 240 * FOOT - 1.4, at(0.27) + 1.2, HORIZON - 240 * FOOT, PANES + 5)
  // The Franklin Center's two spires.
  {
    const x = at(0.375), top = 286 * FOOT
    slab(x, small ? 5 : 6, top * 0.8, 81)
    slab(x, small ? 3.6 : 4.4, top, 82, { base: top * 0.78 })
    for (const o of [-1.3, 1.3]) stroke((t) => [x + o, HORIZON - top - 3.2 * t], 3.2, 0.4, 0.14, CITY)
  }
  // Two Prudential's point.
  stroke((t) => [at(0.585), HORIZON - 293 * FOOT - 4.4 * t], 4.4, 1.7, 0.14, CITY)
  // Aon Center: one plain shaft, ribbed from top to bottom.
  slab(at(0.545) - (small ? 0 : 2), small ? 5 : 6, 437 * FOOT, 74, { band: 1, bay: 0.6, storey: 0.9, ribs: true })
  // Trump Tower's steps and spire, and the St. Regis, three stems that swell and
  // narrow. From here they stand all but one behind the other.
  {
    const x = at(small ? 0.655 : 0.665), top = 460 * FOOT
    slab(x, 6, top * 0.72, 180)
    slab(x + 0.4, 4.6, top, 181, { base: top * 0.7 })
    stroke((t) => [x + 0.6, HORIZON - top - 7.4 * t], 7.4, 0.6, 0.12, CITY)
  }
  {
    const x = at(small ? 0.755 : 0.735)
    for (const [o, th, seed] of [[-2.4, 0.72, 75], [2.4, 0.86, 77], [0, 1, 76]] as const) {
      const top = 506 * FOOT * th
      for (let i = -2; i <= 2; i++) reach(x + o + i, top)
      fill(x + o - 3, HORIZON - top, x + o + 3, HORIZON, (px0, y, X, Y) => {
        const up = HORIZON - y, half = 1.75 + 0.4 * Math.sin((up / 5) * Math.PI), u = (px0 - x - o) / half
        if (Math.abs(u) > 1) return -1
        if (top - up < 0.35) return CITY + 2
        const r = Math.floor(up / 0.85), c = Math.floor((u + 1) * 2.6)
        if (fine && mod(up, 0.85) > 0.28 && hash(c, r, seed) > 0.42 && up > 0.6) return METER + METER_N + Math.min(METER_N - 1, Math.floor((up / (506 * FOOT)) * METER_N))
        return CITY + (dith(X, Y) < (u > 0.4 ? 0.8 : 0.1) ? 1 : 0)
      })
    }
  }
  // The Hancock: tapered, cross-braced, a crown of light and two masts.
  {
    const x = at(1), top = 416 * FOOT
    for (let i = -3; i <= 3; i++) reach(x + i, top)
    fill(x - 5, HORIZON - top, x + 5, HORIZON, (px0, y, X, Y) => {
      const up = HORIZON - y, half = 4.1 - (up / top) * 1.1, u = px0 - x
      if (Math.abs(u) > half) return -1
      if (top - up < 0.35) return CITY + 2
      if (top - up > 1 && top - up < 1.9) return PANES + 5
      const cross = Math.abs(Math.abs(mod(up, 5) / 2.5 - 1) * half - Math.abs(u))
      if (fine && (half - Math.abs(u) < 0.35 || cross < 0.24 || mod(up, 5) < 0.25)) return CITY + 1
      const c = Math.floor((u + 8) / 0.75), r = Math.floor(up / 0.9)
      if ((fine ? mod(u + 8, 0.75) > 0.2 && mod(up, 0.9) > 0.26 : (X + Y) % 2 === 0) && up > 0.6 && up < top - 2 && hash(c, r, 78) > 0.36) return METER + 2 * METER_N + Math.min(METER_N - 1, Math.floor((up / top) * METER_N))
      return CITY + (dith(X, Y) < (u > half * 0.45 ? 0.5 : 0.04) ? 1 : 0)
    })
    mast(x - 1.3, top, top + 11.5, 1)
    mast(x + 1.3, top, top + 12.8, 0)
  }

  // Its lights on the water, far out.
  for (let Y = rows; Y < Math.min(H, rows + 30 * k); Y++) {
    const y = (Y + 0.5) / k, d = y - HORIZON
    const row = Math.floor(Math.log(1 + d * 0.16) * 42)
    for (let X = Math.max(0, Math.floor((cityX - 10) * k)); X < W; X++) {
      const i = px[Y * W + X]!
      if (i < WATER || i >= WATER + ZONES * CYCLE) continue
      const x = (X + 0.5) / k
      const off = (hash(row, 4, 64) - 0.5) * (1 + d * 0.16)
      const high = tops[clamp(Math.floor(x + off + (noise(x / 2, y * 2, 67) - 0.5) * 2), 0, w - 1)]!
      const run = 0.6 * hash(Math.floor((x + hash(row, 1, 65) * 9) / (1.3 + d * 0.09)), row, 66) + 0.4 * noise(x / (0.8 + d * 0.06), y * 3, 68)
      if (high > 7 && d < high * 0.9 && run > 0.66 + d * 0.006) px[Y * W + X] = STREAK + (Math.floor(run * 97 + row * 1.7) % STREAK_N)
      else if (d * 1.5 < high && i < WATER + 2 * CYCLE && run > 0.24) px[Y * W + X] = i + CYCLE
    }
  }
  void line
}

// --------------------------------------------------------------------- dune

const paintDune = ({ px, w, k, W, H, rows, lay, fill, tone, stroke, line }: Brush, { duneW, small }: View) => {
  const dune = buildDune(duneW, HORIZON, k, small)
  // The woods the dune is walking into: live oaks behind its back, and the bare
  // tops of the ones it has already reached.
  const crest = (x: number) => {
    const X = clamp(Math.round(x * k), 0, dune.X1 - 1)
    for (let y = 0; y < dune.rows; y++) if (dune.tone[y * dune.X1 + X]! >= 0) return (y + dune.Y0) / k
    return HORIZON
  }
  for (let i = 0; i < (small ? 26 : 46); i++) {
    const t = i / (small ? 26 : 46), x = -3 + t * duneW * 0.66 + hash(i, 1, 210) * 2
    const wild = noise(x / 9, 4, 211), size = (1.6 + 2.6 * hash(i, 2, 210)) * (1 - t * 0.55) * (small ? 0.8 : 1)
    if (wild < 0.34) continue
    const y = crest(Math.max(0, x)) - size * 0.45
    fill(x - size, y - size, x + size, y + size, (ax, ay, X, Y) => {
      const d = Math.hypot((ax - x) / size, (ay - y) / (size * 0.85)) + (noise(ax * 1.1, ay * 1.1, 212 + i) - 0.5) * 0.8
      return d > 1 ? -1 : tone(GRASS, GRASS_N, 0.2 + (y - ay) / size + (noise(ax * 2.2, ay * 2.2, 213) - 0.5) * 1.6, X, Y)
    })
  }
  for (let i = 0; i < 7; i++) {
    const x = duneW * (0.1 + 0.52 * hash(i, 3, 210)), y = crest(x) + 0.5, tall = (3 + 3.5 * hash(i, 4, 210)) * (small ? 0.75 : 1), lean = (hash(i, 5, 210) - 0.3) * 2
    stroke((q) => [x + lean * q * q, y - tall * q], tall, 0.55, 0.16, PIER + 4)
    if (k > 1) for (let j = 0; j < 4; j++) {
      const q = 0.4 + 0.16 * j, s = j & 1 ? 1 : -1
      line(x + lean * q * q, y - tall * q, x + lean * q * q + s * (1.7 - j * 0.25), y - tall * q - 1.1, 0.2, PIER + 4)
    }
  }
  for (let y = 0; y < dune.rows; y++) {
    const Y = y + dune.Y0
    for (let X = 0; X < dune.X1; X++) {
      const at = y * dune.X1 + X, v = dune.tone[at]!
      if (v < 0) continue
      const grain = (hash(X, Y, 35) - 0.5) * 0.7
      // The foot of it is the beach, so the two run into each other.
      const beach = dune.sandy[at]!
      if (beach > 0 && hash(X, Y, 37) * 0.5 + dith(X, Y) * 0.5 < beach) {
        if (hash(X, Y, 38) > beach ** 2) lay(X, Y, tone(SAND, SAND_N, 1.4 + v * 6 + grain - 0.5, X, Y))
      } else lay(X, Y, tone(DUNE, DUNE_N, v * (DUNE_N - 0.4) + grain - 0.5, X, Y))
    }
  }

  // Grass in single blades: each clump comes up out of the sand over a patch of
  // ground, leans off the lake wind, and has its shadow beside it.
  for (const { x, y, size, seed, kind } of dune.tufts) {
    const spread = size * (kind < 0.3 ? 0.62 : 0.4)
    fill(x - size * 1.5, y - size * 0.22, x + spread, y + size * 0.3, (ax, ay, X, Y) => {
      const at = Y * W + X, is = px[at]! & 511
      const far = ((ax - x + size * 0.45) / (size * 1.0)) ** 2 + ((ay - y - size * 0.05) / (size * 0.2)) ** 2
      const deep = (1 - far) * 3.4
      if (deep <= 0) return -1
      const down = Math.floor(deep + dith(X, Y))
      if (is >= DUNE && is < DUNE + DUNE_N) return Math.max(DUNE, is - down)
      return is >= SAND && is < SAND + SAND_N ? Math.max(SAND, is - down) : -1
    })
    const count = Math.round((kind < 0.3 ? 5 : kind > 0.8 ? 14 : 9) + size * 2.6)
    for (let i = 0; i < count; i++) {
      const o = hash(i, seed, 57) * 2 - 1, r = hash(i, seed, 50), q = hash(i, seed, 58)
      const tall = size * (0.35 + 0.75 * r) * (1 - 0.45 * Math.abs(o)) * (kind < 0.3 ? 0.8 : 1.1)
      const lean = (o * 0.55 + 0.32 + 0.3 * (q - 0.5)) * tall * (0.6 + 0.8 * q)
      const root = y + (q - 0.5) * size * 0.2
      stroke((t) => [x + o * spread + lean * t * t, root - tall * (t - 0.12 * t * t * t)], tall * 1.2, 0.34, 0.08, (t, X, Y) =>
        t < 0.3 && dith(X + i, Y) > 0.35 + t * 2.2 ? -1 : tone(GRASS, GRASS_N, 0.5 + r * 0.9 + t * 2.5, X, Y))
    }
  }

  void H
  void rows
  void w
}

// ------------------------------------------------------------ pier and light

// White water: some of it holds, the rest comes and goes with the waves.
const foam = (x: number, y: number) => (hash(Math.floor(x), Math.floor(y * 3), 75) > 0.45 ? CLOUD + CLOUD_N - 2 : GLINT + Math.floor(hash(Math.floor(x * 1.5), 1, 75) * CYCLE))

// Rock tipped along a line, and the lake working at it.
const riprap = ({ fill, tone }: Brush, from: number, to: number, footAt: (x: number) => number, size: number, heap: (x: number) => number, seed: number) => {
  for (let i = 0, x = from; x < to; i++) {
    const r = (0.7 + 1.1 * hash(i, 1, seed)) * size, high = r * (0.66 + 0.3 * hash(i, 2, seed))
    const lift = heap(x)
    for (let j = lift; j >= 0; j -= 1.1 * size) {
      const cx = x + (hash(i, j * 7, seed + 1) - 0.5) * r, cy = footAt(x) - j + 0.2
      fill(cx - r, cy - high, cx + r, cy + 0.35, (ax, ay, X, Y) => {
        const dx = (ax - cx) / r, dy = (cy - ay) / high
        const edge = dx * dx + Math.max(0, dy) ** 2 + (noise(ax * 1.4, ay * 1.7 + i * 9, seed + 2) - 0.5) * 0.45
        return edge > 1 ? -1 : tone(PIER, 4, 2.9 - dy * 2.2 + dx * 0.7 + (dy < 0.25 ? 0.6 : 0), X, Y)
      })
    }
    for (let j = 0; j < 3; j++) {
      const fx = x + (hash(i, 5 + j, seed) - 0.5) * 3 * size, fy = footAt(x) + 0.4 + j * 0.4 * size, half = (0.5 + 1.1 * hash(i, 8 + j, seed)) * size
      if (hash(i, 11 + j, seed) > 0.3 + j * 0.2) fill(fx - half, fy, fx + half, fy + 0.34, (ax, ay) => foam(ax, ay))
    }
    x += r * (1.1 + 0.6 * hash(i, 4, seed))
  }
}

// The breakwater, a low line of rock, with its small light on the end of it.
const paintWall = (b: Brush, v: View) => {
  const { fill, tone, line, disc, k } = b
  const [x0, x1] = v.wall, y = v.wallY
  fill(x0, y - 0.9, x1, y + 0.4, (x, _y, X, Y) => (Math.min(x - x0, x1 - x) < hash(X, 1, 88) ? -1 : tone(PIER, 4, 1.4 + (noise(x * 0.9, 2, 87) - 0.5), X, Y)))
  riprap(b, x0, x1, () => y, 0.62, (x) => 0.5 * noise(x / 5, 1, 86), 84)
  const x = x1 - 3.5, z = v.small ? 0.8 : 1
  fill(x - 2.2 * z, y - 1.9 * z, x + 2.2 * z, y - 0.4, (ax, _y, X, Y) => tone(PIER, 3, 0.4 + (ax - x) * 0.3, X, Y))
  fill(x - 1.5 * z, y - 9.4 * z, x + 1.5 * z, y - 1.9 * z, (ax, ay, X, Y) => {
    const up = (y - 1.9 * z - ay) / (7.5 * z), half = lerp(1.35, 0.62, up) * z
    if (Math.abs(ax - x) > half) return -1
    return up > 0.34 && up < 0.62 ? HOUSE + 3 + (ax > x ? 1 : 0) : tone(HOUSE, 3, 0.5 + ((ax - x) / half) * 0.9, X, Y)
  })
  fill(x - 0.95 * z, y - 9.8 * z, x + 0.95 * z, y - 9.3 * z, HOUSE + 8)
  if (k > 1) line(x, y - 9.8 * z, x, y - 11.6 * z, 0.3, HOUSE + 8)
  disc(x, y - 10.6 * z, 0.5, () => BEACON)
}

const paintPier = (b: Brush, v: View) => {
  const { px, k, W, H, lay, fill, tone, line, disc, stroke } = b
  const { deck, headX, rootX, lightX, come, pierTop, pierFoot, small, rocks } = v
  const fine = k > 1
  for (let X = Math.max(0, Math.round(rootX * k)); X < headX * k; X++) {
    const x = (X + 0.5) / k
    const top = pierTop(x), foot = pierFoot(x), deep = foot - top
    // What it stands in: its own dark, broken up by the waves.
    for (let Y = Math.round(foot * k); Y < (foot + deep * 1.3) * k && Y < H; Y++) {
      const y = (Y + 0.5) / k, at = Y * W + X, is = px[at]!
      if (is < WATER || is >= WATER + (ZONES - 1) * CYCLE) continue
      if (noise(x / 2.4, y * 2.2, 76) > 0.3 + ((y - foot) / deep) * 0.4) px[at] = is + CYCLE
    }
    // Poured concrete: a bright edge, stained down its face, dark where it is wet.
    for (let Y = Math.round(top * k); Y < foot * k; Y++) {
      const d = (Y + 0.5) / k - top
      const wet = step(deep - 1.7, deep - 1, d + (noise(x / 1.6, 1, 77) - 0.5) * 0.7)
      const stain = (noise(x * 0.8, d * 0.4, 72) - 0.5) * 1.2
      const joint = mod(x, 6.5) < 0.22
      lay(X, Y, d < 0.55 ? PIER : d < 0.8 ? PIER + 2 : joint ? PIER + 3 : tone(PIER, 4, 0.8 + d * 0.16 + stain + wet * 1.8, X, Y))
    }
    if (hash(Math.floor(x * 1.3), 3, 75) > 0.45) for (let Y = Math.round(foot * k); Y < (foot + 0.4) * k; Y++) lay(X, Y, foam(x, foot))
  }
  // Its root goes into the beach under a drift of sand, of whatever lies beside it.
  const edge = Math.round(rootX * k), sandy = (c: number) => (c >= SAND && c < SAND + SAND_N) || (c >= DUNE && c < DUNE + DUNE_N)
  for (let X = edge; X < (rootX + 8) * k; X++) {
    const x = (X + 0.5) / k, foot = pierFoot(x)
    const high = 6.6 * clamp(1 - (x - rootX) / 7.5) ** 1.5 * (0.85 + 0.3 * noise(x / 2, 1, 71))
    for (let Y = Math.round((foot - high) * k); Y < Math.round((foot + 0.4) * k); Y++) {
      const beside = px[Y * W + edge - 1 - Math.floor(hash(X, Y, 70) * 1.5 * k)]!
      px[Y * W + X] = sandy(beside) ? beside : tone(DUNE, DUNE_N, 4.6 + (hash(X, Y, 70) - 0.5), X, Y)
    }
  }

  // The catwalk: an iron deck on a row of trestles, each with its brackets, and a
  // rail. The keepers used it when waves came over the pier.
  const CAT = 8.2, RAIL = 1.9
  const bays = small ? 7 : 11, from = rootX + (small ? 4 : 6), to = lightX - 9
  const cat = (x: number) => pierTop(x) - CAT * (1 + come(x) * 0.12)
  for (let x = from; x < to; x += 0.5) {
    line(x, cat(x), x + 0.5, cat(x + 0.5), 0.62, PIER + 4)
    line(x, cat(x) - RAIL, x + 0.5, cat(x + 0.5) - RAIL, 0.24, PIER + 4)
    if (fine) line(x, cat(x) - RAIL * 0.5, x + 0.5, cat(x + 0.5) - RAIL * 0.5, 0.15, PIER + 4)
  }
  for (let i = 0; i <= bays * 3; i++) if (fine || i % 3 === 0) {
    const x = lerp(from, to, i / (bays * 3))
    line(x, cat(x), x, cat(x) - RAIL, 0.2, PIER + 4)
  }
  for (let i = 0; i <= bays; i++) {
    const x = lerp(from, to, i / bays), y = cat(x), foot = pierTop(x)
    line(x, y, x, foot, 0.62, PIER + 4)
    if (fine) line(x + 0.3, y + 0.4, x + 0.3, foot, 0.15, PIER + 5)
    for (const s of [-1, 1]) stroke((t) => [x + s * 2.1 * t * t, y + 2.5 - 2.3 * t], 3.2, 0.42, 0.3, PIER + 4)
    if (fine) line(x - 0.7, foot - 0.2, x + 0.7, foot - 0.2, 0.4, PIER + 4)
  }
  // Steps down to the pier, at the shore end.
  line(from, cat(from), from - 5, pierTop(from) - 0.4, 0.5, PIER + 4)
  line(from, cat(from) - RAIL, from - 5, pierTop(from) - 0.4 - RAIL, 0.22, PIER + 4)

  // The fog signal house: white boards on brick, square, under a red hipped roof.
  // We see its long side, and the west one in shade.
  const u = (n: number) => n * Z
  const hx = lightX - u(118), corner = hx + u(178), end = hx + u(232)
  const eave = deck - u(150), ridge = eave - u(54)
  fill(hx - 0.6, deck - 0.8, end + 0.6, deck, (x, _y, X, Y) => tone(PIER, 3, 0.4 + (x > corner ? 1 : 0), X, Y))
  fill(hx, eave, end, deck - 0.8, (x, y, X, Y) => {
    const side = x > corner
    const plate = mod(y - eave, 2.6) < 0.16 || mod(x - hx, 3.4) < 0.12
    const streak = (noise(x * 1.4, y * 0.35, 73) - 0.5) * 0.8
    const under = y < eave + 0.7 ? 0.8 : 0
    return Math.abs(x - corner) < 0.14 ? HOUSE + 1 : tone(HOUSE, 3, (side ? 1.65 : 0.1) + (plate ? 0.4 : 0) + streak + under, X, Y)
  })
  fill(hx - 0.7, ridge, end + 0.7, eave + 0.3, (x, y, X, Y) => {
    const t = (eave + 0.3 - y) / (eave + 0.3 - ridge)
    const x0 = lerp(hx - 0.7, lightX - u(48), t), x1 = lerp(end + 0.7, lightX + u(50), t), turn = lerp(corner, lightX + u(28), t)
    if (x < x0 || x > x1) return -1
    if (y > eave) return HOUSE + 5
    const seam = mod((x - x0) / (x1 - x0), 0.085) < 0.013
    return tone(HOUSE + 3, 3, (x > turn ? 1.7 : 0.35) + (seam ? 0.7 : 0) + (1 - t) * 0.3, X, Y)
  })
  // Windows, a door, a life ring.
  if (fine) {
    const sash = (x: number, y: number, sw: number, sh: number, lit: boolean) => {
      fill(x - 0.22, y - 0.22, x + sw + 0.22, y + sh + 0.3, HOUSE + 2)
      fill(x, y, x + sw, y + sh, (ax, ay) => (Math.abs(ax - x - sw / 2) < 0.1 || Math.abs(ay - y - sh / 2) < 0.1 ? HOUSE : lit ? HOUSE + 7 : HOUSE + 6))
    }
    sash(hx + 1.6, eave + 1.7, 1.5, 2.1, true)
    sash(hx + 5.6, eave + 1.7, 1.5, 2.1, true)
    sash(corner + 1.2, eave + 1.7, 1.2, 2.1, false)
    fill(hx + 8.9, deck - 5.1, hx + 11, deck - 0.8, (x, y) => (x < hx + 9.1 || x > hx + 10.8 || y < deck - 4.9 ? HOUSE + 2 : HOUSE + 5))
    disc(hx + 7.2, deck - 2.4, 0.85, (d) => (d > 0.45 ? HOUSE + 3 : -1))
  } else {
    fill(hx + 2, eave + 2, hx + 4, eave + 4, HOUSE + 7)
    fill(hx + 6, eave + 2, hx + 8, eave + 4, HOUSE + 7)
  }
  // The tower: eight white sides, straight up through the roof.
  const tw = u(45), gallery = ridge - u(124)
  fill(lightX - tw, gallery, lightX + tw, ridge + u(36), (x, y, X, Y) => {
    const a = (x - lightX) / tw
    if (y > ridge + u(8) + u(26) * (a < -0.5 ? 0.2 : a > 0.5 ? 0.4 : 1)) return -1
    const face = a < -0.62 ? 0.55 : a < 0.42 ? 0 : 1.6
    return tone(HOUSE, 3, face + (mod(y, 2.4) < 0.14 ? 0.35 : 0) + (noise(x * 1.5, y * 0.4, 74) - 0.5) * 0.6, X, Y)
  })
  if (fine) disc(lightX + 1, gallery + 1.6, 0.36, () => HOUSE + 2)
  // A brown stack stands against it.
  fill(lightX - u(42), ridge - u(52), lightX + u(6), ridge + u(24), (x, y, X, Y) => {
    const up = ridge + u(24) - y, half = up > u(62) ? u(14) : up > u(48) ? lerp(u(23), u(12), (up - u(48)) / u(14)) : u(23)
    return Math.abs(x - lightX + u(18)) > half ? -1 : tone(WOOD, 3, x > lightX - u(12) ? 0.2 : 1.1, X, Y)
  })
  // Gallery, lantern with its crossed bars, domed cap, ball and vane.
  const lx = lightX + 0
  fill(lx - u(56), gallery - u(30), lx + u(56), gallery, (x, y) => (y > gallery - u(8) || Math.abs(x - lx) < u(44) ? HOUSE + 8 : -1))
  for (const s of [-1, 1]) line(lx + s * u(55), gallery, lx + s * u(55), gallery - u(34), 0.24, HOUSE + 8)
  line(lx - u(56), gallery - u(32), lx + u(56), gallery - u(32), 0.26, HOUSE + 8)
  if (fine) for (let i = -3; i <= 3; i++) line(lx + i * u(17), gallery - u(6), lx + i * u(17), gallery - u(32), 0.14, HOUSE + 8)
  const glass = gallery - u(30), sill = glass - u(32)
  fill(lx - u(30), sill, lx + u(30), glass, (x, y) => {
    if (!fine) return LAMP
    const a = (x - lx) / u(15), c = (y - sill) / u(32)
    return Math.abs(mod(a, 1) - c) < 0.09 || Math.abs(mod(a, 1) - 1 + c) < 0.09 || Math.abs(x - lx) > u(28) ? HOUSE + 8 : LAMP
  })
  fill(lx - u(36), sill - u(24), lx + u(36), sill + 0.15, (x, y) => (Math.abs(x - lx) > u(35) * Math.sqrt(clamp((y - sill + u(24)) / u(24))) ? -1 : HOUSE + 8))
  disc(lx, sill - u(30), u(8), () => HOUSE + 8)
  if (fine) {
    line(lx, sill - u(36), lx, sill - u(48), 0.18, HOUSE + 8)
    line(lx - u(28), sill, lx - u(28), sill - u(38), 0.16, HOUSE + 8)
    line(lx - u(34), sill - u(36), lx - u(22), sill - u(36), 0.2, HOUSE + 8)
  }
  // Rock off the end of the pier.
  riprap(b, headX - 5, rocks, () => pierFoot(headX) + 0.2, 0.95, (x) => 3.4 * clamp(1 - (x - headX + 3) / (rocks - headX + 3)) ** 0.7, 78)

  // The lamp, broken up on the water from the foot of the rocks down.
  for (let y = pierFoot(lightX) + 3; y < NEAR_Y - (small ? 24 : 12); y += 0.5) {
    const d = y - HORIZON, i = Math.round(y * 2)
    const cx = lightX + 0.5 + (hash(i, 1, 70) - 0.5) * d * 0.16, half = hash(i, 2, 70) * (0.8 + d * 0.09)
    const is = px[Math.floor(y * k) * W + Math.floor(cx * k)]!
    if (is >= WATER && is < SURF && hash(i, 3, 70) > 0.3) stroke((t) => [cx - half + 2 * half * t, y], 2 * half + 0.2, 0.42, 0.42, LAMP + 1 + (i % 2))
  }
}

// -------------------------------------------------------------- foreground

const front = (b: Brush, { mid, small }: View) => {
  const { px, w, W, fill, tone, stroke } = b
  const ground = FLOOR - 15, gap = small ? 3 : 13
  const boxW = 50, boxX = (side: number) => (side < 0 ? mid - 27 - gap - boxW : mid + 27 + gap)
  // Sand blown up against the feet.
  for (const [a, b] of [[boxX(-1), boxX(-1) + boxW], [boxX(1), boxX(1) + boxW], [mid - 27, mid + 27]] as const) {
    fill(a, ground - 2.2, b, ground + 0.6, (x, y, X, Y) => {
      const up = 1.75 + 0.6 * noise(x / 7, a, 116) + 0.8 * Math.exp(-Math.min(x - a, b - x) / 2)
      return ground + 0.6 - y < up ? tone(SAND, SAND_N, 0.9 + (hash(X, Y, 117) - 0.5) * 1.1 + (ground - y) * 1.5, X, Y) : -1
    })
  }

  const fenceX0 = small ? w + 9 : Math.round(w * 0.78)
  let prev: [number, number] | null = null
  for (let x = fenceX0; x < w + 6; ) {
    const u = (x - fenceX0) / (w - fenceX0)
    const by = FLOOR - 27 + u * 25 + Math.sin(u * 8 + 1) * 1.6
    const tall = 7 + u * 13
    const lean = Math.sin(x * 0.13) * 1.6 + (hash(x, 1, 80) - 0.5) * 1.2
    if (prev) {
      const [px0, py0] = prev
      for (const f of [0.28, 0.76]) {
        for (const o of [-0.16, 0.16]) {
          const x1 = x + lean * f, y0 = py0 - tall * f, y1 = by - tall * f
          stroke((t) => [lerp(px0, x1, t), lerp(y0, y1, t) + Math.sin(t * Math.PI) * 0.4 + o * Math.cos(t * 14)], x1 - px0, 0.2, 0.2, PIER + 4)
        }
      }
    }
    if (hash(x, 2, 80) > 0.06) {
      const wide = 0.9 + u * 0.9
      // Its shade falls toward us, and pools where it goes into the sand.
      fill(x - tall * 0.4, by - 0.7, x + wide + 1, by + tall * 0.42, (sx, y, X, Y) => {
        const is = px[Y * W + X]!
        if (is < SAND || is >= SAND + SAND_N) return -1
        const v = y - by, off = Math.abs(sx - x - wide / 2 + v * 0.7) - wide * 0.5
        const deep = off < 0.25 && v > -0.2 ? 2.4 * (1 - v / (tall * 0.42)) : 0
        const pool = 2.6 * (1 - Math.hypot((sx - x - wide / 2) / (wide * 1.3), v / 0.75))
        return Math.max(SAND, is - Math.floor(Math.max(deep, pool, 0) + dith(X, Y)))
      })
      fill(x - 3, by - tall - 1, x + 5, by + 0.4, (sx, y, X, Y) => {
        const up = by - y, at = sx - x - (lean * up) / tall
        if (at < 0 || at > wide || up > tall - 0.5 * hash(X, x, 118)) return -1
        return tone(PIER + 4, 2, 0.1 + (at < 0.22 ? 0.8 : 0) + (noise(at * 5, up * 0.7 + x, 119) - 0.5) * 0.9 + (up / tall) * 0.3, X, Y)
      })
    }
    prev = [x, by]
    x += Math.round(3 + u * 3)
  }
  // Tall grass closest to us. It comes up through the sand over a patch of
  // ground, with short new blades among the long ones and its own shade.
  const clump = (x: number, size: number, seed: number) => {
    const wide = size * 0.46, by = FLOOR + 2
    fill(x - wide * 1.9, by - 3, x + wide * 1.4, by + 5, (ax, ay, X, Y) => {
      const is = px[Y * W + X]! & 511
      if (is < SAND || is >= SAND + SAND_N) return -1
      const deep = 1 - ((ax - x + wide * 0.3) / (wide * 1.6)) ** 2 - ((ay - by - 1) / 4) ** 2 + (noise(ax / 1.6, ay, 121) - 0.5) * 0.5
      return deep <= 0 ? -1 : Math.max(SAND, is - Math.floor(deep * 4 + dith(X, Y)))
    })
    const count = Math.round(16 + size * 2.4)
    for (let i = 0; i < count; i++) {
      const o = hash(i, seed, 84) * 2 - 1, r = hash(i, seed, 85), q = hash(i, seed, 86)
      const young = i % 3 === 0
      const tall = Math.max(2.4, size * (young ? 0.12 + 0.2 * r : 0.35 + 0.7 * r) * (1 - 0.35 * Math.abs(o)))
      const lean = young ? (o * 0.7 + 0.2) * tall : o * size * 0.36 + size * (0.12 + 0.34 * r)
      const root = by + (q - 0.5) * 4.4 * Math.sqrt(1 - o * o * 0.7), lit = hash(i, seed, 87) > 0.55 ? 0.9 : 0
      stroke((t) => [x + o * wide + lean * t * t, root - tall * t], tall * 1.15, 0.5 + size * 0.01, 0.1, (t, X, Y) =>
        t * tall < 1.3 && dith(X + i * 3, Y) > 0.2 + (t * tall) / 1.7 ? -1 : tone(GRASS, GRASS_N, lit + 0.35 + t * 2.7, X, Y))
    }
  }
  const patch = small ? w * 0.2 : Math.min(w * 0.24, 200)
  for (let x = -4, i = 0; x < patch; i++) {
    const u = 1 - x / patch
    clump(x, 7 + 23 * u ** 1.5 * (0.55 + 0.6 * hash(i, 1, 88)), i + 1)
    x += 4 + hash(i, 2, 88) * (6 + 16 * (1 - u))
  }
  for (let i = 0; i < (small ? 3 : 6); i++) clump(w - hash(i, 1, 89) * w * 0.07, 10 + hash(i, 2, 89) * 10, i + 60)

}

export const beach = placeOf<View>({
  name: "beach",
  view,
  back,
  front,
  // Boats sail on open water, and pass in front of the pier if they are nearer.
  before: ({ px, k, W, rows }, v) => (at) => {
    const is = px[at]!, Y = Math.floor(at / W)
    if ((Y < rows && is < WATER) || (is >= STREAK && is < SURF) || (is > LAMP && is < WOOD)) return 0
    if (is >= DUNE && is < GRASS + GRASS_N) return 255
    const x = ((at % W) + 0.5) / k, y = (Y + 0.5) / k
    if (x >= v.wall[0] - 1 && x <= v.wall[1] + 1 && y < v.wallY + 2) return 3
    if (x < v.rootX || x > v.rocks + 2 || y > v.pierFoot(x) + 2.5) return 255
    return Math.ceil(v.pierFoot(x) - HORIZON)
  }
})
