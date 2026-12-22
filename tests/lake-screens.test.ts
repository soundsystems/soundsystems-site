import assert from "node:assert/strict"
import { test } from "node:test"
import { raft } from "../src/lake-raft.ts"
import { buildScene } from "../src/lake-scene.ts"
import { channelPass, gateShade, makeScreens, QUIET, sweepPass, type Signal } from "../src/lake-screens.ts"

const boxes = buildScene(480, raft).screens
const tone = (hz: number, loud: number): Signal => ({
  ...QUIET, speed: 1, level: 1,
  wave: Float32Array.from({ length: 1024 }, (_, i) => loud * Math.sin((2 * Math.PI * hz * i) / 48000)),
  spectrum: Float32Array.from({ length: 512 }, (_, i) => (Math.abs(i * 47 - hz) < 90 ? -14 : -95))
})
const run = (s: ReturnType<typeof makeScreens>, seconds: number, sig: Signal) => {
  for (let t = 0; t < seconds; t += 1 / 60) s.step(1 / 60, sig)
  s.draw()
  return s.words.map((w) => w.slice())
}

test("the screens sit inside the rack at every width, clear of each other", () => {
  for (const w of [160, 195, 480, 853]) {
    const { screens, h } = buildScene(w, raft)
    screens.forEach((b, i) => {
      assert.ok(b.x > 0 && b.x + b.w < w && b.y > 0 && b.y + b.h < h)
      if (i) assert.ok(b.y > screens[i - 1]!.y + screens[i - 1]!.h)
    })
  }
})

test("every screen is opaque and moves on its own, between one frame and the next", () => {
  const s = makeScreens(boxes, 3)
  const a = run(s, 1, QUIET), b = run(s, 0.02, QUIET)
  a.forEach((w, i) => {
    assert.ok(w.every((v) => v >>> 24 === 255))
    assert.ok(w.some((v, k) => v !== b[i]![k]), `screen ${i}`)
  })
})

test("a silent track, odd numbers and a long gap leave no holes", () => {
  const s = makeScreens(boxes, 2)
  const sig = { ...tone(100, 0), spectrum: new Float32Array(512).fill(-Infinity), ramp: new Float32Array(192) }
  for (const dt of [0, 0.5, 4]) s.step(dt, sig)
  // The first moments of a real track: some bins still read as silence.
  run(s, 0.2, { ...tone(300, 0.3), spectrum: Float32Array.from({ length: 512 }, (_, i) => (i < 9 ? -Infinity : -30)) })
  const out = run(s, 0.2, sig)
  assert.ok(out.every((w) => w.every((v) => v >>> 24 === 255)))
  const { w, h } = s.sizes[2]!
  for (let x = 2; x < w * 0.6; x++) {
    let top = 0
    for (let y = 0; y < h; y++) top = Math.max(top, (out[2]![y * w + x]! >> 16) & 255)
    assert.ok(top > 60, `the spectrum's line reaches column ${x}`)
  }
})

test("the needle swings up with the music and falls back after", () => {
  // Darkness right of the middle, low down, where only the needle goes.
  const { w, h } = makeScreens(boxes, 4).sizes[1]!
  const dark = (words: Uint32Array) => {
    let n = 0
    for (let y = Math.floor(h * 0.4); y < h * 0.55; y++) for (let x = Math.floor(w * 0.54); x < w * 0.8; x++) if ((words[y * w + x]! & 255) < 80) n++
    return n
  }
  const s = makeScreens(boxes, 4)
  assert.equal(dark(run(s, 1, QUIET)[1]!), 0)
  assert.ok(dark(run(s, 1.5, tone(100, 0.5))[1]!) > 3)
  assert.equal(dark(run(s, 2, QUIET)[1]!), 0)
})

test("a still picture is the same every time", () => {
  const s = makeScreens(boxes, 3)
  s.settle()
  const a = s.words.map((w) => w.slice())
  run(s, 1, tone(300, 0.4))
  s.settle()
  assert.deepEqual(s.words, a)
})

const average = (words: Uint32Array, from = 0, to = 1) => {
  let r = 0, g = 0, b = 0, n = 0
  for (let i = Math.floor(from * words.length); i < to * words.length; i++, n++) {
    r += words[i]! & 255
    g += (words[i]! >> 8) & 255
    b += (words[i]! >> 16) & 255
  }
  return { r: r / n, g: g / n, b: b / n }
}
// Glowing orange in the middle of the window: how much of it, and how far out
// it reaches along the middle row.
const orange = (words: Uint32Array, w: number) => {
  let n = 0, reach = 0
  const h = words.length / w
  words.forEach((v, i) => {
    if (Math.abs((i % w) - w / 2) > h * 0.42) return
    const r = v & 255, g = (v >> 8) & 255, b = (v >> 16) & 255
    if (r < 120 || g < r * 0.3 || g > r * 0.8 || b > r * 0.5) return
    n += r
    if (Math.floor(i / w) === h >> 1) reach = Math.max(reach, Math.abs((i % w) - w / 2))
  })
  return { n, reach }
}

test("the reverb's ring is as wide as the decay is long, and its tail outlives the music", () => {
  const window = (seconds: number, rest = 0) => {
    const s = makeScreens(boxes, 4)
    const reverb = { mix: 1, seconds }
    run(s, 2, { ...tone(100, 0.5), reverb })
    if (rest) run(s, rest, { ...QUIET, reverb })
    s.draw()
    return orange(s.words[0]!, s.sizes[0]!.w)
  }
  const dry = makeScreens(boxes, 4)
  assert.ok(orange(run(dry, 2, tone(100, 0.5))[0]!, dry.sizes[0]!.w).n < window(8).n / 4, "no ring with the reverb off")
  assert.ok(window(8).reach > window(0.3).reach + 3)
  assert.ok(window(8, 0.5).n > window(0.3, 0.5).n * 1.2, "a long tail still glows")
})

test("the filters' curve follows the engine: open at rest, cutting on its own side", () => {
  assert.equal(channelPass(0, 500), 1)
  assert.ok(channelPass(-0.8, 8000) < 0.05 && channelPass(-0.8, 60) > 0.9)
  assert.ok(channelPass(0.8, 60) < 0.05 && channelPass(0.8, 12000) > 0.9)
  const sweep = { mix: 1, pos: 0, wobble: 0 }
  assert.ok(sweepPass(sweep, 1000) > 1.5 && sweepPass(sweep, 100) < 0.1 && sweepPass(sweep, 9000) < 0.1)
  assert.ok(sweepPass({ ...sweep, wobble: 1 }, 2000) > sweepPass(sweep, 2000))
  assert.ok(Math.abs(sweepPass({ ...sweep, mix: 0 }, 100) - 1) < 1e-9)
})

test("the trans gate dims the screens, and a fast one only slightly", () => {
  assert.equal(gateShade(0, 1), 0)
  assert.ok(gateShade(1, 1) <= 0.6 && gateShade(1, 3.1) < 0.5 && gateShade(1, 16) < 0.1)
  const at = (dark: number) => run(makeScreens(boxes, 3), 1, { ...tone(100, 0.5), dark }).map((w) => average(w).r)
  const open = at(0), shut = at(0.6)
  open.forEach((v, i) => assert.ok(shut[i]! < v * 0.65, `screen ${i}`))
})

test("a roll holds one figure for as long as it lasts, and the flanger shows two", () => {
  const scope = (over: Partial<Signal>, hz = 100) => {
    const s = makeScreens(boxes, 4)
    run(s, 1, { ...tone(100, 0.5), ...over })
    // The tone changes: a held figure doesn't.
    run(s, 0.6, { ...tone(hz, 0.5), ...over })
    const { w, h } = s.sizes[2]!
    const from = Math.round(w * 0.64) + 2
    const light: number[] = []
    for (let y = 0; y < h; y++) for (let x = from; x < w; x++) light.push((s.words[2]![y * w + x]! >> 8) & 255)
    return light
  }
  const apart = (a: number[], b: number[]) => a.reduce((n, v, i) => n + Math.abs(v - b[i]!), 0) / a.length
  const roll = { at: 0.2, seconds: 0.5 }
  assert.ok(apart(scope({ roll }), scope({ roll }, 700)) < 1)
  assert.ok(apart(scope({}), scope({}, 700)) > 3)
  assert.ok(apart(scope({}), scope({ flanger: { mix: 1, seconds: 3 } })) > 3)
})

test("with every effect off the picture is the one without them", () => {
  const off = run(makeScreens(boxes, 3), 1, tone(200, 0.4))
  const none = run(makeScreens(boxes, 3), 1, { ...tone(200, 0.4), filter: 0.01, roll: null, dark: 0 })
  assert.deepEqual(off, none)
})
