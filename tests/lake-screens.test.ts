import assert from "node:assert/strict"
import { test } from "node:test"
import { buildScene } from "../src/lake-scene.ts"
import { makeScreens, QUIET, type Signal } from "../src/lake-screens.ts"

const boxes = buildScene(480).screens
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
    const { screens, h } = buildScene(w)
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
