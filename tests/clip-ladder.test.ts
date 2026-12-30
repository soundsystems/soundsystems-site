import assert from "node:assert/strict"
import { test } from "node:test"
import {
  CLIP,
  VU_CREST_FLAT_DB,
  VU_CREST_OPEN_DB,
  VU_OVER_SEGS,
  VU_OVER_STEP_DB,
  VU_OVER_STEPS,
  VU_PEAK_HOLD_FALLBACK_S,
  VU_SQUASH_BOOST_DB,
  bufferPeakRms,
  clearClipLadder,
  clipGlowAmt,
  clipLadderOn,
  inTrackOverSegs,
  newClipLadder,
  overloadScoreDb,
  overloadSteps,
  squashAmt,
  stepClipLadder,
  vuCapSkipSegs,
  vuOverMix,
  vuOverY
} from "../src/phosphor-levels.ts"

const dbToAmp = (db: number) => 10 ** (db / 20)

const openRms = (peak: number) => peak / dbToAmp(10)

const fillSquare = (n: number, peak: number) => {
  const buf = new Float32Array(n)
  for (let i = 0; i < n; i++) buf[i] = i % 2 === 0 ? peak : -peak
  return buf
}

const fillSpike = (n: number, peak: number) => {
  const buf = new Float32Array(n)
  buf[0] = peak
  return buf
}

test("overload steps follow the documented mixer thresholds", () => {
  assert.deepEqual([...VU_OVER_STEP_DB], [-1, 1, 3, 5, 6.66])
  assert.equal(VU_OVER_SEGS, 4)
  assert.equal(VU_OVER_STEPS, 5)
  assert.equal(overloadSteps(0.2, 0.1), 0)
  assert.equal(overloadSteps(CLIP, openRms(CLIP)), 0)
  assert.equal(overloadSteps(dbToAmp(-0.5), openRms(dbToAmp(-0.5))), 1)
  assert.equal(overloadSteps(dbToAmp(1.05), openRms(dbToAmp(1.05))), 2)
  assert.equal(overloadSteps(dbToAmp(3.05), openRms(dbToAmp(3.05))), 3)
  assert.equal(overloadSteps(dbToAmp(5.05), openRms(dbToAmp(5.05))), 4)
  assert.equal(overloadSteps(dbToAmp(6.7), openRms(dbToAmp(6.7))), 5)
  assert.equal(inTrackOverSegs(0), 0)
  assert.equal(inTrackOverSegs(1), 1)
  assert.equal(inTrackOverSegs(4), 4)
  assert.equal(inTrackOverSegs(5), 4)
})

test("a brickwalled buffer lights more steps than a lone transient at the same peak", () => {
  const peak = dbToAmp(-0.4)
  const brick = bufferPeakRms(fillSquare(64, peak))
  const spike = bufferPeakRms(fillSpike(64, peak))
  assert.ok(Math.abs(brick.peak - peak) < 1e-6)
  assert.ok(Math.abs(spike.peak - peak) < 1e-6)
  assert.ok(squashAmt(brick.peak, brick.rms) > squashAmt(spike.peak, spike.rms))
  assert.ok(overloadScoreDb(brick.peak, brick.rms) > overloadScoreDb(spike.peak, spike.rms))
  const brickSteps = overloadSteps(brick.peak, brick.rms)
  const spikeSteps = overloadSteps(spike.peak, spike.rms)
  assert.ok(spikeSteps >= 1, `transient should still light the first red, got ${spikeSteps}`)
  assert.ok(brickSteps > spikeSteps, `brickwall ${brickSteps} should beat transient ${spikeSteps}`)
  assert.ok(VU_SQUASH_BOOST_DB > 3)
  assert.ok(VU_CREST_OPEN_DB > VU_CREST_FLAT_DB)
})

test("red steps light instantly, hold one beat, then fall one step at a time", () => {
  const ladder = newClipLadder()
  const holdS = VU_PEAK_HOLD_FALLBACK_S
  assert.equal(holdS, 0.5)
  stepClipLadder(ladder, 4, 0, holdS)
  assert.equal(ladder.steps, 4)
  assert.equal(clipLadderOn(ladder), true)
  stepClipLadder(ladder, 1, 0.1, holdS)
  assert.equal(ladder.steps, 4, "held peak should ignore a quieter live reading")
  stepClipLadder(ladder, 5, 0.2, holdS)
  assert.equal(ladder.steps, 5, "attack is instant")
  stepClipLadder(ladder, 0, 0.3, holdS)
  assert.equal(ladder.steps, 5)
  stepClipLadder(ladder, 0, 0.2 + holdS - 0.001, holdS)
  assert.equal(ladder.steps, 5)
  stepClipLadder(ladder, 0, 0.2 + holdS, holdS)
  assert.equal(ladder.steps, 4)
  stepClipLadder(ladder, 0, 0.2 + holdS * 2, holdS)
  assert.equal(ladder.steps, 3)
  stepClipLadder(ladder, 0, 0.2 + holdS * 3, holdS)
  assert.equal(ladder.steps, 2)
  stepClipLadder(ladder, 0, 0.2 + holdS * 4, holdS)
  assert.equal(ladder.steps, 1)
  stepClipLadder(ladder, 0, 0.2 + holdS * 5, holdS)
  assert.equal(ladder.steps, 0)
  assert.equal(clipLadderOn(ladder), false)
})

test("reduced motion snaps the ladder to the live step count", () => {
  const ladder = newClipLadder()
  stepClipLadder(ladder, 4, 0, 0.5)
  stepClipLadder(ladder, 1, 0.05, 0.5, true)
  assert.equal(ladder.steps, 1)
  assert.equal(ladder.holdUntil, 0)
  clearClipLadder(ladder)
  assert.equal(ladder.steps, 0)
})

test("the red zone sits below the cap and lights from the bottom of the stack", () => {
  const segs = 26
  const skip = vuCapSkipSegs(136 - 13, segs)
  assert.ok(skip >= 2)
  const floor = vuOverY(segs, skip)
  const top = 1 - skip / segs
  const botMid = floor + 0.5 / segs
  const nextMid = floor + 1.5 / segs
  assert.equal(vuOverMix(botMid, segs, 1, skip), 1)
  assert.equal(vuOverMix(nextMid, segs, 1, skip), 0)
  assert.equal(vuOverMix(nextMid, segs, 2, skip), 1)
  assert.equal(vuOverMix(0.995, segs, 4, skip), 0)
  assert.ok(top < 1)
  assert.ok(clipGlowAmt(1) < clipGlowAmt(5))
  assert.equal(clipGlowAmt(0), 0)
})
