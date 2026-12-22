import assert from "node:assert/strict"
import { test } from "node:test"
import * as platter from "../src/cd-drag.ts"

test("waveform motion drives the same signed per-deck frames as the record", () => {
  // A controlled frame clock lets the test see what the real platter model
  // sends to the audio engine, without browser timing or external fixtures.
  const listeners = new Map()
  const targets = new Map()
  const view = {
    getElementById: () => ({}),
    querySelector: () => null,
    hidden: false,
    addEventListener: (name, fn) => listeners.set(name, fn)
  }
  Object.assign(globalThis, {
    document: view,
    window: { addEventListener() {} },
    MutationObserver: class { observe() {} },
    requestAnimationFrame(fn) { targets.set("next", fn); return 1 }
  })
  const seen = new Map()
  const touched = []
  platter.setSpinListener((frame, deck) => seen.set(deck, frame))
  platter.onPlatterTouch(deck => touched.push(deck))
  platter.setTransport({ velocity: 200, rate: 10 }, "a")
  platter.setTransport({ velocity: 0, rate: 10 }, "b")
  platter.installCdDrag()
  let now = performance.now()
  const tick = () => { now += 20; targets.get("next")(now) }

  assert.equal(platter.beginWaveformDrag("a"), true)
  assert.equal(platter.beginWaveformDrag("a"), false)
  platter.moveWaveformDrag("a", 20)
  tick()
  assert.ok(seen.get("a").omega > 900)
  assert.equal(seen.get("a").held, true)
  assert.equal(seen.get("b").omega, 0)
  platter.moveWaveformDrag("a", -20)
  tick()
  assert.ok(seen.get("a").omega < -900)
  tick()
  assert.equal(seen.get("a").omega, 0)
  assert.equal(seen.get("a").held, true)

  // A second pointer can work the other deck; releasing A does not release B.
  assert.equal(platter.beginWaveformDrag("b"), true)
  platter.moveWaveformDrag("b", -16)
  platter.endWaveformDrag("a")
  tick()
  assert.equal(seen.get("a").omega, 200)
  assert.equal(seen.get("a").held, false)
  assert.equal(seen.get("b").held, true)
  assert.ok(seen.get("b").omega < -700)
  platter.endWaveformDrag("b")
  tick()
  assert.equal(seen.get("b").omega, 0)
  assert.equal(seen.get("b").held, false)
  assert.deepEqual(touched, ["a", "b"])

  // A horizontal move and its release can both land between two frames.
  // The paused deck emits the signed scratch before it parks; the
  // independent playing deck is never held or interrupted.
  const landed = []
  assert.equal(platter.beginWaveformDrag("b"), true)
  platter.moveWaveformDrag("b", -20)
  platter.endWaveformDrag("b", settle => landed.push(settle))
  assert.deepEqual(landed, [])
  tick()
  assert.equal(seen.get("b").held, true)
  assert.ok(seen.get("b").omega < -900)
  assert.equal(seen.get("a").omega, 200)
  assert.deepEqual(landed, [])
  tick()
  assert.equal(seen.get("b").omega, 0)
  assert.equal(seen.get("b").held, false)
  assert.deepEqual(landed, [true])

  assert.equal(platter.beginWaveformDrag("b"), true)
  platter.moveWaveformDrag("b", 20)
  platter.endWaveformDrag("b", settle => landed.push(settle))
  platter.cancelWaveformRelease("b")
  tick()
  assert.equal(seen.get("b").omega, 0)
  assert.deepEqual(landed, [true, false])

  // A real disc pointer owns the same deck until it is released.
  const disc = {
    closest: () => disc,
    getAttribute: () => "b",
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    classList: { remove() {} }
  }
  listeners.get("pointerdown")({ target: disc, pointerType: "mouse", pointerId: 1, button: 0, clientX: 30, clientY: 50 })
  assert.equal(platter.isHeld("b"), true)
  assert.equal(platter.beginWaveformDrag("b"), false)
  platter.endWaveformDrag("b")
  assert.equal(platter.isHeld("b"), true)
  listeners.get("pointerup")({ pointerId: 1, type: "pointerup" })
  assert.equal(platter.isHeld("b"), false)
})
