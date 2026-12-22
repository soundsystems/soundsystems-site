import type { Box } from "./lake-scene.ts"

// The rack's three screens in Lake Effect. Everything else in the picture is
// pixel art that moves by changing colors; these are the exception: drawn
// smoothly, at the display's own resolution, on a canvas laid over the rack.
//
// 1. A window onto a black hole. Its disk turns with the platter. With the
//    reverb on, it turns to face us: a nebula, and two rings around a dark
//    middle. The blue one follows what goes in. The orange one is the room: as
//    wide as the decay is long, and lit until the tail has died away.
// 2. A warm meter, with a needle that has weight. It ducks on the kick, the way
//    a compressor's does.
// 3. The spectrum of the deck being followed, and its waveform drawn as a
//    figure on a slow phosphor. Filters draw their curve over the spectrum. The
//    flanger splits the figure in two, and a roll holds it, a copy sinking away
//    each time round.
//
// The trans gate dims all three, never by much when it is fast.
//
// No DOM in here: it fills arrays of 32-bit RGBA words, one to a screen.

type RGB = [number, number, number]

export type Signal = {
  speed: number // of the platter, 1 forward, negative backward; 0 stopped
  level: number // 0 no music, 1 full
  low: number // hits, 0 to 1 each: kick, snare, hat
  mid: number
  high: number
  wave: Float32Array | null // the newest samples, -1 to 1
  spectrum: Float32Array | null // decibels, one to a bin
  hz: number // from one bin to the next
  ramp: Float32Array | null // the cover's colors, r g b in a loop
  filter: number // the channel's: -1 low-pass .. 1 high-pass
  reverb: { mix: number; seconds: number } | null // seconds to fade by 60 dB
  flanger: { mix: number; seconds: number } | null // seconds a sweep
  sweep: { mix: number; pos: number; wobble: number } | null // the filter effect; wobble in octaves, now
  roll: { at: number; seconds: number } | null // how far round the loop, 0 to 1, and its length
  dark: number // the trans gate, from gateShade
}

export const QUIET: Signal = {
  speed: 0, level: 0, low: 0, mid: 0, high: 0, wave: null, spectrum: null, hz: 47, ramp: null,
  filter: 0, reverb: null, flanger: null, sweep: null, roll: null, dark: 0
}

// How much a shut gate may dim the lights, for a gate that shuts `hz` times a
// second. Fast flashing is unkind to some eyes, so the faster, the shallower.
export const gateShade = (mix: number, hz: number) => 0.6 * mix * Math.min(1, 2.5 / Math.max(hz, 0.01))

const TAU = 2 * Math.PI
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const ease = (dt: number, seconds: number) => 1 - Math.exp(-dt / seconds)
const pack = (r: number, g: number, b: number) =>
  ((255 << 24) | ((b > 255 ? 255 : b) << 16) | ((g > 255 ? 255 : g) << 8) | (r > 255 ? 255 : r)) >>> 0
const hash = (x: number, y: number) => {
  let h = (x * 374761393 + y * 668265263) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h = Math.imul(h ^ (h >>> 16), 2246822519)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}

// Streaks of gas, wrapping in both directions: long around the disk (across),
// fine from its inside to its outside (down).
const GAS_W = 256, GAS_H = 64
const makeGas = () => {
  const out = new Float32Array(GAS_W * GAS_H)
  for (const [cx, cy, a] of [[4, 8, 0.4], [8, 16, 0.32], [16, 32, 0.28]] as const) {
    for (let y = 0; y < GAS_H; y++) for (let x = 0; x < GAS_W; x++) {
      const u = (x / GAS_W) * cx, v = (y / GAS_H) * cy
      const xi = Math.floor(u), yi = Math.floor(v)
      const su = smooth(0, 1, u - xi), sv = smooth(0, 1, v - yi)
      const at = (i: number, j: number) => hash(((xi + i) % cx) + cx * 7, ((yi + j) % cy) + cy * 13)
      out[y * GAS_W + x]! += a * lerp(lerp(at(0, 0), at(1, 0), su), lerp(at(0, 1), at(1, 1), su), sv)
    }
  }
  return out
}

// Two colors that stand out from a cover's ramp, brightened to glow.
const accents = (ramp: Float32Array): [RGB, RGB] => {
  const n = ramp.length / 3
  const pick = (score: (r: number, g: number, b: number) => number): RGB => {
    let best = -1, at = 0
    for (let i = 0; i < n; i++) {
      const v = score(ramp[i * 3]!, ramp[i * 3 + 1]!, ramp[i * 3 + 2]!)
      if (v > best) [best, at] = [v, i]
    }
    return [ramp[at * 3]!, ramp[at * 3 + 1]!, ramp[at * 3 + 2]!]
  }
  const vivid = (r: number, g: number, b: number) => Math.max(r, g, b) - 0.6 * Math.min(r, g, b)
  const a = pick(vivid)
  const b = pick((r, g, bl) => Math.hypot(r - a[0], g - a[1], bl - a[2]) * (40 + vivid(r, g, bl)))
  const glow = (v: RGB): RGB => {
    const k = 235 / Math.max(30, ...v)
    return [v[0] * k + 12, v[1] * k + 12, v[2] * k + 12]
  }
  return [glow(a), glow(b)]
}

// How much of each frequency gets through the filters, as the engine sets them
// (setChannelFilter and setFx in src/sound-engine.ts). One number for the
// channel's filter, one for the effect.
const pass = (kind: "low" | "high" | "band", hz: number, cutoff: number, q: number) => {
  const x = hz / cutoff
  const under = (1 - x * x) ** 2 + (x / q) ** 2
  return Math.sqrt((kind === "low" ? 1 : kind === "high" ? x ** 4 : (x / q) ** 2) / under)
}
const decibels = (q: number) => 10 ** (q / 20)
export const channelPass = (k: number, hz: number) => {
  const m = Math.max(0, (Math.abs(k) - 0.04) / 0.96)
  if (!m) return 1
  return k < 0 ? pass("low", hz, 20000 * (150 / 20000) ** m, decibels(4 * m)) : pass("high", hz, 20 * 350 ** m, decibels(4 * m))
}
export const sweepPass = (o: { mix: number; pos: number; wobble: number }, hz: number) => {
  const m = Math.abs(o.pos), e = m * m * (3 - 2 * m)
  const bend = 2 ** o.wobble, q = decibels(1.1 + 0.9 * e)
  const band = 1.6 * Math.cos((e * Math.PI) / 2) * pass("band", hz, 1000 * bend, 6)
  const side = 1.25 * Math.sin((e * Math.PI) / 2) * (o.pos < 0 ? pass("low", hz, 1000 * 0.32 ** e * bend, q) : pass("high", hz, 1000 * 3 ** e * bend, q))
  const wet = Math.sin((o.mix * Math.PI) / 2) * Math.hypot(band, side)
  return o.mix >= 0.999 ? wet : Math.hypot(Math.cos((o.mix * Math.PI) / 2), wet)
}

const PINK: RGB = [255, 128, 190], BLUE: RGB = [84, 120, 255], CYAN: RGB = [104, 208, 255], VIOLET: RGB = [96, 104, 236]

export type Screens = {
  sizes: { w: number; h: number }[]
  words: Uint32Array<ArrayBuffer>[]
  step: (dt: number, s: Signal) => void
  draw: () => void
  settle: () => void // a still picture, the same every time
}

export const makeScreens = (boxes: readonly Box[], sub: number): Screens => {
  const sizes = boxes.map((b) => ({ w: b.w * sub, h: b.h * sub }))
  const words = sizes.map((s) => new Uint32Array(s.w * s.h))

  // Behind glass: a shadow under the top edge, and a faint slanting sheen.
  const glass = sizes.map(({ w, h }) => {
    const shade = new Float32Array(w * h), sheen = new Float32Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / h, v = (y + 0.5) / h
      const edge = Math.min(u, w / h - u)
      shade[y * w + x] = (0.45 + 0.55 * smooth(0, 0.16, v)) * (0.7 + 0.3 * smooth(0, 0.12, edge)) * (0.8 + 0.2 * smooth(0, 0.07, 1 - v))
      const s = u + v * 0.55
      sheen[y * w + x] = 9 * smooth(0.42, 0.5, s) * (1 - smooth(0.86, 0.94, s)) * (1 - v * 0.7) + 5 * smooth(1, 1.04, s) * (1 - smooth(1.1, 1.14, s)) * (1 - v)
    }
    return { shade, sheen }
  })

  let time = 0
  let level = 0
  let low = 0, mid = 0, high = 0, dark = 0
  // Colors in use, easing to the cover's: disk, disk's far color, line, fill.
  const rest: RGB[] = [PINK, BLUE, CYAN, VIOLET]
  const ink = rest.map((v) => [...v] as RGB)

  // --- 1: the window
  const gas = makeGas()
  const hole = (() => {
    const { w, h } = sizes[0]!
    // Each pixel may see the disk twice: straight on, and its far side bent over
    // the top. For each: how bright, where around, how far out, and how fast.
    const n = w * h
    const sight = () => ({ glow: new Float32Array(n), turn: new Float32Array(n), out: new Float32Array(n), rate: new Float32Array(n), far: new Float32Array(n) })
    const flat = sight(), bent = sight()
    const rim = new Float32Array(n), stars = new Float32Array(n)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const at = y * w + x
      const sx = ((x + 0.5 - w / 2) / h) * 2.3, sy = ((y + 0.5 - h * 0.52) / h) * 2.3
      // Tip the whole thing a little.
      const px = sx * 0.988 + sy * 0.156, py = -sx * 0.156 + sy * 0.988
      const r = Math.hypot(px, py)
      const px1 = 2.3 / h
      const outside = smooth(0.47 - px1, 0.47 + px1, r)
      const put = (o: ReturnType<typeof sight>, rd: number, th: number, glow: number) => {
        o.glow[at] = glow
        o.turn[at] = (th / TAU + 1) * GAS_W
        o.out[at] = Math.log(rd + 0.3) * 30 + 200
        o.rate[at] = (GAS_W * 0.16) / (rd + 0.25) ** 1.5
        o.far[at] = clamp((rd - 0.6) / 1.9)
      }
      const z = py / 0.2
      const rd = Math.hypot(px, z)
      const front = smooth(-0.03, 0.03, py)
      const side = 1 - 0.42 * (px / (rd + 0.01)) // the side turning toward us is brighter
      put(flat, rd, Math.atan2(z, px), smooth(0.6, 0.74, rd) * Math.exp(-Math.max(0, rd - 0.75) * 0.95) * (1 - smooth(2.3, 3, rd)) * Math.max(front, outside) * side)
      const up = py < 0 ? 1 : 0.42
      const lean = 1 - 0.42 * (px / (r + 0.01))
      put(bent, 0.6 + (r - 0.5) * 2.6, -Math.atan2(py, px), outside * smooth(0.48, 0.56, r) * Math.exp(-Math.max(0, r - 0.56) * (py < 0 ? 5.2 : 12)) * up * lean * (1 - 0.75 * front * smooth(0.55, 0.7, rd) * (1 - smooth(1.4, 2, rd))))
      rim[at] = Math.exp(-(((r - 0.495) / 0.022) ** 2)) * (1 - front * smooth(0.6, 0.72, rd) * 0.85) * (0.75 - 0.25 * (px / (r + 0.01)))
      const cell = Math.max(2, Math.round(h / 16))
      const cx = Math.floor(x / cell), cy = Math.floor(y / cell)
      if (r > 0.8 && hash(cx, cy + 900) > 0.93) {
        const ox = (cx + 0.3 + 0.4 * hash(cx, cy)) * cell, oy = (cy + 0.3 + 0.4 * hash(cy, cx)) * cell
        stars[at] = Math.exp(-((x + 0.5 - ox) ** 2 + (y + 0.5 - oy) ** 2) / (0.18 + h / 130)) * (0.3 + 0.7 * hash(cx + 3, cy))
      }
    }
    return { flat, bent, rim, stars }
  })()

  // What the window shows with the reverb on. The rings only depend on how far
  // out a point is, so each frame works them out along one line.
  const REACH = 3.4, STEPS = 512
  const space = (() => {
    const { w, h } = sizes[0]!
    const color = new Float32Array(w * h * 3), away = new Uint16Array(w * h)
    const cloud = (x: number, y: number, seed: number) => {
      let v = 0, a = 0.5, k = 1
      for (let o = 0; o < 5; o++, a /= 2, k *= 2.03) {
        const u = x * k + seed, t = y * k + seed * 1.7
        const xi = Math.floor(u), yi = Math.floor(t)
        const su = smooth(0, 1, u - xi), st = smooth(0, 1, t - yi)
        const at = (i: number, j: number) => hash(xi + i + seed * 31, yi + j + o * 57)
        v += a * lerp(lerp(at(0, 0), at(1, 0), su), lerp(at(0, 1), at(1, 1), su), st)
      }
      return v
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = ((x + 0.5 - w / 2) / h) * 2.3, sy = ((y + 0.5 - h / 2) / h) * 2.3
      const r = Math.hypot(sx, sy)
      const bend = cloud(sx * 0.8, sy * 0.8, 11) * 1.6
      const gas = smooth(0.34, 0.72, cloud(sx * 0.9 + bend, sy * 0.9 - bend * 0.6, 3))
      const warm = smooth(0.4, 0.62, cloud(sx * 0.7 - bend * 0.5, sy * 0.7 + 4, 23) + 0.05 * sx)
      const bright = smooth(0.52, 0.8, cloud(sx * 1.7 + bend, sy * 1.7, 41)) * gas
      const at = (y * w + x) * 3
      color[at] = lerp(22, 214, warm) * gas + 150 * bright + 10
      color[at + 1] = lerp(74, 28, warm) * gas + 165 * bright + 6
      color[at + 2] = lerp(214, 66, warm) * gas + 190 * bright + 20
      away[y * w + x] = Math.min(STEPS - 1, Math.round((r / REACH) * STEPS))
    }
    return { color, away, ring: new Float32Array(STEPS * 3), open: new Float32Array(STEPS) }
  })()
  let room = 0 // how far the window has turned to the nebula, 0 to 1
  let wet = 0, decay = 1
  let input = 0, tail = 0
  const echoes: { age: number; from: number; force: number }[] = []
  const CYAN_RING: RGB = [40, 206, 236], ORANGE_RING: RGB = [255, 104, 14]

  const stepRoom = (dt: number, s: Signal, heard: number) => {
    room += ((s.reverb ? smooth(0, 0.3, s.reverb.mix) : 0) - room) * ease(dt, 0.35)
    if (s.reverb) {
      wet += (s.reverb.mix - wet) * ease(dt, 0.15)
      decay *= (Math.max(0.12, s.reverb.seconds) / decay) ** ease(dt, 0.2)
    }
    input += (heard - input) * ease(dt, heard > input ? 0.02 : 0.16)
    // The tail is fed by the input and loses 60 dB in the decay time.
    tail = Math.max(s.reverb ? heard : 0, tail * 10 ** ((-3 * dt) / decay))
    for (const e of echoes) e.age += dt
    while (echoes.length && (echoes.length > 6 || echoes[0]!.age > Math.min(4, decay))) echoes.shift()
  }

  const drawRings = () => {
    const { ring, open } = space
    // From a cupboard (0.12 s) to a cathedral (32 s).
    const size = clamp(Math.log(decay / 0.12) / Math.log(32 / 0.12))
    const left = Math.sqrt(tail)
    const blue = 0.3 + 0.56 * input
    const orange = 0.4 + 0.42 * size + 0.1 * left * wet
    const thick = 0.075 + 0.1 * left * (0.4 + 0.6 * wet)
    const edge = Math.max(orange + thick, blue) + 0.1
    for (let i = 0; i < STEPS; i++) {
      const r = (i / STEPS) * REACH
      const a = Math.exp(-(((r - orange) / thick) ** 2) * 1.6) * (0.42 + 0.55 * left)
      const b = Math.exp(-(((r - blue) / 0.052) ** 2)) * (0.6 + 0.6 * input) + 0.22 * Math.exp(-(((r - blue) / 0.15) ** 2))
      let c = 0, hot = 0
      for (const e of echoes) {
        const k = e.age / Math.min(4, decay)
        const v = 0.55 * e.force * wet * (1 - k) ** 2 * Math.exp(-(((r - e.from - 1.9 * k ** 0.7) / (0.03 + 0.05 * k)) ** 2))
        c += v * (1 - k)
        hot += v * k
      }
      for (let n = 0; n < 3; n++) {
        // Where the two cross, the brighter one shows, not a white sum of both.
        const warm = ORANGE_RING[n]! * a + [30, 34, 10][n]! * a * a, cool = CYAN_RING[n]! * b
        ring[i * 3 + n] = Math.max(warm, cool) + 0.25 * Math.min(warm, cool) + ORANGE_RING[n]! * hot + CYAN_RING[n]! * c
      }
      open[i] = smooth(edge, edge + 0.2, r)
    }
  }

  let flow = 0 // how far the gas has drifted, in lives of a streak
  const wave = { at: 9, force: 0 } // the ring a kick sends out through the disk
  const heat = new Float32Array(256 * 3)

  const gasAt = (turn: number, out: number) => {
    const x = Math.floor(turn), y = Math.floor(out)
    const fx = turn - x, fy = out - y
    const x0 = x & (GAS_W - 1), x1 = (x + 1) & (GAS_W - 1)
    const y0 = (y & (GAS_H - 1)) * GAS_W, y1 = ((y + 1) & (GAS_H - 1)) * GAS_W
    const a = gas[y0 + x0]! + (gas[y0 + x1]! - gas[y0 + x0]!) * fx
    const b = gas[y1 + x0]! + (gas[y1 + x1]! - gas[y1 + x0]!) * fx
    return a + (b - a) * fy
  }

  const drawHole = () => {
    const { w, h } = sizes[0]!
    const { shade, sheen } = glass[0]!
    const dst = words[0]!
    const [a, b] = ink as [RGB, RGB]
    for (let i = 0; i < 256; i++) {
      const t = i / 255
      for (let c = 0; c < 3; c++) {
        const cool = b[c]! * smooth(0, 0.42, t) * 0.75
        const warm = lerp(cool, a[c]!, smooth(0.22, 0.62, t))
        heat[i * 3 + c] = lerp(warm, 255, smooth(0.6, 1, t) * 0.92)
      }
    }
    // The gas shears as it turns, so each streak lives a while and fades into a
    // fresh one: two layers, half a life apart.
    const LIFE = 5
    const p0 = flow - Math.floor(flow), p1 = (p0 + 0.5) % 1
    const mix0 = 1 - Math.abs(2 * p0 - 1)
    const n0 = Math.floor(flow) * 97, n1 = Math.floor(flow + 0.5) * 97 + 41
    const see = (o: typeof hole.flat, i: number) => {
      const glow = o.glow[i]!
      if (glow < 0.004) return 0
      const turn = o.turn[i]!, out = o.out[i]!, rate = o.rate[i]! * LIFE
      const g = gasAt(turn - rate * (p0 - 0.5) + n0, out) * mix0 + gasAt(turn - rate * (p1 - 0.5) + n1, out + 21) * (1 - mix0)
      const ring = wave.force * Math.exp(-(((o.far[i]! - wave.at) / 0.11) ** 2))
      return glow * (0.12 + 2.6 * smooth(0.26, 0.78, g) * (0.75 + 0.35 * low) + ring * 1.1)
    }
    const lit = 0.72 + 0.16 * level + 0.2 * low
    const turned = room > 0.004
    if (turned) drawRings()
    const { color, away, ring, open } = space
    const far = 1 - room, glow = room * (0.62 + 0.38 * Math.sqrt(tail) * wet + 0.1 * low), dim = 1 - dark
    for (let i = 0; i < w * h; i++) {
      const st = hole.stars[i]! * (0.65 + 0.35 * Math.sin(time * 1.7)) * (120 + 90 * high)
      const s = shade[i]! * dim, q = sheen[i]!
      let r = 0, g = 0, b = 0
      if (far > 0.004) {
        const v = clamp((see(hole.flat, i) + see(hole.bent, i)) * lit * 0.62 + hole.rim[i]! * (0.5 + 0.3 * mid))
        const k = ((v * 255) | 0) * 3
        r = (heat[k]! + 6 + st) * far
        g = (heat[k + 1]! + 5 + st) * far
        b = (heat[k + 2]! + 14 + st * 1.1) * far
      }
      if (turned) {
        const n = away[i]!, clear = open[n]!, k = clear * glow
        r += color[i * 3]! * k + (ring[n * 3]! + st * clear) * room
        g += color[i * 3 + 1]! * k + (ring[n * 3 + 1]! + st * clear) * room
        b += color[i * 3 + 2]! * k + (ring[n * 3 + 2]! + st * clear) * room
      }
      dst[i] = pack(r * s + q, g * s + q, b * s + q * 1.2)
    }
  }

  // --- 2: the meter. The scale is drawn once; only the needle moves.
  const SWING = 0.82 // radians to each side
  const dial = (() => {
    const { w, h } = sizes[1]!
    const face = new Float32Array(w * h * 3)
    const R = 1.62, top = 0.2
    const cx = w / h / 2, cy = top + R
    const soft = 1.1 / h
    const line = (d: number, half: number) => 1 - smooth(half - soft * 0.6, half + soft * 0.6, d)
    const seg = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
      const t = clamp(((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2))
      return Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay))
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / h, v = (y + 0.5) / h
      const r = Math.hypot(u - cx, v - cy), a = Math.atan2(u - cx, cy - v)
      // Lit from behind by one bulb, low and in the middle.
      const bulb = Math.exp(-(((u - cx) / 1.05) ** 2) - ((v - 0.72) / 0.85) ** 2)
      let c: RGB = [lerp(150, 255, bulb), lerp(82, 206, bulb), lerp(36, 122, bulb)]
      const hot = a > SWING * 0.42
      const ink: RGB = hot ? [176, 30, 24] : [58, 26, 18]
      let d = 0
      if (Math.abs(a) < SWING + 0.004) d = Math.max(d, line(Math.abs(r - R), hot ? 0.022 : 0.011))
      for (let k = 0; k <= 20; k++) {
        const big = k % 5 === 0
        const t = -SWING + (k / 20) * 2 * SWING
        const off = Math.abs(a - t) * r
        if (r > R - 0.005 && r < R + (big ? 0.12 : 0.065)) d = Math.max(d, line(off, big ? 0.013 : 0.007) * (1 - smooth(R + (big ? 0.11 : 0.055), R + (big ? 0.13 : 0.075), r)))
      }
      // "VU", in six strokes.
      const lx = u - cx, ly = v - 0.62
      const letters = Math.min(
        seg(lx, ly, -0.15, -0.075, -0.085, 0.075), seg(lx, ly, -0.02, -0.075, -0.085, 0.075),
        seg(lx, ly, 0.035, -0.075, 0.035, 0.04), seg(lx, ly, 0.145, -0.075, 0.145, 0.04),
        seg(lx, ly, 0.035, 0.04, 0.062, 0.072), seg(lx, ly, 0.145, 0.04, 0.118, 0.072), seg(lx, ly, 0.062, 0.072, 0.118, 0.072)
      )
      const word = line(letters, 0.012)
      c = [lerp(c[0], ink[0], d * 0.9), lerp(c[1], ink[1], d * 0.9), lerp(c[2], ink[2], d * 0.9)]
      c = [lerp(c[0], 70, word * 0.75), lerp(c[1], 32, word * 0.75), lerp(c[2], 22, word * 0.75)]
      face.set(c, (y * w + x) * 3)
    }
    return { face, R, cx, cy }
  })()
  const needle = { at: 0.04, speed: 0 }
  let loudest = 0.05
  let peak = 0

  const drawDial = () => {
    const { w, h } = sizes[1]!
    const { shade, sheen } = glass[1]!
    const { face, R, cx, cy } = dial
    const dst = words[1]!
    const a = -SWING + clamp(needle.at, -0.03, 1.04) * 2 * SWING
    const sin = Math.sin(a), cos = Math.cos(a)
    const half = Math.max(0.012, 0.75 / h), soft = 1.2 / h
    const bulb = (0.8 + 0.12 * level + 0.1 * low) * (1 - dark)
    const lampX = w / h - 0.2, lampY = 0.2
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x
      const u = (x + 0.5) / h, v = (y + 0.5) / h
      const dx = u - cx, dy = cy - v
      const across = Math.abs(dx * cos - dy * sin), along = dx * sin + dy * cos
      const cast = Math.abs((dx - 0.05) * cos - (dy + 0.035) * sin)
      const reach = 1 - smooth(R + 0.02, R + 0.05, along)
      const n = (1 - smooth(half, half + soft, across)) * reach
      const s = (1 - smooth(half, half + 0.05, cast)) * reach * 0.3 * (1 - n)
      const keep = shade[i]! * bulb * (1 - s)
      let r = face[i * 3]! * keep, g = face[i * 3 + 1]! * keep, b = face[i * 3 + 2]! * keep
      r = lerp(r, 30, n)
      g = lerp(g, 14, n)
      b = lerp(b, 14, n)
      const d = Math.hypot(u - lampX, v - lampY)
      if (d < 0.3) {
        const bead = 1 - smooth(0.045, 0.045 + soft, d), halo = peak * Math.exp(-((d / 0.11) ** 2))
        r = lerp(r, lerp(96, 255, peak), bead) + 120 * halo * (1 - bead)
        g = lerp(g, lerp(20, 88, peak), bead) + 16 * halo * (1 - bead)
        b = lerp(b, lerp(16, 60, peak), bead)
      }
      const q = sheen[i]! * 1.6
      dst[i] = pack(r + q, g + q, b + q)
    }
  }

  // --- 3: the wide display
  const wide = sizes[2]!
  const split = Math.round(wide.w * 0.64)
  const QUIETEST = -160 // decibels
  const POINTS = 40
  const goal = new Float32Array(POINTS), bar = new Float32Array(POINTS), held = new Float32Array(POINTS)
  const curve = new Float32Array(split), crest = new Float32Array(split)
  const scopeW = wide.w - split
  const phosphor = new Float32Array(scopeW * wide.h)
  const ghost = new Float32Array(scopeW * wide.h) // the flanger's second trace
  let apart = 0, swing = 0 // how far the two traces are, and where in the sweep
  // The filters' curve: how much gets through at each column, 0.72 for all of it.
  const through = new Float32Array(split).fill(0.72)
  let curtain = 0 // how clearly the curve shows
  const pitch = (u: number) => 40 * 375 ** u // from 40 Hz to 15 kHz, by octaves
  // The figure a roll is holding, as points.
  let kept: Float32Array | null = null
  let gain = 0.2, steep = 0.02
  let clean = new Float32Array(0)

  // Smooth through the points: Catmull-Rom.
  const along = (p: Float32Array, out: Float32Array) => {
    for (let x = 0; x < split; x++) {
      const t = ((x + 0.5) / split) * (POINTS - 1)
      const i = Math.min(POINTS - 2, Math.floor(t)), f = t - i
      const a = p[Math.max(0, i - 1)]!, b = p[i]!, c = p[i + 1]!, d = p[Math.min(POINTS - 1, i + 2)]!
      out[x] = clamp(b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))))
    }
  }

  const splat = (on: Float32Array, x: number, y: number, v: number) => {
    const px = x - 0.5, py = y - 0.5
    const xi = Math.floor(px), yi = Math.floor(py)
    if (xi < 0 || yi < 0 || xi >= scopeW - 1 || yi >= wide.h - 1) return
    const fx = px - xi, fy = py - yi
    const at = yi * scopeW + xi
    on[at]! += v * (1 - fx) * (1 - fy)
    on[at + 1]! += v * fx * (1 - fy)
    on[at + scopeW]! += v * (1 - fx) * fy
    on[at + scopeW + 1]! += v * fx * fy
  }

  // Lay a closed or open path of light on the phosphor, `n` points long.
  const trace = (n: number, light: number, at: (i: number) => readonly [number, number], on = phosphor, shift = 0) => {
    const { h } = wide
    const size = h * 0.42
    let [x0, y0] = at(0)
    for (let i = 1; i < n; i++) {
      const [x1, y1] = at(i)
      const len = Math.hypot(x1 - x0, y1 - y0) * size
      const dots = Math.min(24, Math.max(1, Math.ceil(len / 0.8)))
      for (let k = 0; k < dots; k++) {
        const t = k / dots
        splat(on, scopeW / 2 + (lerp(x0, x1, t) + shift) * size, h / 2 + lerp(y0, y1, t) * size, light / dots)
      }
      x0 = x1
      y0 = y1
    }
  }

  const stepWide = (dt: number, s: Signal) => {
    for (let i = 0; i < POINTS; i++) {
      const u = i / (POINTS - 1)
      let v = 0.1 + 0.07 * Math.sin(time * 0.8 + u * 9) + 0.05 * Math.sin(time * 1.3 - u * 17)
      v *= 1 - 0.55 * u
      if (s.spectrum && s.level > 0.02) {
        // Tipped up, so the top end shows.
        const from = pitch(u) / s.hz, to = pitch((i + 1) / (POINTS - 1)) / s.hz
        let loud = QUIETEST
        const bin = (j: number) => Math.max(QUIETEST, s.spectrum![j]!) // silence reads as -Infinity
        if (to - from < 1.5) {
          const j = Math.min(s.spectrum.length - 2, Math.floor(from))
          loud = lerp(bin(j), bin(j + 1), from - Math.floor(from))
        } else for (let j = Math.floor(from); j < Math.min(s.spectrum.length, to); j++) loud = Math.max(loud, bin(j))
        // The analyser hears the deck before the shared effects.
        if (s.sweep) loud += 20 * Math.log10(sweepPass(s.sweep, pitch(u)) + 1e-4)
        const heard = clamp((loud + 74 + u * 22) / 62)
        v = lerp(v, heard, clamp(s.level * 1.5))
      }
      goal[i] = v
    }
    for (let i = 0; i < POINTS; i++) {
      const v = 0.25 * goal[Math.max(0, i - 1)]! + 0.5 * goal[i]! + 0.25 * goal[Math.min(POINTS - 1, i + 1)]!
      bar[i]! += (v - bar[i]!) * ease(dt, v > bar[i]! ? 0.028 : 0.17)
      held[i] = Math.max(bar[i]!, held[i]! - dt * 0.24)
    }
    along(bar, curve)
    along(held, crest)

    const cutting = s.sweep !== null || Math.abs(s.filter) > 0.045
    curtain += ((cutting ? 1 : 0) - curtain) * ease(dt, 0.12)
    if (curtain > 0.004) for (let x = 0; x < split; x++) {
      const hz = pitch((x + 0.5) / split)
      const gain = channelPass(s.filter, hz) * (s.sweep ? sweepPass(s.sweep, hz) : 1)
      through[x] = clamp(0.72 + (20 * Math.log10(gain + 1e-4)) / 50)
    }

    const fade = Math.exp(-dt / 0.085)
    for (let i = 0; i < phosphor.length; i++) phosphor[i]! *= fade
    for (let i = 0; i < ghost.length; i++) ghost[i]! *= fade
    // Two traces, drifting apart and back once a sweep (a fast one, less often).
    if (s.flanger) swing = (swing + dt / Math.max(0.5, s.flanger.seconds)) % 1
    const spread = s.flanger ? smooth(0, 0.4, s.flanger.mix) * (0.1 + 0.36 * (0.5 - 0.5 * Math.cos(TAU * swing))) : 0
    apart += (spread - apart) * ease(dt, 0.08)
    const traces = (n: number, light: number, at: (i: number) => readonly [number, number]) => {
      if (apart < 0.004) return trace(n, light, at)
      trace(n, light * 0.85, at, phosphor, -apart)
      trace(n, light * 0.85, at, ghost, apart)
    }
    const lines = dt * 60 // the same light whatever the frame rate
    const scale = wide.h / 60
    const idle = 1 - clamp(s.wave ? s.level * 2.5 : 0)
    if (idle > 0.02) {
      const turn = time * 0.35
      traces(241, 0.2 * scale * idle * lines, (i) => {
        const a = (i / 240) * TAU
        return [0.8 * Math.sin(3 * a + turn), 0.72 * Math.sin(2 * a + turn * 0.4)]
      })
    }
    if (s.wave && idle < 1) {
      const n = s.wave.length
      if (clean.length !== n) clean = new Float32Array(n)
      // Take off the fizz, so the figure is drawn in curves.
      let a = s.wave[0]!, b = a, top = 0
      for (let i = 0; i < n; i++) {
        a += (s.wave[i]! - a) * 0.2
        b += (a - b) * 0.2
        clean[i] = b
        top = Math.max(top, Math.abs(b))
      }
      gain = Math.max(top, gain * Math.exp(-dt / 2.5), 0.02)
      // Where the wave is, against how fast it is moving: every note is a loop.
      const reach = 6
      let fast = 0
      for (let i = reach; i < n - reach; i++) fast = Math.max(fast, Math.abs(clean[i + reach]! - clean[i - reach]!))
      steep = Math.max(fast, steep * Math.exp(-dt / 2.5), 0.002)
      const points = n - 2 * reach, light = ((0.085 * 1024) / n) * scale * (1 - idle) * lines
      if (s.roll) {
        // Hold one figure for as long as the loop goes round. A copy peels off
        // and sinks away each time round; a very short loop only holds.
        if (!kept || kept.length !== points * 2) {
          kept = new Float32Array(points * 2)
          // As large as the screen, even if the roll began on a quiet moment.
          for (let i = 0; i < points; i++) {
            kept[i * 2] = ((clean[i + 2 * reach]! - clean[i]!) / Math.max(fast, 0.002)) * 0.96
            kept[i * 2 + 1] = (-clean[i + reach]! / Math.max(top, 0.02)) * 0.96
          }
        }
        const figure = kept
        traces(points, light * 0.9, (i) => [figure[i * 2]!, figure[i * 2 + 1]!])
        const turnAt = s.roll.at
        if (s.roll.seconds > 0.3 && turnAt < 0.98) {
          const size = 1 - 0.75 * turnAt
          traces(points, light * 0.5 * (1 - turnAt) * size, (i) => [figure[i * 2]! * size, figure[i * 2 + 1]! * size])
        }
      } else {
        kept = null
        traces(points, light, (i) => [
          ((clean[i + 2 * reach]! - clean[i]!) / steep) * 0.92,
          (-clean[i + reach]! / gain) * 0.92
        ])
      }
    }
  }

  const drawWide = () => {
    const { w, h } = wide
    const { shade, sheen } = glass[2]!
    const dst = words[2]!
    const line = ink[2]!, fill = ink[3]!
    const lift = (0.85 + 0.15 * level) * (1 - dark)
    const second: RGB = [line[0] * 0.25 + fill[0], line[1] * 0.25 + fill[1], line[2] * 0.25 + fill[2]]
    for (let y = 0; y < h; y++) {
      const v = 1 - (y + 0.5) / h // up from the bottom
      const rule = Math.abs(((v * 4 + 0.5) % 1) - 0.5) < 2 / h ? 1 : 0
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        let l = 0, f = 0, hot = 0, c = 0, two = 0
        if (x < split) {
          const top = 0.06 + curve[x]! * 0.84, peakAt = 0.06 + crest[x]! * 0.84
          const next = 0.06 + curve[Math.min(split - 1, x + 1)]! * 0.84, crestNext = 0.06 + crest[Math.min(split - 1, x + 1)]! * 0.84
          // Distance to the line, allowing for how steep it is here.
          const d = Math.abs(v - top) / Math.hypot(1, (next - top) * h)
          const e = Math.abs(v - peakAt) / Math.hypot(1, (crestNext - peakAt) * h)
          const wire = 1 - smooth(0.4 / h, 1.7 / h, d)
          l = wire * 0.95 + 0.3 * Math.exp(-((d * 14) ** 2)) + 0.32 * (1 - smooth(0.3 / h, 1.4 / h, e))
          hot = wire * 0.28
          if (v < top) f = 0.16 + 0.62 * (v / top) ** 2
          if (rule || Math.abs((((x + 0.5) / split) * 5 + 0.5) % 1 - 0.5) < (2.5 * 1) / split) f += 0.07
          if (curtain > 0.004) {
            // What the filters cut goes dark, under a bright line.
            const g = through[x]!, gNext = through[Math.min(split - 1, x + 1)]!
            const lost = curtain * smooth(0.02, 0.5, 0.72 - g)
            const at = 0.06 + g * 0.84
            const away = Math.abs(v - at) / Math.hypot(1, (gNext - g) * 0.84 * h)
            l *= 1 - 0.8 * lost
            f *= 1 - 0.7 * lost
            hot *= 1 - lost
            c = curtain * ((1 - smooth(0.5 / h, 1.9 / h, away)) * 0.95 + 0.34 * Math.exp(-((away * 11) ** 2)))
          }
        } else {
          const p = phosphor[y * scopeW + x - split]!
          const g = 1 - Math.exp(-p * 1.5)
          l = g * 0.95
          hot = g * g * 0.4
          if (apart > 0.004) two = 1 - Math.exp(-ghost[y * scopeW + x - split]! * 1.5)
          const cx = (x - split + 0.5 - scopeW / 2) / h, cy = v - 0.5
          if (Math.abs(cx) < 0.6 / h || Math.abs(cy) < 0.6 / h) f = 0.12
          if (x - split < Math.max(1, h / 40)) f = 0.3
        }
        const s = shade[i]! * lift, q = sheen[i]!
        dst[i] = pack(
          (8 + fill[0] * f * 0.8 + line[0] * l + 255 * hot + 255 * c + second[0] * two) * s + q,
          (12 + fill[1] * f * 0.8 + line[1] * l + 255 * hot + 214 * c + second[1] * two) * s + q,
          (26 + fill[2] * f * 0.8 + line[2] * l + 255 * hot + 150 * c + second[2] * two) * s + q
        )
      }
    }
  }

  // --- together
  const step = (dt: number, s: Signal) => {
    time += dt
    level = s.level
    if (s.low > low + 0.25) {
      wave.at = 0
      wave.force = s.low
      if (s.reverb) echoes.push({ age: 0, from: 0.3 + 0.56 * input, force: s.low })
    }
    dark = s.dark
    low = s.low
    mid = s.mid
    high = s.high
    wave.at += dt * 1.5
    wave.force *= Math.exp(-dt / 0.5)
    // Idle it drifts; with a deck it goes the way the platter goes.
    flow += (dt / 5) * (lerp(0.55, s.speed * (1.3 + 0.7 * mid), clamp(s.level * 2)))

    const goal = s.ramp && s.level > 0.02 ? accents(s.ramp) : null
    const want = goal ? [goal[0], goal[1], goal[0], goal[1]] : rest
    ink.forEach((v, i) => {
      for (let c = 0; c < 3; c++) v[c]! += (want[i]![c]! - v[c]!) * ease(dt, 0.7)
    })

    let rms = 0
    if (s.wave) {
      for (let i = 0; i < s.wave.length; i++) rms += s.wave[i]! ** 2
      rms = Math.sqrt(rms / s.wave.length)
    }
    loudest = Math.max(rms, loudest * Math.exp(-dt / 6), 0.02)
    // It rides near zero while music plays, and each kick pushes it down.
    const playing = s.wave !== null && s.level > 0.02
    const aim = playing ? clamp(0.3 + 0.48 * Math.sqrt(rms / loudest) - 0.42 * s.low) * clamp(s.level * 1.4) * smooth(0, 0.004, rms) : 0.035 + 0.02 * Math.sin(time * 0.9)
    // A needle on a spring: it takes a moment to get going, and just overshoots.
    for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 240) {
      const t = Math.min(left, 1 / 240)
      needle.speed += ((aim - needle.at) * 270 - needle.speed * 24) * t
      needle.at += needle.speed * t
    }
    peak = Math.max(playing && s.low > 0.85 ? 1 : 0, peak * Math.exp(-dt / 0.18))
    stepRoom(dt, s, playing ? clamp((rms / loudest) * 0.85 + 0.15 * s.low) * clamp(s.level * 1.4) : 0)
    stepWide(dt, s)
  }

  const draw = () => {
    drawHole()
    drawDial()
    drawWide()
  }

  const settle = () => {
    time = 4
    flow = 3.2
    level = low = mid = high = peak = wave.force = dark = 0
    room = wet = input = tail = apart = swing = curtain = 0
    decay = 1
    echoes.length = 0
    kept = null
    loudest = 0.05
    ink.forEach((v, i) => v.splice(0, 3, ...rest[i]!))
    needle.at = 0.05
    needle.speed = 0
    bar.fill(0)
    held.fill(0)
    phosphor.fill(0)
    ghost.fill(0)
    for (let i = 0; i < 24; i++) step(1 / 30, QUIET)
    draw()
  }

  return { sizes, words, step, draw, settle }
}
