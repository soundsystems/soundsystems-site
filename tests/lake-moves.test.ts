import assert from "node:assert/strict"
import { test } from "node:test"
import { CALM, poseOf, type Crowd, type Scene } from "../src/lake-crowd.ts"
import { ALL, DRY, LADDERS, LENGTH, stage, wetOf } from "../src/lake-moments.ts"
import { makeReader, type Desk, type Heard } from "../src/lake-moves.ts"
import { HOURS, type Frame } from "../src/lake-scene.ts"

// A pair of decks to play a set on, a sixtieth of a second at a time.
const set = (luck = 0.9) => {
  const reader = makeReader(() => luck)
  const deck = (o: Partial<Heard> = {}): Heard => ({ level: 1, bpm: 126, beat: 0, speed: 1, held: false, filter: 0, vocals: 1, drums: 1, rest: 1, roll: 0, part: null, ...o })
  const desk: Desk = { decks: { a: deck(), b: null }, lead: "a", fx: { type: "off", mix: 0, seconds: 1, pos: 0, beats: 1, on: () => true }, shut: 0 }
  const seen: string[] = [], scenes: Scene[] = []
  let drops = 0, biggest = 0, at = 0
  const play = (beats: number, each: (beat: number, d: Desk) => void = () => {}) => {
    const from = at, dt = 1 / 60
    while (at - from < beats) {
      const was = reader.crowd.drop, scene = reader.crowd.scene?.name
      each(at - from, desk)
      reader.step(desk, dt)
      if (reader.crowd.drop < was) {
        drops++
        biggest = Math.max(biggest, reader.crowd.big)
      }
      if (reader.crowd.scene && reader.crowd.scene.name !== scene) scenes.push(reader.crowd.scene.name)
      if (reader.said && reader.said !== seen.at(-1)) seen.push(reader.said)
      at += (dt * 126) / 60
      for (const d of [desk.decks.a, desk.decks.b]) if (d) d.beat! += ((dt * d.bpm) / 60) * d.speed
    }
  }
  return { reader, desk, deck, play, seen, scenes, count: () => ({ drops, biggest }) }
}

test("music on its own sets nothing off", () => {
  const s = set()
  s.play(256)
  assert.deepEqual([s.seen, s.scenes, s.count().drops], [[], [], 0])
})

test("a filter swept away and let go is a drop, and a longer wait a bigger one", () => {
  for (const [wait, big] of [[4, 1], [9, 2], [18, 3]] as const) {
    const s = set()
    s.play(16)
    s.play(wait, (b, d) => (d.decks.a!.filter = -Math.min(0.9, 0.35 + b / 6)))
    s.desk.decks.a!.filter = 0
    s.play(4)
    assert.equal(s.count().drops, 1)
    assert.equal(s.count().biggest, big, `after ${wait} beats`)
    s.play(8)
    assert.deepEqual(s.scenes, big > 2 ? ["cannonball"] : [])
  }
})

test("fiddling with the filter is no drop", () => {
  const s = set()
  for (let i = 0; i < 12; i++) {
    s.play(1.5, (b, d) => (d.decks.a!.filter = 0.5 * Math.sin((b / 1.5) * Math.PI)))
    s.play(3)
  }
  assert.equal(s.count().drops, 0)
})

test("rolls that close in, muted drums and a brake all wind them up", () => {
  const roll = set()
  roll.play(8)
  for (const beats of [1, 0.5, 0.25]) roll.play(2, (_b, d) => (d.decks.a!.roll = beats))
  roll.desk.decks.a!.roll = 0
  roll.play(3)
  assert.equal(roll.count().biggest, 2)

  const drums = set()
  drums.play(8)
  drums.play(8, (_b, d) => (d.decks.a!.drums = 0))
  drums.desk.decks.a!.drums = 1
  drums.play(3)
  assert.equal(drums.count().biggest, 2)

  const brake = set()
  brake.play(8)
  brake.play(3, (b, d) => (d.decks.a!.speed = Math.max(0, 1 - b / 3)))
  const kept = brake.desk.decks.a
  brake.desk.decks.a = null
  brake.desk.lead = null
  brake.play(2)
  brake.desk.decks.a = { ...kept!, speed: 1 }
  brake.desk.lead = "a"
  brake.play(3)
  assert.equal(brake.count().drops, 1)
})

test("a track that breaks down and comes back counts for someone who only presses play", () => {
  const s = set()
  s.play(32, (_b, d) => (d.decks.a!.part = { label: "main", drums: true }))
  s.play(32, (_b, d) => (d.decks.a!.part = { label: "break", drums: false }))
  s.play(8, (_b, d) => (d.decks.a!.part = { label: "drop", drums: true }))
  assert.equal(s.count().drops, 1)
  assert.ok(s.count().biggest >= 2)
})

test("what they earn down at the decks waits until they look", () => {
  const s = set()
  const { reader, desk } = s
  const down = (beats: number, each: (b: number) => void = () => {}) => {
    for (let b = 0; b < beats; b += 0.105) {
      each(b)
      desk.decks.a!.beat! += 0.105
      reader.step(desk, 0.05, false, true)
    }
  }
  down(16)
  down(18, (b) => (desk.decks.a!.filter = -Math.min(0.9, 0.35 + b / 6)))
  desk.decks.a!.filter = 0
  down(120)
  assert.equal(reader.crowd.scene, null)
  assert.ok(reader.waiting())
  s.play(2)
  assert.deepEqual(s.scenes, ["cannonball"])
})

test("nobody throws confetti at the monster", () => {
  const s = set()
  s.reader.call("monster")
  s.play(4)
  s.play(9, (_b, d) => (d.decks.a!.filter = -0.8))
  s.desk.decks.a!.filter = 0
  s.play(4)
  assert.equal(s.count().drops, 0)
})

test("half time over double time is in time on either beat", () => {
  for (const on of [0, 1]) {
    const s = set()
    s.play(16)
    s.desk.decks.b = s.deck({ bpm: 63, beat: (s.desk.decks.a!.beat! + on) / 2, level: 1 })
    s.play(24, (b, d) => (d.decks.a!.level = 1 - (b / 24) * 0.5))
    assert.deepEqual(s.seen, ["clean blend"])
  }
})

test("a clean blend starts the conga line, once", () => {
  const s = set()
  s.play(16)
  s.desk.decks.b = s.deck({ beat: 64 + (s.desk.decks.a!.beat! % 1), level: 0 })
  s.play(32, (b, d) => {
    d.decks.a!.level = Math.min(1, 2 - (b / 32) * 2)
    d.decks.b!.level = Math.min(1, (b / 32) * 2)
  })
  s.desk.decks.a = null
  s.desk.lead = "b"
  s.play(60)
  assert.deepEqual(s.scenes, ["conga"])
  assert.ok(s.seen.includes("clean blend"))
  assert.ok(!s.seen.includes("train wreck"))
})

test("two decks out of time get booed after a couple of bars, and forgiven when they line up", () => {
  const s = set()
  s.play(8)
  s.desk.decks.b = s.deck({ beat: s.desk.decks.a!.beat! + 0.4 })
  s.play(5)
  assert.ok(s.reader.crowd.boo < 0.1, "not yet")
  s.play(6)
  assert.ok(s.reader.crowd.boo > 0.6, "now")
  assert.equal(s.reader.hype, 0)
  s.desk.decks.b!.beat = s.desk.decks.a!.beat! + 32
  s.play(6)
  assert.ok(s.reader.crowd.boo < 0.1, "and forgiven")
  assert.ok(!s.scenes.length)
})

test("double time is in time, and so is a nudge to line up", () => {
  const s = set()
  s.desk.decks.b = s.deck({ bpm: 63, beat: 0 })
  s.play(32)
  s.desk.decks.b = s.deck({ beat: s.desk.decks.a!.beat! + 0.3 })
  s.play(4)
  s.desk.decks.b!.beat = s.desk.decks.a!.beat!
  s.play(16)
  assert.ok(!s.seen.includes("train wreck"))
})

test("a few beats of scratching open the circle, one touch doesn't", () => {
  const s = set()
  s.play(8)
  s.play(1, (b, d) => Object.assign(d.decks.a!, { held: true, speed: b < 0.5 ? -1 : 1 }))
  Object.assign(s.desk.decks.a!, { held: false, speed: 1 })
  s.play(12)
  assert.deepEqual(s.scenes, [])
  s.play(7, (b, d) => Object.assign(d.decks.a!, { held: true, speed: Math.sin(b * Math.PI * 2) > 0 ? 2 : -2 }))
  Object.assign(s.desk.decks.a!, { held: false, speed: 1 })
  s.play(4)
  assert.deepEqual(s.scenes, ["breaker"])
})

test("vocals alone get everybody singing", () => {
  const s = set()
  s.play(8)
  s.play(8, (_b, d) => Object.assign(d.decks.a!, { drums: 0, rest: 0 }))
  assert.ok(s.reader.crowd.sing > 0.95)
  Object.assign(s.desk.decks.a!, { drums: 1, rest: 1 })
  s.play(4)
  assert.ok(s.reader.crowd.sing < 0.1)
})

const goodSet = (s: ReturnType<typeof set>, moves: number) => {
  for (let i = 0; i < moves; i++) {
    s.play(16)
    s.play(17, (_b, d) => (d.decks.a!.filter = 0.8))
    s.desk.decks.a!.filter = 0
    s.play(24)
  }
}
test("good moves in a row send the whole boat in, and only luck brings the sharks", () => {
  for (const [luck, scene] of [[0.9, "swim"], [0.2, "shark"], [0.02, "leg"]] as const) {
    const s = set(luck)
    goodSet(s, 4)
    s.play(70)
    assert.ok(s.scenes.includes(scene), `${luck}: ${s.scenes}`)
    assert.equal(s.reader.crowd.peg, scene === "leg")
  }
})

test("the monster waits for a long clean set", () => {
  const s = set(0.9)
  s.play(12 * 126)
  goodSet(s, 4)
  s.play(60)
  assert.ok(s.scenes.includes("monster"), String(s.scenes))
})

// ------------------------------------------------------------------- scenes

const frame = (t: number): Frame => ({ hour: HOURS.night, waves: 0, surf: 0, beam: 0, wheel: 0, sway: t, sail: 0, drift: t / 2, aurora: 1, curtain: 0, ramp: null, low: 0, mid: 0, high: 0, heat: 0, dark: 0 })
test("everybody is on board at both ends of every scene, and nobody jumps about in between", () => {
  for (const name of Object.keys(LENGTH) as Scene[]) {
    for (const i of ALL) {
      // About where each has their place.
      const x = i < 9 ? -27.5 + i * 6 : i > 79 ? -26 + (i - 80) * 6.6 : i > 59 ? -25 + (i - 60) * 6.4 : -28.5 + (i - 20) * 6.1, y = i > 19 && i < 27 ? -16 : i > 79 ? -16.4 : -5
      const at = (t: number) => stage({ ...CALM, scene: { name, t, seed: 1 } } as Crowd, i, x, y, frame(t))
      for (const t of [0, LENGTH[name] - 0.01]) {
        const s = at(t)
        assert.equal(s.where, "deck", `${name} ${i} at ${t}`)
        assert.ok(!s.gone && Math.hypot(s.x - x, s.y - y) < 1.2, `${name} ${i} at ${t}: ${s.x}, ${s.y} from ${x}, ${y}`)
      }
      let was = at(0)
      for (let t = 0; t < LENGTH[name]; t += 0.05) {
        const now = at(t)
        if (!now.gone && !was.gone) assert.ok(Math.hypot(now.x - was.x, now.y - was.y) < 4.2, `${name} ${i} jumps at ${t.toFixed(2)}: ${was.x.toFixed(1)},${was.y.toFixed(1)} to ${now.x.toFixed(1)},${now.y.toFixed(1)}`)
        was = now
      }
    }
  }
})

test("nobody flies out of the lake: they climb a ladder, and stay wet for a while after", () => {
  for (const name of ["cannonball", "swim", "shark", "leg"] as Scene[]) {
    let swam = 0
    for (const i of ALL) {
      const x = i < 9 ? -27.5 + i * 6 : i > 79 ? -26 + (i - 80) * 6.6 : i > 59 ? -25 + (i - 60) * 6.4 : -28.5 + (i - 20) * 6.1, y = i > 19 && i < 27 ? -16 : i > 79 ? -16.4 : -5
      const c = (t: number) => ({ ...CALM, scene: { name, t, seed: 1 } }) as Crowd
      let was = "deck", wet = false
      for (let t = 0; t < LENGTH[name]; t += 0.05) {
        const s = stage(c(t), i, x, y, frame(t))
        const bitten = name === "leg" && i === 24 && t > 12.9 && t < 13.2
        if (was === "water" && s.where !== "water") assert.ok(s.where === "side" || bitten, `${name} ${i} leaves the water by ${s.where} at ${t.toFixed(2)}`)
        if (s.where === "side") assert.ok(LADDERS.some((l) => Math.abs(l.x - s.x) < 0.5), `${name} ${i} climbs thin air at ${s.x}`)
        if (s.where === "water") wet = true
        if (s.where === "side" || s.where === "water") assert.ok(wetOf(c(t), i) > 0.95, `${name} ${i} is dry at ${t.toFixed(2)}`)
        was = s.where
      }
      if (!wet) continue
      swam++
      const damp = (t: number) => wetOf({ ...CALM, damp: [{ name, t }] }, i)
      assert.ok(damp(LENGTH[name]) > 0.4, `${name} ${i} dries too fast`)
      assert.equal(damp(LENGTH[name] + DRY), 0)
    }
    assert.ok(name === "cannonball" ? swam === 1 : swam > 27, `${name}: ${swam}`)
  }
  // Two never share a stretch of ladder.
  for (const name of ["swim", "shark", "leg"] as Scene[]) for (let t = 8; t < LENGTH[name]; t += 0.1) {
    const on = ALL.map((i) => stage({ ...CALM, scene: { name, t, seed: 1 } } as Crowd, i, 0, i > 19 && i < 27 ? -16 : i > 79 ? -16.4 : -5, frame(t))).filter((s) => s.where === "side")
    for (const a of on) for (const b of on) if (a !== b && Math.abs(a.x - b.x) < 2) assert.ok(Math.abs(a.y - b.y) > 5.5, `${name} at ${t.toFixed(1)}: ${a.y} and ${b.y}`)
  }
})

test("a button pressed while they are in the lake waits until they are out", () => {
  const s = set(0.9)
  s.play(16)
  s.reader.call("swim")
  s.play(20)
  s.reader.call("conga")
  s.play(4)
  assert.equal(s.reader.crowd.scene?.name, "swim")
  s.play(30)
  assert.equal(s.reader.crowd.scene?.name, "conga")
  assert.equal(s.reader.crowd.damp[0]?.name, "swim")
  // A second scene doesn't dry them off early.
  s.play(2)
  s.reader.call("cannonball")
  s.play(30)
  assert.deepEqual(s.reader.crowd.damp.map((d) => d.name), ["swim", "cannonball"])
  assert.ok(wetOf(s.reader.crowd, 3) > 0)
})

test("every effect moves the crowd a long way, and more the further it is turned up", () => {
  const hands = (c: Partial<Crowd>) => ALL.map((i) => poseOf(i, i % 30, { ...CALM, ...c }, { sway: 4.25, drift: 2, low: 0, aurora: 1 }))
  const far = (a: ReturnType<typeof hands>, b: ReturnType<typeof hands>) => a.reduce((sum, p, i) => sum + Math.hypot(p.arms[1][1][0] - b[i]!.arms[1][1][0], p.arms[1][1][1] - b[i]!.arms[1][1][1]) + Math.abs(p.hipY - p.lift - b[i]!.hipY + b[i]!.lift), 0) / a.length
  const rest = hands({})
  for (const c of [{ reverb: 1 }, { flanger: 1, flangerAt: 0.3 }, { filter: -1 }, { filter: 1 }, { roll: 1, rollAt: 0.5 }, { gate: 1 }, { brake: 1 }, { scratch: 1, hand: 1 }, { sing: 1 }, { boo: 1 }] as Partial<Crowd>[]) {
    const half = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, k.endsWith("At") || k === "hand" ? v : (v as number) / 2]))
    assert.ok(far(hands(c), rest) > 1.2, `${JSON.stringify(c)} moves them ${far(hands(c), rest)}`)
    assert.ok(far(hands(half), rest) < far(hands(c), rest), JSON.stringify(half))
  }
})
