import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const src = readFileSync(new URL("../src/waveform.ts", import.meta.url), "utf8")
const floorMatch = src.match(/const MIN_BEAT_CONFIDENCE = ([0-9.]+)/)
const floor = floorMatch ? Number(floorMatch[1]) : NaN

const ticksAllowed = (confidence: number | undefined) =>
  typeof confidence === "number" && confidence >= floor && confidence <= 1

test("waveform beat markers use a 0.64 confidence floor", () => {
  assert.equal(floor, 0.64)
  assert.match(src, /confidence >= MIN_BEAT_CONFIDENCE && confidence <= 1/)
})

test("grids at or above 0.64 keep beat ticks, looser grids stay hidden", () => {
  assert.equal(ticksAllowed(0.64), true)
  assert.equal(ticksAllowed(0.7), true)
  assert.equal(ticksAllowed(1), true)
  assert.equal(ticksAllowed(0.63), false)
  assert.equal(ticksAllowed(undefined), false)
})
