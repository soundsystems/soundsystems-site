import assert from "node:assert/strict"
import { test } from "node:test"
import { PREV_RESTART_AFTER, prevRestartsTrack } from "../src/prev-step.ts"

test("|< restarts once the playhead is past the start window", () => {
  assert.equal(PREV_RESTART_AFTER, 3)
  assert.equal(prevRestartsTrack(0), false)
  assert.equal(prevRestartsTrack(PREV_RESTART_AFTER), false)
  assert.equal(prevRestartsTrack(PREV_RESTART_AFTER + 0.01), true)
  assert.equal(prevRestartsTrack(10), true)
})

test("|< near the start, including a missing playhead, goes to the previous track", () => {
  assert.equal(prevRestartsTrack(0), false)
  assert.equal(prevRestartsTrack(1.5), false)
  assert.equal(prevRestartsTrack(2), false)
  assert.equal(prevRestartsTrack(2.9), false)
})
