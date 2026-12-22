// The view from a raft just off Oak Street Beach, looking up: the Hancock
// straight ahead with the Palmolive and the Drake at its foot, the towers of the
// Gold Coast standing over us to the right, and the lake open on the left.

import { clamp, hash, lerp, noise } from "./lake-noise.ts"
import {
  BEACON, BLACKS, BLOCK, CITY, CLOUD, CLOUD_N, CYCLE, DIM, DIM_N, DUNE, DUNE_N, FLOAT, GRASS, GRASS_N, HEIGHT, HORIZON, HOUSE, HULL, HULL_N, LAMP, METER, METER_N,
  NAVY, NEON, NEON_N, PANES, PIER, RING, RING_N, SAND, SAND_N, SILVER, SINK, STEEL, STREAK, STREAK_N, WATER, VOID, WHEEL, WOOD, ZONES
} from "./lake-scene.ts"

import { dith, mod, paintWater, placeOf, type Brush } from "./lake-view.ts"

// ---------------------------------------------------------------- where it all is

export const viewOf = (w: number) => {
  const small = w < 280
  const mid = Math.round(w / 2)
  const left = small ? 27 : Math.round(w * 0.34) // where the city starts
  // The moon, and the sun as it comes up, stand over the open lake. The sun goes
  // down behind the city.
  const discX = Math.round(small ? 15 : w * 0.17) + 0.5
  const sunX = Math.round(left + 347 * 0.36) + 0.5
  const landX = left - (small ? 12 : 26)
  const inland = (x: number) => clamp((x - landX) / (w - landX))
  // Where the sand meets the lake, in rows under the horizon.
  const foot = (x: number) => (x < landX ? 0 : 0.8 + 6.4 * inland(x) ** 1.2)
  const ground = HEIGHT - SINK - 22 // what the rig stands on
  const front = ground + 11, face = 8.5 // the raft's near edge, and how much of it shows
  const half = (y: number) => ((small ? 93 : 124) * (y - HORIZON)) / (front - HORIZON)
  return { small, mid, discX, sunX, split: (discX + sunX) / 2, left, lamp: { x: left + 197 * 0.36, y: HORIZON - 46, wide: 1.2, reach: Math.min(w * 0.4, 130) }, party: Math.round(w * (small ? 0.46 : 0.31)), stand: [0, 0, 0] as const, lake: RING + RING_N, landX, inland, foot, ground, front, face, back: ground - 13, half }
}
export type View = ReturnType<typeof viewOf>

// ------------------------------------------------------------------------- city

// We look up at it. Walls lean in toward a point far overhead, floors get
// thinner the higher they are, and the side of a tower that turns away from us
// slopes down to the horizon.
const OVERHEAD = 300 // units to where the floors would run together
const TAN = HOUSE, FLOOD = HOUSE + 3, SIGN = HOUSE + 6 // brick towers, floodlit stone, and the red of the Drake's sign
const FADE = 82 // units up, where what is too tall for the picture starts to go into the page's black

type Look = {
  wall?: number // 3 shades, from this index
  side?: number // how much of it is the wall that turns away, to the right of the picture's middle its left one
  band?: number // most of its lit windows are a meter for this band of the music
  bay?: number
  storey?: number
  kind?: "grid" | "ribs" | "bands"
  base?: number // where it starts, for one standing on another
  roof?: boolean
  lit?: number // the part of its windows that are lit
}

export const paintCity = (b: Brush, v: View) => {
  const { px, w, k, W, H, rows, fill, tone, line, disc } = b
  const { left, inland, foot, landX, mid } = v
  const fine = k > 1
  const at = (photo: number) => left + photo * 0.36 // measured from a photo off the beach
  // How far a wall leans for each unit up, more to the sides.
  const lean = (x: number) => (x - mid) * (v.small ? 0.0021 : 0.00118)
  // Where a point in the picture would be if its wall stood straight.
  const straight = (x: number, up: number) => mid + (x - mid) / (1 - lean(mid + 1) * up)
  const leant = (x: number, up: number) => x - lean(x) * up
  const height = (up: number) => up / (1 - up / OVERHEAD) // as built, for counting floors
  const tops = new Float32Array(w)
  const reach = (x0: number, x1: number, up: number) => {
    for (let i = Math.max(0, Math.floor(x0)); i < Math.min(w, x1); i++) tops[i] = Math.max(tops[i]!, up)
  }
  // `inside` gets how far across the building a point is, straightened, its
  // height up the wall and which wall it is on.
  const building = (x0: number, x1: number, up: number, side: number, inside: (x: number, u: number, turned: number, X: number, Y: number) => number, base = 0) => {
    const right = x0 + x1 < mid * 2 // the turned wall is the one toward the middle
    const corner = right ? x1 - (x1 - x0) * side : x0 + (x1 - x0) * side
    const wide = Math.abs(lean((x0 + x1) / 2)) * up + 2
    fill(x0 - wide, HORIZON - up - 1, x1 + wide, HORIZON - base, (x, y, X, Y) => {
      const u0 = HORIZON - y
      const g = straight(x, Math.max(0, u0))
      if (g < x0 || g >= x1) return -1
      const turned = side ? clamp(right ? (g - corner) / (x1 - corner) : (corner - g) / (corner - x0)) : 0
      const u = u0 / (1 - 0.075 * turned)
      if (u > up || u < base) return -1
      const c = inside(g, u, turned, X, Y)
      if (c < 0 || u0 < FADE) return c
      const gone = Math.floor(((u0 - FADE) / (HORIZON - 4 - FADE)) * (DIM_N + 1) + dith(X, Y))
      return gone < 1 ? c : gone > DIM_N ? VOID : DIM + gone - 1
    })
  }
  const slab = (x0: number, wide: number, up: number, seed: number, { wall = CITY, side = 0.24, band = -1, bay = 1, storey = 1.3, kind = "grid", base = 0, roof = true, lit = 0.36 }: Look = {}) => {
    if (x0 > w + 30) return
    reach(x0, x0 + wide, up)
    if (!fine) {
      bay = 2
      storey = 2
    }
    building(x0, x0 + wide, up, side, (x, u, turned, X, Y) => {
      const shade = turned ? 0.72 : 0.08
      if (up - u < (fine ? 0.4 : 1)) return wall + 2
      const across = turned ? (turned * wide * side) / (bay * 0.62) : (x - x0) / bay
      const floors = height(u) / storey
      const c = Math.floor(across) + (turned ? 90 : 0), r = Math.floor(floors), ix = mod(across, 1), iy = mod(floors, 1)
      const edge = turned ? turned < 0.05 || turned > 0.95 : Math.min(x - x0, x0 + wide - x) < 0.4
      const pane = !fine ? ix > 0.5 && iy > 0.5
        : kind === "ribs" ? ix > 0.3 && ix < 0.8 && iy < 0.86
        : kind === "bands" ? iy > 0.36 && ix > 0.06
        : ix > 0.22 && ix < 0.8 && iy > 0.26 && iy < 0.8
      if (pane && !edge && up - u > 1.5 && u > base + 0.8) {
        // Neighbors on a floor tend to be up together.
        const on = 0.7 * hash(c, r, seed) + 0.3 * hash(Math.floor(c / 3), r, seed + 5)
        if (band >= 0 && on > 0.4) return METER + band * METER_N + Math.min(METER_N - 1, Math.floor((u / 90) * METER_N))
        if (on > 0.82 - lit * 0.6) return PANES + Math.floor(hash(r, c, seed + 1) * 6)
        return wall + (dith(X, Y) < shade * 0.6 ? 1 : 0)
      }
      return wall + (dith(X, Y) < shade + (fine ? 0.12 : 0) ? 1 : 0)
    }, base)
    if (!roof || up > 100) return
    // Plant rooms, pipes and a rail on the roof.
    const x = leant(x0 + wide * 0.5, up)
    if (wide > 6) fill(x - wide * 0.22, HORIZON - up - 1.5, x + wide * 0.16, HORIZON - up, wall)
    if (fine && hash(seed, 1, 67) > 0.5) line(x + wide * 0.26, HORIZON - up, x + wide * 0.26, HORIZON - up - 2.6, 0.22, wall)
  }

  // Streeterville, across the bend of the shore: low, and in the haze.
  for (let p = 2, i = 0; p < 136; i++) {
    const wide = 9 + hash(i, 1, 61) * 11
    slab(at(p), wide * 0.36, 9 + p * 0.05 + 13 * hash(i, 2, 61), 262 + i, { side: 0, bay: 0.7, storey: 1.1, kind: hash(i, 3, 61) > 0.6 ? "ribs" : "grid" })
    p += wide * 0.98
  }
  slab(at(18), 6, 29, 280, { bay: 0.7, storey: 1.1, kind: "ribs" })
  slab(at(62), 8, 26, 281, { bay: 0.8, storey: 1.1 })
  slab(at(88), 7, 34, 282, { bay: 0.7, storey: 1.1, kind: "bands" })
  // Water Tower Place, a pale slab over the Hancock's shoulder.
  slab(at(110), 13, 57, 193, { band: 1, bay: 0.75, storey: 1.15, kind: "ribs", side: 0.2 })

  // The Hancock: black, tapered, cross-braced, with a band of light under its
  // roof and two masts that leave the picture.
  {
    const kx = at(176), tall = 85, low = 11.4, high = 6.6
    reach(kx - 11, kx + 11, tall)
    const top = height(tall)
    building(kx - low, kx + low, tall, 0, (x, u, _t, X, Y) => {
      const half = lerp(low, high, u / tall), q = (x - kx) / half
      if (Math.abs(q) > 1) return -1
      if (tall - u < (fine ? 0.5 : 1)) return STEEL + 2
      const z = height(u) / top // up the building, as built
      if (z > 0.95 && z < 0.97) return FLOOD + 2
      if (z > 0.968) return STEEL + (dith(X, Y) < 0.12 ? 1 : 0)
      // The wall that turns away is the right one.
      const corner = 0.44, turned = q > corner
      const e = turned ? (q - corner) / (1 - corner) : (q + 1) / (1 + corner) // across one wall
      const faceWide = half * (turned ? 1 - corner : 1 + corner)
      const cell = mod(z * 5.45, 1)
      const cross = Math.min(Math.abs(cell - e), Math.abs(1 - cell - e)) * faceWide
      const beam = Math.min(e, 1 - e) * faceWide
      if (beam < (fine ? 0.42 : 0.7) || cross < (fine ? 0.5 : 0.7) || (fine && Math.min(cell, 1 - cell) * 15 < 0.3)) return STEEL + 1
      const bays = turned ? 7 : 12, a = e * bays, f = height(u) / 1.02
      const pane = fine ? mod(a, 1) > 0.22 && mod(f, 1) > 0.3 && mod(f, 1) < 0.86 : mod(Math.floor(u), 2) === 0 && mod(Math.floor(x + 40), 2) === 0
      const on = hash(Math.floor(a) + (turned ? 40 : 0), Math.floor(f), 78)
      if (pane && u > 2) {
        if (on > 0.5) return METER + Math.min(METER_N - 1, Math.floor(z * METER_N))
        if (on > 0.42) return PANES + (Math.floor(on * 100) % 6)
      }
      return STEEL + (dith(X, Y) < (turned ? 0.42 : 0.03) ? 1 : 0)
    })
    for (const [o, lamp] of [[-3.1, 1], [2.7, 0]] as const) {
      const x = kx + o
      for (let u = tall; u < HORIZON; u += 0.25) {
        const wide = u < tall + 7 ? 1.05 : u < tall + 14 ? 0.62 : 0.34
        const c = u > 98 && hash(Math.round(u * 4), o, 9) < (u - 98) / 9 ? VOID : fine && mod(u, 1.5) < 0.3 ? STEEL + 2 : STEEL + 1
        line(leant(x, u) - wide / 2, HORIZON - u, leant(x, u) + wide / 2, HORIZON - u, 0.3, c)
      }
      disc(leant(x, tall + 7), HORIZON - tall - 7, fine ? 0.55 : 0.7, () => BEACON + lamp)
    }
  }

  // Behind the Palmolive, a dark apartment slab.
  slab(at(203), 9.5, 47, 194, { wall: STEEL, bay: 0.8, storey: 1.15, kind: "bands", side: 0.2 })
  // 900 North Michigan, with a lantern on each corner of its roof.
  {
    const x0 = at(283), wide = 11, up = 70
    slab(x0, wide, up, 196, { wall: BLOCK, band: 1, bay: 0.72, storey: 1.05, side: 0.22, roof: false })
    slab(x0 - 1.4, wide + 2.8, 54, 197, { wall: BLOCK, band: 1, bay: 0.72, storey: 1.05, side: 0.22, roof: false })
    for (const o of [0.8, 3.7, 7.2, 10.2]) {
      const x = leant(x0 + o, up + 2)
      fill(x - 1, HORIZON - up - 3.4, x + 1, HORIZON - up, (q, y) => (Math.abs(q - x) > 0.72 && fine ? BLOCK + 1 : y < HORIZON - up - 2.9 ? BLOCK + 2 : FLOOD + 2))
      line(x, HORIZON - up - 3.4, x, HORIZON - up - 5.6, 0.42, CITY + 1)
    }
  }
  // One Magnificent Mile: three bundled tubes with their tops cut on a slant.
  for (const [p, wide, up, dip, seed] of [[249, 7, 44, 5, 205], [262, 8, 60, 6, 206], [240, 6, 31, 4, 207]] as const) {
    const x0 = at(p)
    reach(x0, x0 + wide, up)
    building(x0, x0 + wide, up, 0.3, (x, u, turned, X, Y) => {
      const roof = up - dip * ((x - x0) / wide)
      if (u > roof) return -1
      if (roof - u < 0.45) return TAN + 2
      if (roof - u < dip * 0.8) return fine && mod((x - x0) / 0.8, 1) < 0.2 ? TAN : PANES + (Math.floor((x - x0) * 1.4) % 5) // skylights
      const a = (x - x0) / 0.8, f = height(u) / 1.1
      const on = hash(Math.floor(a), Math.floor(f), seed)
      if ((fine ? mod(a, 1) > 0.24 && mod(f, 1) > 0.34 : mod(Math.floor(u), 2) === 0 && mod(Math.floor(x), 2) === 0) && on > 0.6) return PANES + Math.floor(hash(Math.floor(f), Math.floor(a), seed) * 6)
      return TAN + (dith(X, Y) < (turned ? 0.8 : 0.12) ? 1 : 0)
    })
  }

  // Along the drive to the right, one apartment tower after another, each nearer
  // than the last. The nearest stand taller than the picture.
  slab(at(332), 13, 15, 210, { wall: STEEL, bay: 0.9, storey: 1.3, kind: "bands" })
  slab(at(314), 7, 36, 211, { wall: BLOCK, bay: 0.8, storey: 1.25, side: 0.3 })
  slab(at(366), 19, 53, 212, { wall: TAN, bay: 1.1, storey: 1.35, side: 0.24, lit: 0.42 })
  const near = [[520, 22, 60, BLOCK, "bands", -1], [476, 14, 66, STEEL, "ribs", 0], [592, 17, 82, CITY, "grid", 1], [632, 24, 58, TAN, "grid", -1], [690, 16, 108, BLOCK, "ribs", 2], [742, 26, 72, STEEL, "bands", -1], [806, 24, 110, TAN, "grid", 0], [880, 26, 78, BLOCK, "grid", -1], [948, 30, 112, STEEL, "bands", 1], [1040, 34, 84, TAN, "grid", -1], [1130, 30, 112, BLOCK, "ribs", 2]] as const
  near.forEach(([p, wide, up, wall, kind, band], i) => {
    slab(at(p), wide, up, 320 + i, { wall, kind, band, bay: 1.15 + 0.1 * (i % 4), storey: 1.5, side: 0.24, lit: 0.4 })
  })
  slab(at(404), 19, 112, 213, { wall: BLOCK, band: 2, bay: 1.25, storey: 1.45, side: 0.27, lit: 0.42 })

  // The Palmolive Building, white stone in floodlight, stepping up to the beacon
  // that used to turn out over the lake for the mail planes. Here it still does.
  {
    const x = at(197)
    const step = (half: number, up: number, base: number) => {
      reach(x - half, x + half, up)
      building(x - half, x + half, up, 0.2, (g, u, turned, X, Y) => {
        const a = (g - x + half) / 0.95, f = height(u) / 1.15
        if (up - u < 0.45) return FLOOD + 2
        // Light from the ledge below, strongest at the foot of each step.
        const glow = 1.1 + 1.3 * (1 - (u - base) / Math.max(4, up - base)) - (turned ? 0.7 : 0)
        const slot = fine ? mod(a, 1) > 0.34 && mod(a, 1) < 0.72 : false
        if (slot && up - u > 1.2) {
          const on = hash(Math.floor(a), Math.floor(f), 215)
          return mod(f, 1) > 0.3 && on > 0.5 ? PANES + (Math.floor(on * 60) % 6) : tone(FLOOD, 3, glow - 1.3, X, Y)
        }
        return tone(FLOOD, 3, glow, X, Y)
      }, base)
    }
    step(9.4, 22, 0)
    step(7.6, 30, 21.6)
    step(5.4, 36.5, 29.6)
    step(3.4, 41, 36.2)
    const top = leant(x, 42)
    line(top, HORIZON - 41, top, HORIZON - 45, 0.7, FLOOD + 1)
    disc(top, v.lamp.y, fine ? 0.95 : 1.1, () => LAMP)
  }
  // And the Drake at its foot, with its name on the roof.
  {
    const x0 = at(126), wide = 31, up = 12.4
    building(x0, x0 + wide, up, 0, (x, u, _t, X, Y) => {
      const a = (x - x0) / 0.95, f = u / 1.25
      const wing = mod((x - x0) / wide * 3, 1) // three wings, with courts between
      const court = wing < 0.16 && x - x0 > 3
      if (up - u < 0.9) return court ? -1 : up - u < 0.35 ? FLOOD + 1 : FLOOD + 2
      const on = hash(Math.floor(a), Math.floor(f), 216)
      if (u > 1.4 && (fine ? mod(a, 1) > 0.32 && mod(a, 1) < 0.74 && mod(f, 1) > 0.25 && mod(f, 1) < 0.78 : (X + Y) % 2 === 0)) return on > 0.45 ? PANES + (Math.floor(on * 90) % 6) : TAN
      return tone(FLOOD, 3, (court ? -0.6 : 0.5) + (u < 3 ? 0.7 : 0), X, Y)
    })
    const LETTERS: Record<string, string> = { T: "111010010010010", H: "101101111101101", E: "111100110100111", D: "110101101101110", R: "110101110101101", A: "010101111101101", K: "101101110101101", " ": "000000000000000" }
    const dot = fine ? Math.max(1, Math.round(k * 0.5 + 0.1)) / k : 0
    const word = !fine ? "" : dot > 0.55 ? "DRAKE" : "THE DRAKE"
    const long = (word.length * 4 - 1) * dot
    const sx = x0 + 1.5, sy = HORIZON - up - (fine ? 5 * dot + 0.7 : 1.6)
    if (fine) {
      for (let q = 0; q <= 4; q++) line(sx + (long * q) / 4, HORIZON - up, sx + (long * q) / 4, sy, 0.16, STEEL)
      ;[...word].forEach((l, n) => {
        for (let i = 0; i < 15; i++) if (LETTERS[l]![i] === "1") fill(sx + (n * 4 + (i % 3)) * dot, sy + Math.floor(i / 3) * dot, sx + (n * 4 + (i % 3) + 1) * dot, sy + (Math.floor(i / 3) + 1) * dot, SIGN)
      })
    } else for (let q = 0; q < 11; q += 2) fill(sx + q, sy, sx + q + 1, sy + 1, SIGN)
  }

  // The shore, from the buildings down to the lake: trees, the drive with its
  // lamps and traffic, the path, and the sand of Oak Street Beach.
  for (let X = Math.max(0, Math.floor(landX * k)); X < W; X++) {
    const x = (X + 0.5) / k, s = inland(x)
    const low = HORIZON + foot(x)
    const sand = 0.6 + 5.4 * s ** 0.8, wall = 0.5 + 0.5 * s, road = 0.7 + 0.5 * s
    const gap = noise(x / 5, 2, 205) > 0.72 ? 0.35 : 1
    const crown = gap * (2.2 + 2.8 * s) * (0.5 + 0.8 * noise(x / 2.4, 1, 198) + 0.3 * noise(x / 0.8, 2, 198))
    for (let Y = Math.floor((low - sand - wall - road - crown) * k); Y < low * k; Y++) {
      const y = (Y + 0.5) / k, up = low - y
      if (up < sand) {
        const wet = up < 0.5 + 0.35 * noise(x / 3, 1, 207)
        b.lay(X, Y, wet ? (up < 0.28 ? DUNE + 7 : DUNE) : tone(DUNE, DUNE_N, 3.6 + 2.6 * (up / sand) + 1.6 * (noise(x / 2.2, y / 0.5, 199) - 0.5), X, Y))
      } else if (up < sand + wall) b.lay(X, Y, up > sand + wall - 0.3 ? PIER : tone(PIER, 4, 1.6 + (fine && mod(x, 2.4) < 0.16 ? 1 : 0), X, Y))
      else if (up < sand + wall + road) {
        // Headlights come toward us along the near lane, tail lights go away on the far one.
        const lane = (up - sand - wall) / road
        const along = x * 1.5 + 2.6 * noise(x / 11, 3, 206)
        b.lay(X, Y, lane > 0.2 && lane < 0.52 ? WHEEL + mod(Math.floor(along), 6) : lane > 0.6 && lane < 0.92 ? WHEEL + 6 + mod(Math.floor(-along * 1.1), 6) : PIER + 3)
      } else {
        const r = (up - sand - wall - road) / Math.max(0.6, crown)
        b.lay(X, Y, tone(GRASS, GRASS_N, -0.3 + r * 1.6 + 2 * (noise(x / 0.9, y / 0.7, 200) - 0.42), X, Y))
      }
    }
  }
  // Lamps along the path, and people on the sand.
  const sandAt = (x: number, t: number) => HORIZON + foot(x) - (0.6 + 5.4 * inland(x) ** 0.8) * t
  for (let x = landX + 9; x < w; x += 6 + 8 * inland(x)) {
    const s = inland(x), y = sandAt(x, 1) - 0.4
    line(x, y, x, y - 1.8 - 3.4 * s, 0.16 + 0.14 * s, PIER + 4)
    disc(x, y - 2 - 3.5 * s, (fine ? 0.4 : 0.6) + 0.22 * s, () => PANES + 5)
  }
  if (fine) {
    for (let i = 0; i < 46; i++) {
      const x = landX + (w - landX) * (0.16 + 0.84 * hash(i, 1, 208)), s = inland(x)
      const t = 0.2 + 0.62 * hash(i, 2, 208), y = sandAt(x, t), tall = 0.9 + 1.4 * s
      if (hash(i, 3, 208) > 0.72 && s > 0.2) {
        // An umbrella, striped, and somebody's towel under it.
        const wide = 0.9 + 1.2 * s
        line(x, y, x, y - tall, 0.14, PIER + 4)
        fill(x - wide, y - tall - wide * 0.62, x + wide, y - tall, (q, r) => {
          const d = Math.hypot((q - x) / wide, (y - tall - r) / (wide * 0.62))
          return d > 1 ? -1 : mod(Math.floor(((q - x) / wide) * 2.5 + 9), 2) ? FLOAT + 1 : FLOAT + 3
        })
        fill(x + wide * 0.3, y - 0.3, x + wide * 1.7, y, FLOAT + 2)
      } else {
        const skin = hash(i, 4, 208) > 0.5 ? WOOD + 1 : WOOD + 4
        fill(x - 0.16 * tall, y - tall * 0.5, x + 0.16 * tall, y, PIER + 4)
        fill(x - 0.2 * tall, y - tall * 0.82, x + 0.2 * tall, y - tall * 0.4, FLOAT + (i % 4))
        disc(x, y - tall * 0.92, 0.17 * tall, () => skin)
      }
    }
    // The lifeguard's chair.
    const x = landX + (w - landX) * 0.62, y = sandAt(x, 0.45)
    for (const o of [-1, 1]) line(x + o * 1.1, y, x + o * 0.55, y - 3, 0.26, PIER)
    line(x - 0.9, y - 1.4, x + 0.9, y - 1.4, 0.22, PIER)
    fill(x - 0.8, y - 3.3, x + 0.8, y - 2.8, PIER)
    fill(x - 0.8, y - 4.6, x - 0.5, y - 2.9, PIER)
  }

  // All of it on the water: its dark, then its lights in streaks.
  for (let Y = rows; Y < Math.min(H, rows + 84 * k); Y++) {
    const y = (Y + 0.5) / k
    const row = Math.floor(Math.log(1 + (y - HORIZON) * 0.16) * 42)
    for (let X = 0; X < W; X++) {
      const i = px[Y * W + X]!
      if (i < WATER || i >= WATER + ZONES * CYCLE) continue
      const x = (X + 0.5) / k, d = y - HORIZON - foot(x)
      const off = (hash(row, 4, 64) - 0.5) * (1 + d * 0.16)
      const high = tops[clamp(Math.floor(x + off + (noise(x / 2, y * 2, 67) - 0.5) * 2), 0, w - 1)]!
      const run = 0.6 * hash(Math.floor((x + hash(row, 1, 65) * 9) / (1.3 + d * 0.09)), row, 66) + 0.4 * noise(x / (0.8 + d * 0.06), y * 3, 68)
      if (high > 14 && d < high * 0.85 && run > 0.69 + d * 0.004) px[Y * W + X] = STREAK + (Math.floor(run * 97 + row * 1.7) % STREAK_N)
      else if (d * 1.4 < high && i < WATER + 2 * CYCLE && run > 0.24) px[Y * W + X] = i + CYCLE
    }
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
      return e < 1 && Math.abs(u) > Math.sqrt(clamp(1 - (1 - e) ** 2)) ? -1 : tone(SILVER, 3, 1.4 - u * 1.2, X, Y)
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
    fill(cx - 6, y - 5.4, cx + 6, y + 0.6, (x, py, X, Y) => (py > y - 1.9 && py < y - 1.3 ? SILVER + (x > cx + 3 ? 0 : 1) : tone(NAVY, 3, (x > cx + 3 ? 0.5 : 1.7) - (py - y + 5) * 0.12, X, Y)))
    fill(cx - 6.4, y - 7.4, cx + 6.4, y - 5.4, (x, py, X, Y) => tone(SILVER, 3, 1.9 - (x > cx + 3.2 ? 1.1 : 0) - (py > y - 5.8 ? 0.9 : 0.1), X, Y))
    stroke((t) => [cx - 4.4 + 8.8 * t, y - 4.4 + 2.2 * Math.sin(Math.PI * t)], 10, 0.4, 0.4, SILVER + 1)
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
  stroke((t) => [hx + (3 + 2.8 * t) * z, hy + (0.4 + 2.6 * t * t) * z], 4 * z, 1.9 * z, 0.6 * z, (t) => (t > 0.5 ? BLACKS : SILVER + 2))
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

export const raft = placeOf<View>({
  name: "raft",
  view: viewOf,
  back: (b, v, done) => {
    paintWater(b, v.discX)
    done?.(0.55)
    paintCity(b, v)
    const kept = b.px.slice()
    paintFloat(b, v)
    paintRaft(b, v)
    return kept
  },
  front: () => {},
  // Boats sail in front of everything but the raft and what is on it.
  before: (b, _v, kept) => (at) => (b.px[at] === kept![at] ? 0 : 255)
})
