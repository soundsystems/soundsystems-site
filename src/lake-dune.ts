// The dune, as a surface with the light on it. Both pictures use it: the small
// one drawn at once, and the fine one from the worker.
//
// It is laid out on the ground in camera heights: `out` away from us and `in`
// from the foot of the dune toward the land. Each column of the picture is then
// walked from far to near, so crests stand in front of what is behind them.

import { clamp, hash, lerp, noise, smooth } from "./lake-noise.ts"

const LENS = 300 // depth 1 stands this far under the horizon
const WIDE = 129.6 // the dune's width in the drawing it was laid out for
const HALF = 240
const TURN = 0.72 // which crest stands where

export type Tuft = { x: number; y: number; size: number; seed: number; kind: number }
export type Dune = {
  X1: number // columns and rows it covers, in the caller's pixels
  Y0: number
  rows: number
  tone: Float32Array // 0 dark to 1 lit, -1 where there is no dune
  sandy: Float32Array // 1 at the foot, where it is the beach's own sand
  tufts: Tuft[]
}

const ease = (v: number) => smooth(clamp(v))

// A wave with a long back and a short, steep front, and a sharp crest between.
const drift = (v: number) => {
  const t = v - Math.floor(v)
  return t < 0.72 ? smooth(t / 0.72) * 0.55 + (t / 0.72) * 0.45 : 1 - ease((t - 0.72) / 0.28)
}

// The far side of the bay, where the lake runs along the foot of the dune: how
// far up the beach a point is, in the surf's own contours (14 is dry sand).
export const farShore = (x: number, y: number, duneW: number, horizon: number) => {
  const foot = horizon + Math.max(0.6, (145.5 - (x / duneW) * WIDE) / 3) + 1.4
  const size = 0.12 + 0.3 * clamp((foot - horizon) / 60)
  // Past the point there is only lake.
  return (foot - y) / size + 14 - 260 * Math.max(0, x / duneW - 0.97) + (noise(x / 5, 3, 204) - 0.5) * 5
}
// The nearer of two shores, rounded where they meet, so the bay has no corner.
const ROUND = 70
export const meet = (a: number, b: number) => {
  const r = clamp(0.5 + (a - b) / (2 * ROUND))
  return lerp(b, a, r) + ROUND * r * (1 - r)
}

export const buildDune = (duneW: number, horizon: number, k: number, small: boolean): Dune => {
  const tall = small ? 3.9 : 5.2
  const inland = (across: number, out: number) => -3 - 0.315 * out - across
  const height = (across: number, out: number) => {
    const e = inland(across, out) + 2.6 * (noise(out / 9, 2, 200) - 0.5) + 0.9 * (noise(out / 3.1, 4, 201) - 0.5) * clamp(18 / out)
    if (e <= 0) return 0
    const rise = ease(e / 12.5) * tall * (1 - ease((out - 70) / 60))
    const bend = 0.7 * (noise(across / 9, out / 14, 202) - 0.5)
    const crest = drift(e * 0.1 - Math.log(out) * 2.1 + bend + TURN)
    return rise * (0.62 + 0.55 * crest * ease(e / 5))
  }

  const X1 = Math.ceil(duneW * 1.12 * k)
  const Y0 = Math.floor((horizon - tall * 10) * k), rows = Math.ceil((tall * 10 + 58) * k)
  const tone = new Float32Array(X1 * rows).fill(-1)
  const sandy = new Float32Array(X1 * rows)
  const depth = new Float32Array(X1 * rows) // how far away what we see is
  const steps = 300 + 60 * k

  for (let X = 0; X < X1; X++) {
    const side = ((X + 0.5) / k / duneW) * WIDE - HALF
    let last = NaN, lastG = 0
    for (let i = 0; i <= steps; i++) {
      const g = 1.6 * 34 ** (i / steps) // rows under the horizon where this ground lies
      const h = height(side / g, LENS / g)
      const Y = (horizon + g * (1 - h)) * k - Y0
      if (h > 0) {
        // Everything between here and the last step, nearest last.
        const from = Math.min(Y, last || Y), to = Math.max(Y, last || Y)
        for (let y = Math.max(0, Math.floor(from)); y <= to && y < rows; y++) {
          depth[y * X1 + X] = LENS / lerp(lastG || g, g, clamp((y + 0.5 - last) / (Y - last || 1)) || 0)
        }
      }
      last = Y
      lastG = g
    }
  }

  const lx = 0.86, ly = 0.46, lz = 0.12
  for (let y = 0; y < rows; y++) {
    for (let X = 0; X < X1; X++) {
      const at = y * X1 + X
      const out = depth[at]!
      if (!out) continue
      const g = LENS / out
      const across = (((X + 0.5) / k / duneW) * WIDE - HALF) / g
      const h = height(across, out)
      if (h <= 0.001) continue
      const d = 0.12 + out * 0.004
      const sx = (height(across + d, out) - height(across - d, out)) / (2 * d)
      const sz = (height(across, out + d * 2) - height(across, out - d * 2)) / (4 * d)
      const facing = (-sx * lx + ly - sz * lz) / Math.hypot(sx, 1, sz)
      let shade = 1
      for (let i = 1; i <= 7; i++) {
        const far = i * i * 0.16 + 0.1
        const over = height(across + far * lx, out + far * lz) - (h + far * ly)
        if (over > 0) shade = Math.min(shade, 1 - clamp(over * 5))
      }
      // Ripples the wind combs along the slope, close to us only.
      const comb = Math.sin((h * 7 + across * 1.3 + 2 * noise(across / 2, out / 3, 203)) * 5) * 0.085 * clamp(16 / out)
      tone[at] = clamp(0.1 + 0.95 * clamp(facing) * (0.25 + 0.75 * shade) + comb * shade)
      sandy[at] = 1 - ease(h / 0.55)
    }
  }
  // Marram grass, in clumps that share a patch of ground. The steep fronts and
  // the blown-out hollows stay bare.
  const tufts: Tuft[] = []
  const plant = (x: number, g: number, seed: number, scale: number) => {
    const across = ((x / duneW) * WIDE - HALF) / g, out = LENS / g
    const h = height(across, out)
    if (h < 0.35) return
    const y = horizon + g * (1 - h)
    const at = Math.round((y + 0.4) * k - Y0) * X1 + Math.round(x * k)
    const seen = depth[at] ?? 0
    if (x < 0 || x > duneW || !seen || Math.abs(seen / out - 1) > 0.12 || tone[at]! < 0.34) return
    tufts.push({ x, y, size: (1.3 + g * 0.21) * scale * (0.65 + 0.7 * hash(seed, 6, 205)), seed, kind: hash(seed, 7, 205) })
  }
  for (let i = 0; i < 300; i++) {
    const g = 5.5 * 8 ** hash(i, 1, 205), x = hash(i, 2, 205) * duneW * 0.93
    const across = ((x / duneW) * WIDE - HALF) / g
    const wild = noise(across / 2.6, Math.log(LENS / g) * 4, 206)
    if (wild < 0.46) continue
    const many = 1 + Math.floor((wild - 0.46) * 15 + hash(i, 3, 205) * 1.6)
    for (let j = 0; j < many; j++) {
      const a = hash(i, 10 + j, 207), b = hash(i, 40 + j, 207)
      plant(x + (a - 0.5) * (2 + g * 0.42) * Math.sqrt(many), g * (1 + (b - 0.5) * 0.16), i * 31 + j, j ? 0.85 : 1.15)
    }
  }
  tufts.sort((a, b) => a.y - b.y)
  return { X1, Y0, rows, tone, sandy, tufts }
}
