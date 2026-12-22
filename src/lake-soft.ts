// The fine picture for browsers with no GPU to draw it on: the same lookup and
// the same lights as lake-gl.ts, one pixel at a time. It keeps up at the middle
// step, so `most` stops there.

import { drawBoat, passing, TILE } from "./lake-boats.ts"
import { NEAR, OPEN, type Fine } from "./lake-view.ts"
import type { Lens } from "./lake-gl.ts"
import { auroraLight, beamLight, buildColors, COLORS, DISSOLVE, pal, type Frame } from "./lake-scene.ts"

const pack = (r: number, g: number, b: number) =>
  0xff000000 | (Math.min(255, b) << 16) | (Math.min(255, g) << 8) | Math.min(255, r)

export const makeSoft = (canvas: HTMLCanvasElement): Lens | null => {
  const ctx = canvas.getContext("2d", { alpha: false })
  const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
  if (!ctx || !pen) return null
  let picture: Fine | null = null
  let image: ImageData | null = null
  let out = new Uint32Array(0)
  const flat = new Uint32Array(COLORS)

  let cell = 0
  const load = (next: Fine, screen: number) => {
    cell = screen
    picture = next
    canvas.width = next.w
    canvas.height = next.h
    pen.canvas.width = TILE.w * next.k
    pen.canvas.height = TILE.h * next.k
    image = ctx.createImageData(next.w, next.h)
    out = new Uint32Array(image.data.buffer)
    return true
  }

  // Halo and glow both fall off the same way.
  const fall = Float32Array.from({ length: 16 }, (_, i) => (i < 7 ? 0 : (1 - (i - 7) / 7.5) ** 1.6))

  const draw = (given: Frame) => {
    if (!picture || !image) return
    const f = { ...given, place: picture.place, bend: 0 } // no mirror without a GPU
    const { w, h, k, rows, px, light, veil } = picture
    buildColors(f)
    const o = f.hour
    const cur = auroraLight(f), shell = beamLight(f)
    for (let i = 0; i < COLORS; i++) flat[i] = pack(pal[i * 3]!, pal[i * 3 + 1]!, pal[i * 3 + 2]!)
    const glowA = o.glowA * (1 + 0.5 * f.low * f.aurora)
    const curtain = f.aurora * o.auroraA
    const twinkle = Float32Array.from({ length: 32 }, (_, phase) =>
      (o.starA * (0.62 + 0.38 * Math.sin((f.drift % 3600) * (0.7 + (phase % 5) * 0.31) + phase)) * (1 - 0.35 * curtain)) / 7)

    const lit = w * rows, split = picture.spot.split * k, west = split < 0 ? 1 : o.west
    for (let at = 0; at < lit; at++) {
      const index = px[at]! & 511, l = light[at]!, sky = l & 3, v = veil[at]!
      if (!sky || (l === sky && !v)) {
        out[at] = flat[index]!
        continue
      }
      const cloud = sky === 2
      const thin = cloud ? 0.4 : 1
      const veiled = (v & 255) * 3, part = cloud ? 0.45 : 1
      let r = pal[index * 3]! + cur[veiled]! * part
      let g = pal[index * 3 + 1]! + cur[veiled + 1]! * part
      let b = pal[index * 3 + 2]! + cur[veiled + 2]! * part
      const toward = (to: readonly number[], end: readonly number[], t: number, a: number) => {
        r += (to[0]! + (end[0]! - to[0]!) * t - r) * a
        g += (to[1]! + (end[1]! - to[1]!) * t - g) * a
        b += (to[2]! + (end[2]! - to[2]!) * t - b) * a
      }
      const add = (c: readonly number[], a: number) => {
        r += c[0]! * a
        g += c[1]! * a
        b += c[2]! * a
      }
      const sun = (l >> 2) & 15, moon = (l >> 6) & 15, beam = l >> 10, star = v >> 8
      if (sun) {
        const east = at % w < split
        const side = east ? 1 - west : west, disc = east ? 0 : o.sunA * side
        add(o.glow, glowA * side * (sun < 7 ? 1 - disc : fall[sun]!))
        if (sun < 7) toward(o.sun, o.sunLow, cloud ? 1 : (sun - 1) / 5, disc * thin)
      }
      if (moon >= 7) add(o.halo, o.haloA * fall[moon]!)
      else if (moon) toward(o.moon, o.mare, (moon - 1) / 5, o.moonA * thin)
      if (beam) add(o.lamp, shell[beam]!)
      if (star && !cloud) {
        const phase = star >> 3
        const c = phase % 3 ? [226, 236, 255] : [255, 236, 220]
        toward(c, c, 0, twinkle[phase]! * (star & 7))
      }
      out[at] = pack(r, g, b)
    }
    for (let at = lit; at < px.length; at++) out[at] = flat[px[at]! & 511]!

    for (const boat of passing(f, w / k)) {
      const place = drawBoat(pen, k, boat, f)
      const tw = TILE.w * k, th = TILE.h * k
      const tile = pen.getImageData(0, 0, tw, th).data
      const left = Math.round(place.x * k), top = Math.round(place.y * k)
      for (let y = Math.max(0, -top); y < th && top + y < h; y++)
        for (let x = Math.max(0, -left); x < tw && left + x < w; x++) {
          const q = (y * tw + x) * 4, a = tile[q + 3]! / 255
          if (!a) continue
          const at = (top + y) * w + left + x, raw = px[at]!
          const deep = (raw >> NEAR) & 31
          if (!(raw & OPEN) && !(deep && place.row > deep)) continue
          const under = out[at]!
          out[at] = pack(
            (under & 255) * (1 - a) + tile[q]! * a,
            ((under >> 8) & 255) * (1 - a) + tile[q + 1]! * a,
            ((under >> 16) & 255) * (1 - a) + tile[q + 2]! * a,
          )
        }
    }

    // The lake sinks into the page's black.
    const sink = DISSOLVE * k
    for (let y = h - sink; y < h; y++) {
      const s = (1 - (y + 1 - (h - sink)) / sink) ** 1.5
      for (let at = y * w; at < (y + 1) * w; at++) {
        const c = out[at]!
        out[at] = pack((c & 255) * s, ((c >> 8) & 255) * s, ((c >> 16) & 255) * s)
      }
    }
    ctx.putImageData(image, 0, 0)
  }

  return { load, draw, free: () => void (picture = image = null), gpu: false, most: 3, evens: false, get k() { return picture?.k ?? 0 }, get cols() { return picture ? picture.w / picture.k : 0 }, get cell() { return cell }, get place() { return picture?.place ?? null } }
}
