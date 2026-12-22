// The boats at full definition: the same round, course and lights as in
// src/lake-scene.ts, drawn as shapes on a small canvas that travels with each
// one. Lengths are in the original picture's pixels; the canvas has as many to
// each as the picture does. Everybody on board has joints now.

import { CALM, isWoman, poseOf, SMOKERS, type Act } from "./lake-crowd.ts"
import { ahead, behind, floor, FOOT, ladders, legOf, nerve, stage, wetOf, type Spot } from "./lake-moments.ts"
import { box, css, dot, lightOf, limb, shape, sunhat, TAU, WARM, WHITE, type Light, type Pen } from "./lake-pen.ts"
import { BOATS, clamp, hash, HORIZON, JEANS, LAMPS, lerp, LINE, loop, mix, rampAt, SKIN, TOPS, type Frame, type RGB } from "./lake-scene.ts"

type Boat = { kind: (typeof BOATS)[number]["kind"]; way: number; x: number }
export const TILE = { w: 156, h: 104 } // units
export const KEEL = TILE.h - 24 // the row of it that is the waterline

// Who is on the lake, far ones first.
export const passing = (f: Frame, cols: number): Boat[] => {
  const at = loop(f.sail, 1)
  const out: Boat[] = []
  for (const kind of ["yacht", "sail", "party", "ski"] as const) {
    for (const b of BOATS) {
      const t = (at - b.from) / (b.to - b.from)
      if (kind === "party" && b.kind === kind && f.party !== undefined) {
        out.push({ kind, way: b.way, x: f.party })
        continue
      }
      if (b.kind !== kind || t <= 0 || t >= 1) continue
      const room = kind === "ski" || kind === "party" ? 80 : 40
      out.push({ kind, way: b.way, x: b.way > 0 ? lerp(-room / 2, cols + room, t) : lerp(cols + room / 2, -room, t) })
    }
  }
  return out
}

// Where a boat's canvas goes, in units, and the row it floats at.
export const placeBoat = (k: number, b: Boat) => ({ x: Math.round((b.x - TILE.w / 2) * k) / k, y: HORIZON + LINE[b.kind] - KEEL, row: LINE[b.kind] })

// Draws one boat into its canvas, all at once.
export const drawBoat = (g: Pen, k: number, b: Boat, f: Frame) => {
  for (const _ of boatInParts(g, k, b, f));
  return placeBoat(k, b)
}
// Or a part at a time, `PARTS` in all, to spread a crowd over a few frames.
export const PARTS = 6
export function* boatInParts(g: Pen, k: number, b: Boat, given: Frame): Generator<void> {
  // Whatever they are up to when it starts is what gets drawn.
  const f: Frame = given.crowd ? { ...given, crowd: { ...given.crowd, scene: given.crowd.scene && { ...given.crowd.scene }, damp: given.crowd.damp.map((past) => ({ ...past })) } } : given
  const place = placeBoat(k, b), { x, y } = place, line = HORIZON + place.row
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, TILE.w * k, TILE.h * k)
  // Origin on the waterline, x forward, y up the page as always.
  g.setTransform(k * b.way, 0, 0, k, (b.x - x) * k, (line - y) * k)
  g.lineCap = "round"
  g.lineJoin = "round"
  const l = lightOf(f)
  if (b.kind === "party") yield* party(g, f, l)
  else if (b.kind === "yacht") yacht(g, f, l)
  else if (b.kind === "sail") sloop(g, f, l)
  else ski(g, f, l)
}

// The boat again on the water, in dashes that slide and break.
const mirror = (g: Pen, f: Frame, from: number, to: number, deep: number, seed: number, color: (u: number, y: number) => [RGB, number]) => {
  if ((f.bend ?? 0) > 0) return // the GPU mirrors the boat itself
  for (let y = 0.4; y < deep; y += 0.45) {
    const row = Math.round(y * 20)
    const inset = y * 0.5
    let u = from + inset - hash(row, 1, seed) * 3
    while (u < to - inset) {
      const long = (1 + 2.6 * hash(Math.floor(u * 3), row, seed)) * (0.7 + y * 0.06)
      const seen = hash(Math.floor((u + f.waves * 0.7 * (row & 1 ? 1 : -1)) / 2.2), row, seed + 1)
      if (seen > 0.3 + (y / deep) * 0.34) {
        const [c, a] = color(u, y)
        const x = Math.max(u, from + inset * 0.6), at = y + (seen - 0.5) * 0.5
        g.fillStyle = css(c, a * (1 - y / deep) * (0.5 + 0.5 * seen))
        g.beginPath()
        g.ellipse(x + long / 2, at, long * 0.62, 0.13 + 0.16 * seen, 0, 0, TAU)
        g.fill()
      }
      u += long + 0.15
    }
  }
}
// Foam streaming back from the stern.
const wake = (g: Pen, f: Frame, x: number, long: number, seed: number, high = 0.8) => {
  for (let i = 0; i < long * 3; i++) {
    const t = i / (long * 3)
    const on = hash(i + Math.floor(f.waves * 1.5), 1, seed)
    if (on < 0.3 + t * 0.5) continue
    box(g, x - t * long - on, (hash(i, 2, seed) - 0.4) * high * (1 + t * 2), 0.5 + on, 0.26, css(f.hour.foam, 0.75 * (1 - t)))
  }
}

// ------------------------------------------------------------------- people

type Person = { i: number; x: number; y: number; size?: number; dj?: boolean; hat?: boolean; bottle?: boolean; act?: Act; turn?: number; flip?: boolean; leg?: "gone" | "peg" | undefined; wet?: number; puddle?: boolean }
// One of the crowd. Everyone has their own look, step and place in the bar, and
// gives in to the music at their own moment. How they stand is worked out in
// src/lake-crowd.ts.
const person = (g: Pen, f: Frame, { of, night, on, hue, pulse }: Light, { i, x, y, size = 1, dj = false, hat = false, bottle = false, act, turn = 0, flip = false, leg, wet = 0, puddle = false }: Person) => {
  const h = (n: number) => hash(i, n, 240)
  const c = f.crowd ?? CALM
  const { into, beat, swing, hipX, hipY, lean, lift, knee, feet, raise, arms, headX, headY: nod, mouth, style, drink } = poseOf(i, x, c, f, { dj, bottle, room: y > -5.8 && y < -4 ? 0.35 : 99 }, act)
  const shut = c.gate * c.shut // the gate takes the party lights with it
  const tint = hue(i + Math.floor(f.sway))
  const back = (act?.climb ?? 0) > 0.5 // we see their back on a ladder
  // Wet cloth is darker and deeper in color, and wet hair nearly black.
  const soak = (v: RGB, by: number): RGB => {
    const gray = (v[0] + v[1] + v[2]) / 3, k = wet * by, at = (u: number) => clamp((u + (u - gray) * 0.5 * k) * (1 - 0.42 * k), 0, 255)
    return [at(v[0]), at(v[1]), at(v[2])]
  }
  const seen = (v: RGB) => css(mix(of(v), mix(v, tint, 0.24 * on), night * (0.74 + 0.24 * on * pulse) * (1 - 0.8 * shut)))
  const woman = isWoman(i, dj)
  // Something that stands out from their own skin, so that nobody looks undressed.
  const own = SKIN[Math.floor(h(6) * SKIN.length)]!, pick = Math.floor(h(5) * TOPS.length)
  const cloth = [0, 1, 2, 3].map((n) => TOPS[(pick + n) % TOPS.length]!).find((v) => Math.hypot(v[0] - own[0], v[1] - own[1], v[2] - own[2]) > 120) ?? TOPS[pick]!
  const top = seen(soak(cloth, 1))
  const skin = seen(soak(own, 0.22))
  const legs = seen(soak(JEANS[Math.floor(h(7) * JEANS.length)]!, 1))
  const hair = seen(([[34, 26, 34], [84, 50, 34], [226, 182, 104], [150, 62, 40], [44, 32, 30]] as RGB[]).map((v) => soak(v, 1.25))[Math.floor(h(8) * 5)]!)
  const shine = (a: number) => css(mix(mix(of(WHITE), WHITE, 0.4), tint, night * on * 0.45), a * wet)
  // Hers is long, in a tail, up in a bun, a bob or a round afro.
  const cut = woman ? (["long", "tail", "long", "bun", "bob", "afro"] as const)[Math.floor(h(9) * 6)]! : "short"
  // A bikini, a sundress, a skirt and top, or a swimsuit under shorts. Some of
  // the men are in swim trunks.
  const wear = woman ? (h(10) < 0.4 ? "bikini" : h(10) < 0.7 ? "dress" : h(10) < 0.86 ? "skirt" : "swim") : !dj && h(10) > 0.66 ? "trunks" : "shirt"
  const bareLegs = woman || wear === "trunks" || h(18) > 0.62
  const tall = (0.97 + 0.1 * h(11)) * size

  g.save()
  g.translate(x, y)
  g.scale(flip ? -tall : tall, tall)
  if (turn) {
    // Turning in the air, about the middle of the body.
    g.translate(0, -4.2)
    g.rotate(turn)
    g.translate(0, 4.2)
  }
  g.translate(0, -lift)
  if (puddle && wet > 0.05) {
    // What has run off them so far, with the light in it.
    const wide = 1.1 + 1.1 * wet
    g.save()
    g.translate(0, lift)
    shape(g, css(mix(f.hour.mid, [10, 14, 30], 0.3), 0.5 * Math.min(1, wet * 2)), (p) => p.ellipse(0.1, 0.06, wide, 0.2, 0, 0, TAU))
    shape(g, css(mix(f.hour.foam, tint, night * on * 0.5), 0.7 * wet), (p) => p.ellipse(0.5, 0.02, wide * 0.35, 0.07, 0, 0, TAU))
    g.restore()
  }
  const neckX = hipX * 0.55 + lean, neckY = hipY - (woman ? 2.6 : 2.75)
  const broad = woman ? 0.76 : 1
  // Legs, knees out as they dip.
  for (const n of [0, 1] as const) {
    const side = n ? 1 : -1
    const footX = side * 0.72 + feet[n], footY = -raise[n]
    if (leg && n) {
      // Hers stops above the knee, under a clean bandage. Later on she has a peg.
      const endX = hipX + 0.75, endY = hipY + 1.35
      if (leg === "peg") limb(g, 0.42, css(of([164, 112, 70])), endX, endY, 0.95, -0.1)
      limb(g, 0.66, skin, hipX + 0.38, hipY, endX, endY)
      limb(g, 0.8, css(of([250, 246, 240])), endX - 0.05, endY - 0.2, endX, endY + 0.05)
      continue
    }
    limb(g, woman ? 0.62 : 0.8, bareLegs ? skin : legs, hipX + side * 0.38, hipY, (hipX + footX) / 2 + side * knee, (hipY + footY) / 2, footX, footY - 0.35)
    if (woman && h(19) > 0.4) {
      // Heels.
      limb(g, 0.34, top, footX - 0.12, footY - 0.5, footX + 0.5, footY - 0.16)
      limb(g, 0.16, top, footX - 0.14, footY - 0.5, footX - 0.18, footY - 0.06)
    } else limb(g, 0.6, bareLegs ? css(of([236, 232, 226])) : css(of([40, 36, 48])), footX, footY - 0.3, footX + 0.45, footY - 0.3)
  }
  // Hair behind, a little late.
  const lag = into * Math.sin(Math.PI * beat - 0.9) * 0.7
  const slick = wet > 0.35
  if (slick && !back && (cut === "long" || cut === "tail" || cut === "afro")) {
    // Hanging straight down and stuck together.
    const long = cut === "afro" ? 0.5 : 1.7
    limb(g, cut === "afro" ? 2 : 1.25, hair, neckX, neckY - 1.2, neckX, neckY + (cut === "afro" ? -0.6 : 0.1))
    for (const s of [-0.42, 0, 0.42]) limb(g, 0.42, hair, neckX + s, neckY - 0.2, neckX + s * 0.8 - lag * 0.3, neckY + long + s * 0.5)
  } else if (cut === "long") {
    limb(g, 1.7, hair, neckX, neckY - 1.1, neckX - lag * 0.6, neckY + 0.2)
    limb(g, 1.35, hair, neckX - lag * 0.6, neckY + 0.2, neckX - lag * 1.2, neckY + 1.5)
  } else if (cut === "tail") limb(g, 0.72, hair, neckX - 0.7, neckY - 1.7, neckX - 1.35 - lag * 0.6, neckY - 1.1, neckX - 1.25 - lag * 1.4, neckY + 0.7)
  else if (cut === "bob") limb(g, 2.05, hair, neckX, neckY - 1.1, neckX - lag * 0.2, neckY - 0.55)
  else if (cut === "afro") dot(g, neckX, neckY - 1.55, 1.62, hair)
  // What they have on. Skirts swing a little behind the hips.
  const flare = swing * into * 0.45
  const waistX = lerp(neckX, hipX, 0.62), waistY = lerp(neckY, hipY, 0.6)
  const bodice = (c: string, from: number, to: number) =>
    shape(g, c, (p) => {
      p.moveTo(neckX - 0.78 * (1 - from * 0.2), lerp(neckY, waistY, from) + 0.1)
      p.lineTo(neckX + 0.78 * (1 - from * 0.2), lerp(neckY, waistY, from) + 0.1)
      if (to > 1) {
        p.lineTo(waistX + 0.56, waistY)
        p.lineTo(hipX + 0.86, hipY + 0.3)
        p.lineTo(hipX - 0.86, hipY + 0.3)
      } else p.lineTo(waistX + 0.6, lerp(neckY, waistY, to))
      p.lineTo(waistX - (to > 1 ? 0.56 : 0.6), to > 1 ? waistY : lerp(neckY, waistY, to))
    })
  const skirt = (c: string, wide: number, deep: number) =>
    shape(g, c, (p) => {
      p.moveTo(waistX - 0.58, waistY)
      p.lineTo(waistX + 0.58, waistY)
      p.quadraticCurveTo(hipX + 0.95, hipY - 0.2, hipX * 0.7 + wide - flare, hipY + deep)
      p.quadraticCurveTo(hipX * 0.7 - flare, hipY + deep + 0.3, hipX * 0.7 - wide - flare, hipY + deep)
      p.quadraticCurveTo(hipX - 0.95, hipY - 0.2, waistX - 0.58, waistY)
    })
  if (wear === "shirt" || wear === "trunks") {
    shape(g, wear === "trunks" ? skin : top, (p) => {
      p.moveTo(neckX - 0.98, neckY + 0.1)
      p.lineTo(neckX + 0.98, neckY + 0.1)
      p.lineTo(hipX + 0.8, hipY + 0.35)
      p.lineTo(hipX - 0.8, hipY + 0.35)
    })
    if (bareLegs) for (const s of [-1, 1]) limb(g, 0.95, wear === "trunks" ? top : legs, hipX + s * 0.4, hipY + 0.2, hipX * 0.8 + s * 0.6, hipY + 1.35)
  } else {
    bodice(skin, 0, 2)
    if (wear === "dress") {
      bodice(top, 0.16, 2)
      skirt(top, 1.6, 1.75)
      g.strokeStyle = top
      for (const s of [-1, 1]) limb(g, 0.18, top, neckX + s * 0.42, neckY, neckX + s * 0.5, neckY + 0.5)
    } else if (wear === "skirt") {
      bodice(top, 0.12, 0.92)
      skirt(legs, 1.35, 1.15)
    } else if (wear === "bikini") {
      bodice(top, 0.2, 0.62)
      for (const s of [-1, 1]) limb(g, 0.18, top, neckX + s * 0.4, neckY, neckX + s * 0.48, neckY + 0.6)
      shape(g, top, (p) => {
        p.moveTo(hipX - 0.82, hipY - 0.45)
        p.lineTo(hipX + 0.82, hipY - 0.45)
        p.lineTo(hipX + 0.84, hipY + 0.2)
        p.lineTo(hipX, hipY + 0.62)
        p.lineTo(hipX - 0.84, hipY + 0.2)
      })
    } else {
      // A one-piece, with shorts over it.
      bodice(top, 0.2, 2)
      for (const s of [-1, 1]) {
        limb(g, 0.18, top, neckX + s * 0.42, neckY, neckX + s * 0.5, neckY + 0.6)
        limb(g, 0.9, legs, hipX + s * 0.36, hipY + 0.15, hipX * 0.85 + s * 0.52, hipY + 0.75)
      }
    }
  }
  for (const n of [0, 1] as const) {
    const side = n ? 1 : -1
    const shX = neckX + side * 0.98 * broad, shY = neckY + 0.4
    const [[ea, eb], [ha, hb]] = arms[n]
    const ex = shX + side * ea, ey = shY + eb, hx = shX + side * ha, hy = shY + hb
    limb(g, woman ? 0.44 : 0.62, woman || wear === "trunks" ? skin : top, shX, shY, lerp(shX, ex, 0.6), lerp(shY, ey, 0.6))
    limb(g, woman ? 0.42 : 0.5, skin, lerp(shX, ex, 0.6), lerp(shY, ey, 0.6), ex, ey, hx, hy)
    if (n && c.sing > 0.3 && night > 0.3 && h(23) > 0.35 && !dj) {
      // A light held up, for the slow part.
      dot(g, hx, hy - 0.5, 1.15, css(WARM, 0.22 * night * c.sing))
      dot(g, hx, hy - 0.5, 0.34, css([255, 246, 220], c.sing))
    } else if (n && drink && !act && (into < 0.6 || style === 3) && c.drop > 9) {
      const tone = hue(i + 2)
      box(g, hx - 0.32, hy - 0.95, 0.64, 0.95, css(mix(of([240, 240, 250]), WHITE, night * 0.5), 0.55))
      box(g, hx - 0.26, hy - 0.62, 0.52, 0.58, css(mix(of([255, 170, 70]), tone, night * 0.6)))
    }
  }
  // The champagne, held high: shaken up first, then it goes.
  if (bottle && into > 0.5 && !act) {
    const hx = neckX + 0.9, hy = neckY - 2.9
    limb(g, 0.42, skin, neckX + 0.7, neckY + 0.4, neckX + 1.2, neckY - 1, hx, hy)
    limb(g, 0.62, css(mix(of([40, 92, 60]), tint, night * 0.3)), hx - 0.2, hy + 0.3, hx + 0.35, hy - 0.9)
    limb(g, 0.3, css(mix(of([230, 190, 90]), WHITE, 0.2)), hx + 0.4, hy - 1, hx + 0.62, hy - 1.5)
  }
  // Head, nodding.
  const chin = neckX, headY = neckY - 1.15 + nod
  g.save()
  g.translate(headX, 0)
  limb(g, 0.55, skin, chin - headX, neckY + 0.1, neckX, headY)
  dot(g, neckX, headY, woman ? 0.8 : 0.86, skin)
  if (mouth > 0.1) {
    g.fillStyle = css(of([110, 34, 44]))
    g.beginPath()
    g.ellipse(neckX + 0.24, headY + 0.4, 0.24, 0.1 + 0.2 * mouth, 0, 0, TAU)
    g.fill()
  }
  const low = cut === "short" ? 1.02 : 0.9
  shape(g, hair, (p) => {
    p.arc(neckX, headY - 0.1, woman ? 0.9 : 0.93, Math.PI * low, Math.PI * (3 - low))
    p.quadraticCurveTo(neckX + 0.2, headY - 0.55, neckX - 0.9, headY - 0.05)
  })
  if (back) {
    // The back of the head.
    dot(g, neckX, headY - 0.06, woman ? 0.92 : 0.94, hair)
    if (cut === "long" || cut === "tail" || cut === "bob") for (const s of [-0.5, 0, 0.5]) limb(g, 0.55, hair, neckX + s, headY + 0.3, neckX + s * 0.7, headY + (cut === "bob" ? 1.3 : 3 - Math.abs(s)))
  } else if (slick) for (const s of woman ? [-0.55, -0.2, 0.6] : [-0.3, 0.15, 0.55]) limb(g, 0.24, hair, neckX + s * 0.8, headY - 0.8, neckX + s * 1.15, headY - 0.2 + 0.25 * Math.abs(s)) // stuck to the forehead
  if (wet > 0.1) {
    g.strokeStyle = shine(0.6)
    g.lineWidth = 0.18
    g.beginPath()
    g.arc(neckX, headY - 0.1, 0.72, Math.PI * 1.2, Math.PI * 1.55)
    g.stroke()
  }
  if (cut === "bun") dot(g, neckX - 0.25, headY - 1.35, 0.58, hair)
  if (!back && (cut === "long" || cut === "bob")) for (const s of [-1, 1]) limb(g, 0.36, hair, neckX + s * 0.86, headY - 0.3, neckX + s * 0.9 - lag * 0.3, headY + (cut === "bob" ? 0.7 : 1.3))
  if (hat) sunhat(g, neckX, headY - 0.62, 0, seen([240, 214, 150]), top)
  if (dj) {
    limb(g, 0.24, css(of([40, 40, 52])), neckX - 0.95, headY - 0.1, neckX - 0.6, headY - 1.05, neckX + 0.6, headY - 1.05, neckX + 0.95, headY - 0.1)
    for (const s of [-1, 1]) dot(g, neckX + s * 0.95, headY, 0.36, css(mix(of([60, 60, 80]), hue(1), on * night)))
  } else if (h(17) > 0.82 && !back) box(g, neckX - 0.85, headY - 0.3, 1.7, 0.42, css([24, 22, 34])) // sunglasses, whatever the hour
  g.restore()
  if (!dj && SMOKERS.includes(i) && !act?.offer && !act?.swim && !act?.crawl && !act?.tuck && !back) cigar(g, f, { of, night }, i, neckX + headX + 0.5, headY + 0.42, flip)
  if (wet > 0.03) {
    // Glints down one side of them, and the lake running off: a lot at first.
    for (const [ax, ay, bx, by] of [[neckX - 0.62 * broad, neckY + 0.55, waistX - 0.36, waistY], [hipX - 0.5, hipY + 0.5, (hipX - 0.72 + feet[0]) / 2 - knee, hipY / 2 - raise[0] / 2]] as const) limb(g, 0.26, shine(0.42), ax, ay, bx, by)
    const n = Math.round(3 + 11 * wet * wet), water = css(mix(mix(f.hour.foam, WHITE, 0.45), tint, night * on * 0.35), 0.4 + 0.6 * wet)
    g.fillStyle = water
    g.beginPath()
    for (let q = 0; q < n; q++) {
      const age = loop(f.drift * (1.1 + 0.5 * hash(i, q, 296)) + hash(i, q, 297), 1), from = q % 4
      // Off the hair, the elbows, the hem and the knees.
      const x0 = from === 0 ? neckX + (hash(i, q, 298) - 0.5) * 1.8 : from === 1 ? neckX + (q % 8 < 4 ? -1 : 1) * 1.5 : hipX + (hash(i, q, 298) - 0.5) * 1.9
      const y0 = from === 0 ? headY + 0.3 : from === 1 ? neckY + 1.2 : from === 2 ? hipY + 0.6 : hipY + 2, y1 = y0 + (lift - y0) * Math.min(1, age * age * 1.15)
      g.rect(x0 - 0.1, y1, 0.2, 0.35 + 0.6 * age)
    }
    g.fill()
  }
  g.restore()
}

// Clamped in the corner of the mouth, whatever the rest of them is doing. The
// tip glows up on a puff, and the smoke goes off with the wind.
export const cigar = (g: Pen, f: Frame, { of, night }: Pick<Light, "of" | "night">, i: number, x: number, y: number, flip = false) => {
  const puff = loop(f.drift / 5.2 + hash(i, 1, 270), 1)
  const draw = clamp(1 - Math.abs(puff - 0.1) / 0.1), wind = flip ? 1 : -1
  const tx = x + 1.55, ty = y - 0.12
  for (let n = 0; n < 7; n++) {
    const age = loop(puff * 2 + n / 7, 1)
    dot(g, tx + wind * age * age * 3.4 + Math.sin(age * 7 + n + f.drift) * 0.3 * age, ty - age * 5.2, 0.16 + 0.42 * age, css(mix(of([226, 224, 230]), [200, 205, 220], night), 0.42 * (1 - age)))
  }
  // Breathed out, a rounder cloud.
  if (puff > 0.22 && puff < 0.55) {
    const age = (puff - 0.22) / 0.33
    for (let n = 0; n < 4; n++) dot(g, x + 0.8 + age * (1.6 + n * 0.5) + wind * age * age * 2, y - 0.2 - age * (1 + n * 0.55), 0.3 + age * (0.7 + 0.16 * n), css(mix(of([232, 230, 236]), [206, 210, 224], night), 0.36 * (1 - age)))
  }
  limb(g, 0.42, css(of([116, 68, 40])), x, y, tx - 0.25, ty)
  limb(g, 0.46, css(of([224, 182, 84])), x + 0.42, y - 0.03, x + 0.55, y - 0.04)
  dot(g, tx, ty, 0.62 + 0.5 * draw, css([255, 110, 40], (0.16 + 0.34 * draw) * (0.35 + 0.65 * night)))
  dot(g, tx, ty, 0.27, css(mix([232, 84, 34], [255, 226, 150], draw)))
}

// -------------------------------------------------------------- party boat

const guest = (i: number) => -28.5 + i * 6.1 + (hash(i, 4, 244) - 0.5) * 1.6 // at the rail of the top deck
const CREW = [121, 144] as const // the two on the sailboat
const HATS = [0, 3, 6], POURS = 5
const TOSS = 3.4 // beats a hat is in the air

// On the drop: confetti comes down. After a longer wait, hats go up too and
// somebody opens champagne.
const drop = (g: Pen, f: Frame, { of, night, hue }: Light) => {
  const { drop: t, big } = f.crowd ?? CALM
  if (t > 9) return
  const lit = (v: RGB) => mix(of(v), v, night * 0.85)
  if (t < TOSS && big > 1) {
    for (const i of HATS) {
      if (wetOf(f.crowd ?? CALM, i + 20) > 0.04) continue // it came off in the lake
      const u = t / TOSS, wild = hash(i, 1, 260)
      sunhat(g, guest(i) + Math.sin(Math.PI * u) * (wild - 0.5) * 5, -25.2 - 4 * (9 + 5 * wild) * u * (1 - u), Math.sin(u * TAU + i) * 0.75, css(lit([240, 214, 150])), css(hue(i)))
    }
  }
  // Two cannons by the booth. Paper flutters, so it shows and hides its face.
  for (let i = 0; i < 40 + 36 * big; i++) {
    const a = hash(i, 2, 260), b = hash(i, 3, 260), c = hash(i, 4, 260)
    const age = t - c * 0.5
    if (age < 0) continue
    const side = i & 1 ? 1 : -1
    const out = 1 - Math.exp(-age * 1.6), fall = Math.max(0, age - 0.7)
    const x = (side > 0 ? 12 : -30) - side * out * (6 + 24 * a) + Math.sin(age * 2.4 + i) * 0.9
    const y = -23 - out * (6 + 14 * b) + fall * fall * (0.42 + 0.25 * c)
    if (y > -5) continue
    const face = Math.abs(Math.sin(age * (5 + 4 * a) + i))
    box(g, x, y, 0.75, 0.2 + 0.55 * face, css(lit(LAMPS[i % LAMPS.length]!), clamp((9 - t) / 2)))
  }
  if (t < 5 && big > 1) {
    const x = guest(POURS) + 1.5, y = -28.2
    for (let i = 0; i < 90; i++) {
      const age = loop(f.drift * 1.7 + hash(i, 5, 260), 1), a = hash(i, 6, 260)
      const push = clamp(1.2 - t / 5)
      dot(g, x + age * (3 + 6 * a) * push, y - age * (7 + 5 * hash(i, 7, 260)) * push + age * age * 9, 0.13 + 0.2 * age * a, css(mix(lit([255, 240, 200]), WHITE, 0.4), 0.95 * (1 - age)))
    }
  }
}

function* party(g: Pen, f: Frame, given: Light): Generator<void> {
  const c = f.crowd ?? CALM
  // The lights go out with the gate, and nearly so when everyone is scared stiff.
  const l = { ...given, on: given.on * (1 - 0.75 * nerve(c)), pulse: given.pulse * (1 - 0.8 * c.gate * c.shut) }
  const { of, hull, side, low, night, on, hue, pulse } = l
  const o = f.hour
  const beat = Math.floor(f.sway)
  const rock = Math.sin((Math.PI * f.sway) / 2) * (0.35 + 0.65 * on)
  const bob = Math.cos((Math.PI * f.sway) / 2) * 0.5
  const lamp = (u: number) => mix(WARM, hue(Math.floor((u + 35) / 12) + beat), on)

  mirror(g, f, -34, 31, 17, 242, (u, y) => [y < 2.4 ? mix(side, lamp(u), night * 0.5) : mix(low, lamp(u), night * 0.92), 0.5 + 0.35 * night * pulse])
  wake(g, f, -34, 30, 243)
  for (let i = 0; i < 14; i++) if (hash(i + Math.floor(f.waves * 2), 4, 243) > 0.35) box(g, 30 + i * 0.5, 0.2 + i * 0.1, 1.2, 0.3, css(o.foam, 0.8 - i * 0.05))

  behind(g, f, l, c)

  g.save()
  g.translate(0, -bob)
  g.rotate(rock / 35)

  // Everybody at their place on board, or wherever a scene has taken them.
  type Guest = { i: number; x: number; y: number; size?: number; hat?: boolean; bottle?: boolean; dj?: boolean }
  const away: (Guest & Spot)[] = []
  const put = (...row: Guest[]) => {
    const here: (Guest & Spot)[] = []
    for (const who of row) {
      const at = stage(c, who.i, who.x, who.y, f), s = { ...who, ...at, size: (who.size ?? 1) * (at.size ?? 1) }
      if (s.gone) continue
      if (s.where === "deck") here.push(s)
      else away.push(s)
    }
    here.sort((p, q) => p.y - q.y)
    for (const s of here) {
      if (s.dj) {
        // Whatever is under the booth stays under it.
        g.save()
        g.beginPath()
        g.rect(0, -60, 60, 44)
        g.clip()
      }
      person(g, f, l, { ...s, leg: legOf(c, s.i), wet: wetOf(c, s.i), puddle: true })
      if (s.dj) g.restore()
    }
  }

  // Lights over the top deck, sweeping the sky.
  if (on * night > 0.05) {
    for (let i = 0; i < 5; i++) {
      const lean = Math.sin((Math.PI * f.sway) / 4 + i * 1.7) * 0.75 + (i - 2) * 0.24
      const x = -25 + i * 11.5
      g.save()
      g.translate(x, -29)
      g.rotate(lean * 0.8)
      const a = on * night * (0.2 + 0.4 * f.low + 0.14 * f.high)
      const v = hue(i)
      const beam = g.createLinearGradient(0, 0, 0, -54)
      beam.addColorStop(0, css(mix(v, WHITE, 0.35), a))
      beam.addColorStop(0.25, css(v, a * 0.62))
      beam.addColorStop(1, css(v, 0))
      shape(g, beam, (p) => {
        p.moveTo(-0.5, 0)
        p.lineTo(-5, -54)
        p.lineTo(5, -54)
        p.lineTo(0.5, 0)
      })
      dot(g, 0, 0, 0.8, css(mix(v, WHITE, 0.5), clamp(a * 2.4)))
      g.restore()
    }
  }

  // Inside, behind the lower deck.
  const room = mix(low, o.trough, 0.45)
  box(g, -30, -15, 58, 10, css(room))
  for (let i = 0; i < 5; i++) {
    const x = -24 + i * 12
    const c = mix(WARM, hue(i + beat), on)
    const pool = g.createRadialGradient(x, -14.4, 0.4, x, -13, 10)
    const a = night * (0.62 + 0.38 * on * pulse) * (on > 0.3 && loop(i - beat, 2) ? 0.62 : 1)
    pool.addColorStop(0, css(mix(c, WHITE, 0.35), a))
    pool.addColorStop(0.35, css(c, a * 0.6))
    pool.addColorStop(1, css(c, a * 0.16))
    g.fillStyle = pool
    g.fillRect(x - 6.2, -15, 12.4, 10)
    dot(g, x, -14.5, 0.45, css(mix(low, mix(c, WHITE, 0.6), 0.25 + 0.75 * night)))
  }
  // The bar, with its bottles.
  box(g, 17, -9.4, 9, 4.4, css(mix(of([92, 58, 44]), hue(2 + beat), on * night * 0.3)))
  box(g, 16.6, -9.8, 9.8, 0.5, css(side))
  for (let i = 0; i < 9; i++) box(g, 17.6 + i * 0.95, -13.4 - (i % 3) * 0.2, 0.45, 1.3, css(mix(of(LAMPS[i % 5]!), LAMPS[i % 5]!, night * 0.8)))
  limb(g, 0.16, css(side), 17, -12, 26, -12)

  // Lower deck: two rows deep.
  put(...Array.from({ length: 7 }, (_, i) => ({ i: i + 60, x: -25 + i * 6.4 + (hash(i, 1, 244) - 0.5) * 2, y: -5.6, size: 0.96 })), ...Array.from({ length: 9 }, (_, i) => ({ i, x: -27.5 + i * 6 + (hash(i, 2, 244) - 0.5) * 1.6, y: -5.1 })))
  for (let u = -31; u <= 29; u += 12) box(g, u - 0.35, -15, 0.7, 10, css(side))
  for (const v of [8.4, 6.8]) box(g, -31.5, -v, 63.2, v > 8 ? 0.55 : 0.26, css(side, v > 8 ? 1 : 0.8))
  for (let u = -31; u < 32; u += 2) box(g, u, -8.2, 0.18, 3.2, css(side, 0.7))
  // Lifebuoys on the rail.
  for (const u of [-19, 5]) {
    g.lineWidth = 0.6
    for (let a = 0; a < 4; a++) {
      g.strokeStyle = css(of(a % 2 ? [250, 246, 240] : [240, 84, 62]))
      g.beginPath()
      g.arc(u, -7.3, 1.05, (a * TAU) / 4, ((a + 1) * TAU) / 4)
      g.stroke()
    }
  }

  yield

  // Top deck.
  box(g, -32.5, -16, 63.5, 1.7, css(hull))
  box(g, -32.5, -14.6, 63.5, 0.5, css(side))
  for (let i = 0; i < 12; i++) dot(g, -31 + i * 5.5, -15.2, 0.32, css(mix(low, hue(i + beat), on * night * (loop(i - beat, 2) ? 0.4 : 1))))
  limb(g, 0.42, css(low), -9, -16, -9, -28.6)
  floor(g, l, c)
  put(...Array.from({ length: 6 }, (_, i) => ({ i: i + 80, x: -26 + i * 6.6 + (hash(i, 3, 244) - 0.5) * 2, y: -16.4, size: 0.97 })), ...Array.from({ length: 7 }, (_, i) => ({ i: i + 20, x: guest(i), y: -16, hat: HATS.includes(i) && (c.drop > TOSS || c.big < 2) && wetOf(c, i + 20) < 0.04, bottle: i === POURS && c.drop < 9 && c.big > 1 })))
  for (const v of [19, 17.6]) box(g, -32.4, -v, 45, v > 18 ? 0.42 : 0.2, css(side, 0.9))
  for (let u = -32; u < 13; u += 1.8) box(g, u, -19, 0.16, 3, css(side, 0.65))

  yield

  drop(g, f, l)

  // The DJ, behind two decks and a mixer, between stacks of speakers.
  put({ i: 40, x: 21.5, y: -17, dj: true })
  const booth = g.createLinearGradient(0, -20.6, 0, -16)
  const face = mix(of([52, 44, 72]), hue(beat), on * night * (0.3 + 0.6 * f.low))
  booth.addColorStop(0, css(mix(face, WHITE, 0.12)))
  booth.addColorStop(1, css(mix(face, [0, 0, 0], 0.35)))
  g.fillStyle = booth
  g.fillRect(16.6, -20.4, 10, 4.4)
  // Level lights across the front.
  for (let i = 0; i < 12; i++) {
    const level = [f.low, f.mid, f.high][i % 3]! * (0.6 + 0.4 * hash(i, beat, 245))
    for (let v = 0; v < 5; v++) box(g, 17.2 + i * 0.75, -16.7 - v * 0.6, 0.5, 0.4, css(mix(face, mix(hue(v), WHITE, 0.3), v / 5 < level * on ? 0.95 : 0.12)))
  }
  box(g, 16.2, -20.9, 10.8, 0.55, css(side))
  for (const u of [18.4, 24.8]) {
    g.fillStyle = css(of([30, 28, 38]))
    g.beginPath()
    g.ellipse(u, -21.1, 1.7, 0.36, 0, 0, TAU)
    g.fill()
    const a = f.waves * 0.8
    dot(g, u + Math.cos(a) * 1, -21.1 + Math.sin(a) * 0.2, 0.14, css(hue(2)))
  }
  for (const u of [14.2, 29]) {
    box(g, u - 1.6, -22.6, 3.2, 6.6, css(of([30, 27, 38])))
    box(g, u - 1.6, -22.6, 3.2, 0.25, css(of([70, 66, 84])))
    for (const [v, r] of [[17.8, 1.15], [20.6, 1.15]] as const) {
      const push = 1 + 0.12 * f.low * on
      dot(g, u, -v, r * push, css(of([66, 62, 80])))
      dot(g, u, -v, r * 0.72 * push, css(mix(of([24, 22, 30]), hue(1), on * f.low * 0.9)))
      dot(g, u, -v, r * 0.28, css(of([90, 86, 104])))
    }
  }
  // Masts, and a canopy over the booth.
  for (const u of [13, 30.4]) limb(g, 0.42, css(low), u, -16, u, -28.6)
  shape(g, css(mix(of([255, 120, 92]), hue(0), on * night * 0.6)), (p) => {
    p.moveTo(12.4, -27.6)
    p.quadraticCurveTo(21.7, -30.6, 31, -27.6)
    p.lineTo(31, -26.4)
    for (let i = 0; i < 8; i++) p.quadraticCurveTo(31 - i * 2.32 - 1.16, -25.5, 31 - (i + 1) * 2.32, -26.4)
  })
  for (let i = 1; i < 8; i += 2) shape(g, css(hull, 0.75), (p) => {
    p.moveTo(12.4 + i * 2.32, -28.3 - Math.sin((i / 8) * Math.PI) * 0.9)
    p.lineTo(12.4 + (i + 1) * 2.32, -28.3 - Math.sin(((i + 1) / 8) * Math.PI) * 0.9)
    p.lineTo(12.4 + (i + 1) * 2.32, -26.4)
    p.quadraticCurveTo(12.4 + (i + 0.5) * 2.32, -25.5, 12.4 + i * 2.32, -26.4)
  })
  // Bulbs between the masts.
  for (const [a, b] of [[-32, -9], [-9, 13]] as const) {
    g.strokeStyle = css(low, 0.8)
    g.lineWidth = 0.14
    g.beginPath()
    g.moveTo(a, -28.4)
    g.quadraticCurveTo((a + b) / 2, -22.6, b, -28.4)
    g.stroke()
    for (let i = 1; i < 12; i++) {
      const t = i / 12, x = lerp(a, b, t), y = -28.4 + 4 * 2.9 * t * (1 - t)
      const lit = loop(i - beat, 3) === 0 ? 1 : 0.4
      const c = mix(WARM, hue(i), on * 0.9)
      const s = lerp(1, lit, on)
      if (night > 0.2) dot(g, x, y + 0.4, 1.05, css(c, 0.2 * night * s))
      dot(g, x, y + 0.4, 0.38, css(mix(low, mix(c, WHITE, 0.45), (0.3 + 0.7 * night) * s)))
    }
  }
  yield

  // Chicago's flag at the stern, big enough for its stars.
  limb(g, 0.42, css(low), -32, -16, -32, -40.4)
  dot(g, -32, -40.6, 0.5, css(of([240, 206, 110])))
  const dye = (v: RGB) => mix(of(v), v, night * 0.42)
  const wind = (u: number) => Math.sin(f.drift * 4 - u * 0.62) * 0.75 * Math.min(1, u / 6) + u * 0.05
  const fold = (u: number) => 0.9 + 0.1 * Math.cos(f.drift * 4 - u * 0.62) * Math.min(1, u / 4)
  const bars = [[0, 1.45, 0], [1.45, 2.9, 1], [2.9, 5.7, 0], [5.7, 7.15, 1], [7.15, 8.6, 0]] as const
  for (let u = 0; u < 13; u += 0.5) {
    for (const [from, to, blue] of bars) {
      const c = dye(blue ? [120, 200, 240] : [252, 250, 246])
      shape(g, css([c[0] * fold(u), c[1] * fold(u), c[2] * fold(u)]), (p) => {
        p.moveTo(-32 - u, -40 + from + wind(u))
        p.lineTo(-32.6 - u, -40 + from + wind(u + 0.6))
        p.lineTo(-32.6 - u, -40 + to + 0.06 + wind(u + 0.6))
        p.lineTo(-32 - u, -40 + to + 0.06 + wind(u))
      })
    }
  }
  for (let i = 0; i < 4; i++) {
    const u = 1.95 + i * 3.05
    shape(g, css(dye([226, 24, 48])), (p) => {
      for (let j = 0; j < 12; j++) {
        const r = j % 2 ? 0.66 : 1.4, a = (j / 12) * TAU - Math.PI / 2
        p.lineTo(-32 - u + Math.cos(a) * r, -35.7 + wind(u) + Math.sin(a) * r)
      }
    })
  }

  // Hull: a raked bow, a stripe that glows, her name.
  const steel = g.createLinearGradient(0, -5.4, 0, 0.6)
  steel.addColorStop(0, css(mix(hull, WHITE, 0.12)))
  steel.addColorStop(0.7, css(hull))
  steel.addColorStop(1, css(side))
  shape(g, steel, (p) => {
    p.moveTo(-34.6, -5.4)
    p.lineTo(33.4, -5.4)
    p.quadraticCurveTo(31.4, -1.4, 28.4, 0.6)
    p.lineTo(-33.4, 0.6)
    p.quadraticCurveTo(-34.8, -2, -34.6, -5.4)
  })
  const stripe = mix(of([232, 74, 92]), hue(beat), on * night * (0.55 + 0.45 * f.low))
  shape(g, css(stripe), (p) => {
    p.moveTo(-34.5, -3)
    p.lineTo(32.3, -3)
    p.lineTo(31.7, -2.1)
    p.lineTo(-34.3, -2.1)
  })
  shape(g, css(low), (p) => {
    p.moveTo(-33.7, -0.2)
    p.lineTo(29.6, -0.2)
    p.lineTo(28.2, 0.8)
    p.lineTo(-33.3, 0.8)
  })
  g.font = "600 1.9px ui-monospace, monospace"
  g.textAlign = "left"
  g.fillStyle = css(mix(of([70, 60, 90]), hue(beat + 1), on * night * 0.7))
  g.fillText("sound systems", 13.4, -3.5)
  for (let i = 0; i < 7; i++) {
    dot(g, -29 + i * 5.6, -4.2, 0.55, css(low))
    dot(g, -29 + i * 5.6, -4.2, 0.38, css(mix(room, WARM, night * 0.9)))
  }
  if (night > 0.2) {
    dot(g, 32.4, -5.9, 0.9, css([120, 255, 150], night * 0.3))
    dot(g, 32.4, -5.9, 0.36, css([190, 255, 200], night))
    dot(g, -34, -6, 0.36, css([255, 250, 230], night))
  }
  ladders(g, l, f, c)
  g.restore()

  // Those in the air or the water, far ones first, and what is going on around them.
  away.sort((p, q) => p.y - q.y)
  yield* ahead(g, f, l, c, away.map((s) => ({ y: s.y, draw: () => {
    const who = { ...s, leg: legOf(c, s.i), wet: wetOf(c, s.i) }
    if (s.where === "air") return person(g, f, l, who)
    if (s.where === "side") {
      // On a ladder: out of the water bit by bit, and rocking with the boat.
      const held = s.held ?? 1
      g.save()
      g.beginPath()
      g.rect(-TILE.w, -TILE.h, 2 * TILE.w, TILE.h + FOOT)
      g.clip()
      g.translate(0, -bob * held)
      g.rotate((rock / 35) * held)
      person(g, f, l, who)
      g.restore()
      return
    }
    // Up to the waist, the rest is under.
    const row = s.y, sink = s.sink ?? 0, going = s.act?.crawl ?? 0
    if (sink > 6) return
    g.save()
    g.beginPath()
    g.rect(-TILE.w, -TILE.h, 2 * TILE.w, TILE.h + row)
    g.clip()
    person(g, f, l, { ...who, y: row + 3.6 + sink })
    g.restore()
    g.strokeStyle = css(o.foam, 0.7)
    g.lineWidth = 0.22
    for (const r of [1.5, 2.6]) {
      const wide = r + 0.5 * Math.sin(f.drift * 3 + s.i + r)
      g.beginPath()
      g.ellipse(s.x, row, wide, wide * 0.24, 0, 0, TAU)
      g.stroke()
    }
    if (going > 0.1) {
      // Kicking up a wake.
      const way = s.flip ? -1 : 1
      for (let n = 0; n < 9; n++) {
        const age = loop(f.drift * 2.2 + n / 9, 1)
        dot(g, s.x - way * (2.4 + age * 5.4), row + 0.2 + (hash(n, s.i, 299) - 0.5) * 1.3 * age - Math.sin(Math.PI * age) * 0.9 * hash(n, s.i, 300), 0.42 * (1 - age * 0.6), css(o.foam, 0.9 * going * (1 - age)))
      }
    }
  } })))
}

// ------------------------------------------------------------------- yacht

// On their back on a towel, one knee up, sunglasses on and a drink in reach.
const sunbather = (g: Pen, f: Frame, { of }: Light, i: number, x: number, y: number) => {
  const c = (v: RGB) => css(of(v))
  const skin = c(i ? [150, 98, 70] : [232, 178, 140]), suit = c(i ? [250, 206, 70] : [236, 72, 104])
  const breath = Math.sin(f.drift * 1.3 + i * 2) * 0.03
  g.save()
  g.translate(x, y)
  g.scale(0.98, 0.98)
  box(g, -0.6, -0.28, 5.9, 0.34, c(i ? [80, 170, 214] : [250, 246, 236]))
  for (const u of [0, 4.7]) box(g, u - 0.3, -0.28, 0.4, 0.34, c(i ? [250, 246, 236] : [240, 120, 90]))
  shape(g, c([250, 246, 236]), (p) => p.ellipse(0.1, -0.5, 0.75, 0.3, 0, 0, TAU))
  limb(g, 0.52, skin, 2.9, -0.62, 4.1, -0.52, 5.2, -0.5)
  limb(g, 0.52, skin, 2.9, -0.66, 3.9, -1.7, 4.5, -0.5)
  limb(g, 0.8, skin, 1.1, -0.72 - breath, 2.8, -0.68)
  limb(g, 0.84, suit, 1.4, -0.74 - breath, 1.62, -0.73 - breath)
  limb(g, 0.84, suit, 2.72, -0.7, 2.95, -0.69)
  limb(g, 0.36, skin, 1.1, -0.8, 0.5, -1.5, -0.1, -1)
  shape(g, c(i ? [34, 26, 34] : [150, 62, 40]), (p) => p.ellipse(-0.05, -0.8, 0.72, 0.52, 0, 0, TAU))
  dot(g, 0.2, -0.95, 0.52, skin)
  box(g, 0.05, -1.38, 0.55, 0.24, c([24, 22, 34]))
  // The drink, with a straw.
  box(g, -1.2, -0.9, 0.42, 0.85, css(of([255, 150, 70])))
  limb(g, 0.12, c([250, 246, 236]), -1, -0.9, -0.8, -1.45)
  if (i) {
    // A parasol, leaning off the head end.
    limb(g, 0.16, c([250, 246, 236]), 5.4, 0, 4.7, -4.6)
    for (let j = 0; j < 4; j++) shape(g, c(j % 2 ? [250, 246, 236] : [240, 96, 80]), (p) => {
      p.moveTo(4.65, -5)
      p.quadraticCurveTo(2.9 + j * 0.9, -4.8, 2.1 + j * 1.25, -3.55 - (j ? 0.05 : 0))
      p.lineTo(3.35 + j * 1.25, -3.6)
      p.quadraticCurveTo(3.8 + j * 0.9, -4.8, 4.65, -5)
    })
  }
  g.restore()
}

const yacht = (g: Pen, f: Frame, l: Light) => {
  const { hull, side, low, north, night, on } = l
  const o = f.hour
  const glass = css(mix(low, o.window, clamp(o.windowA * 0.9 + 0.1)))
  g.scale(1.25, 1.25)
  mirror(g, f, -15, 15, 8, 250, (_u, y) => [y < 2.5 ? low : side, 0.5])
  wake(g, f, -16, 26, 251, 0.5)
  g.save()
  g.translate(0, -Math.cos(TAU * f.sway) * 0.35 * on)
  g.rotate((Math.sin(Math.PI * f.sway) * (0.35 + 0.8 * on)) / 22)
  // Three decks, each set back from the one below.
  for (const [a, b, y, h] of [[-9, 9.5, 6.6, 2.7], [-7.4, 5.5, 9, 2.3], [-5, 2, 10.8, 1.6]] as const) {
    shape(g, css(hull), (p) => {
      p.moveTo(a, -y + h)
      p.lineTo(a + 0.6, -y)
      p.lineTo(b - 1.2, -y)
      p.lineTo(b + 0.9, -y + h)
    })
    shape(g, glass, (p) => {
      p.moveTo(a + 1.3, -y + h * 0.75)
      p.lineTo(a + 1.5, -y + h * 0.28)
      p.lineTo(b - 1.3, -y + h * 0.28)
      p.lineTo(b - 0.3, -y + h * 0.75)
    })
    for (let u = a + 2.6; u < b - 1.4; u += 1.7) box(g, u, -y + h * 0.26, 0.2, h * 0.5, css(hull))
    box(g, a - 0.6, -y + h - 0.12, b - a + 1.6, 0.28, css(side))
  }
  // Mast, radar, aerials.
  limb(g, 0.3, css(low), -2.6, -10.8, -2, -13.6)
  limb(g, 0.34, css(hull), -3.1, -12.6, -1.2, -12.6)
  limb(g, 0.12, css(low), -1.4, -10.8, -1.1, -14.6)
  limb(g, 0.12, css(low), -4, -10.8, -4.4, -13.4)
  shape(g, css(hull), (p) => {
    p.moveTo(-17, -4)
    p.lineTo(17.4, -4.5)
    p.quadraticCurveTo(15, -1.2, 11.6, 0.4)
    p.lineTo(-15.8, 0.4)
  })
  shape(g, css(side), (p) => {
    p.moveTo(-16.6, -2.4)
    p.quadraticCurveTo(4, -1.7, 15.6, -2.4)
    p.quadraticCurveTo(13.6, -0.6, 11.6, 0.4)
    p.lineTo(-15.8, 0.4)
  })
  box(g, -15.9, -0.1, 27.8, 0.6, css(low))
  for (let u = -12; u < 9; u += 2.4) box(g, u, -2.9, 1.2, 0.5, glass)
  // Rail at the bow.
  limb(g, 0.12, css(side), 9.8, -5.6, 17, -5.6)
  for (let u = 10; u < 17.2; u += 1.2) limb(g, 0.1, css(side), u, -5.6, u, -4.3)
  // By day two of them lie out, one on the foredeck and one at the stern. At night they are up with the rest.
  if (night < 0.45) for (const [i, u] of [[0, 11.2], [1, -15.2]] as const) sunbather(g, f, l, i, u, i ? -4.05 : -4.4)
  if (on > 0.05) {
    for (let i = 0; i < 6; i++) person(g, f, { ...l }, { i: i + 100, x: i < 3 ? 10.8 + i * 1.7 : -15.4 + (i - 3) * 1.3, y: i < 3 ? -4.3 : -4, size: 0.34 })
    for (let i = 0; i < 14; i++) {
      const lit = Math.floor(f.waves / 2 + i) % 3 === 0
      dot(g, -13 + i * 1.75, -6.9 + Math.sin(i * 1.3) * 0.2, 0.24, css(mix(north, [255, 240, 200], (i % 3) / 2), on * (lit ? 0.95 : 0.4)))
    }
  }
  if (night > 0.2) dot(g, -2, -13.8, 0.3, css([255, 250, 230], night))
  g.restore()
}

// ---------------------------------------------------------------- sailboat

const sloop = (g: Pen, f: Frame, l: Light) => {
  const { of, hull, side, low, north, night, on } = l
  const o = f.hour
  const cloth = mix(of([255, 250, 238]), WHITE, 0.12)
  const fold = mix(of([206, 196, 214]), o.trough, 0.16)
  const glow = on * night * (0.34 + 0.4 * f.mid + 0.2 * f.low)
  const tint = (c: RGB, v: number) => mix(c, f.ramp ? rampAt(f.ramp, f.curtain / 64 + v / 90) : north, glow)
  mirror(g, f, -14, 13, 16, 252, (_u, y) => [tint(y < 2.4 ? side : cloth, y), 0.5])
  wake(g, f, -14, 22, 253)
  g.save()
  g.translate(0, -Math.cos(Math.PI * f.sway) * 0.5)
  g.rotate(-0.12 - 0.03 * Math.sin(Math.PI * f.sway) * (1 + on) + 0.24)
  // Mainsail, full of wind, its panels showing.
  const sail = (pts: (p: Pen) => void, light: number) => {
    const c = g.createLinearGradient(-14, 0, 12, 0)
    c.addColorStop(0, css(tint(mix(fold, cloth, light * 0.4), 6)))
    c.addColorStop(0.5, css(tint(cloth, 14)))
    c.addColorStop(1, css(tint(mix(fold, cloth, 0.7), 24)))
    shape(g, c, pts)
  }
  sail((p) => {
    p.moveTo(-0.4, -34)
    p.quadraticCurveTo(-9.5, -18, -14.2, -4.4)
    p.quadraticCurveTo(-7, -3.2, -0.4, -4.2)
  }, 0.6)
  g.strokeStyle = css(tint(fold, 10), 0.8)
  g.lineWidth = 0.14
  for (let i = 1; i < 6; i++) {
    const y = -4 - i * 4.8, half = 13.4 * (1 - i / 6.4)
    g.beginPath()
    g.moveTo(-0.4, y + 0.4)
    g.quadraticCurveTo(-half * 0.5, y + 1.1, -half, y)
    g.stroke()
  }
  sail((p) => {
    p.moveTo(0.6, -29)
    p.quadraticCurveTo(7.4, -15, 13.6, -3.4)
    p.quadraticCurveTo(6, -4.6, 1.6, -3.6)
    p.quadraticCurveTo(3, -16, 0.6, -29)
  }, 0.2)
  limb(g, 0.42, css(low), 0, -2.4, 0, -34.6)
  limb(g, 0.36, css(low), 0, -3.8, -14.4, -3.8)
  limb(g, 0.1, css(low), 0, -34.4, 15, -3)
  limb(g, 0.1, css(low), 0, -34.4, -14.8, -2.6)
  // Crew: one at the tiller, one beside them.
  person(g, f, l, { i: CREW[0], x: -10.4, y: -1.9, size: 0.62 })
  person(g, f, l, { i: CREW[1], x: -6, y: -2.1, size: 0.58 })
  shape(g, css(hull), (p) => {
    p.moveTo(-14.4, -2.7)
    p.lineTo(16.2, -3.1)
    p.quadraticCurveTo(14, -0.6, 11.4, 0.7)
    p.lineTo(-12.2, 0.7)
    p.quadraticCurveTo(-14.2, -0.8, -14.4, -2.7)
  })
  shape(g, css(side), (p) => {
    p.moveTo(-14.2, -1.5)
    p.quadraticCurveTo(2, -0.9, 14.6, -1.7)
    p.quadraticCurveTo(13, -0.2, 11.4, 0.7)
    p.lineTo(-12.2, 0.7)
  })
  shape(g, css(of([150, 58, 62])), (p) => {
    p.moveTo(-13, 0)
    p.lineTo(12.6, 0)
    p.lineTo(11.4, 0.9)
    p.lineTo(-12.2, 0.9)
  })
  shape(g, css(hull), (p) => {
    p.moveTo(-4, -2.8)
    p.quadraticCurveTo(-3.6, -4.4, 0, -4.3)
    p.quadraticCurveTo(5, -4.2, 7.4, -2.9)
  })
  for (const u of [-2, 0.4, 2.8]) box(g, u, -3.9, 1.5, 0.5, css(mix(low, o.window, night)))
  if (night > 0.2) {
    dot(g, 0, -34.8, 0.32, css([255, 250, 230], night))
    dot(g, 15.8, -3.5, 0.32, css([255, 90, 70], night * 0.9))
  }
  g.restore()
}

// ----------------------------------------------------------------- jet ski

const ski = (g: Pen, f: Frame, l: Light) => {
  const { of, hull, low, north, night, on } = l
  const o = f.hour
  const beat = loop(f.sway, 2) / 2
  const air = beat < 0.62 ? Math.sin((Math.PI * beat) / 0.62) : 0
  const jump = air * (2.5 + 4 * on)
  const nose = beat < 0.62 ? Math.cos((Math.PI * beat) / 0.62) * 1.9 : -0.5 + Math.sin(beat * 30) * 0.4
  const paint = mix(of([255, 86, 70]), north, on * 0.85)
  const spray = mix(o.foam, WHITE, 0.35)
  // The wake: two lines of foam drawing apart, churned water between.
  for (let i = 0; i < 190; i++) {
    const old = i / 190, n = Math.floor(f.waves * 1.5)
    const x = -6 - old * 62
    const v = hash(i + n, 3, 254)
    if (v > 0.18 + old * 0.55) box(g, x, 1 + old * 6 + v * 0.5, 0.8 + v, 0.3, css(o.foam, 0.9 * (1 - old)))
    const u = hash(i + n, 4, 254)
    if (u > 0.3 + old * 0.55) box(g, x, -0.9 - old * 2.6 + u * 0.4, 0.7 + u, 0.24, css(o.foam, 0.75 * (1 - old)))
    if (old < 0.5 && hash(i + n, 5, 254) > 0.45) box(g, x, (v - 0.4) * 1.8, 0.6 + v, 0.24, css(spray, 0.65 * (1 - old * 2)))
  }
  g.fillStyle = css(o.trough, 0.4 + 0.3 * air)
  g.beginPath()
  g.ellipse(0, 1.2, 7, 0.7, 0, 0, TAU)
  g.fill()
  // Spray, each drop on its own arc.
  const landed = beat > 0.6 ? 1 - (beat - 0.6) / 0.4 : 0
  for (let i = 0; i < 240; i++) {
    const age = loop(f.drift * (1.5 + hash(i, 1, 255) * 0.9) + hash(i, 2, 255), 1)
    const burst = i > 160
    if (burst && landed <= 0) break
    const reach = burst ? (hash(i, 3, 255) - 0.35) * 20 : -4 - 26 * age * (0.5 + hash(i, 3, 255))
    const high = (burst ? 9 * landed : 11) * (0.25 + 0.75 * hash(i, 4, 255))
    const t = burst ? 1 - landed : age
    dot(g, reach * (burst ? 0.5 + t : 1), -4 * high * t * (1 - t), 0.14 + 0.24 * hash(i, 5, 255), css(spray, (1 - t) * 0.9))
  }
  g.save()
  g.translate(0, -jump)
  g.rotate(-nose / 7)
  shape(g, css(paint), (p) => {
    p.moveTo(-7, -2.6)
    p.lineTo(-1, -3.2)
    p.quadraticCurveTo(2.4, -4.8, 4, -4)
    p.quadraticCurveTo(6.6, -2.8, 7.6, -1.6)
    p.lineTo(5.6, -0.6)
    p.lineTo(-6.6, -0.6)
  })
  shape(g, css(hull), (p) => {
    p.moveTo(-6.8, -1.5)
    p.lineTo(7.4, -1.6)
    p.lineTo(5, 0.3)
    p.lineTo(-6, 0.3)
  })
  box(g, -6.2, -0.1, 11.4, 0.45, css(low))
  shape(g, css(of([44, 40, 60])), (p) => {
    p.moveTo(-5, -3)
    p.quadraticCurveTo(-3, -4.4, 0.6, -3.5)
    p.lineTo(0.4, -2.9)
    p.lineTo(-5, -2.7)
  })
  limb(g, 0.4, css(of([44, 40, 60])), 2.2, -4.2, 1.5, -5.6)
  limb(g, 0.36, css(of([44, 40, 60])), 1, -5.7, 2, -5.6)
  // The rider, leaning in over the bars.
  const skin = css(of([226, 172, 138]))
  limb(g, 1.05, css(of([60, 70, 120])), -2, -4.2, -0.2, -4.4, -0.8, -2.6)
  limb(g, 1.7, css(of([50, 90, 170])), -2, -4.8, -1, -7)
  limb(g, 0.6, skin, -0.7, -7, 0.4, -6, 1.5, -5.7)
  dot(g, -0.5, -8.6, 1, skin)
  shape(g, css(of([250, 214, 80])), (p) => p.arc(-0.55, -8.75, 1.12, Math.PI * 0.95, Math.PI * 2.05))
  box(g, -0.1, -8.75, 0.95, 0.4, css([30, 30, 44]))
  if (night > 0.2) {
    dot(g, 7, -2.2, 0.45, css([255, 246, 210], night))
    const beam = g.createLinearGradient(7, 0, 28, 0)
    beam.addColorStop(0, css(o.window, night * 0.4))
    beam.addColorStop(1, css(o.window, 0))
    shape(g, beam, (p) => {
      p.moveTo(7, -2.4)
      p.lineTo(28, -1)
      p.lineTo(28, 3)
      p.lineTo(7, -1.8)
    })
  }
  g.restore()
  if (night > 0.2 && on > 0.02) {
    const pool = g.createRadialGradient(0, 1.6, 0, 0, 1.6, 9)
    pool.addColorStop(0, css(north, on * night * (0.55 - 0.25 * air)))
    pool.addColorStop(1, css(north, 0))
    g.save()
    g.translate(0, 1.6)
    g.scale(1, 0.25)
    g.translate(0, -1.6)
    g.fillStyle = pool
    g.fillRect(-9, -8, 18, 18)
    g.restore()
  }
}
