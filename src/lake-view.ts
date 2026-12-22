// What both views of the lake share: how a picture is painted, and its water.
// The views themselves are src/lake-raft.ts and src/lake-beach.ts; only the one
// that is showing gets fetched. Each paints both pictures, the small one at one
// pixel to a unit and the fine one at several (src/lake-fine.ts).

import { clamp, lerp, noise } from "./lake-noise.ts"
import { CYCLE, GLINT, HEIGHT, HORIZON, WATER, ZONES } from "./lake-scene.ts"

export const mod = (a: number, n: number) => ((a % n) + n) % n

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

// ------------------------------------------------------------------------ views

// Where things stand in a view, in units.
export type Spot = {
  small: boolean // a phone's width
  mid: number // the middle, where the rig stands
  ground: number // the row it stands on
  discX: number // the moon, and its path on the water
  sunX: number // where the sun goes down
  split: number // left of this the sun only rises, -1 where it never does
  lamp: { x: number; y: number; wide: number; reach: number } // the lighthouse's
  party: number // where the party boat holds while there is music
  stand: readonly [number, number, number] // from here to here, what stands in the lake meets it at this row
  lake: number // palette indices from WATER up to here are open water, and mirror
}
export type Place<V extends Spot = Spot> = {
  name: "raft" | "beach"
  // `bearing` is where the sun sets today, in degrees.
  view: (w: number, bearing: number) => V
  back: (b: Brush, v: V, done?: (part: number) => void) => Uint16Array | null // everything the rig stands in front of
  front: (b: Brush, v: V) => void // and what stands in front of it
  // How near a boat has to be to pass in front of what is at a pixel, in rows
  // under the horizon: 0 any, 255 none.
  before: (b: Brush, v: V, kept: Uint16Array | null) => (at: number) => number
}

// The plain facts of a view, which can cross over from a worker. The rest of
// what it knows about itself (functions, some of it) is its own business.
export const spotOf = ({ small, mid, ground, discX, sunX, split, lamp, party, stand, lake }: Spot): Spot => ({ small, mid, ground, discX, sunX, split, lamp, party, stand, lake })
export const placeOf = <V extends Spot>(p: Place<V>) => p as unknown as Place

// A picture several fine pixels to a unit, as src/lake-fine.ts leaves it.
export type Fine = {
  w: number // in fine pixels
  h: number
  k: number // fine pixels to one of the original's, each way
  rows: number // how many rows have sky, and so light, in them
  px: Uint16Array // palette index, plus OPEN where a boat can sail
  light: Uint16Array // sky 2 bits, sun 4, moon 4, beam 6
  veil: Uint16Array // aurora 8 bits, star 8
  place: Place["name"]
  spot: Spot
}
export const OPEN = 0x8000
// Some things stand out in the water, like a pier. For those, how many rows
// under the horizon they meet it: a boat nearer than that sails in front.
export const NEAR = 9 // the bits from here up, 5 of them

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

// Swell, chop and ripples in perspective, going from far water to near over `out` rows. Each is a place in the cycle, so a
// crest is a line that wanders and breaks, and runs when the colors do.
export const paintWater = ({ px, W, H, k, rows }: Brush, discX: number, out = HEIGHT - HORIZON) => {
  for (let Y = rows; Y < H; Y++) {
    const y = (Y + 0.5) / k, d = y - HORIZON
    const q = Math.log(1 + d * 0.16)
    const zoneAt = clamp(d / out) * 2.7 - 0.15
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
