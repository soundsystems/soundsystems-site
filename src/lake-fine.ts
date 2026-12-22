// The lake again, redrawn at up to one picture pixel to a screen pixel.
//
// Same view, same palette, same movement as src/lake-scene.ts: the picture is
// still laid down once as palette indices and only the colors change. What is
// new is the drawing. Every shape is worked out per fine pixel, in the units of
// the original picture, with detail that had no room before: small waves, wind
// in the sand, floors in the towers, grain in the wood.
//
// At this size a picture is millions of pixels, so src/lake-fine-worker.ts
// draws it off the main thread and src/lake-gl.ts looks the colors up on the GPU.

import {
  BEACON, BLACKS, BLACKS_N, CITY, CLOUD, CLOUD_N, CONE, CONE_N, CYCLE, clamp, DUNE, DUNE_N, fbm, GLINT, GRASS,
  GRASS_N, GREY, GREY_N, hash, HEIGHT, HORIZON, HOUSE, LACE, LACE_N, LAMP, LED, LED_N, lerp, METER, METER_N, MOON_R, NAVY, noise,
  PANES, PIER, SAND, SAND_N, SILVER, SINK, SKY, SKY_N, smooth, STREAK, STREAK_N, SUN_R, SURF, SURF_N, TUBE, WATER,
  WHEEL, WHEEL_N, WOOD, WOOD_N, ZONES, type Box
} from "./lake-scene.ts"
import { buildDune, farShore, meet } from "./lake-dune.ts"

export type Fine = {
  w: number // in fine pixels
  h: number
  k: number // fine pixels to one of the original's, each way
  rows: number // how many rows have sky, and so light, in them
  px: Uint16Array // palette index, plus OPEN where a boat can sail
  light: Uint16Array // sky 2 bits, sun 4, moon 4, beam 6
  veil: Uint16Array // aurora 8 bits, star 8
}
export const OPEN = 0x8000
// Some things stand out in the water, like the pier. For those, how many rows
// under the horizon they meet it: a boat nearer than that sails in front.
export const NEAR = 9 // the bits from here up, 5 of them

// 8x8 ordered dither. At this size it reads as a smooth blend.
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
const dith = (x: number, y: number) => DITHER[(y & 7) * 8 + (x & 7)]!
const step = (a: number, b: number, v: number) => smooth(clamp((v - a) / (b - a)))
const mod = (a: number, n: number) => ((a % n) + n) % n

export const buildFine = (cols: number, k: number, screens: readonly Box[], done?: (part: number) => void): Fine => {
  const W = cols * k, H = HEIGHT * k, rows = HORIZON * k
  const w = cols, h = HEIGHT, floor = h - SINK
  const n = W * H
  const px = new Uint16Array(n)
  const sky = new Uint8Array(W * rows)
  const light = new Uint16Array(W * rows)
  const veil = new Uint16Array(W * rows)

  const small = w < 280
  const mid = Math.round(w / 2)
  const discX = mid + 0.5
  const sunY = HORIZON - 11.5
  const moonY = HORIZON - 63.5
  const lightX = Math.round(small ? w - 9 : w * 0.88)
  const duneW = small ? w * 0.3 : Math.min(w * 0.27, 190)

  // ------------------------------------------------------------------- tools
  type Paint = (x: number, y: number, X: number, Y: number) => number // an index, or -1 to leave it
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

  // --------------------------------------------------------------------- sky
  for (let Y = 0; Y < rows; Y++) {
    const v = ((Y + 0.5) / rows) * (SKY_N - 1)
    for (let X = 0; X < W; X++) {
      px[Y * W + X] = SKY + Math.min(SKY_N - 1, Math.floor(v + dith(X, Y)))
      sky[Y * W + X] = 1
    }
  }

  // Clouds: the same long bars, with torn edges and thin wisps between them.
  const cloudAt = (x: number, y: number) => {
    const d = (HORIZON - y) / 52
    const window = clamp(1 - Math.abs(d - 0.5) * 2.1)
    if (window <= 0) return -1
    const base = fbm(x / 46 + 9, y / 4.6, 40) - 0.71 + window * 0.24
    if (base < -0.1) return -1
    return base + 0.09 * (noise(x / 9, y / 1.3, 43) - 0.5) + 0.05 * (noise(x / 3.4, y / 0.6, 44) - 0.5) + 0.028 * (noise(x / 1.2, y / 0.3, 45) - 0.5)
  }
  for (let Y = Math.floor((HORIZON - 52) * k); Y < (HORIZON - 2) * k; Y++) {
    const y = (Y + 0.5) / k
    for (let X = 0; X < W; X++) {
      const x = (X + 0.5) / k
      const here = cloudAt(x, y)
      if (here <= -0.02) continue
      if (step(-0.02, 0.055, here) < dith(X, Y)) continue
      const below = cloudAt(x, y + 0.9)
      const lit = clamp((here - below) * 9 + (below <= 0 ? 0.5 : 0) + 0.2 * (noise(x / 4, y / 0.7, 46) - 0.5))
      const by = Math.exp(-(((x - discX) / (w * 0.3)) ** 2))
      px[Y * W + X] = CLOUD + Math.min(CLOUD_N - 1, Math.floor(clamp(lit * (0.5 + 0.75 * by)) * (CLOUD_N - 1) + dith(X, Y) * 0.99))
      sky[Y * W + X] = 2
    }
  }
  // Scraps too thin to read as cloud go back to being sky.
  {
    const was = sky.slice()
    for (let Y = 2; Y < rows - 2; Y++) for (let X = 0; X < W; X++) {
      if (was[Y * W + X] !== 2) continue
      let kin = 0
      for (let j = -1; j <= 1; j++) for (let i = -3; i <= 3; i++) if (X + i >= 0 && X + i < W && was[(Y + j) * W + X + i] === 2) kin++
      if (kin >= 8) continue
      sky[Y * W + X] = 1
      px[Y * W + X] = SKY + Math.min(SKY_N - 1, Math.floor(((Y + 0.5) / rows) * (SKY_N - 1) + dith(X, Y)))
    }
  }
  done?.(0.2)

  // Stars: the same ones, round now, and a dust of faint ones between.
  const star = (x: number, y: number, r: number, bright: number, phase: number) => {
    for (let Y = Math.max(0, Math.floor((y - r) * k)); Y <= (y + r) * k && Y < rows; Y++) {
      for (let X = Math.max(0, Math.floor((x - r) * k)); X <= (x + r) * k && X < W; X++) {
        const d = Math.hypot((X + 0.5) / k - x, (Y + 0.5) / k - y) / r
        const s = Math.round(7 * bright * clamp(1.45 * (1 - d)))
        if (s > 0) veil[Y * W + X]! = (veil[Y * W + X]! & 255) | ((phase * 8 + Math.min(7, s)) << 8)
      }
    }
  }
  for (let y = 2; y < HORIZON - 14; y++) {
    for (let x = 0; x < w; x++) {
      const thin = (1 - y / HORIZON) ** 0.8
      const near = Math.hypot(x - discX, y - moonY) < MOON_R + 9
      const phase = Math.floor(hash(x, y, 78) * 32)
      if (!near && hash(x, y, 77) <= 0.0105 * thin) {
        const size = hash(x, y, 79)
        star(x + 0.5, y + 0.5, 0.34 + 0.42 * size, 0.35 + 0.65 * size ** 1.4, phase)
      } else if (!near && hash(x, y, 81) <= 0.05 * thin) star(x + hash(x, y, 82), y + hash(x, y, 83), 0.24, 0.22 + 0.2 * hash(x, y, 84), phase)
    }
  }

  // The sun and the moon, with their glow. The moon gets its seas and craters.
  const craters = Array.from({ length: 22 }, (_, i) => {
    const a = hash(i, 1, 150) * 2 * Math.PI, d = Math.sqrt(hash(i, 2, 150)) * MOON_R * 0.92
    return [Math.cos(a) * d, Math.sin(a) * d, 0.28 + 1.15 * hash(i, 3, 150) ** 3] as const
  })
  for (let Y = 0; Y < rows; Y++) {
    const y = (Y + 0.5) / k
    for (let X = 0; X < W; X++) {
      const x = (X + 0.5) / k
      const dx = x - discX, b = dith(X, Y)
      let s = 0, m = 0
      const rs = Math.hypot(dx, y - sunY)
      if (rs <= SUN_R + 0.3) s = 1 + clamp(Math.floor(((y - sunY + SUN_R) / (SUN_R + 12)) * 6 + b - 0.5), 0, 5)
      else if (rs < SUN_R + 44) s = 7 + Math.min(7, Math.floor(((rs - SUN_R) / 44) * 7 + b))
      const my = y - moonY
      const rm = Math.hypot(dx, my)
      if (rm <= MOON_R + 0.35) {
        const seas = noise(dx / 4 + 30, my / 4 + 30, 5) * 0.75 + noise(dx / 2 + 9, my / 2, 6) * 0.25 + 0.14 * (noise(dx * 1.3, my * 1.3, 7) - 0.5) + 0.08 * (noise(dx * 3.4, my * 3.4, 8) - 0.5)
        let v = 4.4 * step(0.47, 0.64, seas) + 1.7 * (rm / MOON_R) ** 6
        for (const [cx, cy, r] of craters) {
          const d = Math.hypot(dx - cx, my - cy) / r
          if (d < 1.5) v += d < 0.8 ? 0.9 : d < 1.15 ? -1.5 * (1 - Math.abs(d - 0.97) / 0.2) : 0
          else if (r > 1 && d < 7) v -= 0.7 * clamp(1 - d / 7) * step(0.6, 0.8, noise(Math.atan2(my - cy, dx - cx) * 5, r, 9))
        }
        m = 1 + clamp(Math.floor(v + b), 0, 5)
      } else if (rm < MOON_R + 30) m = 7 + Math.min(7, Math.floor(((rm - MOON_R) / 30) * 7 + b))
      light[Y * W + X] = (s << 2) | (m << 6)
    }
  }

  // The aurora's curtains, with finer rays in the folds.
  const glow = new Float32Array(W * rows)
  const curtain = (X: number, hem: number, tall: number, v: number) => {
    const Y1 = Math.min((HORIZON - 6) * k, (hem + 15) * k)
    for (let Y = Math.max(0, Math.floor((hem - tall) * k)); Y < Y1; Y++) {
      const y = (Y + 0.5) / k
      const t = (hem - y) / tall
      const at = Y * W + X
      glow[at] = Math.max(glow[at]!, v * (t < 0 ? Math.exp(-(((hem - y) / 6.5) ** 2)) : Math.max(0, 1 - t) ** 1.5))
    }
  }
  for (let X = 0; X < W; X++) {
    const x = (X + 0.5) / k
    const u = x / 60 + 0.4
    const ray = 0.34 * noise(x / 2.4, 1, 91) + 0.52 * noise(x / 8, 2, 92) + 0.14 * noise(x / 0.8, 3, 96)
    const fold = clamp((noise(x / 34, 3, 94) - 0.16) * 2.4)
    curtain(X, 44 + 11 * Math.sin(u * 0.9 + 0.6) + 5 * Math.sin(u * 2.3 + 2) + 5 * ray, 22 + 36 * ray, fold * (0.45 + 0.65 * ray))
    const back = clamp((noise(x / 41 + 20, 6, 95) - 0.4) * 2.4)
    curtain(X, 63 + 6 * Math.sin(u * 1.3 + 3.4) + 4 * ray, 16 + 22 * ray, back * (0.25 + 0.4 * ray))
  }
  for (let X = 0; X < W; X++) {
    const x = (X + 0.5) / k
    const along = (x / 74 + 0.5 * noise(x / 43, 5, 93)) * 32
    for (let Y = 0; Y < rows; Y++) {
      const v = glow[Y * W + X]!
      if (v <= 0.04) continue
      const s = Math.min(7, Math.floor(v * 7.6 + dith(X, Y) - 0.35))
      if (s > 0) veil[Y * W + X]! |= mod(Math.floor(along + dith(X + 3, Y + 5) - 0.5), 32) * 8 + s
    }
  }
  done?.(0.35)

  // ------------------------------------------------------------------- shore
  const nearY = floor - 61
  const farY = HORIZON + 6
  const footX = duneW * 0.72
  const shoreY = (x: number) => {
    const u = (x - footX * 0.55) / (w - footX * 0.55)
    if (u < 0) return farY + u * 30
    return farY + (nearY - farY) * (1 - Math.exp(-u * (small ? 5 : 6))) + 3 * Math.sin(u * 6.2 + 0.8) * clamp(u * 3)
  }
  const depth = (y: number) => clamp((y - HORIZON) / (nearY - HORIZON), 0, 1.3)

  // Water: swell, chop and ripples in perspective. Each is a place in the cycle,
  // so a crest is a line that wanders and breaks, and runs when the colors do.
  for (let Y = rows; Y < H; Y++) {
    const y = (Y + 0.5) / k
    const d = y - HORIZON
    const q = Math.log(1 + d * 0.16)
    const zoneAt = depth(y) * (ZONES - 0.6) - 0.15
    if (y > nearY + 30) break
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
      const at = lit ? GLINT + zone * CYCLE + mod(Math.floor(run * 1.4 + dith(X, Y)), CYCLE) : WATER + zone * CYCLE + mod(Math.floor(run + dith(X, Y)), CYCLE)
      px[Y * W + X] = at
    }
  }
  done?.(0.5)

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

  // ----------------------------------------------------------------- Chicago
  const span = Math.min(w * 0.5, 215)
  const place = (t: number) => Math.round(mid + t * span)
  const tops = new Float32Array(w)
  const reach = (x: number, up: number) => {
    const i = Math.floor(x)
    if (i >= 0 && i < w) tops[i] = Math.max(tops[i]!, up)
  }
  // One tower: floors of small windows between thin piers, a lit corner, a
  // parapet. `band` turns most of its lit windows into a meter for that band.
  type Look = { band?: number; base?: number; bay?: number; storey?: number; ribs?: boolean; face?: number }
  const slab = (x0: number, tw: number, th: number, seed: number, { band = -1, base = 0, bay = 1, storey = 1.25, ribs = false, face = 0.26 }: Look = {}) => {
    for (let i = 0; i < tw; i++) reach(x0 + i, th)
    const corner = x0 + tw * (1 - face)
    fill(x0, HORIZON - th, x0 + tw, HORIZON - base, (x, y, X, Y) => {
      const up = HORIZON - y
      const shaded = x > corner ? 0.75 : 0.06
      if (th - up < 0.45) return CITY + 2
      const col = (x - x0) / bay, row = up / storey
      const c = Math.floor(col), r = Math.floor(row)
      const inX = col - c, inY = row - r
      const edge = x - x0 < 0.5 || x0 + tw - x < 0.4 || Math.abs(x - corner) < 0.12
      const pane = inX > 0.2 && inX < 0.8 && inY > 0.24 && inY < (ribs ? 1 : 0.78)
      if (pane && !edge && up > 1.6 && th - up > 1.4) {
        const on = hash(c - Math.round((mid - x0) / bay), r, seed)
        if (band >= 0 && on > 0.4) return METER + band * METER_N + Math.min(METER_N - 1, Math.floor((up / 52) * METER_N))
        if (on > 0.68) return PANES + Math.floor(hash(r, c, seed + 1) * 6)
        return CITY + (dith(X, Y) < shaded + 0.2 ? 1 : 0) // dark glass
      }
      return CITY + (dith(X, Y) < shaded ? 1 : 0)
    })
    // Plant rooms and pipes on the roof.
    if (tw > 5 && hash(seed, x0, 66) > 0.35) fill(x0 + tw * 0.25, HORIZON - th - 0.9, x0 + tw * 0.55, HORIZON - th, CITY)
    if (tw > 4 && hash(seed, x0, 67) > 0.6) line(x0 + tw * 0.7, HORIZON - th, x0 + tw * 0.7, HORIZON - th - 2.4, 0.22, CITY)
  }
  const mast = (x: number, from: number, to: number, lamp = -1) => {
    stroke((t) => [x + 0.5, HORIZON - lerp(from, to, t)], to - from, 0.85, 0.28, CITY)
    for (let u = from + 1; u < to - 1; u += 1.6) line(x + 0.1, HORIZON - u, x + 0.9, HORIZON - u, 0.16, CITY + 1)
    if (lamp >= 0) disc(x + 0.5, HORIZON - to - 0.4, 0.5, () => BEACON + lamp)
  }
  for (let x = Math.round(mid - span * 1.02), i = 0; x < mid + span; i++) {
    const t = (x - mid) / span
    const tw = 4 + Math.floor(hash(i, 1, 61) * 7)
    const th = 3 + (4 + 15 * hash(i, 2, 61)) * (1 - Math.abs(t) ** 2.4)
    slab(x, tw, th, 162 + i, { bay: 0.8 + 0.5 * hash(i, 4, 61), storey: 1 + 0.5 * hash(i, 5, 61), ribs: hash(i, 6, 61) > 0.75 })
    x += tw + (hash(i, 3, 61) > 0.72 ? 2 : hash(i, 3, 61) > 0.5 ? 1 : 0)
  }
  for (const [t, tw, th] of [[-0.72, 7, 21], [-0.6, 9, 27], [-0.29, 8, 31], [-0.18, 7, 24], [0.52, 8, 26], [0.6, 7, 20]] as const) {
    slab(place(t), tw, th, 63 + Math.round(t * 50), { ribs: tw === 7 })
  }
  // Trump Tower's rounded steps and spire, and the two corn cobs beside it.
  {
    const x = place(0.06)
    slab(x, 9, 25, 180, { bay: 0.75, storey: 1 })
    slab(x + 1, 7, 31, 181, { base: 25, bay: 0.75, storey: 1 })
    slab(x + 2.5, 4, 35, 182, { base: 31, bay: 0.75, storey: 1 })
    stroke((v) => [x + 4.5, HORIZON - 35 - 8 * v], 8, 0.5, 0.14, CITY)
    // No room for them on a phone, where the St. Regis stands here.
    for (const [o, th] of small ? [] : ([[0, 27], [5.4, 27]] as const)) {
      const cx = place(0.17) + o + 2
      for (let i = -2; i < 3; i++) reach(cx + i, th)
      fill(cx - 2.6, HORIZON - th, cx + 2.6, HORIZON, (px0, y, X, Y) => {
        const up = HORIZON - y, r = Math.floor(up / 0.8), f = up / 0.8 - r
        const half = 2.2 + (f < 0.45 ? 0.32 * Math.abs(Math.cos(((px0 - cx) / 2.2) * 5)) : 0)
        const u = (px0 - cx) / half
        if (Math.abs(u) > 1) return -1
        if (f > 0.5 && up > 5) {
          const on = hash(Math.floor((Math.asin(u) + 2) * 3), r, 183)
          if (on > 0.66) return PANES + Math.floor(on * 60) % 6
        }
        return CITY + (dith(X, Y) < clamp(u * 0.5 + 0.35 + (f < 0.45 ? 0.2 : -0.15)) ? 1 : 0)
      })
    }
  }
  // Willis Tower: nine tubes that step back, dark belts, and its two masts.
  const wx = place(small ? -0.52 : -0.45)
  const tube: Look = { band: 0, bay: 0.75, storey: 1, face: 0.2 }
  slab(wx - 9, 18, 36, 70, tube)
  slab(wx - 9, 14, 45, 71, { ...tube, base: 35.6 })
  slab(wx - 5, 10, 53, 72, { ...tube, base: 44.6 })
  slab(wx - 3, 6, 60, 73, { ...tube, base: 52.6 })
  for (const [a, b, up] of [[-9, 9, 16], [-9, 9, 33.5], [-9, 5, 43], [-5, 5, 51], [-3, 3, 57.6]] as const) {
    fill(wx + a, HORIZON - up - 1.1, wx + b, HORIZON - up, (x, _y, X, Y) => CITY + (dith(X, Y) < 0.18 + (mod(x * 1.34, 1) < 0.4 ? 0.3 : 0) ? 1 : 0))
  }
  for (const o of [-3, 3]) fill(wx + o - 0.1, HORIZON - 36, wx + o + 0.1, HORIZON, CITY + 1)
  mast(wx - 2, 60, 68, 0)
  mast(wx + 1, 60, 71, 1)
  // Aon Center: one plain shaft, ribbed from top to bottom.
  const ax = place(-0.08)
  slab(ax - 5, 10, 47, 74, { band: 1, bay: 0.62, storey: 1, ribs: true })
  // St. Regis: three stems, each swelling and narrowing as it rises.
  const sx = place(small ? 0.17 : 0.27)
  for (const [o, th, seed] of [[-7, 34, 75], [5, 41, 77], [-1, 49, 76]] as const) {
    for (let i = -3; i <= 3; i++) reach(sx + o + i, th)
    fill(sx + o - 5, HORIZON - th, sx + o + 6, HORIZON, (x, y, X, Y) => {
      const up = HORIZON - y
      const half = 3.1 + 0.85 * Math.sin((up / 12) * Math.PI)
      const u = (x - (sx + o + 0.5)) / half
      if (Math.abs(u) > 1) return -1
      if (th - up < 0.4) return CITY + 2
      const col = (u + 1) * 3.6, c = Math.floor(col), row = up / 0.95, r = Math.floor(row)
      if (row - r > 0.28 && row - r < 0.85 && col - c > 0.16 && up > 2) {
        const on = hash(c, r, seed)
        if (on > 0.72) return METER + METER_N + Math.min(METER_N - 1, Math.floor((up / 52) * METER_N))
        if (on > 0.52) return PANES + (Math.floor(on * 60) % 6)
      }
      return CITY + (dith(X, Y) < (u > 0.5 ? 0.85 : 0.1) + (row - r < 0.28 ? 0.18 : 0) ? 1 : 0)
    })
  }
  // The Hancock: tapered, cross-braced, a crown of light and two masts.
  const kx = place(small ? 0.43 : 0.45)
  for (let i = -8; i <= 8; i++) reach(kx + i, 50)
  fill(kx - 9, HORIZON - 51, kx + 10, HORIZON, (x, y, X, Y) => {
    const up = HORIZON - y
    const half = 9.3 - (up / 51) * 4
    const u = x - kx - 0.5
    if (Math.abs(u) > half) return -1
    if (51 - up < 0.4) return CITY + 2
    if (up > 47 && up < 48.1) return PANES + 5
    const bay = mod(up, 10) / 10
    const cross = Math.abs(Math.abs(bay * 2 - 1) * half - Math.abs(u))
    if (half - Math.abs(u) < 0.45 || cross < 0.34 || mod(up, 10) < 0.35) return CITY + 1
    const col = (u + 12) / 0.85, c = Math.floor(col), row = up / 1, r = Math.floor(row)
    if (up > 2 && up < 46.5 && col - c > 0.22 && row - r > 0.26 && row - r < 0.8 && hash(c, r, 78) > 0.44) {
      return METER + 2 * METER_N + Math.min(METER_N - 1, Math.floor((up / 52) * METER_N))
    }
    return CITY + (dith(X, Y) < (u > half * 0.45 ? 0.5 : 0.04) ? 1 : 0)
  })
  mast(kx - 3, 51, 62, 1)
  mast(kx + 3, 51, 64, 0)
  // The wheel on Navy Pier, with its cars.
  const fx = place(small ? 0.7 : 0.72) + 0.5
  const fy = HORIZON - 12.5
  slab(fx - 15.5, 31, 3, 79, { storey: 1.4, bay: 1.3 })
  for (const o of [-1, 1]) line(fx, fy, fx + o * 5.4, HORIZON - 1, 0.42, CITY + 1)
  const wheelAt = (a: number) => WHEEL + mod(Math.floor((a / (2 * Math.PI)) * 24), WHEEL_N)
  for (let a = 0; a < 20; a++) {
    const q = (a / 20) * 2 * Math.PI
    line(fx, fy, fx + Math.cos(q) * 9.8, fy + Math.sin(q) * 9.8, 0.16, (t) => (mod(t * 6, 1) < 0.22 ? wheelAt(q) : CITY + 1))
  }
  for (const [r, wide] of [[10, 0.34], [9.1, 0.18], [5.2, 0.16]] as const) {
    stroke((t) => [fx + Math.cos(t * 2 * Math.PI) * r, fy + Math.sin(t * 2 * Math.PI) * r], 2 * Math.PI * r, wide, wide, (t) => (r > 9.5 && mod(t * 60, 1) < 0.55 ? wheelAt(t * 2 * Math.PI) : CITY + 1))
  }
  for (let a = 0; a < 20; a++) {
    const q = (a / 20) * 2 * Math.PI
    disc(fx + Math.cos(q) * 10.4, fy + Math.sin(q) * 10.4 + 0.5, 0.62, () => wheelAt(q))
  }
  disc(fx, fy, 0.9, () => WHEEL)

  // The city on the water: its dark, then its lights in streaks.
  for (let Y = rows; Y < rows + 42 * k; Y++) {
    const y = (Y + 0.5) / k
    const d = y - HORIZON
    const row = Math.floor(Math.log(1 + d * 0.16) * 42)
    const off = (hash(row, 4, 64) - 0.5) * (1 + d * 0.16)
    for (let X = 0; X < W; X++) {
      const at = Y * W + X
      const i = px[at]!
      if (i < WATER || i >= WATER + ZONES * CYCLE) continue
      const x = (X + 0.5) / k
      const tall = tops[clamp(Math.floor(x + off + (noise(x / 2, y * 2, 67) - 0.5) * 2), 0, w - 1)]!
      const run = 0.6 * hash(Math.floor((x + hash(row, 1, 65) * 9) / (1.3 + d * 0.09)), row, 66) + 0.4 * noise(x / (0.8 + d * 0.06), y * 3, 68)
      if (tall > 20 && d < tall * 0.75 && run > 0.66 + d * 0.004) px[at] = STREAK + (Math.floor(run * 97 + row * 1.7) % STREAK_N)
      else if (d * 1.5 < tall && i < WATER + 2 * CYCLE && run > 0.24) px[at] = i + CYCLE
    }
  }
  done?.(0.72)

  // -------------------------------------------------------------------- dune
  const dune = buildDune(duneW, HORIZON, k, small)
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

  // ------------------------------------------------------------ pier and light
  // The pier ends in a level head, wide enough for the house, and comes toward
  // us from there. Everything on it stands at `deck`.
  const deck = HORIZON + 5
  const endX = lightX - 10, headX = lightX + 11
  const come = (x: number) => clamp((x - headX) / (w + 14 - headX), 0, 1)
  const pierTop = (x: number) => deck + come(x) ** 1.3 * (small ? 13 : 19)
  const pierFoot = (x: number) => pierTop(x) + 5.4 + come(x) * 5.5
  // White water: some of it holds, the rest comes and goes with the waves.
  const surf = (x: number, y: number) => (hash(Math.floor(x), Math.floor(y * 3), 75) > 0.45 ? CLOUD + CLOUD_N - 2 : GLINT + Math.floor(hash(Math.floor(x * 1.5), 1, 75) * CYCLE))
  for (let X = Math.max(0, endX * k); X < W; X++) {
    const x = (X + 0.5) / k
    const u = come(x)
    const top = pierTop(x), foot = pierFoot(x), deep = foot - top
    // What it stands in: its own dark, broken up by the waves.
    for (let Y = Math.round(foot * k); Y < (foot + deep * 1.3) * k && Y < H; Y++) {
      const y = (Y + 0.5) / k, at = Y * W + X, is = px[at]!
      if (is < WATER || is >= WATER + (ZONES - 1) * CYCLE) continue
      if (noise(x / 2.4, y * 2.2, 76) > 0.3 + ((y - foot) / deep) * 0.4) px[at] = is + CYCLE
    }
    for (let Y = Math.round(top * k); Y < foot * k; Y++) {
      const v = (Y + 0.5) / k - top
      const long = 4.6 + u * 6, high = 1.55 + u * 0.5
      const course = Math.floor((v - 0.95) / high)
      const joint = v > 0.95 && (mod(x + course * long * 0.5, long) < 0.2 || mod(v - 0.95, high) < 0.18)
      // Dry stone, then a dark wet band that ends at the water.
      const wet = step(deep - 2.3, deep - 1.5, v + (noise(x / 1.6, 1, 77) - 0.5) * 0.7)
      const rough = (noise(x * 1.1, v * 1.6, 72) - 0.5) * 1.3
      const end = x - endX < 0.5 ? -0.8 : 0
      lay(X, Y, v < 0.62 ? PIER : v < 0.95 ? PIER + 3 : joint ? PIER + 3 : tone(PIER, 4, 0.95 + v * 0.1 + rough + wet * 1.7 + end, X, Y))
    }
  }
  // Rock tipped along its foot, and the lake working at it.
  for (let i = 0, x = endX - 1.6; x < w + 2; i++) {
    const near = 1 + come(x) * 0.9
    const r = (0.7 + 1.15 * hash(i, 1, 78)) * near, high = r * (0.62 + 0.3 * hash(i, 2, 78))
    const cy = pierFoot(x) + 0.25 - 0.3 * hash(i, 3, 78)
    fill(x - r, cy - high, x + r, cy + 0.35, (ax, ay, X, Y) => {
      const dx = (ax - x) / r, dy = (cy - ay) / high
      const edge = dx * dx + Math.max(0, dy) ** 2 + (noise(ax * 1.4, ay * 1.7 + i * 9, 79) - 0.5) * 0.45
      return edge > 1 ? -1 : tone(PIER, 4, 2.9 - dy * 2.2 + dx * 0.7 + (dy < 0.25 ? 0.6 : 0), X, Y)
    })
    for (let j = 0; j < 3; j++) {
      const fx = x + (hash(i, 5 + j, 78) - 0.5) * 3 * near, fy = cy + 0.3 + j * 0.42 * near, half = (0.5 + 1.1 * hash(i, 8 + j, 78)) * near
      if (hash(i, 11 + j, 78) > 0.3 + j * 0.2) fill(fx - half, fy, fx + half, fy + 0.34, (ax, ay) => surf(ax, ay))
    }
    x += r * (1.15 + 0.7 * hash(i, 4, 78))
  }
  // Catwalk: a deck on trestles, with a rail.
  let post = 2
  const walkTop = (x: number) => {
    const u = come(x)
    return [pierTop(x), 9 + u * 9, 3 + u * 2] as const
  }
  for (let x = lightX + 7; x < w + 4; x++) {
    const [t0, up0, r0] = walkTop(x), [t1, up1, r1] = walkTop(x + 1)
    line(x, t0 - up0, x + 1, t1 - up1, 0.5, PIER + 5)
    line(x, t0 - up0 + 0.7, x + 1, t1 - up1 + 0.7, 0.45, PIER + 4)
    line(x, t0 - up0 - r0, x + 1, t1 - up1 - r1, 0.3, PIER + 4)
    line(x, t0 - up0 - r0 * 0.5, x + 1, t1 - up1 - r1 * 0.5, 0.18, PIER + 4)
    if (post-- > 0) {
      if (post % 3 === 0) line(x, t0 - up0, x, t0 - up0 - r0, 0.2, PIER + 4)
      continue
    }
    const gap = Math.round(8 + come(x) * 9)
    post = gap
    line(x, t0, x, t0 - up0 - r0, 0.55, PIER + 4)
    line(x + 0.35, t0, x + 0.35, t0 - up0, 0.16, PIER + 5)
    const [t2, up2] = walkTop(x + gap)
    line(x, t0, x + gap, t2 - up2, 0.3, PIER + 4)
    line(x, t0 - up0, x + gap, t2, 0.3, PIER + 4)
  }
  // The keeper's house: boards, sashes, shingles.
  // It stands on a footing of its own, two steps above the deck.
  const lb = deck - 1.5
  const hx = lightX - 7
  fill(hx - 0.8, lb, hx + 15.8, deck, (x, y, X, Y) => (y < lb + 0.35 ? PIER : tone(PIER, 3, 0.7 + (x - hx) / 11 + (noise(x * 1.3, y * 2, 80) - 0.5), X, Y)))
  fill(hx - 0.8, deck, hx + 16.6, deck + 0.4, PIER + 2)
  fill(hx, lb - 13, hx + 15, lb, (x, y, X, Y) => {
    const board = mod(y, 0.85) < 0.16 ? 0.55 : 0
    const side = x < hx + 5 ? 0 : x < hx + 11 ? 0.95 : 1.9
    const post0 = Math.abs(x - hx - 5) < 0.2 || Math.abs(x - hx - 11) < 0.2
    return post0 ? HOUSE + 1 : tone(HOUSE, 3, side + board + (noise(x * 0.8, y * 3, 73) - 0.5) * 0.35, X, Y)
  })
  const sash = (x: number, y: number, sw: number, sh: number, lit: boolean) => {
    fill(x - 0.3, y - 0.3, x + sw + 0.3, y + sh + 0.45, HOUSE)
    fill(x, y, x + sw, y + sh, (u, v) => (Math.abs(u - x - sw / 2) < 0.13 || Math.abs(v - y - sh / 2) < 0.13 ? HOUSE + 2 : lit ? HOUSE + 7 : HOUSE + 6))
  }
  sash(hx + 2, lb - 10, 2, 3, true)
  sash(hx + 7, lb - 10, 2, 3, true)
  sash(hx + 12, lb - 10, 2, 3, false)
  fill(hx + 6.7, lb - 5.3, hx + 9.3, lb, HOUSE)
  fill(hx + 7, lb - 5, hx + 9, lb, (x, y) => (Math.hypot(x - hx - 8.6, y - lb + 2.4) < 0.2 ? HOUSE + 7 : mod(y - lb, 2.3) < 0.2 ? HOUSE + 2 : HOUSE + 6))
  // The wall is darker close under the eaves, and two steps go up to the door.
  fill(hx, lb - 13, hx + 15, lb - 12.3, (x) => (x < hx + 11 ? HOUSE + 1 : HOUSE + 2))
  fill(hx + 6.4, lb, hx + 9.6, lb + 0.4, HOUSE)
  fill(hx + 6.4, lb + 0.4, hx + 9.6, lb + 0.75, PIER + 2)
  fill(hx + 5.8, lb + 0.75, hx + 10.2, lb + 1.15, HOUSE)
  fill(hx + 5.8, lb + 1.15, hx + 10.2, deck, PIER + 2)
  fill(hx - 1, lb - 21, hx + 16, lb - 13, (x, y, X, Y) => {
    const up = lb - 13 - y
    const inset = up * 0.75
    if (up > 7 || x < hx - 1 + inset || x > hx + 16 - inset) return -1
    const course = Math.floor(up / 0.7)
    const gap = mod(up, 0.7) < 0.13 || mod(x + course * 0.5, 1) < 0.1
    const face = x < hx + 4 - up * 0.1 ? 0 : x > hx + 11 ? 1.9 : 0.95
    return tone(HOUSE + 3, 3, face + (gap ? 0.8 : 0) + (hash(Math.floor(x + course * 0.5), course, 74) - 0.5) * 0.5, X, Y)
  })
  // Tower, gallery, lantern, cap.
  const tx = lightX + 0.5
  fill(tx - 3.5, lb - 25, tx + 3.5, lb - 19, (x, y, X, Y) => tone(HOUSE, 3, 1 + ((x - tx) / 3.5) * 1.1 + (mod(y, 0.85) < 0.16 ? 0.5 : 0), X, Y))
  sash(tx - 0.6, lb - 23.4, 1.2, 1.9, true)
  fill(tx - 4.6, lb - 26, tx + 4.6, lb - 25.2, HOUSE + 8)
  for (let x = -4.4; x <= 4.4; x += 1.1) line(tx + x, lb - 26, tx + x, lb - 27.6, 0.18, HOUSE + 8)
  line(tx - 4.4, lb - 27.6, tx + 4.4, lb - 27.6, 0.24, HOUSE + 8)
  fill(tx - 2.4, lb - 30.2, tx + 2.4, lb - 26, (x) => (mod(x - tx + 2.4, 1.2) < 0.17 ? HOUSE + 8 : LAMP))
  line(tx - 2.4, lb - 28.1, tx + 2.4, lb - 28.1, 0.16, HOUSE + 8)
  fill(tx - 3.4, lb - 33.6, tx + 3.4, lb - 30.1, (x, y, X, Y) => {
    const up = lb - 30.1 - y
    const half = 3.4 * Math.sqrt(clamp(1 - (up / 3.5) ** 1.4))
    return Math.abs(x - tx) > half ? -1 : tone(HOUSE + 3, 3, 1 + ((x - tx) / 3.4) * 1.2, X, Y)
  })
  disc(tx, lb - 34, 0.6, () => HOUSE + 8)
  line(tx, lb - 34, tx, lb - 37, 0.2, HOUSE + 8)
  // Its lamp, broken up on the water from the foot of the rocks down.
  for (let y = pierFoot(tx) + 1.4; y < shoreY(tx) - 8; y += 0.5) {
    const d = y - HORIZON, i = Math.round(y * 2)
    const cx = tx + (hash(i, 1, 70) - 0.5) * d * 0.16
    const half = hash(i, 2, 70) * (0.8 + d * 0.09)
    if (hash(i, 3, 70) > 0.3) stroke((t) => [cx - half + 2 * half * t, y], 2 * half + 0.2, 0.42, 0.42, LAMP + 1 + (i % 2))
  }

  // The beam: shells of a narrow cone each way from the lamp.
  const ly = lb - 28
  const far = Math.min(w * 0.5, 170)
  for (let Y = 0; Y < rows; Y++) {
    const y = (Y + 0.5) / k
    for (let X = 0; X < W; X++) {
      const at = Y * W + X
      const m = (light[at]! >> 6) & 15
      if (!sky[at] || (m && m < 7)) continue
      const dx = (X + 0.5) / k - tx
      const r = Math.abs(dx)
      if (r < 3.4) continue
      const off = Math.abs(y - ly + r * 0.075) / (0.8 + r * 0.055)
      if (off > 1) continue
      const s = Math.floor((r / far) * 16 + (dith(X, Y) - 0.5) * 0.9)
      if (s > 15 || dith(X + 2, Y + 3) > 1.35 * (1 - off ** 1.6)) continue
      light[at]! |= (1 + Math.max(0, s) + (dx > 0 ? 16 : 0)) << 10
    }
  }
  done?.(0.82)

  // --------------------------------------------------------------------- rig
  const ground = floor - 15
  const gap = small ? 3 : 13
  const rackW = 54, boxW = 50
  const boxX = (side: number) => (side < 0 ? mid - rackW / 2 - gap - boxW : mid + rackW / 2 + gap)
  // Its shade falls toward us, softer with distance.
  const feet = [[boxX(-1), boxX(-1) + boxW], [boxX(1), boxX(1) + boxW], [mid - rackW / 2, mid + rackW / 2]] as const
  fill(boxX(-1) - 9, ground, boxX(1) + boxW + 9, ground + 12, (x, y, X, Y) => {
    const v = y - ground
    const at = px[Y * W + X]!
    if (at < SAND || at >= SAND + SAND_N) return -1
    // Where two shadows cross it is no darker than one.
    let deep = 0
    for (const [x0, x1] of feet) deep = Math.max(deep, step(-0.4 - v * 0.12, 0.5 + v * 0.16, Math.min(x - (x0 - v * 0.7), x1 + v * 0.7 - x)))
    return Math.max(SAND, at - Math.floor(deep * (1 - step(4, 12, v)) * 5.4 + dith(X, Y)))
  })

  const grain = (u: number, v: number, seed: number) =>
    0.55 * Math.sin((v + 2.4 * noise(u / 13, v / 3.4, seed)) * 6.5) + 1.1 * (noise(u / 5, v * 2.6, seed + 1) - 0.5) + 0.5 * (noise(u / 1.5, v * 7, seed + 2) - 0.5)
  const monitor = (side: number) => {
    const x0 = boxX(side), y0 = ground - 47
    // Drawn once, facing right, and mirrored for the other side.
    const q = (u0: number, v0: number, u1: number, v1: number, paint: (u: number, v: number, X: number, Y: number) => number) =>
      side < 0
        ? fill(x0 + u0, y0 + v0, x0 + u1, y0 + v1, (x, y, X, Y) => paint(x - x0, y - y0, X, Y))
        : fill(x0 + boxW - u1, y0 + v0, x0 + boxW - u0, y0 + v1, (x, y, X, Y) => paint(x0 + boxW - x, y - y0, 2 * mid * k - 1 - X, Y))
    const round = (cu: number, cv: number, r: number, paint: (d: number, du: number, dv: number, X: number, Y: number) => number) =>
      q(cu - r, cv - r, cu + r, cv + r, (u, v, X, Y) => {
        const d = Math.hypot(u - cu, v - cv) / r
        return d <= 1 ? paint(d, (u - cu) / r, (v - cv) / r, X, Y) : -1
      })
    // Cabinet: the top catching the sky, a mitred front, grain all over.
    q(0, 0, boxW, 4, (u, v, X, Y) => (u < 4 - v || u > boxW - 4 + v ? -1 : tone(WOOD, WOOD_N, 3.2 + 0.5 * grain(u, v * 2, 100), X, Y)))
    q(0, 4, boxW, 47, (u, v, X, Y) => {
      const rail = v < 6.4 || v > 44
      const g = rail ? grain(u, v, 103) : grain(v, u, 106)
      const lit = v < 4.35 ? 2.6 : u < 0.35 ? 0.9 : v > 46.4 ? -1 : 0
      return tone(WOOD, WOOD_N, 1.05 + 0.6 * g + lit, X, Y)
    })
    q(3, 6, boxW - 3, 44, (u, v, X, Y) => {
      const lip = u < 3.4 || v < 6.4
      const fall = 0.35 * (1 - (v - 6) / 38) + 0.18 * (noise(u * 2.4, v * 2.4, 109) - 0.5)
      return lip ? BLACKS : tone(BLACKS, BLACKS_N, 0.95 + fall, X, Y)
    })
    // Horn: a flared mouth with vanes, dark in the throat.
    q(10.5, 8.6, boxW - 10.5, 22.4, (u, v, X, Y) => {
      const s = (v - 9) / 13
      const half = 14.2 - s * 6.6, c = boxW / 2, a = Math.abs(u - c)
      if (s < -0.02 || s > 1 || a > half) return -1
      const rim = Math.min(half - a, (v - 8.8) * 1.2, 22 - v)
      if (rim < 0.6) return tone(GREY, GREY_N, 3.4 - s * 1.3 + (v < 9.6 ? 0.8 : 0), X, Y)
      // In past the lip it drops away toward the slot.
      const inX = clamp((half - a) / (half - 8)), inY = clamp(Math.min((v - 9.4) / 3.4, (21.4 - v) / 2.6))
      const deep = smooth(Math.min(inX, inY))
      const slot = a < 8 && v > 12.8 && v < 18.8
      if (slot) {
        const vane = Math.abs(mod(u - c + 1.5, 3) - 1.5)
        return vane < 0.35 ? GREY + 2 : vane < 0.6 ? GREY + 1 : tone(BLACKS, BLACKS_N, (v - 12.8) * 0.12, X, Y)
      }
      return tone(GREY, GREY_N, 2.7 - 2.5 * deep + (v > 18.8 ? 1.5 * (1 - deep) : 0), X, Y)
    })
    // Two woofers: basket, rolled surround, ribbed cone, dust cap.
    for (const cu of [14, 36]) {
      round(cu, 33.5, 10.6, (d, du, dv, X, Y) => {
        if (d > 0.93) return tone(GREY, GREY_N, 1.5 - dv * 1.9, X, Y)
        if (d > 0.88) return BLACKS
        const t = d / 0.88
        const roll = t > 0.84 ? Math.sin(((t - 0.84) / 0.16) * Math.PI) : 0
        if (roll) return tone(BLACKS, BLACKS_N, 0.5 + roll * (1.5 - dv * 1.4), X, Y)
        const rib = 0.3 * Math.sin(t * 60)
        const sheen = 0.9 * Math.max(0, Math.cos(2 * Math.atan2(dv, du) - 1.2)) ** 6
        return CONE + clamp(Math.floor((t / 0.84) * CONE_N + rib - sheen * (t > 0.3 ? 1 : 0) + dith(X, Y) - 0.5), 0, CONE_N - 1)
      })
      for (let a = 0; a < 6; a++) {
        const r = (a / 6) * 2 * Math.PI + 0.5
        round(cu + Math.cos(r) * 10.05, 33.5 + Math.sin(r) * 10.05, 0.34, (_d, du, dv) => (Math.abs(du - dv) < 0.35 ? BLACKS : GREY + 4))
      }
    }
    for (const [u, v] of [[4.6, 8.4], [45.4, 8.4], [4.6, 42.4], [45.4, 42.4]] as const) {
      round(u, v, 0.62, (_d, du, dv, X, Y) => (Math.abs(du + dv) < 0.26 ? BLACKS : tone(GREY, GREY_N, 2.6 - dv * 1.4, X, Y)))
    }
    // A badge, its letters too small to read.
    q(5, 10, 9.2, 12, (u, v) => (v > 10.5 && v < 11.5 && mod(u * 2.6, 1) > 0.35 && u > 5.4 && u < 8.8 ? BLACKS + 1 : v < 10.2 ? SILVER + 2 : SILVER + 1))
  }
  monitor(-1)
  monitor(1)

  const rx = mid - rackW / 2, ry = ground - 62
  const knob = (x: number, y: number, r = 1.15, turn = hash(x, y, 111)) => {
    const cx = rx + x + 1, cy = ry + y + 1
    // Its shadow, a tick or three, then the cap.
    disc(cx + 0.25, cy + 0.5, r * 1.08, (_d, _u, _v, X, Y) => (dith(X, Y) < 0.75 ? BLACKS : -1))
    disc(cx, cy, r, (d, du, dv, X, Y) => (d > 0.74 ? tone(GREY, GREY_N, 1.6 - dv * 1.7, X, Y) : tone(SILVER, 3, 1 - du * 0.8 - dv * 0.9, X, Y)))
    const a = (0.75 + turn * 1.5) * Math.PI
    line(cx + Math.cos(a) * r * 0.25, cy + Math.sin(a) * r * 0.25, cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92, 0.26, BLACKS)
  }
  const lamp = (x: number, y: number, i: number, r = 0.42) => {
    disc(rx + x + 0.5, ry + y + 0.5, r * 1.5, () => BLACKS)
    disc(rx + x + 0.5, ry + y + 0.5, r, () => LED + i)
  }
  // The mixer on top, tilted toward us.
  fill(rx - 0.5, ry, rx + rackW + 0.5, ry + 9, (x, y, X, Y) => {
    const v = y - ry
    const inset = 5 - v * 0.6
    if (x < rx + inset || x > rx + rackW - inset) return -1
    if (v < 0.5) return GREY + 4
    if (v > 8.2) return GREY
    const strip = mod(x - rx - 7, 4) < 0.14
    return strip ? GREY : tone(GREY, GREY_N, 1.25 - v * 0.06 + (noise(x * 2, v * 2, 112) - 0.5) * 0.2, X, Y)
  })
  for (let i = 0; i < 9; i++) {
    const x = 8 + i * 4 + (i > 4 ? 2 : 0)
    lamp(x, 1, i % LED_N, 0.34)
    fill(rx + x + 0.35, ry + 2.5, rx + x + 0.65, ry + 7.4, BLACKS)
    for (let t = 0; t < 6; t++) fill(rx + x - 0.4, ry + 2.7 + t * 0.85, rx + x, ry + 2.8 + t * 0.85, GREY + 3)
    const at = ry + 3.4 + Math.floor(hash(i, 1, 102) * 3)
    fill(rx + x - 0.3, at, rx + x + 1.3, at + 1.3, (_x, y, X, Y) => (Math.abs(y - at - 0.65) < 0.12 ? BLACKS : tone(SILVER, 3, 2.2 - (y - at) * 1.3, X, Y)))
    for (const r of [3, 5]) disc(rx + x + 2.5, ry + r, 0.5, (d, _u, v) => (d > 0.6 ? GREY : v < 0 ? GREY + 4 : GREY + 3))
  }
  // Rack: rails either side with their screws, units between.
  fill(rx, ry + 9, rx + rackW, ry + 62, (x, y, X, Y) => {
    const u = Math.min(x - rx, rx + rackW - x)
    return u < 0.35 ? tone(BLACKS, BLACKS_N, 1.6, X, Y) : tone(BLACKS, BLACKS_N, 0.15 + (noise(x, y, 113) - 0.5) * 0.3, X, Y)
  })
  type Metal = { at: number; count: number; v: number; brushed?: number }
  const unit = (y: number, uh: number, metal: Metal) => {
    fill(rx + 1, ry + y, rx + rackW - 1, ry + y + uh, (x, yy, X, Y) => {
      const v = yy - ry - y
      const brush = (noise(x / 9, yy * 9, 114) - 0.5) * (metal.brushed ?? 0.25)
      const lit = v < 0.35 ? 1.2 : v > uh - 0.4 ? -1.1 : 0.25 * (1 - v / uh)
      return tone(metal.at, metal.count, metal.v + lit + brush, X, Y)
    })
    for (const x of [2.5, rackW - 2.5]) for (const v of uh > 9 ? [2.4, uh - 2.4] : [uh / 2]) {
      disc(rx + x, ry + y + v, 0.62, (_d, du, dv, X, Y) => (Math.abs(du - dv) < 0.24 || Math.abs(du + dv) < 0.24 ? BLACKS : tone(SILVER, 3, 1.2 - dv * 0.9, X, Y)))
    }
  }
  // Openings for the screens, which are drawn on their own canvas on top.
  const screen = (b: Box, frame: Metal) => {
    fill(b.x - 1, b.y - 1, b.x + b.w + 1, b.y + b.h + 1, (x, y, X, Y) => {
      const top = b.y - y, left = b.x - x, right = x - b.x - b.w, low = y - b.y - b.h
      const edge = Math.max(top, left, right, low)
      if (edge < 0) return BLACKS
      const v = edge === top ? -0.7 : edge === low ? 0.9 : 0
      return edge < 0.22 ? BLACKS : tone(frame.at, frame.count, frame.v + v, X, Y)
    })
  }
  const [s1, s2, s3] = screens as readonly [Box, Box, Box]
  const label = (x: number, y: number, long: number, c: number) => {
    // Lettering, as marks.
    fill(rx + x, ry + y, rx + x + long, ry + y + 0.55, (u) => (hash(Math.floor((u - rx) * 2.7), Math.round(y * 10), 115) > 0.3 && mod((u - rx) * 2.7, 1) > 0.22 ? c : -1))
  }
  unit(10, 14, { at: NAVY, count: 3, v: 0.95 })
  for (const [x, y] of [[5, 13], [11, 13], [17, 13], [8, 18], [14, 18]] as const) {
    knob(x, y)
    label(x - 0.3, y + 2.7, 2.6, NAVY + 2)
  }
  label(4.5, 11, 9, SILVER + 1)
  lamp(19, 19, 0)
  screen(s1, { at: SILVER, count: 3, v: 0.7 })
  unit(25, 13, { at: BLACKS, count: BLACKS_N, v: 1.9 })
  for (const [x, y] of [[5, 28], [11, 28], [8, 33], [14, 33]] as const) {
    knob(x, y, 1.3)
    label(x - 0.4, y + 3, 2.8, GREY + 3)
  }
  label(4.5, 26, 7, GREY + 4)
  fill(rx + 18.6, ry + 27.4, rx + 20.4, ry + 35.4, BLACKS)
  for (let i = 0; i < 7; i++) fill(rx + 19, ry + 34.1 - i, rx + 20, ry + 34.8 - i, LED + i + 1)
  screen(s2, { at: BLACKS, count: BLACKS_N, v: 1.2 })
  unit(39, 7, { at: BLACKS, count: BLACKS_N, v: 2.6 })
  for (const x of [6, 11, 40, 45]) knob(x, 41)
  for (const x of [17, 33]) {
    // A window onto a tube: glass, plates, and the glow between them.
    fill(rx + x - 0.4, ry + 39.7, rx + x + 4.4, ry + 45.3, BLACKS)
    fill(rx + x, ry + 40.1, rx + x + 4, ry + 45, (u, v, X, Y) => {
      const du = Math.abs(u - rx - x - 2), dv = v - ry - 40.1
      const wide = dv < 1 ? Math.sqrt(clamp(1 - (1 - dv) ** 2)) * 1.4 : 1.4
      if (du > wide) return tone(BLACKS, BLACKS_N, 0.3, X, Y)
      if (wide - du < 0.17) return BLACKS + 3
      if (du < 0.28 && dv > 1) return TUBE + 1
      return dith(X, Y) < clamp(1.25 - du * 0.8 - Math.abs(dv - 2.9) * 0.2) ? TUBE : BLACKS
    })
  }
  for (const x of [25, 28]) {
    fill(rx + x - 0.3, ry + 40.6, rx + x + 1.3, ry + 45.2, BLACKS)
    for (let i = 0; i < 4; i++) fill(rx + x, ry + 44.15 - i, rx + x + 1, ry + 44.85 - i, LED + i * 2 + (x === 28 ? 1 : 0))
  }
  for (let v = 0; v < 5; v++) fill(rx + 22.4, ry + 40.8 + v * 0.9, rx + 23.6, ry + 41.1 + v * 0.9, BLACKS)
  unit(47, 14, { at: SILVER, count: 3, v: 0.95, brushed: 1.1 })
  screen(s3, { at: GREY, count: GREY_N, v: 1.2 })
  for (const [x, y] of [[41, 50], [46, 50], [41, 55], [46, 55]] as const) {
    knob(x, y, 1.35)
    for (let a = 0; a < 7; a++) {
      const r = (0.75 + a * 0.25) * Math.PI
      line(rx + x + 1 + Math.cos(r) * 1.75, ry + y + 1 + Math.sin(r) * 1.75, rx + x + 1 + Math.cos(r) * 2.1, ry + y + 1 + Math.sin(r) * 2.1, 0.16, BLACKS + 2)
    }
  }
  // Leads, half buried. On a phone the boxes stand too close for any to show.
  if (!small) for (const side of [-1, 1]) {
    const x0 = side < 0 ? rx : rx + rackW
    const lead = (lift: number) => (t: number) => [x0 + side * t * (gap + 0.5), ground - 0.6 - lift + 1.5 * Math.sin(Math.PI * t) + 0.5 * Math.sin(3 * Math.PI * t)] as const
    stroke(lead(0), gap + 1.5, 0.75, 0.75, BLACKS)
    stroke(lead(0.2), gap + 1.5, 0.2, 0.2, BLACKS + 3)
  }
  // Sand blown up against the feet.
  for (const [a, b] of [[boxX(-1), boxX(-1) + boxW], [boxX(1), boxX(1) + boxW], [rx, rx + rackW]] as const) {
    fill(a, ground - 2.2, b, ground + 0.6, (x, y, X, Y) => {
      const up = 1.75 + 0.6 * noise(x / 7, a, 116) + 0.8 * Math.exp(-Math.min(x - a, b - x) / 2)
      return ground + 0.6 - y < up ? tone(SAND, SAND_N, 0.9 + (hash(X, Y, 117) - 0.5) * 1.1 + (ground - y) * 1.5, X, Y) : -1
    })
  }
  done?.(0.93)

  // -------------------------------------------------------------- foreground
  const fenceX0 = small ? w + 9 : Math.round(w * 0.78)
  let prev: [number, number] | null = null
  for (let x = fenceX0; x < w + 6; ) {
    const u = (x - fenceX0) / (w - fenceX0)
    const by = floor - 27 + u * 25 + Math.sin(u * 8 + 1) * 1.6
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
    const wide = size * 0.46, by = floor + 2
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

  // Where boats can sail, and what they can pass in front of, then the light
  // maps, packed.
  for (let X = Math.max(0, Math.floor((endX - 3) * k)); X < W; X++) {
    const foot = pierFoot((X + 0.5) / k), deep = clamp(Math.ceil(foot - HORIZON), 1, 31)
    for (let Y = 0; Y < (foot + 2) * k && Y < H; Y++) {
      const v = px[Y * W + X]!
      if ((Y >= rows || !sky[Y * W + X]) && !((v >= STREAK && v < SURF) || (v > LAMP && v < WOOD))) px[Y * W + X] = v | (deep << NEAR)
    }
  }
  for (let i = 0; i < n; i++) {
    const v = px[i]! & 511
    if ((v >= STREAK && v < SURF) || (v > LAMP && v < WOOD)) px[i]! |= OPEN
    if (i < sky.length) light[i]! |= sky[i]!
  }
  done?.(1)
  return { w: W, h: H, k, rows, px, light, veil }
}
