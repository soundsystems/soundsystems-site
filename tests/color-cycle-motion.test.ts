import assert from "node:assert/strict"
import { test } from "node:test"
import { crossfadeWordmark, deckMotion, stretchWordmark } from "../src/color-cycle-motion.ts"

test("startup and braking follow the platter through the same speeds", () => {
  const opacity = (speeds: number[]) => speeds.map((omega) => deckMotion(true, omega, 0, 0.8).color)
  const startup = opacity([0, 50, 100, 150, 200])
  const braking = opacity([200, 150, 100, 50, 0])
  startup.forEach((color, i) => assert.ok(Math.abs(color - i * 0.2) < 1e-8))
  assert.deepEqual(braking, [...startup].reverse())
  assert.deepEqual(deckMotion(true, 0, 0, 1), { speed: 0, color: 0 })
})

test("full color is reached at pitched cruise without altering sweep direction", () => {
  assert.deepEqual(deckMotion(true, 180, -0.1, 0.5), { speed: 0.9, color: 0.5 })
  assert.deepEqual(deckMotion(true, -240, 0.2, 0.5), { speed: -1.2, color: 0.5 })
  assert.deepEqual(deckMotion(true, -1440, 0, 0), { speed: -7.2, color: 0 })
})

test("decorative motion on an unloaded idle deck does not light the word", () => {
  assert.deepEqual(deckMotion(false, 200, 0, 1), { speed: 0, color: 0 })
})

test("visual mix follows the fader linearly at both stops and between them", () => {
  for (const [position, a, b] of [[0, 1, 0], [0.25, 0.75, 0.25], [0.5, 0.5, 0.5], [0.75, 0.25, 0.75], [1, 0, 1]]) {
    assert.deepEqual(crossfadeWordmark(position!), { a, b })
  }
  assert.deepEqual(crossfadeWordmark(-1), { a: 1, b: 0 })
  assert.deepEqual(crossfadeWordmark(2), { a: 0, b: 1 })
  assert.deepEqual(crossfadeWordmark(NaN), { a: 0.5, b: 0.5 })
})

test("responsive stretch follows the mixed motor envelope; reduced motion stays at rest", () => {
  for (const max of [.88, 1.33]) {
    assert.equal(stretchWordmark(0, 0, .5, false, max), 1)
    assert.equal(stretchWordmark(1, 0, 0, false, max), 1 + max)
    assert.equal(stretchWordmark(1, 0, .5, false, max), 1 + max / 2)
    assert.equal(stretchWordmark(1, 0, 1, false, max), 1)
    assert.equal(stretchWordmark(1, 1, .5, true, max), 1)
  }
})
