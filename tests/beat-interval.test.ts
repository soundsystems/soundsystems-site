import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import {
  BEAT_INTERVALS,
  beatIntervalWord,
  cycleBeatInterval,
  resetBeatInterval,
  selectedBeatInterval,
  selectedBeatLabel
} from "../src/beat-interval.ts"

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8")

test("beat selector keeps 1/4, 1/2 and 1, and adds 1/16, 1/8, 2 and 4", () => {
  resetBeatInterval()
  assert.deepEqual(
    BEAT_INTERVALS.map((step) => step.label),
    ["1/16", "1/8", "1/4", "1/2", "1", "2", "4"]
  )
  assert.deepEqual(
    BEAT_INTERVALS.map((step) => step.v),
    [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4]
  )
  assert.equal(selectedBeatInterval(), 1 / 2)
  assert.equal(selectedBeatLabel(), "1/2")
})

test("tapping the beat selector cycles through 2 and 4, then wraps down to 1/16", () => {
  resetBeatInterval()
  const seen: string[] = [selectedBeatLabel()]
  for (let i = 0; i < BEAT_INTERVALS.length; i++) seen.push(cycleBeatInterval().label)
  assert.deepEqual(seen, ["1/2", "1", "2", "4", "1/16", "1/8", "1/4", "1/2"])
  resetBeatInterval()
})

test("each beat selector step doubles or halves, matching Serato increments", () => {
  for (let i = 1; i < BEAT_INTERVALS.length; i++) {
    assert.equal(BEAT_INTERVALS[i]!.v, BEAT_INTERVALS[i - 1]!.v * 2)
  }
})

test("labels use beats only when the step is longer than one beat", () => {
  assert.equal(beatIntervalWord(1 / 16), "beat")
  assert.equal(beatIntervalWord(1 / 4), "beat")
  assert.equal(beatIntervalWord(1), "beat")
  assert.equal(beatIntervalWord(2), "beats")
  assert.equal(beatIntervalWord(4), "beats")
})

test("jump tools, Beat FX steps, and roll pads all include 2 and 4", () => {
  const dj = read("../src/dj.ts")
  const app = read("../src/App.ts")
  assert.match(dj, /from "\.\/beat-interval\.ts"/)
  assert.match(dj, /cycleBeatInterval\(\)/)
  assert.match(dj, /selectedBeatInterval\(\)/)
  assert.match(dj, /\{ v: 2, label: "2" \}/)
  assert.match(dj, /\{ v: 4, label: "4" \}/)
  assert.match(dj, /ROLL_BEATS = \[1 \/ 32, 1 \/ 16, 1 \/ 8, 1 \/ 4, 1 \/ 2, 1, 2, 4\]/)
  assert.match(app, /ROLL_PADS = \["1\/32", "1\/16", "1\/8", "1\/4", "1\/2", "1", "2", "4"\]/)
})

test("tap to flip reads the live beat selector and the deck tempo", () => {
  const player = read("../src/player.ts")
  assert.match(player, /selectedBeatInterval\(\)/)
  assert.match(player, /censorWallSeconds\(bpm, cruise, pos, grid, beats\)/)
  assert.match(player, /beats \}/)
  const engine = read("../src/sound-engine.ts")
  assert.match(engine, /d\.censor\.beats/)
  assert.match(engine, /beatMul \* 60/)
})
