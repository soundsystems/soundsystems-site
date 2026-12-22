// The lake again, redrawn at up to one picture pixel to a screen pixel.
//
// Same view, same palette, same movement as src/lake-scene.ts: the picture is
// still laid down once as palette indices and only the colors change. What is
// new is the drawing. Every shape is worked out per fine pixel, in the units of
// the original picture, with detail that had no room before: small waves, wind
// in the trees, floors in the towers, grain in the wood.
//
// At this size a picture is millions of pixels, so src/lake-fine-worker.ts
// draws it off the main thread and src/lake-gl.ts looks the colors up on the GPU.

import {
  BLACKS, BLACKS_N, CLOUD, CLOUD_N, CONE, CONE_N, clamp, fbm, GREY, GREY_N, hash, HEIGHT, HORIZON, LED, LED_N, MOON_R, NAVY, noise, SAND,
  SAND_N, SILVER, SKY, SKY_N, smooth, SUN_R, TUBE, WOOD, WOOD_N, type Box
} from "./lake-scene.ts"
import { brushOf, dith, mod, type Place, type Spot } from "./lake-view.ts"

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

const step = (a: number, b: number, v: number) => smooth(clamp((v - a) / (b - a)))

export type Order = { cols: number; k: number; screens: readonly Box[]; bearing: number }
export const buildFine = (place: Place, { cols, k, screens, bearing }: Order, done?: (part: number) => void): Fine => {
  const W = cols * k, H = HEIGHT * k, rows = HORIZON * k
  const w = cols
  const n = W * H
  const px = new Uint16Array(n)
  const sky = new Uint8Array(W * rows)
  const light = new Uint16Array(W * rows)
  const veil = new Uint16Array(W * rows)

  const view = place.view(w, bearing)
  const { small, mid, discX, sunX } = view
  const sunY = HORIZON - 11.5
  const moonY = HORIZON - 63.5
  const brush = brushOf(px, sky, w, k)
  const { fill, tone, stroke, line, disc } = brush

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
      const by = Math.max(Math.exp(-(((x - discX) / (w * 0.26)) ** 2)), Math.exp(-(((x - sunX) / (w * 0.26)) ** 2)))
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
      const rs = Math.hypot(x < view.split ? dx : x - sunX, y - sunY)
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

  const kept = place.back(brush, view, done)

  // The beam: shells of a narrow cone each way from the lamp.
  const { x: tx, y: ly, wide, reach: far } = view.lamp
  for (let Y = 0; Y < rows; Y++) {
    const y = (Y + 0.5) / k
    for (let X = 0; X < W; X++) {
      const at = Y * W + X
      const m = (light[at]! >> 6) & 15
      if (!sky[at] || (m && m < 7)) continue
      const dx = (X + 0.5) / k - tx
      const r = Math.abs(dx)
      if (r < wide) continue
      const off = Math.abs(y - ly + r * 0.075) / (0.8 + r * 0.055)
      if (off > 1) continue
      const s = Math.floor((r / far) * 16 + (dith(X, Y) - 0.5) * 0.9)
      if (s > 15 || dith(X + 2, Y + 3) > 1.35 * (1 - off ** 1.6)) continue
      light[at]! |= (1 + Math.max(0, s) + (dx > 0 ? 16 : 0)) << 10
    }
  }
  done?.(0.82)

  // --------------------------------------------------------------------- rig
  const ground = view.ground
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
  // Leads across the deck. On a phone the boxes stand too close for any to show.
  if (!small) for (const side of [-1, 1]) {
    const x0 = side < 0 ? rx : rx + rackW
    const lead = (lift: number) => (t: number) => [x0 + side * t * (gap + 0.5), ground - 0.6 - lift + 1.5 * Math.sin(Math.PI * t) + 0.5 * Math.sin(3 * Math.PI * t)] as const
    stroke(lead(0), gap + 1.5, 0.75, 0.75, BLACKS)
    stroke(lead(0.2), gap + 1.5, 0.2, 0.2, BLACKS + 3)
  }
  done?.(0.93)

  place.front(brush, view)

  const nearer = place.before(brush, view, kept)
  const flags = new Uint16Array(n)
  for (let i = 0; i < n; i++) {
    const row = nearer(i)
    flags[i] = row === 0 ? OPEN : row < 32 ? row << NEAR : 0
  }
  for (let i = 0; i < n; i++) px[i]! |= flags[i]!
  for (let i = 0; i < sky.length; i++) light[i]! |= sky[i]!
  done?.(1)
  return { w: W, h: H, k, rows, px, light, veil, place: place.name, spot: view }
}
