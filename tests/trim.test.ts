import assert from "node:assert/strict"
import { test } from "node:test"
import {
  formatTrimDb,
  resetTrimPos,
  snapTrimPos,
  TRIM_DB_MAX,
  TRIM_DB_MIN,
  TRIM_DEAD,
  TRIM_POS_DEFAULT,
  trimDbToPos,
  trimMidiToDb,
  trimMidiToPos,
  trimPosToDb
} from "../src/trim.ts"

test("trim dB mapping is bipolar with 0 dB at the centre", () => {
  assert.equal(TRIM_DB_MIN, -13)
  assert.equal(TRIM_DB_MAX, 6)
  assert.equal(trimPosToDb(0), 0)
  assert.equal(trimPosToDb(-100), -13)
  assert.equal(trimPosToDb(100), 6)
  assert.equal(trimPosToDb(-50), -6.5)
  assert.equal(trimPosToDb(50), 3)
  assert.equal(trimDbToPos(0), 0)
  assert.equal(trimDbToPos(-13), -100)
  assert.equal(trimDbToPos(6), 100)
  assert.equal(trimDbToPos(-6.5), -50)
  assert.equal(trimDbToPos(3), 50)
})

test("centre detent snaps nearby trim travel back to 0", () => {
  assert.equal(TRIM_DEAD, 4)
  assert.equal(snapTrimPos(0), 0)
  assert.equal(snapTrimPos(3.9), 0)
  assert.equal(snapTrimPos(-3.9), 0)
  assert.equal(snapTrimPos(4), 4)
  assert.equal(snapTrimPos(-4), -4)
  assert.equal(trimPosToDb(2), 0)
  assert.equal(trimPosToDb(-2), 0)
})

test("reset returns trim to the 0 dB default", () => {
  assert.equal(resetTrimPos(), TRIM_POS_DEFAULT)
  assert.equal(trimPosToDb(resetTrimPos()), 0)
  assert.equal(formatTrimDb(0), "0")
  assert.equal(formatTrimDb(3), "+3")
  assert.equal(formatTrimDb(-4.5), "−4.5")
  assert.equal(formatTrimDb(6), "+6")
  assert.equal(formatTrimDb(-13), "−13")
})

test("MIDI trim maps 0..1 with centre at 0 dB", () => {
  assert.equal(trimMidiToPos(0.5), 0)
  assert.equal(trimMidiToDb(0.5), 0)
  assert.equal(trimMidiToPos(0), -100)
  assert.equal(trimMidiToDb(0), -13)
  assert.equal(trimMidiToPos(1), 100)
  assert.equal(trimMidiToDb(1), 6)
  assert.equal(trimMidiToDb(0.25), -6.5)
  assert.equal(trimMidiToDb(0.75), 3)
  assert.equal(trimMidiToPos(0.51), 0)
})
