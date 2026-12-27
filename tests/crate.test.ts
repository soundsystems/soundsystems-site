import assert from "node:assert/strict"
import { test } from "node:test"
import { hitBand, poseFor, REST_LEAN, sleeveLayout, stepSpring, type Spring } from "../src/crate.ts"

test("hit bands stay put and map x onto a fixed sleeve index", () => {
  assert.equal(hitBand(-1, 320, 8), -1)
  assert.equal(hitBand(0, 320, 8), 0)
  assert.equal(hitBand(39.9, 320, 8), 0)
  assert.equal(hitBand(40, 320, 8), 1)
  assert.equal(hitBand(319.9, 320, 8), 7)
  assert.equal(hitBand(320, 320, 8), 7)
  assert.equal(hitBand(10, 0, 8), -1)
  assert.equal(hitBand(10, 320, 0), -1)
})

test("the active sleeve stands up and neighbours lean outward", () => {
  const active = poseFor(3, 3)
  assert.deepEqual(active, { lift: 1, lean: 0, shift: 0 })
  const left = poseFor(2, 3)
  const right = poseFor(4, 3)
  assert.ok(left.lean < 0 && left.shift < 0)
  assert.ok(right.shift > 0)
  assert.ok(left.lean < poseFor(1, 3).lean)
  assert.ok(Math.abs(poseFor(5, 3).lean - REST_LEAN) < Math.abs(right.lean - REST_LEAN))
  assert.deepEqual(poseFor(0, -1), { lift: 0, lean: REST_LEAN, shift: 0 })
  assert.ok(poseFor(1, 3, true).lift > poseFor(1, 3).lift)
})

test("springs settle on the target, and reduced motion snaps", () => {
  const s: Spring = { x: 0, v: 0 }
  for (let i = 0; i < 180; i++) stepSpring(s, 1, 1 / 60, false)
  assert.equal(s.x, 1)
  assert.equal(s.v, 0)
  const snap: Spring = { x: 0, v: 4 }
  assert.equal(stepSpring(snap, 1, 1 / 60, true), true)
  assert.equal(snap.x, 1)
  assert.equal(snap.v, 0)
})

test("sleeve layout keeps every record inside the tray", () => {
  const layout = sleeveLayout(320, 8)
  assert.ok(layout.size >= 52)
  assert.ok(layout.origin >= 18)
  assert.ok(layout.origin + layout.size + layout.step * 7 <= 320 - 18 + 0.01)
})
