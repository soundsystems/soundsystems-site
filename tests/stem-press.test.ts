import assert from "node:assert/strict"
import { test } from "node:test"
import {
  STEM_DOUBLE_MS,
  STEM_HOLD_MS,
  STEM_SLOP_PX,
  stemHoldStillActive,
  stemMovedTooFar,
  stemReleaseAction
} from "../src/stem-press.ts"

test("a short tap mutes, a double tap solos, a hold solos", () => {
  assert.equal(stemReleaseAction({ held: false, cancel: false, elapsed: 80, doubleTap: false }), "tap")
  assert.equal(stemReleaseAction({ held: false, cancel: false, elapsed: 80, doubleTap: true }), "solo")
  assert.equal(stemReleaseAction({ held: true, cancel: false, elapsed: STEM_HOLD_MS + 20, doubleTap: false }), "none")
  assert.equal(stemReleaseAction({ held: false, cancel: false, elapsed: STEM_HOLD_MS, doubleTap: false }), "solo")
})

test("a cancelled press does nothing, even if the hold timer was due", () => {
  assert.equal(stemReleaseAction({ held: false, cancel: true, elapsed: 40, doubleTap: false }), "none")
  assert.equal(stemReleaseAction({ held: true, cancel: true, elapsed: STEM_HOLD_MS + 80, doubleTap: false }), "none")
})

test("a late hold timer after pointerup cannot solo a finished tap", () => {
  const press = { id: 1 }
  assert.equal(stemHoldStillActive(press, press), true)
  assert.equal(stemHoldStillActive(null, press), false)
  assert.equal(stemHoldStillActive({ id: 2 }, press), false)
})

test("finger slop past the stem button cancels the press", () => {
  assert.equal(stemMovedTooFar(0, 0), false)
  assert.equal(stemMovedTooFar(STEM_SLOP_PX, 0), false)
  assert.equal(stemMovedTooFar(STEM_SLOP_PX + 1, 0), true)
  assert.equal(stemMovedTooFar(8, 8), true)
})

test("double-tap window stays shorter than the hold", () => {
  assert.ok(STEM_DOUBLE_MS < STEM_HOLD_MS)
})
