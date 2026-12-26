import assert from "node:assert/strict"
import { test } from "node:test"
import { HOLD_MS, nextClickCount, SCREW_RATE, SPIN_DEG, TRIPLE_MS } from "../src/logo-eggs-gesture.ts"

test("hold threshold sits between a tap and a long press", () => {
  assert.equal(HOLD_MS, 190)
  assert.ok(HOLD_MS >= 180 && HOLD_MS <= 200)
})

test("triple-click window counts only fast successive clicks", () => {
  assert.equal(nextClickCount(0, 0, 10), 1)
  assert.equal(nextClickCount(1, 100, 100 + TRIPLE_MS), 2)
  assert.equal(nextClickCount(2, 100, 100 + TRIPLE_MS), 3)
  assert.equal(nextClickCount(2, 100, 100 + TRIPLE_MS + 1), 1)
})

test("hover spin is 45 degrees and 300 mode is a 0.78 screw", () => {
  assert.equal(SPIN_DEG, 45)
  assert.equal(SCREW_RATE, 0.78)
})
