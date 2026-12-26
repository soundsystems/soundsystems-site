import assert from "node:assert/strict"
import { test } from "node:test"
import { emptyBeamWatch, snapshotBeamWatch, takeBeamIgnites } from "../src/waveform-beam.ts"

const state = (
  a: string | null,
  b: string | null,
  playingA = false,
  playingB = false
) => ({
  track: { a, b },
  playing: { a: playingA, b: playingB }
})

test("the first track assignment on each deck does not ignite", () => {
  const watch = emptyBeamWatch()
  assert.deepEqual(takeBeamIgnites(watch, state("one", "two")), [])
  assert.equal(watch.track.a, "one")
  assert.equal(watch.track.b, "two")
})

test("play start ignites only that deck", () => {
  const watch = emptyBeamWatch()
  snapshotBeamWatch(watch, state("one", "two"))
  assert.deepEqual(takeBeamIgnites(watch, state("one", "two", true, false)), ["a"])
  assert.deepEqual(takeBeamIgnites(watch, state("one", "two", true, true)), ["b"])
  assert.deepEqual(takeBeamIgnites(watch, state("one", "two", true, true)), [])
})

test("pause then play retriggers, and a track swap ignites that deck", () => {
  const watch = emptyBeamWatch()
  snapshotBeamWatch(watch, state("one", "two", true, false))
  assert.deepEqual(takeBeamIgnites(watch, state("one", "two", false, false)), [])
  assert.deepEqual(takeBeamIgnites(watch, state("one", "two", true, false)), ["a"])
  assert.deepEqual(takeBeamIgnites(watch, state("three", "two", true, false)), ["a"])
  assert.deepEqual(takeBeamIgnites(watch, state("three", "four", false, false)), ["b"])
})

test("a swap that also starts play ignites the deck once", () => {
  const watch = emptyBeamWatch()
  snapshotBeamWatch(watch, state("one", "two"))
  assert.deepEqual(takeBeamIgnites(watch, state("three", "two", true, false)), ["a"])
})
