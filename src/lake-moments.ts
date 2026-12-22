// The big scenes on the party boat: who goes where, beat by beat, and everything
// else that turns up. Each is worked out from how many beats it has been going
// for, so it can be looked at from any point, and everyone is always back on
// board by its end. src/lake-moves.ts decides when one starts.
//
// Nobody gets out of the lake but by a ladder: rope ladders come down over the
// side, they swim to one, wait their turn, climb it hand over hand, step over
// the rail and walk back to where they were, dripping.
//
// Lengths are in units from the boat's middle at the waterline, x forward and y
// down. Its top deck is at -16, the lower one at -5.

import { SMOKERS, type Act, type Crowd, type Scene } from "./lake-crowd.ts"
import { box, css, dot, limb, shape, TAU, WHITE, type Light, type Pen } from "./lake-pen.ts"
import { clamp, hash, lerp, loop, mix, SKIN, smooth, type Frame, type RGB } from "./lake-scene.ts"

// In beats.
export const LENGTH: Record<Scene, number> = { cannonball: 27, conga: 28, breaker: 24, swim: 40, shark: 33, leg: 58, monster: 44 }

export type Spot = { x: number; y: number; act?: Act; turn?: number; flip?: boolean; where: "deck" | "air" | "water" | "side"; gone?: boolean; size?: number
  sink?: number // further under than up to the waist
  held?: number // 0 to 1, how far they move with the boat: on a ladder, all the way
}

const part = (t: number, from: number, to: number) => clamp((t - from) / (to - from))
const ease = (t: number, from: number, to: number) => smooth(part(t, from, to))
const during = (t: number, from: number, to: number, soft = 1) => Math.min(ease(t, from, from + soft), 1 - ease(t, to - soft, to))
// Over a jump from one place to another, `high` above the higher end.
const arc = (x0: number, y0: number, x1: number, y1: number, u: number, high: number) => {
  const top = Math.min(y0, y1) - high
  // A parabola through both ends and that top.
  const a = Math.sqrt(y0 - top), b = Math.sqrt(y1 - top), v = u * (a + b) - a
  return { x: lerp(x0, x1, u), y: top + v * v }
}

const TOP = -16
const MIDDLE = -9 // of the dance floor on the top deck
const isTop = (y: number) => y < -10
const AIR = 2 // beats in the air on the way in
const WAIST = 3.6 // how much of somebody treading water is under it

// ------------------------------------------------------------------- the way out

// Three ladders to the top deck and two to the lower one.
export const LADDERS = [{ x: -25.5, tall: true }, { x: -12.5, tall: true }, { x: -3, tall: false }, { x: 9.5, tall: true }, { x: 29.8, tall: false }] as const
export const FOOT = 3 // where they reach the water
const over = (top: boolean) => (top ? -18.3 : -7.7) // where their feet are as they go over the rail
// Beats: units a beat in the water, up a ladder and along the deck, and how long
// the next one waits before starting up behind.
const pace = (hurry: boolean) => (hurry ? { swim: 8.5, climb: 7.4, walk: 9, next: 1.2 } : { swim: 5.6, climb: 5, walk: 6.5, next: 1.75 })
const far = (x: number, y: number, l: number) => Math.hypot(LADDERS[l]!.x - x, (FOOT - y) * 1.6)
const climbs = (top: boolean, hurry: boolean) => (FOOT + WAIST - over(top)) / pace(hurry).climb

type Way = { x: number; y: number; go: number; on: number; l: number; hurry: boolean; slow?: number; act?: Act }
// From where they are swimming, up a ladder, and to their place `to`. Null before
// they set off and once they are there.
const wayOut = (w: Way, to: { x: number; y: number }, t: number, f: Frame, i: number): Spot | null => {
  const l = LADDERS[w.l]!, top = isTop(to.y), v = pace(w.hurry), foot = FOOT + WAIST, rail = over(top)
  const up = w.on + climbs(top, w.hurry) * (w.slow ?? 1), walk = Math.max(1, Math.abs(to.x - l.x) / v.walk)
  if (t < w.go || t >= up + walk) return null
  if (t < w.on) {
    // Whoever is waiting treads water in a line beside it, and the line moves up.
    const side = w.x < l.x ? -1 : 1, line = Math.min(5, (w.on - t) / v.next)
    const wait = { x: l.x + side * line * 2.7, y: FOOT + Math.min(1, line) * (0.9 + 1.5 * (i % 3)) }
    const there = Math.min(w.on, w.go + far(w.x, w.y, w.l) / v.swim), u = there > w.go ? part(t, w.go, there) : 1
    const e = u * u * (3 - 2 * u) * 0.5 + u * 0.5, moving = during(t, w.go - 0.2, there + 0.2, 0.4)
    const y = lerp(w.y, wait.y, e)
    return { x: lerp(w.x, wait.x, e), y: y + 0.25 * Math.sin(Math.PI * f.sway + i) * (1 - part(t, w.on - 0.5, w.on)), where: "water", flip: wait.x < w.x && moving > 0.3, sink: 1.5 * moving, size: 1 + y * 0.012, act: w.act ?? { crawl: moving, swim: 1 - moving } }
  }
  if (t < up) {
    // A pull at a time.
    const u = part(t, w.on, up), long = foot - rail, s = u * long, step = s / STRIDE
    return { x: l.x + 0.16 * Math.sin(step * TAU), y: foot - s - 0.32 * Math.sin(step * 2 * TAU) * during(u, 0, 1, 0.1), where: "side", held: ease(t, w.on, w.on + 0.7), size: 1 + 0.036 * (1 - u), act: { climb: 1, step } }
  }
  // Over the rail, and away.
  const u = part(t, up, up + walk), hop = part(t, up, up + 0.7), dx = to.x - l.x
  const drop = hop < 1 ? arc(0, rail, 1, to.y, hop, 0.7).y : to.y
  return { x: l.x + dx * (u * u * (3 - 2 * u) * 0.4 + u * 0.6), y: drop, where: "deck", act: { walk: during(u, 0, 1, 0.12) * Math.min(1, Math.abs(dx) / 4), step: (Math.abs(dx) * u) / 3.4, side: dx < 0 ? -1 : 1 } }
}
const STRIDE = 3 // two rungs

// ------------------------------------------------------------------- in the lake

const HER = 24 // she loses a leg, and gets it back
const DIVER = 81, POURER = 25, SMOKER = SMOKERS[0]!
const BITE = 13
const FLAMINGO = { x: 33, y: 13 }
const HERS = 1, HIS = 3 // the ladders they come up
const OUT = [14.9, 17] as const // she makes for hers, and has hold of it
const SLOW = 1.15 // on one leg
const SEATED = OUT[1] + climbs(true, true) * SLOW + 1
const FETCH = [17.2, 18.8, 20, 21.4] as const // he dives for it, comes up with it, sets off, and starts up the ladder
const LANDS = { x: 17, y: 9 } // the leg
const ABOARD = FETCH[3] + climbs(true, true) // with it

const swims = (name: Scene) => name === "swim" || name === "shark" || name === "leg"
const HOME_AT: Partial<Record<Scene, number>> = { swim: 17, shark: 12, leg: 9.5 }
// When each jumps in and where to, and when they set off for which ladder.
type Swim = Way & { out: number; up: number }
const plans = new Map<Scene, Map<number, Swim>>()
const swimOf = (i: number, name: Scene): Swim => { // anyone but the DJ
  let plan = plans.get(name)
  if (!plan) plans.set(name, (plan = planOf(name)))
  return plan.get(i)!
}
const ORDER = [24, 3, 81, 22, 60, 7, 20, 84, 5, 62, 23, 1, 26, 80, 64, 8, 21, 83, 0, 61, 25, 2, 82, 66, 4, 63, 85, 6, 65]
const planOf = (name: Scene) => {
  const plan = new Map<number, Swim>(), hurry = name !== "swim", v = pace(hurry), home = HOME_AT[name]!
  // Kept clear for those two.
  const kept = name === "leg" ? [{ l: HERS, from: OUT[1] - 1.4, to: OUT[1] + 2.4 }, { l: HIS, from: FETCH[3] - 1.4, to: FETCH[3] + 1.4 }] : []
  const free = LADDERS.map(() => 0)
  const all = ORDER.map((i, n) => {
    const hers = i === HER && name === "leg"
    return {
      i, out: Math.round((0.4 + 4.6 * hash(i, 1, 280)) * 2) / 2,
      x: hers ? -2 : -45 + ((n * 37) % 29) * 3.15 + hash(i, 2, 280), y: hers ? 11 : 3.6 + (n % 4) * 3.1 + hash(i, 3, 280),
      start: home + (hurry ? 0.9 : 1.6) * hash(i, 4, 280)
    }
  })
  // First come, first up, by whichever ladder gets them out soonest.
  const near = (p: (typeof all)[number]) => p.start + Math.min(...LADDERS.map((_, l) => far(p.x, p.y, l))) / v.swim
  for (const p of [...all].sort((a, b) => near(a) - near(b))) {
    if (name === "leg" && (p.i === HER || p.i === DIVER)) {
      // She is still out there when it comes, and he stays dry until he is needed.
      plan.set(p.i, { ...p, out: p.i === HER ? p.out : 999, go: 999, on: 999, up: 999, l: 0, hurry })
      continue
    }
    const top = p.i > 19 && p.i < 60 || p.i > 79
    let best: { on: number; l: number; score: number } | null = null
    LADDERS.forEach((ladder, l) => {
      if (top && !ladder.tall) return
      let on = Math.max(free[l]!, p.start + far(p.x, p.y, l) / v.swim)
      for (const k of kept) if (k.l === l && on > k.from && on < k.to) on = k.to
      const score = on + (!top && ladder.tall ? 1.2 : 0)
      if (!best || score < best.score) best = { on, l, score }
    })
    const { on, l } = best!
    free[l] = on + v.next
    // With something out there they all go at once and crowd round. Otherwise there is no rush.
    plan.set(p.i, { ...p, on, l, hurry, go: hurry ? p.start : on - far(p.x, p.y, l) / v.swim, up: on + climbs(top, hurry) })
  }
  return plan
}

// Where they go after is `to`, which may be on the move.
const inLake = (c: Crowd, i: number, x: number, y: number, to: Spot, f: Frame): Spot | null => {
  const { name, t } = c.scene!
  const p = swimOf(i, name)
  if (t < p.out) return p.out > 99 ? null : { x, y, where: "deck", act: { cheer: ease(t, 0, 0.5) } }
  if (t < p.out + AIR) {
    const u = (t - p.out) / AIR, kind = hash(i, 5, 280)
    const at = arc(x, y, p.x, p.y, u, 9 + 6 * hash(i, 6, 280))
    // Bombs, flips and dives.
    return { ...at, where: "air", turn: kind > 0.66 ? (p.x > x ? 1 : -1) * TAU * smooth(u) : kind > 0.33 ? 0 : 0.5 * Math.sin(u * Math.PI), act: kind > 0.4 ? { tuck: Math.sin(Math.PI * clamp(u * 1.15)) } : { cheer: 1 } }
  }
  if (t < p.go) {
    // Right under, and up again.
    const wary = name === "swim" ? 0 : ease(t, HOME_AT[name]! - 2.5, HOME_AT[name]! - 1), still = 1 - ease(t, p.go - 1, p.go)
    return { x: p.x + 0.8 * Math.sin(f.drift * 0.7 + i) * still, y: p.y + 0.35 * Math.sin(Math.PI * f.sway + i) * still, where: "water", sink: under(t - p.out - AIR), act: { swim: 1 - wary, still: wary }, size: 1 + p.y * 0.012 }
  }
  return wayOut(p, to, t, f, i)
}
const under = (age: number) => 6.5 * (1 - ease(age, 0.35, 1.15))

// How wet each of them is, 0 to 1: soaked in the lake, then drying off, long after
// the scene is over.
const DRIES = 72 // beats
export const DRY = 30 + DRIES // beats after a scene until everybody is
const soaked = (name: Scene, t: number, i: number) => {
  let from = 999, out = 999
  if (i === 40) return 0 // the DJ stays with the records
  if (swims(name)) {
    const p = swimOf(i, name)
    from = p.out + AIR
    out = p.up
    if (name === "leg" && i === HER) out = SEATED - 1
    if (name === "leg" && i === DIVER) [from, out] = [FETCH[1], ABOARD]
  } else if (name === "cannonball") {
    if (i === 85) [from, out] = [8, BOMB.on + climbs(true, false)]
    // Those at the bow get what he sent up.
    else if (i === 8 || i === 7 || i === 66) return 0.7 * ease(t, 9.2, 10.2) * (1 - part(t, 11, 11 + DRIES))
  }
  return t < from ? 0 : 1 - part(t, out, out + DRIES) ** 1.5
}
export const wetOf = (c: Crowd, i: number) => c.damp.reduce((wet, past) => Math.max(wet, soaked(past.name, past.t, i)), c.scene ? soaked(c.scene.name, c.scene.t, i) : 0)

// ------------------------------------------------------------------- everybody

export const legOf = (c: Crowd, i: number): "gone" | "peg" | undefined => {
  if (i !== HER) return
  if (c.scene?.name === "leg" && c.scene.t > BITE) return "gone"
  return c.peg ? "peg" : undefined
}

// How frightened they all are.
export const nerve = (c: Crowd) => (c.scene?.name === "monster" ? during(c.scene.t, 4.6, 18.5, 1.2) : 0)

export const stage = (c: Crowd, i: number, x: number, y: number, f: Frame): Spot => {
  const home: Spot = { x, y, where: "deck" }
  if (!c.scene) return home
  const { name, t } = c.scene
  const dj = i === 40, top = isTop(y) && !dj

  if (name === "monster") {
    const scared = during(t, 4.6 + hash(i, 1, 281) * 0.8, 15.5 + 2.6 * hash(i, 2, 281), 1.1)
    // The DJ gets down behind the booth, with the record still going.
    if (dj) return { ...home, y: y + 3.1 * during(t, 5, 16.5, 0.8), act: { still: scared } }
    if (scared > 0.02) return { ...home, x: x + (i % 2 ? -1 : 1) * 0.9 * scared, act: { hug: scared, side: i % 2 ? -1 : 1 } }
    if (t > 15) return { ...home, act: { cheer: during(t, 18.5, LENGTH.monster - 1, 1) } }
    return home
  }
  if (dj) return home

  if (swims(name)) {
    if (name === "leg" && i === HER && t > BITE) return her(c, f)
    const then = afterwards(name, i, x, y, top, t, f)
    if (name === "leg" && i === DIVER) return t > FETCH[0] ? diver(x, y, then, t, f) : then
    return inLake(c, i, x, y, then, f) ?? then
  }

  if (name === "cannonball") {
    if (i === 85) return bomber(x, y, t, f)
    const look = during(t, 1.5, 8.6, 0.8)
    return { ...home, act: { point: look * (hash(i, 1, 282) > 0.4 ? 1 : 0), side: 1, cheer: during(t, 8.8, 14.8, 0.6) } }
  }

  if (name === "conga" && top) {
    // One long line round the top deck, a kick on every fourth beat.
    const n = [23, 20, 80, 21, 82, 22, 24, 81, 25, 84, 26, 83, 85].indexOf(i)
    if (n < 0) return home
    const join = during(t, 0.3 + n * 0.12, LENGTH.conga - 0.2, 2.6)
    const long = 41, s = loop(t * 1.7 + 41 - n * 4.7, 2 * long), front = s < long
    const px = front ? -30 + s : 11 - (s - long)
    const end = Math.min(s % long, long - (s % long))
    const beat = Math.floor(f.sway), kick = beat % 4 === 3 ? Math.sin(Math.PI * (f.sway - beat)) * (Math.floor(beat / 4) % 2 ? 1 : -1) : 0
    return { x: lerp(x, px, join), y: lerp(y, front ? TOP : TOP - 0.9 + 0.5 * (1 - clamp(end / 3)), join), where: "deck", flip: join > 0.5 && !front, act: { conga: join, kick: kick * join } }
  }

  if (name === "breaker" && top) {
    if (i === 81) return { ...home, gone: t > 1.2 && t < LENGTH.breaker - 1.2, x: lerp(x, MIDDLE, during(t, 0, LENGTH.breaker, 1.2)), act: { cheer: 1 } }
    // They make room, and egg him on.
    const open = during(t, 0, LENGTH.breaker, 1.6), off = x - MIDDLE, side = off < 0 ? -1 : 1
    const wide = 8.5 + Math.abs(off) * 0.62
    const freeze = during(t, 18.5, 22.5, 0.4)
    return { x: lerp(x, MIDDLE + side * wide, open), y: lerp(y, y - 0.4, open), where: "deck", act: { point: open * (1 - freeze) * (hash(i, 1, 283) > 0.45 ? 0.9 : 0), side: side > 0 ? -1 : 1, cheer: freeze } }
  }
  return home
}

// Once they are back at their place.
const afterwards = (name: Scene, i: number, x: number, y: number, top: boolean, t: number, f: Frame): Spot => {
  const home: Spot = { x, y, where: "deck" }
  if (name === "leg") return aroundHer(i, x, y, top, t, f)
  if (name === "swim") return { ...home, act: { cheer: 1 - ease(t, LENGTH.swim - 1.5, LENGTH.swim - 0.2) } }
  const watch = 1 - ease(t, 26, 27.5)
  return { ...home, act: { point: watch * (hash(i, 7, 280) > 0.35 ? 1 : 0), hug: watch * (hash(i, 7, 280) > 0.35 ? 0 : 1), side: 1, cheer: ease(t, 27, 28) * (1 - ease(t, LENGTH.shark - 1, LENGTH.shark)) } }
}

// Up on the canopy, a wave to the crowd, a run, and in.
const bomber = (x: number, y: number, t: number, f: Frame): Spot => {
  const roof = { x: 16, y: -29.6 }, edge = { x: 30.5, y: -28 }, splash = { x: 47, y: 8 }
  if (t < 0.4) return { x, y, where: "deck", act: { cheer: 1 } }
  if (t < 2) return { ...arc(x, y, roof.x, roof.y, part(t, 0.4, 2), 3), where: "air", act: { cheer: 1 } }
  if (t < 4) return { ...roof, where: "air", act: { cheer: 1 } }
  if (t < 5.5) {
    const u = part(t, 4, 5.5) ** 1.4, run = Math.sin(t * TAU * 1.5)
    return { x: lerp(roof.x, edge.x, u), y: lerp(roof.y, edge.y, u) - 0.9 * Math.sin(Math.PI * u), where: "air", act: { kick: run } }
  }
  if (t < 8) {
    const u = part(t, 5.5, 8)
    return { ...arc(edge.x, edge.y, splash.x, splash.y, u, 17), where: "air", turn: TAU * 2 * u, act: { tuck: Math.min(1, u * 5) } }
  }
  if (t < 9.2) return { ...splash, where: "water", gone: true }
  if (t < BOMB.go) return { ...splash, y: splash.y + 0.3 * Math.sin(Math.PI * f.sway) * (1 - ease(t, BOMB.go - 1, BOMB.go)), where: "water", sink: 1.4 + 6.6 * (1 - ease(t, 9.2, 10)), size: 1.1, act: { cheer: 1 } }
  return wayOut(BOMB, { x, y }, t, f, 85) ?? { x, y, where: "deck", act: { cheer: 1 - ease(t, LENGTH.cannonball - 1, LENGTH.cannonball) } }
}
// A long swim back round the bow, taking his time.
const BOMB: Way = { x: 47, y: 8, go: 12.6, on: 19.4, l: 3, hurry: false }

// The leg. She is out of the water before anyone has thought about it, sits on
// the deck like a queen, and gets up again.
const SEAT = { x: MIDDLE, y: TOP - 2.6 } // on the cooler
const POUR = [33.4, 36.8] as const, LIGHT = [37, 39.8] as const
const UP = 39.4 // she is on her foot again
const her = (c: Crowd, f: Frame): Spot => {
  const t = c.scene!.t, p = swimOf(HER, "leg")
  if (t < BITE + 1.6) {
    // Straight up out of the water, arms going, and back in.
    const u = part(t, BITE, BITE + 1.6)
    return { ...arc(p.x, p.y, p.x + 1, p.y, u, 13), where: "air", turn: 0.35 * Math.sin(u * TAU), act: { cheer: 1 } }
  }
  if (t < OUT[0]) return { x: p.x + 1, y: p.y, where: "water", sink: 4 * (1 - ease(t, BITE + 1.6, OUT[0])), act: { swim: 1 } }
  const up = wayOut({ x: p.x + 1, y: p.y, go: OUT[0], on: OUT[1], l: HERS, hurry: true, slow: SLOW }, SEAT, t, f, 0)
  if (up) return up
  if (t < UP) return { ...SEAT, where: "deck", act: { sit: ease(t, SEATED - 0.1, SEATED + 0.3) * (1 - ease(t, UP - 0.4, UP)) }, size: 1 + 0.16 * ease(t, SEATED, SEATED + 0.5) }
  const back = ease(t, LENGTH.leg - 2.5, LENGTH.leg - 0.2)
  return { x: lerp(SEAT.x, guestX(HER), back), y: lerp(SEAT.y, TOP, back), where: "deck", act: { cheer: 1 - back }, size: 1 + 0.16 * (1 - back) }
}
// In after it, and up again with it over his shoulder.
const diver = (x: number, y: number, to: Spot, t: number, f: Frame): Spot => {
  if (t < FETCH[1]) return { ...arc(x, y, LANDS.x, LANDS.y, part(t, FETCH[0], FETCH[1]), 8), where: "air", turn: 0.9 * Math.sin(Math.PI * part(t, FETCH[0], FETCH[1])), act: { cheer: 1 } }
  if (t < FETCH[2]) return { ...LANDS, where: "water", sink: under(t - FETCH[1]), act: { carry: 1 } }
  return wayOut({ ...LANDS, go: FETCH[2], on: FETCH[3], l: HIS, hurry: true, act: { carry: 1 } }, to, t, f, 0) ?? to
}
const guestX = (i: number) => -28.5 + (i - 20) * 6.1 + (hash(i - 20, 4, 244) - 0.5) * 1.6

// Where the leg is, and which way up.
export const legAt = (t: number, f: Frame): { x: number; y: number; turn: number; wet: boolean; side?: boolean } | null => {
  const p = swimOf(HER, "leg")
  if (t < BITE || t > LENGTH.leg - 0.4) return null
  if (t < 15.6) return { ...arc(p.x, p.y - 3, LANDS.x, LANDS.y, part(t, BITE, 15.6), 22), turn: (t - BITE) * 7, wet: false }
  if (t < FETCH[1] + 0.5) return { x: LANDS.x, y: LANDS.y + 0.3 * Math.sin(f.drift * 2), turn: Math.PI / 2 + 0.15 * Math.sin(f.drift * 2), wet: true }
  const home = -26 + 6.6 + (hash(1, 3, 244) - 0.5) * 2
  if (t < ABOARD) {
    // Held up out of the water, then slung across his back.
    const him = diver(home, TOP, { x: home, y: TOP, where: "deck" }, t, f), on = him.where === "side"
    const back = ease(t, FETCH[3] - 0.3, FETCH[3] + 0.5), wave = him.y - 7.4 + (him.sink ?? 0)
    return on || back > 0 ? { x: him.x + 0.3, y: lerp(wave, (on ? him.y : him.y + WAIST) - 5.2, back), turn: lerp(Math.PI / 2, 0.75, back), wet: false, side: on } : { x: him.x, y: wave, turn: Math.PI / 2, wet: false }
  }
  // Over everyone's heads, the length of the deck, tossed on every beat.
  const over = part(t, ABOARD, POUR[0]), rest = t > POUR[0], from = LADDERS[HIS].x
  const toss = Math.abs(Math.sin(Math.PI * f.sway)), rise = ease(t, ABOARD, ABOARD + 1)
  const x = rest ? home : lerp(from, home, over < 0.72 ? smooth(over / 0.72) : 1)
  return { x, y: lerp(TOP - 7.5, TOP - 10.4 - toss * (rest && t < UP ? 0.8 : 3), rise), turn: rest ? 0.35 * Math.sin(Math.PI * f.sway) : lerp(0.75, Math.PI / 2 + f.sway * Math.PI, rise), wet: false }
}

const aroundHer = (i: number, x: number, y: number, top: boolean, t: number, f: Frame): Spot => {
  const home: Spot = { x, y, where: "deck" }
  const rally = during(t, UP + 0.3, LENGTH.leg - 0.3, 0.8)
  if (!top) return { ...home, act: { cheer: Math.max(rally, 0.9 * during(t, ABOARD - 0.4, POUR[0] - 0.5)), offer: during(t, 13.6, 17.4) * (i % 3 === 0 ? 1 : 0), side: x < 0 ? 1 : -1 } }
  // Room for her in the middle.
  const near = during(t, SEATED - 3, LENGTH.leg - 0.5, 1.5), off = x - MIDDLE, side = off < 0 ? -1 : 1
  const aside = Math.abs(off) < 7 ? MIDDLE + side * (6.4 + Math.abs(off) * 0.4) : x
  const at = { ...home, x: lerp(x, aside, near) }
  if (i === POURER) {
    const w = during(t, POUR[0] - 1.4, POUR[1] + 1.2, 1.2)
    return { ...at, x: lerp(at.x, SEAT.x + 6.4, w), y: lerp(y, TOP, w), act: { pour: during(t, POUR[0], POUR[1], 0.5), side: -1, cheer: rally } }
  }
  if (i === SMOKER) {
    const w = during(t, LIGHT[0] - 1.6, LIGHT[1] + 1, 1.2)
    return { ...at, x: lerp(at.x, SEAT.x + 5.6, w), y: lerp(y, TOP + 0.1, w), act: { offer: during(t, LIGHT[0] - 0.2, LIGHT[1], 0.5), side: -1, cheer: rally } }
  }
  if (i === DIVER) return { ...at, x, act: { cheer: 0.9 * ease(t, 9.5, 10) * (1 - ease(t, 12.6, 13)), carry: ease(t, ABOARD, ABOARD + 0.2) * (1 - ease(t, LENGTH.leg - 1, LENGTH.leg)), point: during(t, 13, FETCH[0] + 0.4, 0.4), side: 1 } }
  const leg = legAt(t, f)
  const under = leg && t > ABOARD && t < POUR[0] ? clamp(1.4 - Math.abs(leg.x - at.x) / 5) : 0
  // Hands down to her as she comes up.
  const hand = Math.abs(aside - LADDERS[HERS].x) < 7 ? during(t, OUT[1] + 0.8, SEATED - 0.4, 0.6) : 0
  if (hand > 0) return { ...at, act: { offer: hand, side: at.x < LADDERS[HERS].x ? 1 : -1 } }
  return { ...at, act: { carry: under, cheer: Math.max(rally, 0.85 * during(t, ABOARD, POUR[0]) * (1 - under)), point: during(t, POUR[0], UP, 0.8) * (hash(i, 8, 280) > 0.5 ? 0.8 : 0), side: side > 0 ? -1 : 1 } }
}

// ------------------------------------------------------------------- the props

const drops = (g: Pen, f: Frame, x: number, y: number, age: number, size: number, seed: number) => {
  if (age < 0 || age > 2.4) return
  const n = Math.round(16 + size * 22)
  for (let i = 0; i < n; i++) {
    const a = hash(i, 1, seed), b = hash(i, 2, seed)
    const up = age * (7 + 7 * a) * size - age * age * (6.4 + 1.6 * b) * Math.sqrt(size), out = (hash(i, 3, seed) - 0.5) * age * 7 * size
    if (up < -0.6) continue
    dot(g, x + out + (b - 0.5) * 2.2 * size, y - up, (0.12 + 0.2 * b) * (0.8 + 0.4 * size), css(mix(f.hour.foam, WHITE, 0.4), 0.95 * clamp(1.5 - age * 0.62)))
  }
  g.strokeStyle = css(f.hour.foam, 0.8 * clamp(1 - age / 2.4))
  for (const lag of [0, 0.5]) {
    const r = Math.max(0, age - lag) * 3.6 * size
    if (r <= 0) continue
    g.lineWidth = 0.4
    g.beginPath()
    g.ellipse(x, y, r, r * 0.24, 0, 0, TAU)
    g.stroke()
  }
}

const ball = (g: Pen, { of, night }: Light, x: number, y: number, turn: number, r = 1.7) => {
  const dye: RGB[] = [[250, 246, 238], [236, 60, 80], [250, 246, 238], [64, 150, 230], [250, 246, 238], [250, 204, 66]]
  for (let i = 0; i < 6; i++) {
    shape(g, css(mix(of(dye[i]!), dye[i]!, night * 0.5)), (p) => {
      p.moveTo(x, y)
      p.arc(x, y, r, turn + (i * TAU) / 6, turn + ((i + 1) * TAU) / 6 + 0.05)
    })
  }
  dot(g, x - r * 0.35, y - r * 0.4, r * 0.24, css(WHITE, 0.6))
}

const flamingo = (g: Pen, { of, night }: Light, f: Frame, x: number, y: number, tilt = 0, flip = false) => {
  const pink = (k: number): RGB => mix(of([252, 118 + k * 40, 164 + k * 30]), [252, 118 + k * 40, 164 + k * 30], night * 0.45)
  g.save()
  g.translate(x, y)
  if (flip) g.scale(-1, 1)
  g.rotate(tilt)
  g.strokeStyle = css(f.hour.foam, 0.7)
  g.lineWidth = 0.3
  g.beginPath()
  g.ellipse(0, 0.9, 7.2, 1.3, 0, 0, TAU)
  g.stroke()
  shape(g, css(pink(-0.5)), (p) => p.ellipse(0, 0, 6.4, 2, 0, 0, TAU))
  shape(g, css(pink(0.4)), (p) => p.ellipse(0, -0.6, 6.2, 1.6, 0, 0, TAU))
  shape(g, css(pink(-0.7)), (p) => p.ellipse(0.2, -0.7, 3.6, 0.75, 0, 0, TAU))
  shape(g, css(pink(0.9)), (p) => {
    p.moveTo(-5.4, -0.9)
    p.quadraticCurveTo(-8.6, -2.6, -8.2, -4.4)
    p.quadraticCurveTo(-6, -4, -4.2, -1.6)
  })
  g.lineWidth = 1.5
  g.strokeStyle = css(pink(0.2))
  g.beginPath()
  g.moveTo(5, -0.6)
  g.bezierCurveTo(8.6, -2.4, 3.2, -6, 6.2, -8.6)
  g.stroke()
  dot(g, 6.6, -8.8, 1.25, css(pink(0.5)))
  limb(g, 0.8, css(of([250, 244, 236])), 7.4, -8.7, 8.5, -8)
  limb(g, 0.7, css(of([30, 26, 36])), 8.5, -8, 8.7, -7.2)
  dot(g, 6.8, -9.2, 0.24, css([24, 20, 30]))
  g.restore()
}

const fin = (g: Pen, l: Light, f: Frame, x: number, y: number, way: number, up = 1) => {
  if (up <= 0) return
  const c = mix(l.of([92, 108, 126]), f.hour.trough, 0.15)
  g.save()
  g.translate(x, y)
  g.scale(way, 1)
  g.beginPath()
  g.rect(-20, -20, 40, 20)
  g.clip()
  g.translate(0, (1 - up) * 7)
  shape(g, css(c), (p) => {
    p.moveTo(-3.4, 0.4)
    p.quadraticCurveTo(-0.6, -2, -1.7, -6.4)
    p.quadraticCurveTo(3.2, -4.6, 4, 0.4)
  })
  shape(g, css(mix(c, WHITE, 0.28)), (p) => {
    p.moveTo(-1.7, -6.4)
    p.quadraticCurveTo(3.2, -4.6, 4, 0.4)
    p.lineTo(2.9, 0.4)
    p.quadraticCurveTo(2, -3.8, -1.7, -6.4)
  })
  // And the tip of the tail.
  shape(g, css(c), (p) => {
    p.moveTo(-10.6, 0.4)
    p.quadraticCurveTo(-9.6, -1.6, -10.8, -3)
    p.quadraticCurveTo(-8.4, -1.8, -8.6, 0.4)
  })
  g.restore()
  g.strokeStyle = css(f.hour.foam, 0.85)
  g.lineWidth = 0.32
  for (const s of [1, 1.9]) {
    g.beginPath()
    g.moveTo(x + way * 4.6, y)
    g.quadraticCurveTo(x - way * 2 * s, y + 1.1 * s, x - way * 9 * s, y + 0.8 * s)
    g.stroke()
  }
}

// Up out of the water with its mouth open: all teeth, and rather pleased.
const shark = (g: Pen, l: Light, x: number, y: number, up: number, bite: number, way = 1) => {
  if (up <= 0) return
  const back = l.of([96, 116, 138]), belly = mix(l.of([236, 240, 244]), WHITE, 0.15), gum = l.of([206, 74, 92])
  g.save()
  g.translate(x, y)
  g.scale(way, 1)
  g.beginPath()
  g.rect(-30, -40, 60, 40)
  g.clip()
  g.translate(0, (1 - up) * 19)
  g.rotate(-0.16)
  const open = 1 - bite
  // Its throat and belly, then the back over them, then what is between the teeth.
  shape(g, css(belly), (p) => {
    p.moveTo(-3, -6)
    p.lineTo(1, -8)
    p.quadraticCurveTo(4.6, -8.4 + open * 2.4 - bite * 1.4, 8.6 + open * 1.2, -9.4 + open * 3.6 - bite * 3)
    p.quadraticCurveTo(9.8 + open, -7 + open * 3 - bite * 2, 7.6, -3.6 + open)
    p.quadraticCurveTo(5.4, 0, 5.6, 4)
    p.lineTo(-3, 4)
  })
  shape(g, css(gum), (p) => {
    p.moveTo(-1, -8.8)
    p.lineTo(6.4, -14.4)
    p.lineTo(8.4 + open * 1.2, -9 + open * 3.4 - bite * 3)
    p.quadraticCurveTo(4.4, -7.6 + open * 2.2 - bite * 1.4, -1, -7)
  })
  shape(g, css(back), (p) => {
    p.moveTo(-8.6, 4)
    p.quadraticCurveTo(-9.4, -7, -4, -13.4)
    p.quadraticCurveTo(-0.6, -17.4, 5.6, -18)
    p.quadraticCurveTo(8.4, -17.6, 7.2, -14.8)
    p.lineTo(-0.4, -9.6)
    p.quadraticCurveTo(-1.6, -8, 0.4, -6.6)
    p.quadraticCurveTo(2, -2, 1.4, 4)
  })
  g.fillStyle = css(WHITE)
  for (let i = 0; i < 6; i++) {
    const u = i / 5.6
    const ux = lerp(0.2, 6.6, u), uy = lerp(-10.2, -14.6, u), dx = lerp(0.6, 8.2 + open * 1.4, u), dy = lerp(-7.4, -8.6 + open * 3.2 - bite * 3, u)
    g.beginPath()
    g.moveTo(ux - 0.6, uy + 0.2)
    g.lineTo(ux + 0.75, uy - 0.5)
    g.lineTo(ux + 0.5, uy + 1.5)
    g.fill()
    g.beginPath()
    g.moveTo(dx - 0.6, dy + 0.1)
    g.lineTo(dx + 0.7, dy)
    g.lineTo(dx + 0.05, dy - 1.4)
    g.fill()
  }
  dot(g, 0.4, -13, 1.15, css(WHITE))
  dot(g, 0.75, -12.9, 0.58, css([20, 20, 30]))
  limb(g, 0.55, css(mix(back, [0, 0, 0], 0.35)), -0.9, -14.5, 1.5, -14.1)
  for (const s of [0, 1.3, 2.6]) limb(g, 0.24, css(mix(back, [0, 0, 0], 0.3)), -4.6 + s, -5, -4 + s, -1.6)
  g.restore()
}

const theLeg = (g: Pen, l: Light, x: number, y: number, turn: number) => {
  const skin = mix(l.of(SKIN[Math.floor(hash(HER, 6, 240) * SKIN.length)]!), SKIN[Math.floor(hash(HER, 6, 240) * SKIN.length)]!, l.night * 0.6)
  g.save()
  g.translate(x, y)
  g.rotate(turn)
  // In a striped stocking and a red shoe, so that there is no mistaking it.
  g.scale(1.95, 1.95)
  const own = (v: RGB) => css(mix(l.of(v), v, 0.2 + 0.5 * l.night))
  limb(g, 1.15, css([20, 14, 32], 0.55), 0, -2.1, 0.5, -0.1, 0.1, 1.9, 0.9, 2.2)
  limb(g, 0.82, css(skin), 0, -2.1, 0.44, -0.4)
  for (let i = 0; i < 7; i++) {
    const a = i / 7, b = (i + 1) / 7, x = (u: number) => lerp(0.5, 0.1, u), yy = (u: number) => lerp(-0.5, 1.9, u)
    limb(g, lerp(0.78, 0.6, a), own(i % 2 ? [250, 246, 240] : [240, 78, 140]), x(a), yy(a), x(b), yy(b))
  }
  limb(g, 0.5, own([226, 36, 60]), 0.05, 1.95, 1, 2.3)
  limb(g, 0.22, own([226, 36, 60]), -0.1, 1.9, -0.18, 2.5)
  dot(g, -0.02, -2.25, 0.5, own([250, 246, 240]))
  g.restore()
}

// Lettering, five rows to a letter.
const FONT: Record<string, string> = { B: "110101110101110", O: "111101101101111", C: "111100100100111", H: "101101111101101", M: "101111111101101", P: "111101111100100", "!": "010010010000010" }
const word = (g: Pen, text: string, x: number, y: number, s: number, c: string, edge: string) => {
  const long = text.length * 4 - 1
  for (const [grow, color] of [[0.42, edge], [0, c]] as const) {
    g.fillStyle = color
    ;[...text].forEach((l, n) => {
      for (let i = 0; i < 15; i++) if (FONT[l]?.[i] === "1") g.fillRect(x + (n * 4 + (i % 3) - long / 2) * s - grow * s, y + Math.floor(i / 3) * s - grow * s, s * (1 + 2 * grow) + 0.02, s * (1 + 2 * grow) + 0.02)
    })
  }
}

const star = (g: Pen, x: number, y: number, r: number, c: string, turn = 0) =>
  shape(g, c, (p) => {
    for (let i = 0; i < 18; i++) {
      const a = turn + (i * TAU) / 18, d = i % 2 ? r * 0.62 : r * (0.9 + 0.2 * ((i * 7) % 3))
      p.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d)
    }
  })

const fireworks = (g: Pen, l: Light, from: number, t: number, seed: number) => {
  for (let n = 0; n < 5; n++) {
    // One goes up every beat and a bit, five in the air at a time.
    const k = Math.floor((t - from) / 1.25) - n
    if (k < 0) continue
    const age = t - from - k * 1.25, x = -66 + 132 * hash(k, 1, seed), y = -52 - 18 * hash(k, 2, seed)
    if (age < 1) {
      const u = 1 - (1 - age) ** 2
      for (let i = 0; i < 4; i++) box(g, x - 0.2, lerp(-20, y, u) + i * 1.5, 0.4, 1, css([255, 226, 170], 0.7 - i * 0.16))
      continue
    }
    const u = (age - 1) / 5.2
    if (u > 1) continue
    const c = l.hue(k * 2), out = 1 - (1 - Math.min(1, u * 1.5)) ** 3
    if (u < 0.09) dot(g, x, y, 4.6 * (1 - u * 8), css(mix(c, WHITE, 0.6), 0.45))
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * TAU + k, d = (i % 2 ? 13 : 8) * out
      for (let q = 0; q < 2; q++) {
        const v = d * (1 - q * 0.13)
        box(g, x + Math.cos(a) * v - 0.4, y + Math.sin(a) * v * 0.94 + u * u * 9 - 0.4, 0.84, 0.84, css(mix(c, WHITE, q ? 0 : 0.45), (1 - u) ** 1.3 * (q ? 0.5 : 1)))
      }
    }
  }
}

// Something very old and very long, that has been listening the whole time.
const monster = (g: Pen, l: Light, f: Frame, t: number) => {
  const up = ease(t, 2.4, 7) * (1 - ease(t, 39, 43.4))
  if (up <= 0) return
  const { of, night } = l
  const dye = (v: RGB, k = 0.2) => css(mix(of(v), v, night * k + 0.08))
  const skin: RGB = [66, 148, 118], dark: RGB = [38, 96, 88], pale: RGB = [186, 220, 150]
  const nods = during(t, 13.6, 18.4, 0.6), dance = during(t, 18, 39.5, 1.6)
  const beat = Math.sin(Math.PI * f.sway), bob = Math.abs(Math.cos(Math.PI * f.sway))
  const sink = (1 - up) * 78
  const breathe = Math.sin(f.drift * 1.2) * (1 - dance)
  const root = { x: -21, y: 4 }
  const head = { x: -15 + dance * beat * 12 + breathe * 0.8, y: -57 + nods * bob * 6 + dance * bob * 7 + breathe * 0.7 }
  const mid = { x: -34 - dance * beat * 9, y: -30 }
  g.save()
  g.beginPath()
  g.rect(-90, -90, 180, 90.4)
  g.clip()
  g.translate(0, sink)
  // Its back, either side of the boat, and flippers that come up to dance.
  for (const [x, r] of [[-49, 9], [44, 8], [58, 5.6]] as const) {
    const lift = dance * Math.max(0, Math.sin(Math.PI * f.sway + x)) * 3
    shape(g, dye(dark), (p) => p.ellipse(x, 3 - lift, r, r * 0.95, 0, Math.PI, TAU))
    shape(g, dye(skin), (p) => p.ellipse(x - 0.8, 3 - lift, r * 0.8, r * 0.8, 0, Math.PI, TAU))
    for (let i = -1; i < 2; i++) shape(g, dye(pale), (p) => {
      const a = x + i * r * 0.5, h = 3 - lift - Math.sqrt(1 - (i * 0.5) ** 2) * r * 0.95
      p.moveTo(a - 1.2, h + 0.5)
      p.lineTo(a, h - 2)
      p.lineTo(a + 1.2, h + 0.5)
    })
  }
  if (dance > 0) for (const s of [-1, 1]) {
    const x = s < 0 ? -63 : 69, a = s * 0.06 + 0.36 * beat
    g.save()
    g.translate(x, 6 + (1 - dance) * 26)
    g.rotate(a)
    shape(g, dye(dark), (p) => {
      p.moveTo(-3.2, 4)
      p.quadraticCurveTo(-5.6, -11, 0, -22)
      p.quadraticCurveTo(6, -12, 3.2, 4)
    })
    shape(g, dye(skin), (p) => {
      p.moveTo(-2, 4)
      p.quadraticCurveTo(-3.6, -10, 0, -19.6)
      p.quadraticCurveTo(3.4, -11, 1.6, 4)
    })
    g.restore()
  }
  // The neck, thick at the water and thin at the top.
  const at = (u: number) => ({ x: (1 - u) ** 2 * root.x + 2 * u * (1 - u) * mid.x + u * u * head.x, y: (1 - u) ** 2 * root.y + 2 * u * (1 - u) * mid.y + u * u * head.y })
  for (const [grow, c, off] of [[0.9, dark, 0], [0, skin, -0.3], [-2.3, pale, 2.5]] as const) {
    g.strokeStyle = dye(c)
    for (let i = 0; i < 26; i++) {
      const a = at(i / 26), b = at((i + 1.3) / 26)
      g.lineWidth = lerp(10.4, 6.2, i / 26) + grow * 1.1
      g.beginPath()
      g.moveTo(a.x + off, a.y)
      g.lineTo(b.x + off, b.y)
      g.stroke()
    }
  }
  for (let i = 1; i < 12; i++) {
    const q = at(i / 12)
    limb(g, 0.3, dye([140, 184, 118]), q.x + 0.8, q.y, q.x + lerp(4.6, 2.6, i / 12), q.y + 0.4)
    shape(g, dye(pale), (p) => {
      const x = q.x - lerp(5.4, 3.2, i / 12)
      p.moveTo(x + 0.6, q.y - 1.5)
      p.lineTo(x - 1.9, q.y - 0.6)
      p.lineTo(x + 0.6, q.y + 1.5)
    })
  }
  for (let i = 0; i < 9; i++) {
    const q = at(0.12 + i * 0.09)
    dot(g, q.x - 2 + (i % 2) * 1.7, q.y, 0.75 + 0.3 * (i % 3), dye(dark))
  }
  // The head, tipped to look down at them.
  g.translate(head.x, head.y)
  g.rotate(0.12 + 0.34 * nods * bob + 0.2 * dance * beat + 0.1 * (1 - nods) * (1 - dance))
  for (const s of [-1.6, 2.2]) {
    limb(g, 1, dye(dark), s, -4, s - 0.9, -8)
    dot(g, s - 1, -8.4, 1.15, dye(pale))
  }
  shape(g, dye(dark), (p) => p.ellipse(3.4, 0.2, 9.6, 5.6, 0.1, 0, TAU))
  shape(g, dye(skin), (p) => p.ellipse(3.2, -0.3, 9, 5, 0.1, 0, TAU))
  shape(g, dye(pale), (p) => p.ellipse(6.6, 2.4, 5.4, 2.4, 0.12, 0, TAU))
  const glad = Math.max(nods * 0.4, dance)
  if (dance > 0.4) shape(g, dye([150, 44, 62]), (p) => {
    p.moveTo(3, 2)
    p.quadraticCurveTo(7.6, 2.6, 11.6, 1.6)
    p.quadraticCurveTo(8.6, 2.6 + 3.4 * bob + 1, 3, 2)
  })
  else {
    g.strokeStyle = dye(dark)
    g.lineWidth = 0.55
    g.beginPath()
    g.moveTo(2.4, 2.4 - glad)
    g.quadraticCurveTo(7, 2.6 + glad * 2, 11.8, 1.8 - glad)
    g.stroke()
  }
  for (const u of [10, 11.4]) dot(g, u, -1.6 + (u - 10) * 0.2, 0.36, dye(dark))
  // Two big eyes that blink, and look from one end of the boat to the other.
  const blink = loop(f.drift, 3.4) < 0.14 ? 0.12 : 1, look = Math.sin(f.drift * 0.8) * (1 - dance)
  for (const u of [0.4, 4.8]) {
    shape(g, dye(dark), (p) => p.ellipse(u, -3.4, 2.5, 2.5, 0, 0, TAU))
    shape(g, css(mix(of([255, 250, 224]), [255, 250, 224], 0.55)), (p) => p.ellipse(u, -3.4, 2.05, 2.05 * blink, 0, 0, TAU))
    if (blink > 0.5) {
      dot(g, u + 0.5 + look * 0.6, -2.8, 1.05, css([18, 22, 34]))
      dot(g, u + 0.85 + look * 0.6, -3.25, 0.34, css(WHITE))
    }
  }
  g.restore()
  // The lake runs off it and round it.
  for (const x of [-22, -49, 44, 58]) {
    g.strokeStyle = css(f.hour.foam, 0.75 * up)
    g.lineWidth = 0.42
    for (const r of [7, 9.6]) {
      g.beginPath()
      g.ellipse(x, 2, r + Math.sin(f.drift * 3 + x + r) * 0.6, r * 0.16, 0, 0, TAU)
      g.stroke()
    }
  }
}

// A windmill, a headspin, flares and a freeze.
const breaker = (g: Pen, l: Light, f: Frame, t: number) => {
  if (t <= 1.2 || t >= LENGTH.breaker - 1.2) return
  const seen = (v: RGB) => css(mix(l.of(v), mix(v, l.hue(Math.floor(f.sway)), 0.2 * l.on), l.night * 0.85))
  const skin = seen([176, 116, 84]), shirt = seen([250, 210, 60]), pants = seen([64, 90, 190]), shoe = seen([250, 246, 240]), cap = seen([226, 52, 72])
  const spin = f.sway * Math.PI * 1.5
  g.save()
  g.translate(MIDDLE, TOP + 0.2)
  g.scale(1.22, 1.22)
  const leg = (hx: number, hy: number, kx: number, ky: number, fx: number, fy: number) => {
    limb(g, 0.9, pants, hx, hy, kx, ky)
    limb(g, 0.76, pants, kx, ky, fx, fy)
    limb(g, 0.72, shoe, fx, fy, fx + (fx > kx ? 0.5 : -0.5), fy)
  }
  const head = (x: number, y: number, down = false) => {
    dot(g, x, y, 0.9, skin)
    shape(g, cap, (p) => p.arc(x, y + (down ? 0.12 : -0.12), 0.96, down ? 0 : Math.PI, down ? Math.PI : TAU))
    limb(g, 0.34, cap, x, y + (down ? 0.2 : -0.2), x + 1.5, y + (down ? 0.3 : -0.3))
  }
  if (t < 4) {
    // Top rock: a cross step, and down.
    const s = Math.sin(Math.PI * f.sway), low = ease(t, 3, 4) * 2
    leg(0, -4 + low, 0.9 + s, -2, 1.5 * s, -0.3)
    leg(0, -4 + low, -0.9 + s * 0.4, -2, -1.4 * s, -0.3)
    limb(g, 1.5, shirt, 0, -4.2 + low, 0.3 * s, -6.4 + low)
    limb(g, 0.55, skin, 0.6, -6.4 + low, 2 * s, -5 + low, 2.6 * s, -6.6 + low)
    limb(g, 0.55, skin, -0.6, -6.4 + low, -2 * s, -5.2 + low, -0.6 * s, -4.6 + low)
    head(0.3 * s, -7.7 + low)
  } else if (t < 10 || (t >= 15 && t < 19)) {
    // On the shoulders with the legs swinging round.
    const flare = t >= 15, h = flare ? -2.3 : -1.1
    const x = Math.cos(spin), y = Math.sin(spin)
    leg(0.8, h, 0.8 + 2 * x, h - 1.4 - 0.7 * Math.abs(y), 0.8 + 4.2 * x, h - 2.2 - 1.5 * y)
    leg(0.8, h, 0.8 - 1.7 * x, h - 1.6 + 0.5 * Math.abs(y), 0.8 - 4 * x, h - 2 + 1.5 * y)
    limb(g, 1.5, shirt, 0.8, h, -1.7, flare ? -2.9 : -0.9)
    limb(g, 0.55, skin, -1.6, flare ? -2.8 : -1, -2.2, -0.1)
    limb(g, 0.55, skin, -1.2, flare ? -2.8 : -1.2, flare ? 0.4 : -2.8 + y, flare ? -0.1 : -2.4)
    head(-3, flare ? -3.4 : -0.9)
  } else if (t < 15) {
    // On his head, legs out like a propeller.
    const x = Math.cos(spin * 1.6)
    head(0, -0.9, true)
    limb(g, 0.55, skin, 0.4, -1.9, 1.9, -1.2, 1.6, -0.1)
    limb(g, 0.55, skin, -0.4, -1.9, -1.9, -1.2, -1.6, -0.1)
    limb(g, 1.5, shirt, 0, -2.1, 0, -4.4)
    leg(0.2, -4.6, 1.8 * x, -6.2, 4.4 * x, -6.6)
    leg(-0.2, -4.6, -1.8 * x, -6.4, -4.2 * x, -7.2)
  } else {
    // And holds it, on one hand.
    const shake = Math.sin(f.drift * 20) * 0.06
    limb(g, 0.62, skin, -0.4 + shake, -2.9, -0.9, -1.4, -0.4, -0.1)
    limb(g, 0.55, skin, 0.2, -3.2, 1.6, -3.9, 0.9, -4.9)
    limb(g, 1.5, shirt, -0.3 + shake, -3, 1.2 + shake, -4.9)
    head(-1.7 + shake, -2.6, true)
    leg(1.2, -5, 2.6, -6.6, 0.6 + shake, -7.6)
    leg(1.2, -5, 3.4, -4.9, 4.4 + shake, -6.9)
  }
  g.restore()
}

// On the top deck, behind the crowd: a light on whoever has the floor, and what
// they have it on.
export const floor = (g: Pen, l: Light, c: Crowd) => {
  const s = c.scene
  const w = s?.name === "breaker" ? during(s.t, 0.6, LENGTH.breaker - 0.4) : s?.name === "leg" ? during(s.t, SEATED - 2, LENGTH.leg - 0.6) : 0
  if (w <= 0) return
  const cone = g.createLinearGradient(0, -31, 0, TOP)
  const warm: RGB = [255, 240, 196], strong = w * (0.16 + 0.3 * l.night)
  cone.addColorStop(0, css(warm, 0.55 * strong))
  cone.addColorStop(1, css(warm, 0.9 * strong))
  shape(g, cone, (p) => {
    p.moveTo(MIDDLE - 1, -31)
    p.lineTo(MIDDLE - 7.4, TOP)
    p.lineTo(MIDDLE + 7.4, TOP)
    p.lineTo(MIDDLE + 1, -31)
  })
  if (s!.name === "breaker") {
    box(g, MIDDLE - 7, TOP - 0.45, 14, 0.5, css(l.of([206, 160, 104]), w))
    return
  }
  const box1 = (x: number, y: number, a: number, b: number, v: RGB) => box(g, x, y, a, b, css(mix(l.of(v), v, l.night * 0.45), w))
  box1(MIDDLE - 3, TOP - 2.7, 5.4, 2.8, [48, 112, 206])
  box1(MIDDLE - 3.3, TOP - 3.2, 6, 0.8, [250, 246, 240])
  box1(MIDDLE - 1.2, TOP - 1.7, 1.8, 0.7, [250, 246, 240])
}

// Over the side, once somebody will want one: thrown down, and hauled up after.
export const ladders = (g: Pen, l: Light, f: Frame, c: Crowd) => {
  const s = c.scene
  if (!s || !(swims(s.name) || s.name === "cannonball")) return
  const down = s.name === "cannonball" ? 12.5 : HOME_AT[s.name]! - 3.5, last = s.name === "leg" ? ABOARD + 1.5 : LENGTH[s.name] - 2.2
  LADDERS.forEach((ladder, n) => {
    if (s.name === "cannonball" && n !== BOMB.l) return
    const t = s.t - down - n * 0.22, fall = part(t, 0, 1) ** 1.7 * (1 - ease(s.t, last, last + 1.6))
    if (fall <= 0) return
    const top = ladder.tall ? -19.2 : -8.7, end = lerp(top, FOOT - 0.4, fall), kick = t < 2.5 ? Math.sin(t * 9) * 0.8 * Math.exp(-t * 1.6) : 0
    const x = (y: number) => ladder.x + (kick + 0.1 * Math.sin(f.drift * 1.6 + n)) * ((y - top) / 20)
    const rope = css(mix(l.of([246, 226, 178]), [246, 226, 178], l.night * 0.5)), wood = css(mix(l.of([204, 136, 74]), [204, 136, 74], l.night * 0.5)), shade = css([24, 16, 36], 0.3)
    for (const e of [-1.3, 1.3]) limb(g, 0.55, shade, x(top) + e + 0.35, top + 0.4, x(end) + e + 0.35, end)
    for (let y = top + 1.5; y < end; y += 1.5) limb(g, 0.52, wood, x(y) - 1.5, y, x(y) + 1.5, y)
    for (const e of [-1.3, 1.3]) limb(g, 0.34, rope, x(top) + e, top, x(end) + e, end)
    // Its hooks, over the rail.
    for (const e of [-1.3, 1.3]) limb(g, 0.5, css(l.of([84, 80, 100])), x(top) + e, top + 0.9, x(top) + e, top - 0.1)
  })
}

// Behind the boat.
export const behind = (g: Pen, f: Frame, l: Light, c: Crowd) => {
  if (c.scene?.name !== "monster") return
  const { t } = c.scene
  if (t > 19 && t < 42) fireworks(g, l, 19, t, 291)
  monster(g, l, f, t)
  // Bubbles first.
  if (t < 6) for (let i = 0; i < 26; i++) {
    const age = loop(f.drift * 1.4 + hash(i, 1, 292), 1), x = -22 + (hash(i, 2, 292) - 0.5) * 26 * ease(t, 0, 3)
    g.strokeStyle = css(f.hour.foam, 0.9 * (1 - age))
    g.lineWidth = 0.26
    g.beginPath()
    g.arc(x, 1.5 - age * 3, (0.3 + hash(i, 3, 292)) * (0.4 + age), 0, TAU)
    g.stroke()
  }
}

// In front of it, with those who are off the boat among it, by how near they are.
// A third of it at a time, since there can be thirty people in the lake.
export function* ahead(g: Pen, f: Frame, l: Light, c: Crowd, people: { y: number; draw: () => void }[]): Generator<void> {
  const things = [...people]
  const s = c.scene
  const add = (y: number, draw: () => void) => things.push({ y, draw })
  if (s && swims(s.name)) {
    const { t, name } = s
    // Every splash, in and out.
    for (const i of ALL) {
      const p = swimOf(i, name)
      const small = 0.62 + 0.3 * hash(i, 9, 280)
      if (t > p.out + AIR && t < p.out + AIR + 2.4) add(p.y + 0.1, () => drops(g, f, p.x, p.y, (t - p.out - AIR) * 0.9, small, 300 + i))
      if (t > p.on + 0.1 && t < p.on + 2) add(FOOT + 0.1, () => drops(g, f, LADDERS[p.l]!.x, FOOT, (t - p.on - 0.1) * 1.1, small * 0.5, 340 + i))
    }
    const end = LENGTH[name]
    if (name !== "leg") {
      // The flamingo is thrown in, and has the time of its life until it doesn't.
      const taken = name === "shark" ? ease(t, 18.4, 19) : 0
      const inn = arc(6, TOP, FLAMINGO.x, FLAMINGO.y, part(t, 1, 3.2), 12)
      const off = name === "shark" ? Math.max(0, t - 19) ** 1.8 * 1.7 : 0
      const gone = name === "swim" ? ease(t, end - 4, end - 1) * 70 : 0
      const x = (t < 3.2 ? inn.x : FLAMINGO.x + Math.sin(f.drift * 0.6) * 1.2) + off + gone, y = t < 3.2 ? inn.y : FLAMINGO.y + 0.4 * Math.sin(Math.PI * f.sway)
      if (t > 1 && x < 96) add(FLAMINGO.y + 0.2, () => flamingo(g, l, f, x, y, 0.06 * Math.sin(Math.PI * f.sway) - 0.42 * taken, name === "shark"))
      for (let i = 0; i < 3; i++) {
        if (t < 2 + i) continue
        // Batted about from one to the next, a beat and a half in the air.
        const hop = t / 1.5 + i * 0.4, n = Math.floor(hop), u = hop - n, away = Math.max(0, t - (HOME_AT[name]! + 3)) * 6 * (i % 2 ? 1 : -1)
        const x0 = -38 + 60 * hash(n, i, 285), x1 = -38 + 60 * hash(n + 1, i, 285), q = arc(x0, 4, x1, 4, u, 9 + 4 * i)
        if (Math.abs(q.x + away) < 74) add(4 + i * 3, () => ball(g, l, q.x + away, q.y + i * 3, f.sway * 2 + i))
      }
    }
    if (name === "shark") {
      if (t > 7 && t < 17.6) {
        // Round and round, and a little closer.
        const a = Math.PI + (t - 7) * 0.72, near = 1 - 0.25 * ease(t, 9, 16)
        const x = lerp(-90, Math.cos(a) * 58 * near, ease(t, 7, 9)), y = 11 + Math.sin(a) * 8.5 * near
        add(y, () => fin(g, l, f, x, y, -Math.sin(a) > 0 ? 1 : t < 9 ? 1 : -1, Math.min(ease(t, 7, 8), 1 - ease(t, 16.8, 17.6))))
      }
      if (t > 17.8 && t < 20.2) {
        add(FLAMINGO.y + 0.4, () => shark(g, l, FLAMINGO.x - 7, FLAMINGO.y + 1, during(t, 17.8, 20.2, 0.6), ease(t, 18.5, 18.75)))
        add(FLAMINGO.y + 0.5, () => drops(g, f, FLAMINGO.x - 3, FLAMINGO.y + 1, t - 17.9, 1.5, 390))
        if (t > 18.5 && t < 20) add(40, () => bang(g, FLAMINGO.x + 4, -7, t - 18.5))
      }
      if (t > 19.6) {
        const x = FLAMINGO.x + 10 + Math.max(0, t - 19) ** 1.8 * 1.7
        if (x < 90) add(FLAMINGO.y + 0.6, () => fin(g, l, f, x + 5, FLAMINGO.y + 1.4, 1, ease(t, 19.6, 20.2)))
      }
    }
    if (name === "leg") {
      const p = swimOf(HER, name)
      if (t > 6.4 && t < 12.9) {
        const a = Math.PI + (t - 6.4) * 0.7, in1 = ease(t, 11.4, 12.8)
        const x = lerp(lerp(-88, Math.cos(a) * 56, ease(t, 6.4, 8.4)), p.x - 9, in1), y = lerp(10 + Math.sin(a) * 8.5, p.y + 1, in1)
        add(y, () => fin(g, l, f, x, y, in1 > 0.02 ? (x < p.x ? 1 : -1) : -Math.sin(a) > 0 || t < 8.4 ? 1 : -1, Math.min(ease(t, 6.4, 7.4), 1 - ease(t, 12.5, 12.9))))
      }
      if (t > 12.6 && t < 14.8) {
        add(p.y + 0.6, () => shark(g, l, p.x - 6, p.y + 2, during(t, 12.6, 14.8, 0.45), ease(t, 12.95, 13.1)))
        add(p.y + 0.7, () => drops(g, f, p.x, p.y + 2, t - 12.7, 1.4, 391))
        if (t > 13 && t < 14.6) add(40, () => bang(g, p.x + 15, -1, t - 13))
      }
      if (t > 14.8 && t < 20) {
        const x = p.x - 10 - (t - 14.8) ** 1.6 * 7
        if (x > -88) add(p.y + 2, () => fin(g, l, f, x, p.y + 3, -1, ease(t, 14.8, 15.4)))
      }
      if (t > 15.6 && t < 17) add(9.2, () => drops(g, f, LANDS.x, LANDS.y, t - 15.6, 0.7, 392))
      if (t > FETCH[1] && t < FETCH[1] + 2.2) add(9.3, () => drops(g, f, LANDS.x, LANDS.y, t - FETCH[1], 0.9, 393))
      if (t > BITE + 1.6 && t < BITE + 3.6) add(p.y + 0.2, () => drops(g, f, p.x + 1, p.y, t - BITE - 1.6, 0.7, 394))
      for (const [on, l] of [[OUT[1], HERS], [FETCH[3], HIS]] as const) if (t > on && t < on + 2) add(FOOT + 0.1, () => drops(g, f, LADDERS[l].x, FOOT, t - on, 0.4, 397))
      const leg = legAt(t, f)
      if (leg) add(leg.wet ? 9 : leg.side ? FOOT : 30, () => {
        if (!leg.wet) return theLeg(g, l, leg.x, leg.y, leg.turn)
        theLeg(g, l, leg.x, leg.y, leg.turn)
        g.strokeStyle = css(f.hour.foam, 0.8)
        g.lineWidth = 0.3
        g.beginPath()
        g.ellipse(leg.x, leg.y + 0.7, 5, 0.9, 0, 0, TAU)
        g.stroke()
      })
      // A drink for the stump, then the cigar, with a hiss.
      const stump = { x: SEAT.x + 1.5, y: SEAT.y - 0.4 }
      if (t > POUR[0] + 0.3 && t < POUR[1]) add(31, () => {
        const w = during(t, POUR[0] + 0.3, POUR[1], 0.3), top = { x: stump.x + 1, y: stump.y - 5 }
        limb(g, 0.75, css(l.of([44, 104, 66])), top.x + 2, top.y - 0.9, top.x + 0.7, top.y - 0.2)
        limb(g, 0.4, css(l.of([44, 104, 66])), top.x + 0.6, top.y - 0.15, top.x, top.y + 0.15)
        for (let i = 0; i < 26; i++) {
          const age = loop(f.drift * 2.6 + i / 26, 1)
          dot(g, top.x - age * 0.9 + (hash(i, 1, 286) - 0.5) * 0.5 * age, top.y + 0.3 + 4.6 * age * age, 0.22 + 0.16 * hash(i, 2, 286), css(mix(l.of([255, 214, 120]), [255, 230, 160], l.night * 0.7), w))
        }
        for (let i = 0; i < 8; i++) {
          const age = loop(f.drift * 2.2 + i / 8, 1)
          dot(g, stump.x + (hash(i, 3, 286) - 0.5) * 5 * age, stump.y - age * 1.6 + age * age * 2.4, 0.2, css([255, 240, 200], w * (1 - age)))
        }
      })
      if (t > LIGHT[0] - 0.4 && t < LIGHT[1] + 1.4) add(32, () => {
        const w = during(t, LIGHT[0] - 0.4, LIGHT[1], 0.7), reach = ease(t, LIGHT[0] + 0.3, LIGHT[0] + 1.1)
        const tip = { x: lerp(stump.x + 2.8, stump.x + 0.5, reach), y: lerp(stump.y - 1.6, stump.y, reach) }
        if (w > 0) {
          limb(g, 0.5, css(l.of([116, 68, 40]), w), tip.x + 0.3, tip.y - 0.1, tip.x + 2, tip.y - 0.7)
          dot(g, tip.x, tip.y, 1.3, css([255, 120, 40], 0.45 * w))
          dot(g, tip.x, tip.y, 0.36, css([255, 214, 130], w))
        }
        const puff = t - LIGHT[0] - 1.1
        if (puff > 0) for (let i = 0; i < 9; i++) dot(g, stump.x + (hash(i, 1, 287) - 0.5) * (1 + puff * 2.6), stump.y - puff * (1.6 + 1.5 * hash(i, 2, 287)), (0.5 + 0.5 * hash(i, 3, 287)) * (0.6 + puff * 0.5), css(mix(l.of([238, 236, 240]), [220, 224, 236], l.night), 0.7 * clamp(1 - puff / 2.6)))
        if (puff > 0 && puff < 0.7) star(g, stump.x, stump.y, 2.2 * (1 - puff), css([255, 236, 150], 0.9), f.sway)
      })
      if (t > UP + 0.2) {
        fireworks(g, l, UP + 0.2, Math.min(t, LENGTH.leg), 293)
        confetti(g, l, t - UP - 0.2, 294)
      }
    }
  }
  if (s?.name === "cannonball") {
    const { t } = s
    if (t > 8 && t < 12) {
      add(8.2, () => {
        drops(g, f, 47, 8, t - 8, 2, 395)
        const u = (t - 8) / 1.7
        if (u < 1) {
          // A column of water, with the rim of the crown round it.
          const wash = mix(f.hour.foam, WHITE, 0.5), high = 36 * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.08))
          for (let q = 0; q < 11; q++) {
            const v = q / 10 - 0.5, lean = v * (15 + 15 * u), tall = high * (1 - 1.5 * v * v) * (0.72 + 0.28 * hash(q, 1, 288)), wide = 2.6 * (1 - u * 0.5)
            shape(g, css(wash, 0.62 * (1 - u * 0.6)), (p) => {
              p.moveTo(47 + v * 6 - wide, 8.4)
              p.quadraticCurveTo(47 + v * 7 - wide * 0.5, 8 - tall * 0.6, 47 + lean * 0.7, 8 - tall)
              p.quadraticCurveTo(47 + v * 7 + wide * 0.6, 8 - tall * 0.55, 47 + v * 6 + wide, 8.4)
            })
            for (let d = 0; d < 4; d++) dot(g, 47 + lean * (0.75 + d * 0.13), 8 - tall * (1.02 + d * 0.06) + d * d * u * 1.4, 0.42 - d * 0.07, css(wash, 0.9 * (1 - u * 0.5)))
          }
        }
      })
    }
    // It rains on the bow.
    if (t > 8.6 && t < 11.4) for (let i = 0; i < 40; i++) {
      const age = (t - 8.6) * 0.9 - hash(i, 1, 289) * 0.7
      if (age < 0 || age > 1.5) continue
      const x = 47 - age * (14 + 26 * hash(i, 2, 289)), y = 8 - 40 * age * (1.45 - age) - 6
      box(g, x, y, 0.4, 0.9, css(mix(f.hour.foam, WHITE, 0.4), 0.85))
    }
    if (t > BOMB.on && t < BOMB.on + 2) add(FOOT + 0.1, () => drops(g, f, LADDERS[BOMB.l]!.x, FOOT, t - BOMB.on, 0.5, 396))
  }
  if (s?.name === "breaker") add(-8, () => breaker(g, l, f, s.t))
  things.sort((p, q) => p.y - q.y)
  for (let n = 0; n < 3; n++) {
    for (const q of things.slice(Math.floor((n * things.length) / 3), Math.floor(((n + 1) * things.length) / 3))) q.draw()
    if (n < 2) yield
  }

  if (c.boo > 0.15) {
    // Up from the crowd and away.
    for (let i = 0; i < 4; i++) {
      const u = loop(f.drift * 0.42 + i / 4, 1), x = [-24, -3, -14, 6][i]! + Math.sin(f.drift * 2 + i) * 0.8
      const a = c.boo * Math.min(1, u * 5) * clamp((1 - u) * 3)
      word(g, "BOO", x, -31 - u * 15, 0.72 + 0.34 * u, css(mix(l.of([255, 92, 84]), [255, 112, 98], 0.3 + 0.7 * l.night), a), css([20, 12, 30], a * 0.75))
    }
  }
}

const bang = (g: Pen, x: number, y: number, age: number) => {
  const pop = Math.min(1, age * 6) * (1 + 0.25 * Math.max(0, 1 - age * 4)), a = clamp(3.4 - age * 2.4)
  g.save()
  g.translate(x, y)
  g.scale(pop, pop)
  g.rotate(-0.1)
  star(g, 0, 0, 12.4, css([24, 16, 40], a), 0.1)
  star(g, 0, 0, 11.2, css([255, 226, 80], a), 0.1)
  star(g, 0, 0, 8.6, css([255, 250, 224], a), 0.25)
  word(g, "CHOMP!", 0.2, -1.9, 0.74, css([232, 48, 66], a), css([24, 16, 40], a))
  g.restore()
}

const confetti = (g: Pen, l: Light, t: number, seed: number) => {
  if (t < 0 || t > 14) return
  for (let i = 0; i < 90; i++) {
    const a = hash(i, 1, seed), b = hash(i, 2, seed), age = t - 0.8 * hash(i, 3, seed)
    if (age < 0) continue
    const out = 1 - Math.exp(-age * 1.5), fall = Math.max(0, age - 0.8)
    const x = MIDDLE + (a - 0.5) * 62 * out + Math.sin(age * 2 + i) * 1.1, y = -24 - out * (8 + 18 * b) + fall * (1.6 + 1.7 * b) + fall * fall * 0.1
    if (y > 4) continue
    const face = Math.abs(Math.sin(age * (4 + 3 * a) + i))
    box(g, x, y, 0.8, 0.25 + 0.6 * face, css(l.hue(i), clamp((14 - t) / 2)))
  }
}

// Everyone but the DJ, by number.
export const ALL = [...Array.from({ length: 9 }, (_, i) => i), ...Array.from({ length: 7 }, (_, i) => i + 20), ...Array.from({ length: 7 }, (_, i) => i + 60), ...Array.from({ length: 6 }, (_, i) => i + 80)]
