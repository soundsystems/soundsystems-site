import { buildRamp, type RGB } from "./color-cycle-word.ts"

// The "track" palette: colors taken from the cover art of the track on each
// deck, so the wordmark wears the record that is playing.
//
// The cover is shrunk to a few hundred pixels and sorted into hue buckets,
// weighted by how vivid each pixel is, so a small red logo on a grey sleeve
// still counts and a big flat grey does not. The strongest few hues, lifted
// to read on the black page, become the ramp's stops. A cover with no real
// color in it uses a grayscale reflection derived from its lightness;
// the wordmark still uses its existing fixed palette in that case.

const SIZE = 24 // the cover is read at SIZE x SIZE
const BUCKETS = 12 // hue buckets, 30 degrees each
const MAX_STOPS = 5

type HSL = [number, number, number]

const toHsl = (r: number, g: number, b: number): HSL => {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return [0, 0, l]
  const s = d / (1 - Math.abs(2 * l - 1))
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}

const toRgb = ([h, s, l]: HSL): RGB => {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)]
}

// The ramp's stops from a cover's RGBA pixels, or null when the cover has
// too little color to build one from. No DOM, so it can be tested anywhere.
type CoverColors = { stops: RGB[] | null; tint: RGB }
const coverColors = (data: ArrayLike<number>): CoverColors | null => {
  const weight = new Float64Array(BUCKETS)
  const sum = Array.from({ length: BUCKETS }, () => [0, 0, 0] as [number, number, number])
  let total = 0
  let visible = 0
  let luma = 0
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3]! < 128) continue
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!]
    visible++
    luma += r * 0.2126 + g * 0.7152 + b * 0.0722
    const [h, s, l] = toHsl(r, g, b)
    // Vivid: saturated and away from black and white.
    const w = s * (1 - Math.abs(2 * l - 1)) ** 2
    if (w < 0.04) continue
    const k = Math.floor(h / (360 / BUCKETS)) % BUCKETS
    weight[k] += w
    sum[k][0] += r * w
    sum[k][1] += g * w
    sum[k][2] += b * w
    total += w
  }
  const pixels = data.length / 4
  const monochrome = (): CoverColors | null => {
    if (!visible) return null
    // Raise dark sleeves enough for a subtle graphite sheen, without
    // letting white paperwork or cover art wash out the dark UI.
    const gray = Math.round(84 + 108 * (luma / visible / 255))
    return { stops: null, tint: [gray, gray, gray] }
  }
  if (total < pixels * 0.01) return monochrome()
  const picked = [...weight.keys()]
    .filter((k) => weight[k]! >= total * 0.06)
    .sort((a, b) => weight[b]! - weight[a]!)
    .slice(0, MAX_STOPS)
    .map((k) => toHsl(sum[k]![0] / weight[k]!, sum[k]![1] / weight[k]!, sum[k]![2] / weight[k]!))
  if (!picked.length) return monochrome()
  // Lift each color so it reads on the black page: rich, mid to light.
  const lift = ([h, s, l]: HSL): HSL => [h, Math.min(1, Math.max(0.6, s * 1.2)), Math.min(0.68, Math.max(0.5, l))]
  let stops = picked.map(lift)
  // One color alone would not cycle: add a lighter and a deeper shade of it.
  if (stops.length === 1) {
    const [h, s] = stops[0]!
    stops = [stops[0]!, [h, s, 0.78], [(h + 12) % 360, s, 0.42]]
  }
  // Around the color wheel, so the ramp turns smoothly from stop to stop.
  stops.sort((a, b) => a[0] - b[0])
  // Two colors far apart on the wheel (red and teal) would fade through grey
  // on the way from one to the other: go round the wheel between them.
  const out: HSL[] = []
  stops.forEach((a, i) => {
    out.push(a)
    const b = stops[(i + 1) % stops.length]!
    if (stops.length < 2 || out.length >= 8) return
    const rgbA = toRgb(a)
    const rgbB = toRgb(b)
    const [, s] = toHsl((rgbA[0] + rgbB[0]) / 2, (rgbA[1] + rgbB[1]) / 2, (rgbA[2] + rgbB[2]) / 2)
    if (s >= 0.4) return
    const turn = ((b[0] - a[0] + 540) % 360) - 180 // the shorter way round
    out.push([(a[0] + turn / 2 + 360) % 360, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2])
  })
  const [h, sat, light] = lift(picked[0]!)
  return { stops: out.map(toRgb), tint: toRgb([h, sat * 0.82, Math.min(light, 0.56)]) }
}

export const stopsFromPixels = (data: ArrayLike<number>): RGB[] | null => coverColors(data)?.stops ?? null

type CoverSample = { ramp: Float32Array | null; tint: RGB }
const cache = new Map<string, Promise<CoverSample | null>>()

// The ramp and tint for a readable cover, including achromatic sleeves.
const artSample = (src: string): Promise<CoverSample | null> => {
  let p = cache.get(src)
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image()
      img.crossOrigin = "anonymous"
      img.decoding = "async"
      img.onload = () => {
        try {
          const c = document.createElement("canvas")
          c.width = c.height = SIZE
          const ctx = c.getContext("2d", { willReadFrequently: true })
          if (!ctx) return resolve(null)
          ctx.drawImage(img, 0, 0, SIZE, SIZE)
          const colors = coverColors(ctx.getImageData(0, 0, SIZE, SIZE).data)
          resolve(colors ? { ramp: colors.stops ? buildRamp(colors.stops) : null, tint: colors.tint } : null)
        } catch {
          // The image host didn't allow reading its pixels.
          resolve(null)
        }
      }
      img.onerror = () => resolve(null)
      img.src = src
    })
    cache.set(src, p)
  }
  return p
}

// Wordmark and UI share one cover read per URL, including neutral failures.
export const artRamp = async (src: string) => (await artSample(src))?.ramp ?? null
export const artTint = async (src: string) => (await artSample(src))?.tint ?? null

export const makeCoverTint = (sample = artTint) => {
  const pending = new WeakMap<HTMLElement, { src: string }>()
  return (element: HTMLElement, src: string, marker?: string) => {
    if ((pending.get(element)?.src ?? "") === src) return
    const current = { src }
    pending.set(element, current)
    element.style.removeProperty("--album-tint")
    if (marker) element.removeAttribute(marker)
    if (!src) return
    void sample(src).then((tint) => {
      // Even an A → B → A swap owns its own generation.
      if (pending.get(element) !== current || !element.isConnected || !tint) return
      element.style.setProperty("--album-tint", `rgb(${tint.join(" ")})`)
      if (marker) element.setAttribute(marker, "")
    })
  }
}
export const syncCoverTint = makeCoverTint()

/** One pending cover per platter; keep its old light until the new sample is
 * ready. Neutral means the stock rainbow/clear reflections, not a black tint. */
export const makePlatterTint = (sample = artTint) => {
  const picks = new WeakMap<HTMLElement, { src: string }>()
  return (element: HTMLElement, src: string) => {
    if ((picks.get(element)?.src ?? "") === src) return
    const current = { src }
    picks.set(element, current)
    if (!src) {
      element.style.removeProperty("--platter-cover")
      element.style.removeProperty("--platter-achromatic")
      return
    }
    void sample(src).then((tint) => {
      if (picks.get(element) !== current || !element.isConnected) return
      if (tint) {
        element.style.setProperty("--platter-tint", `rgb(${tint.join(" ")})`)
        element.style.setProperty("--platter-cover", "100%")
        if (tint[0] === tint[1] && tint[1] === tint[2]) element.style.setProperty("--platter-achromatic", "1")
        else element.style.removeProperty("--platter-achromatic")
      } else {
        // Keep the previous hue while its contribution fades to zero.
        element.style.removeProperty("--platter-cover")
        element.style.removeProperty("--platter-achromatic")
      }
    })
  }
}

export const syncPlatterTint = makePlatterTint()
