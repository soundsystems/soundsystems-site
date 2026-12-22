// How the party boat's crowd moves. No drawing in here: src/lake-moves.ts hears
// what the DJ does and fills in a Crowd, this works out how each person stands
// for it, and src/lake-boats.ts draws them. src/lake-moments.ts stages the big
// scenes on top.
//
// Every effect has one large move of its own, as far as it is turned up, so
// that it reads from a phone's width away:
// - reverb: slow motion, both arms adrift overhead
// - flanger: a wave runs down the boat, up and over
// - filter: down on their haunches for a low-pass, on their toes for a high-pass
// - roll: hopping and pumping a fist at the length of the roll
// - trans gate: frozen in a pose each time it shuts
// - brake: they sag as the platter slows
// - scratch: a hand on a record of their own, the other to an ear

import { clamp, hash, lerp, smooth } from "./lake-noise.ts"

export type Scene = "cannonball" | "conga" | "breaker" | "swim" | "shark" | "leg" | "monster"
export type Crowd = {
  reverb: number // each effect from 0 to 1, as far as it is turned up
  flanger: number
  flangerAt: number // turns of its sweep
  filter: number // -1 low-pass to 1 high-pass
  roll: number
  rollAt: number // how far through one repeat, 0 to 1
  gate: number
  shut: number // 1 while the gate is shut
  brake: number // how far a platter has slowed, 0 to 1
  scratch: number
  hand: number // where the hand on the record is, -1 to 1
  tease: number // how wound up they are, 0 to 1
  drop: number // beats since the last drop, 99 for none
  big: number // how big it was, 1 to 3
  sing: number // only the vocals are on
  boo: number
  scene: { name: Scene; t: number; seed: number } | null // t in beats
  damp: { name: Scene; t: number } | null // the last scene, for as long as somebody is still wet from it
  peg: boolean // she lost a leg earlier, and is fine
}
export const CALM: Crowd = {
  reverb: 0, flanger: 0, flangerAt: 0, filter: 0, roll: 0, rollAt: 0, gate: 0, shut: 0, brake: 0, scratch: 0, hand: 0, tease: 0, drop: 99, big: 0, sing: 0, boo: 0, scene: null, damp: null, peg: false
}

// What a scene has one person do, over whatever the music is doing.
export type Act = {
  still?: number // 0 to 1, stops dancing
  cheer?: number // both arms up, bouncing
  hug?: number // holds on to the person beside them, shaking
  side?: 1 | -1 // which one
  conga?: number // hands on the shoulders ahead
  kick?: number // -1 to 1, a leg out to one side
  tuck?: number // knees up, arms round them
  swim?: number // treading water, arms high
  point?: number // at something out on the lake, to `side`
  carry?: number // both hands under something overhead
  pour?: number // a bottle tipped over somebody
  offer?: number // an arm held out low, to `side`
  sit?: number
  hop?: number // on one leg
  crawl?: number // swimming somewhere, to the right
  climb?: number // up a ladder, with our side of them their back
  walk?: number // off to `side`
  step?: number // how many strides up it or along
}

type XY = [number, number]
export type Pose = {
  into: number // how far they are dancing
  beat: number
  swing: number
  dip: number
  hipX: number
  hipY: number
  lean: number
  lift: number
  knee: number
  feet: XY // how far each foot is off its spot, to the left and right
  raise: XY // and off the floor
  arms: [[XY, XY], [XY, XY]] // elbow and hand of the left and right arm, out from the shoulder
  headX: number
  headY: number
  mouth: number
  style: number
  drink: boolean
}

export const isWoman = (i: number, dj = false) => !dj && i % 2 === 0
// The men with the cigars. The first of them lends his in src/lake-moments.ts.
export const SMOKERS = [23, 21, 3, 7, 83]

export const poseOf = (i: number, x: number, c: Crowd, f: { sway: number; drift: number; low: number; aurora: number }, { dj = false, bottle = false, room = 99 } = {}, act: Act = {}): Pose => {
  const h = (n: number) => hash(i, n, 240)
  const on = clamp(f.aurora)
  const hush = 1 - Math.max(act.still ?? 0, act.hug ?? 0, act.sit ?? 0, 0.96 * c.boo * (dj ? 0 : 1))
  const into = smooth(clamp((on - 0.15 - 0.5 * h(1)) / 0.3)) * hush
  // With the gate up they snap from one pose to the next, and hold it while it is shut.
  const snap = Math.round(f.sway * 2) / 2
  const beat = lerp(f.sway, snap, c.gate) + (h(2) > 0.7 ? 0.5 * (1 - c.sing) : 0) // some take the off beat
  const swing = Math.sin(Math.PI * beat)
  const dip = Math.abs(Math.cos(Math.PI * beat)) // down on the beat
  const idle = (1 - into) * Math.sin(f.drift * (0.5 + 0.4 * h(4)) + i) // weight from foot to foot
  const slow = Math.sin(f.drift * 1.15 + x * 0.09)

  // What they do left to themselves: arms up, pumping in turn, low and loose, or round a drink.
  const style = dj ? 0 : Math.floor(h(14) * 3.4)
  const drink = !dj && !bottle && (h(16) > 0.45 || style === 3)
  const arm = (s: number): [XY, XY] => {
    const wave = Math.sin(Math.PI * beat + s * 0.7 + h(15) * 2)
    let el: XY, hand: XY
    if (style === 0) {
      el = [0.95, -1 - 0.3 * wave]
      hand = [0.75 + wave * 0.55, -2.75 - 0.35 * dip]
    } else if (style === 1) {
      const up = clamp(0.5 + s * swing * 0.9)
      el = [1.05, 0.7 - up * 1.4]
      hand = [1.1 - 0.4 * up, 0.5 - up * 3]
    } else if (style === 2) {
      el = [1.15, 0.95 - 0.35 * dip]
      hand = [0.75 + 0.8 * wave * s, -0.1 - 0.7 * dip]
    } else {
      el = s > 0 ? [0.9, 1] : [1, -0.8]
      hand = s > 0 ? [1.35, 0.25] : [1.2 + wave * 0.5, -2.6]
    }
    const holds = drink && s > 0
    const restEl: XY = holds ? [0.7, 1.15] : [0.45, 1.3], rest: XY = holds ? [1.45, 0.65] : [0.35 + 0.1 * idle, dj && into < 0.5 ? 1.6 : 2.5]
    return [[lerp(restEl[0], el[0], into), lerp(restEl[1], el[1], into)], [lerp(rest[0], hand[0], into), lerp(rest[1], hand[1], into)]]
  }
  const p: Pose = {
    into, beat, swing, dip, style, drink,
    hipX: into * swing * 0.62 + idle * 0.22,
    hipY: -(4.05 - into * dip * 0.55),
    lean: into * swing * (h(12) > 0.5 ? 0.5 : -0.35),
    lift: into * (h(3) > 0.4 ? f.low * 1.1 : 0),
    knee: 0.25 + into * dip * 0.55,
    feet: [0, 0], raise: [0, 0],
    arms: [arm(-1), arm(1)],
    headX: 0, headY: into * dip * 0.22, mouth: 0
  }
  if (into > 0.5 && h(13) > 0.5) p.feet = [-swing * 0.35, swing * 0.35]

  type Part = Partial<Record<"hipX" | "hipY" | "lean" | "lift" | "knee" | "headX" | "headY" | "mouth", number>> & { left?: [XY, XY]; right?: [XY, XY]; both?: [XY, XY] }
  const toward = (w: number, to: Part) => {
    if (w <= 0.001) return
    for (const k of ["hipX", "hipY", "lean", "lift", "knee", "headX", "headY", "mouth"] as const) if (to[k] !== undefined) p[k] = lerp(p[k], to[k], w)
    for (const n of [0, 1] as const) {
      const a = to.both ?? (n ? to.right : to.left)
      if (a) for (const j of [0, 1] as const) p.arms[n][j] = [lerp(p.arms[n][j][0], a[j][0], w), lerp(p.arms[n][j][1], a[j][1], w)]
    }
  }

  // ---- the effects. The DJ has work to do, and only leans into them.
  const much = into > 0 ? Math.min(1, into * 1.4) * (dj ? 0.3 : 1) : 0
  if (c.flanger) {
    // The crest of the wave is where they stand tallest.
    const up = smooth(0.5 + 0.5 * Math.cos(2 * Math.PI * (x / 46 - c.flangerAt)))
    toward(much * c.flanger, { hipX: 0, lean: 0, lift: up * 1.5, hipY: -(2.5 + 1.7 * up), knee: 1.5 - 1.3 * up, both: [[1.1, 1 - 2.2 * up], [1.05 - 0.4 * up, 2 - 5.4 * up]] })
  }
  if (c.reverb) {
    toward(much * c.reverb, { hipX: slow * 1.1, hipY: -3.95, lean: slow * 0.9, lift: 0.2 + 0.2 * slow, knee: 0.3, headX: slow * 0.25, left: [[1.15, -1.15], [1.05 - 1.1 * slow, -3]], right: [[1.15, -1.15], [1.05 + 1.1 * slow, -3]] })
  }
  if (c.roll) {
    const jab = Math.abs(Math.sin(Math.PI * c.rollAt))
    toward(much * c.roll, { hipX: 0, lean: 0.35, lift: jab * 1.15, hipY: -3.6 - 0.3 * jab, knee: 0.7 - 0.4 * jab, left: [[1, 0.75], [0.35, 1.5]], right: [[0.95, -0.2 - 0.9 * jab], [0.75, -1 - 2.4 * jab]] })
  }
  if (c.gate) {
    // Angles, a different one each time it opens.
    const n = Math.floor(snap * 2) + (h(20) > 0.5 ? 1 : 0), a = hash(n, i % 5, 246), up = (s: number) => (hash(n, s + 3, 247 + (i % 3)) > 0.45 ? -1 : 1)
    toward(much * c.gate, { hipX: (a - 0.5) * 1.8, hipY: -3.4 - a * 0.6, lean: (0.5 - a) * 1.6, lift: 0, knee: 0.9, headX: (a - 0.5) * 0.6, headY: 0, left: [[1.35, 0.05], [1.35, 0.05 + 1.9 * up(-1)]], right: [[1.35, 0.05], [1.35, 0.05 + 1.9 * up(1)]] })
  }
  if (c.scratch) {
    toward(much * c.scratch, { hipX: c.hand * 0.5, hipY: -3.5, lean: 0.5, lift: 0, knee: 0.7, headX: 0.2, headY: 0.15 * Math.abs(c.hand), left: [[1.05, -0.35], [0.35, -1.35]], right: [[0.9, 0.95], [1.55 + c.hand * 0.95, 0.45]] })
  }
  // Wound up: low and lower, or up and up, with a shiver near the top.
  const down = Math.max(clamp(-c.filter * 1.15), c.tease * (c.filter > 0.15 ? 0 : 0.85)), up = clamp(c.filter * 1.15)
  const shiver = Math.sin(f.drift * 34 + i) * 0.12 * Math.max(c.tease, Math.abs(c.filter)) ** 2
  if (down) toward(much * down, { hipX: shiver, hipY: -1.95 - 0.25 * dip, lean: 0.55, lift: 0, knee: 1.75, headY: 0.35, both: [[1.05, 0.95], [0.85, 1.9 + shiver]] })
  if (up) toward(much * up, { hipX: shiver, hipY: -4.25, lean: shiver, lift: 0.55, knee: 0.05, headY: -0.15, both: [[0.5, -1.55], [0.28 + shiver, -3.55]] })
  if (c.brake) toward(much * c.brake, { hipX: 0.3, hipY: -3.1, lean: 1.15, lift: 0, knee: 0.8, headX: 0.75, headY: 0.85, both: [[0.35, 1.35], [0.5, 2.8]] })
  if (c.sing) {
    // All together, a bar to each side, one arm round a neighbor and one up.
    const all = Math.sin((Math.PI * f.sway) / 4 + x * 0.02), wave = Math.sin((Math.PI * f.sway) / 4 + x * 0.02 - 0.5)
    toward(Math.min(1, on * 1.4) * hush * c.sing * (dj ? 0.4 : 1), { hipX: all * 1.15, hipY: -3.95, lean: all * 1.1, lift: 0, knee: 0.25, headX: all * 0.3, headY: 0, mouth: 0.4 + 0.6 * Math.abs(Math.sin(Math.PI * f.sway * 0.5 + h(21))), left: [[1.2, 0.35], [2.2, 0.1]], right: [[0.8, -1.4], [0.7 + wave * 0.95, -3.2]] })
  }
  // The drop: straight up off the floor, higher for a longer wait.
  if (c.drop < 9 && !dj) {
    const w = clamp((9 - c.drop) / 3) * Math.min(1, on * 1.6) * hush
    const jump = Math.abs(Math.sin(Math.PI * c.drop)) * (1.5 + 0.85 * c.big) * (c.drop < 1 ? 1.35 : 1)
    toward(w, { hipX: swing * 0.3, hipY: -3.9, lean: 0, lift: jump, knee: 0.3 + 0.35 * jump, mouth: 0.9, both: [[0.8, -1.35], [0.85 + 0.35 * swing, -3.35]] })
  }
  if (c.boo && !dj) {
    // Turned to the booth: a thumb down, a hand on a hip, or arms folded.
    const no = Math.sin(f.drift * 5 + i) * 0.16
    const folded = h(22) > 0.62
    toward(c.boo, { hipX: 0.2, hipY: -4, lean: 0.35, lift: 0, knee: 0.15, headX: 0.35 + no, headY: 0, mouth: folded ? 0 : 0.7 + 0.3 * Math.sin(f.drift * 3 + i), left: folded ? [[0.5, 1.1], [-1, 0.9]] : [[1.15, 0.9], [0.3, 1.6]], right: folded ? [[0.5, 1.1], [-1, 1.1]] : [[1.25, -0.35], [2.25, 0.35 + 0.35 * Math.sin(f.drift * 6 + i)]] })
  }

  // ---- and what a scene asks for
  const w = (v = 0) => clamp(v)
  const s = act.side ?? 1
  const sided = (near: [XY, XY], far: [XY, XY]) => (s > 0 ? { right: near, left: far } : { left: near, right: far })
  const bounce = Math.abs(Math.sin(Math.PI * f.sway))
  if (act.still) toward(w(act.still), { hipX: idle * 0.2, hipY: -4.05, lean: 0, lift: 0, knee: 0.2, headX: 0, headY: 0 })
  if (act.conga) toward(w(act.conga), { hipX: swing * 0.55, hipY: -3.8, lean: 0.35, lift: 0.35 * bounce, knee: 0.4, both: [[0.9, 0.35], [1.2, 0.3]], right: [[1.15, 0.3], [2.3, 0.05]], left: [[-0.6, 0.55], [-2.2, 0.35]] })
  if (act.cheer) toward(w(act.cheer), { hipX: 0, hipY: -3.95, lean: 0, lift: bounce * 1.7, knee: 0.3, mouth: 0.9, both: [[0.75, -1.4], [0.85 + 0.3 * swing, -3.35]] })
  if (act.carry) toward(w(act.carry), { hipX: swing * 0.4, hipY: -3.95, lean: 0, lift: bounce * 0.7, knee: 0.3, mouth: 0.7, both: [[0.85, -1.4], [0.5, -3.3]] })
  if (act.point) toward(w(act.point), { hipX: 0, hipY: -3.95, lean: s * 0.5, lift: 0.5 * bounce, mouth: 0.8, ...sided([[1.2, -0.3], [2.5, -0.55]], [[0.8, -1], [0.2, -1.8]]) })
  if (act.offer) toward(w(act.offer), { hipX: s * 0.4, hipY: -3.2, lean: s * 1.2, lift: 0, knee: 0.8, headY: 0.2, ...sided([[1.1, 0.9], [2.4, 1.6]], [[0.8, 0.9], [0.3, 1.5]]) })
  if (act.pour) toward(w(act.pour), { hipX: s * 0.2, hipY: -3.9, lean: s * 0.5, lift: 0, ...sided([[1.2, -0.7], [2.3, -0.9]], [[0.8, 0.9], [0.3, 1.5]]) })
  if (act.swim) toward(w(act.swim), { hipX: swing * 0.35, hipY: -4, lean: 0, lift: 0, knee: 0.3, mouth: 0.6, left: [[1.05, -0.9 - 0.4 * swing], [1.15 + 0.4 * swing, -2.7 - 0.5 * swing]], right: [[1.05, -0.9 + 0.4 * swing], [1.15 - 0.4 * swing, -2.7 + 0.5 * swing]] })
  if (act.tuck) toward(w(act.tuck), { hipX: 0, hipY: -3.4, lean: 0.5, lift: 0, knee: 1.9, headX: 0.3, headY: 0.7, both: [[0.9, 0.9], [0.5, 2.2]] })
  if (act.hug) {
    const shake = Math.sin(f.drift * 26 + i * 2) * 0.11
    toward(w(act.hug), { hipX: s * 0.5 + shake, hipY: -3.4, lean: s * 0.75, lift: 0, knee: 0.75, headX: s * 0.35 + shake, headY: 0.35, mouth: 0.25, ...sided([[1.2, 0.45], [2.2, 0.7]], [[0.2, 0.8], [-1.4, 0.8]]) })
  }
  if (act.sit) toward(w(act.sit), { hipX: 0, hipY: -0.7, lean: -0.35, lift: 0, knee: 0, headY: 0, mouth: 0.5, both: [[0.8, 0.9], [1.15, 1.9]] })
  if (act.kick) {
    const n = act.kick > 0 ? 1 : 0, k = Math.abs(act.kick)
    p.feet[n] += (n ? 1 : -1) * 1.7 * k
    p.raise[n] = 1.5 * k
    p.lean -= (n ? 1 : -1) * 0.5 * k
  }
  p.lift = Math.min(p.lift, room) // before a head meets the ceiling
  if (act.crawl) {
    // An arm over, then the other, and most of them under.
    const at = f.drift * 1.35 + h(24), w1 = w(act.crawl), over = (o: number): [XY, XY] => {
      const a = 2 * Math.PI * (at + o)
      return [[0.9 * Math.cos(a), -0.2 - 1 * Math.sin(a)], [1.9 * Math.cos(a) + 0.5, -0.1 - 2.3 * Math.sin(a)]]
    }
    // The left arm counts out to the left, and both go forward.
    const [e, n] = over(0.5)
    toward(w1, { hipX: -1, hipY: -4, lean: 2.1, lift: 0, knee: 0.3, headX: 0.5, headY: 0.35, mouth: 0.4 * Math.max(0, Math.sin(2 * Math.PI * at)), right: over(0), left: [[-e[0], e[1]], [-n[0], n[1]]] })
  }
  if (act.climb) {
    // A hand stays on its rung while they go up past it, then reaches for the next.
    const hold = (o: number) => {
      const u = (act.step ?? 0) + o, n = u - Math.floor(u)
      return n < 0.72 ? 1 - n / 0.72 : smooth((n - 0.72) / 0.28)
    }
    const a = hold(0), b = hold(0.5), w1 = w(act.climb), hand = (v: number): [XY, XY] => [[0.75 + 0.35 * (1 - v), 0.35 - 1.3 * v], [0.22, -0.3 - 2.5 * v]]
    toward(w1, { hipX: 0.35 * (a - b), hipY: -3.9, lean: 0, lift: 0, knee: 0.5, headX: 0, headY: -0.12, mouth: 0, left: hand(a), right: hand(b) })
    p.feet = [0.1, -0.1]
    p.raise = [2 * b * w1, 2 * a * w1]
  }
  if (act.walk) {
    const w1 = w(act.walk), a = Math.sin(2 * Math.PI * (act.step ?? 0)), b = Math.cos(2 * Math.PI * (act.step ?? 0))
    toward(w1, { hipX: 0, hipY: -4, lean: s * 0.45, lift: 0.25 * Math.abs(b), knee: 0.15, headX: s * 0.15, headY: 0.1, mouth: 0.4, left: [[0.55, 1.2], [0.6 - 0.9 * a * s, 2.2]], right: [[0.55, 1.2], [0.6 - 0.9 * a * s, 2.2]] })
    p.feet = [lerp(p.feet[0], 0.7 + 1.35 * a * s, w1), lerp(p.feet[1], -0.7 - 1.35 * a * s, w1)]
    p.raise = [Math.max(0, b * s) * 0.7 * w1, Math.max(0, -b * s) * 0.7 * w1]
  }
  if (act.tuck) p.raise = [2.1 * w(act.tuck), 2.1 * w(act.tuck)]
  return p
}
