import assert from "node:assert/strict"
import { test } from "node:test"
import { PREV_DOUBLE_TAP_MS, createPrevTapMemory, prevTap } from "../src/prev-step.ts"

test("single |< tap always restarts at 0s, 1s and 30s, playing or paused", () => {
  const cases = [
    { position: 0, playing: true },
    { position: 0, playing: false },
    { position: 1, playing: true },
    { position: 1, playing: false },
    { position: 30, playing: true },
    { position: 30, playing: false }
  ]
  for (const deck of ["a", "b"] as const) {
    for (const { position, playing } of cases) {
      const memory = createPrevTapMemory()
      const state = playing ? "playing" : "paused"
      assert.equal(
        prevTap(memory, deck, 0),
        "restart",
        `deck ${deck} at ${position}s while ${state}`
      )
    }
  }
})

test("double |< tap inside the window goes to the previous track", () => {
  assert.equal(PREV_DOUBLE_TAP_MS, 450)
  for (const deck of ["a", "b"] as const) {
    const memory = createPrevTapMemory()
    assert.equal(prevTap(memory, deck, 1000), "restart")
    assert.equal(prevTap(memory, deck, 1000 + PREV_DOUBLE_TAP_MS), "previous")
  }
})

test("slow second |< tap outside the window restarts again", () => {
  for (const deck of ["a", "b"] as const) {
    const memory = createPrevTapMemory()
    assert.equal(prevTap(memory, deck, 0), "restart")
    assert.equal(prevTap(memory, deck, PREV_DOUBLE_TAP_MS + 1), "restart")
  }
})

test("deck A and deck B keep independent |< double-tap timers", () => {
  const memory = createPrevTapMemory()
  assert.equal(prevTap(memory, "a", 0), "restart")
  assert.equal(prevTap(memory, "b", 50), "restart")
  assert.equal(prevTap(memory, "a", 100), "previous")
  assert.equal(prevTap(memory, "b", 150), "previous")

  const again = createPrevTapMemory()
  assert.equal(prevTap(again, "a", 0), "restart")
  assert.equal(prevTap(again, "b", 10), "restart")
  assert.equal(prevTap(again, "a", 100), "previous")
  assert.equal(prevTap(again, "b", PREV_DOUBLE_TAP_MS + 20), "restart")
})

test("third |< tap starts a fresh cycle after a double tap", () => {
  for (const deck of ["a", "b"] as const) {
    const memory = createPrevTapMemory()
    assert.equal(prevTap(memory, deck, 0), "restart")
    assert.equal(prevTap(memory, deck, 200), "previous")
    assert.equal(prevTap(memory, deck, 300), "restart")
    assert.equal(prevTap(memory, deck, 400), "previous")
  }
})
