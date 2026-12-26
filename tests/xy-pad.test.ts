import assert from "node:assert/strict"
import { test } from "node:test"
import {
  fxDriver,
  knobAdjustTakesFx,
  mapXyToFx,
  nearestBeatIndex,
  padTouchTakesFx,
  ROLL_XY_BEATS,
  TRANS_XY_BEATS,
  XY_FLANGER_FAST,
  XY_FLANGER_SLOW,
  XY_FX,
  XY_REVERB_TAILS,
  xyPadLiveWet,
  xyWet
} from "../src/xy-pad.ts"
import { reverbRebuildNeeded } from "../src/sound-engine.ts"

test("every selector FX maps Y to wet and keeps wet in range", () => {
  for (const type of XY_FX) {
    assert.equal(mapXyToFx(type, 0, 0).wet, 0)
    assert.equal(mapXyToFx(type, 0, 1).wet, 1)
    assert.ok(mapXyToFx(type, -1, 0.4).wet > 0.39 && mapXyToFx(type, 1, 0.4).wet < 0.41)
    assert.equal(xyWet(-0.2), 0)
    assert.equal(xyWet(1.4), 1)
  }
})

test("reverb X steps quantized tails from a short room to a long hall", () => {
  const short = mapXyToFx("reverb", -1, 0.8)
  const mid = mapXyToFx("reverb", 0, 0.8)
  const long = mapXyToFx("reverb", 1, 0.8)
  assert.equal(short.seconds, XY_REVERB_TAILS[0])
  assert.equal(long.seconds, XY_REVERB_TAILS[XY_REVERB_TAILS.length - 1])
  assert.ok(short.seconds >= 0.2 && short.seconds <= 0.21)
  assert.ok(long.seconds >= 6.4 && long.seconds <= 6.5)
  assert.ok(short.seconds < mid.seconds)
  assert.ok(mid.seconds < long.seconds)
  assert.equal(mapXyToFx("reverb", 0.3, 0.1).seconds, mapXyToFx("reverb", 0.3, 0.9).seconds)
  const seen = new Set<number>()
  for (let i = 0; i <= 20; i++) seen.add(mapXyToFx("reverb", -1 + i / 10, 0.5).seconds)
  assert.ok(seen.size <= XY_REVERB_TAILS.length)
  assert.ok(seen.size >= 6)
  for (const sec of seen) assert.ok((XY_REVERB_TAILS as readonly number[]).includes(sec))
  assert.equal(short.type, "reverb")
})

test("reverb rebuilds only when the tail moves enough to hear", () => {
  assert.equal(reverbRebuildNeeded(0, 0.2), true)
  assert.equal(reverbRebuildNeeded(1, 1.02), false)
  assert.equal(reverbRebuildNeeded(0.2, 0.32), true)
  assert.equal(reverbRebuildNeeded(6.5, 6.5), false)
  assert.equal(reverbRebuildNeeded(2, 2.2), true)
})

test("flanger X slows the LFO across a musical range and Y deepens the sweep", () => {
  const fast = mapXyToFx("flanger", -1, 0.5)
  const slow = mapXyToFx("flanger", 1, 0.5)
  assert.ok(Math.abs(fast.seconds - XY_FLANGER_FAST) < 1e-9)
  assert.ok(Math.abs(slow.seconds - XY_FLANGER_SLOW) < 1e-9)
  assert.ok(fast.seconds < slow.seconds)
  assert.ok(mapXyToFx("flanger", 0, 0.1).depth < mapXyToFx("flanger", 0, 0.9).depth)
  assert.equal(mapXyToFx("flanger", 0.2, 0).depth, 0)
  assert.equal(mapXyToFx("flanger", 0.2, 1).depth, 1)
  let prev = fast.seconds
  for (let i = 1; i <= 10; i++) {
    const next = mapXyToFx("flanger", -1 + i / 5, 0.6).seconds
    assert.ok(next > prev)
    prev = next
  }
})

test("trans X steps through DJ chop rates from 1/16 to 2 beats", () => {
  assert.deepEqual([...TRANS_XY_BEATS], [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2])
  assert.equal(mapXyToFx("trans", -1, 1).beats, TRANS_XY_BEATS[0])
  assert.equal(mapXyToFx("trans", 1, 1).beats, TRANS_XY_BEATS[TRANS_XY_BEATS.length - 1])
  assert.ok(mapXyToFx("trans", -1, 1).beats < mapXyToFx("trans", 1, 1).beats)
  const seen = new Set<number>()
  for (let i = 0; i <= 20; i++) seen.add(mapXyToFx("trans", -1 + i / 10, 0.7).beats)
  assert.deepEqual([...seen].sort((a, b) => a - b), [...TRANS_XY_BEATS])
  assert.ok(!seen.has(1 / 32))
  assert.ok(!seen.has(4) && !seen.has(8) && !seen.has(16) && !seen.has(32))
})

test("trans Y sets gate depth across the full vertical range", () => {
  assert.equal(mapXyToFx("trans", 0, 0).depth, 0)
  assert.equal(mapXyToFx("trans", 0, 1).depth, 1)
  assert.ok(mapXyToFx("trans", 0, 0.2).depth < mapXyToFx("trans", 0, 0.8).depth)
  assert.equal(mapXyToFx("trans", -0.4, 0.35).depth, 0.35)
  assert.equal(mapXyToFx("trans", 0.6, 0.35).beats, mapXyToFx("trans", 0.6, 0.9).beats)
})

test("roll X steps through playable DJ roll sizes from 1/8 to 4 beats", () => {
  assert.deepEqual([...ROLL_XY_BEATS], [1 / 8, 1 / 4, 1 / 2, 1, 2, 4])
  assert.equal(mapXyToFx("roll", -1, 1).beats, ROLL_XY_BEATS[0])
  assert.equal(mapXyToFx("roll", 1, 1).beats, ROLL_XY_BEATS[ROLL_XY_BEATS.length - 1])
  assert.ok(mapXyToFx("roll", -1, 1).beats < mapXyToFx("roll", 1, 1).beats)
  const seen = new Set<number>()
  for (let i = 0; i <= 20; i++) seen.add(mapXyToFx("roll", -1 + i / 10, 0.15).beats)
  assert.deepEqual([...seen].sort((a, b) => a - b), [...ROLL_XY_BEATS])
  assert.ok(!seen.has(1 / 32) && !seen.has(1 / 16))
  assert.ok(!seen.has(8) && !seen.has(16) && !seen.has(32))
})

test("roll Y still maps wet, and X alone changes roll size", () => {
  assert.equal(mapXyToFx("roll", 0.4, 0).wet, 0)
  assert.ok(mapXyToFx("roll", 0, 0.2).wet < mapXyToFx("roll", 0, 0.8).wet)
  assert.equal(mapXyToFx("roll", -1, 0).beats, ROLL_XY_BEATS[0])
  assert.equal(mapXyToFx("roll", 1, 0).beats, ROLL_XY_BEATS[ROLL_XY_BEATS.length - 1])
  assert.equal(mapXyToFx("roll", 0.4, 0.1).beats, mapXyToFx("roll", 0.4, 0.9).beats)
})

test("filter X sweeps low-pass to high-pass and Y=0 bypasses", () => {
  const lp = mapXyToFx("filter", -1, 0.7)
  const bp = mapXyToFx("filter", 0, 0.7)
  const hp = mapXyToFx("filter", 1, 0.7)
  assert.equal(lp.pos, -1)
  assert.equal(bp.pos, 0)
  assert.equal(hp.pos, 1)
  assert.equal(mapXyToFx("filter", -1.4, 0.5).pos, -1)
  assert.equal(mapXyToFx("filter", 1.8, 0.5).pos, 1)
  assert.ok(lp.wet === hp.wet)
  assert.equal(mapXyToFx("filter", 0.2, 0).wet, 0)
  assert.ok(mapXyToFx("filter", 0.2, 0.15).wet < mapXyToFx("filter", 0.2, 0.85).wet)
  assert.equal(mapXyToFx("filter", 0.2, 1).wet, 1)
})

test("switching FX keeps the pad point and changes the driven params", () => {
  const x = 0.6
  const y = 0.75
  const mapped = XY_FX.map((type) => mapXyToFx(type, x, y))
  for (let i = 0; i < XY_FX.length; i++) {
    assert.equal(mapped[i]!.wet, y)
    assert.equal(mapped[i]!.type, XY_FX[i])
  }
  assert.notEqual(mapXyToFx("reverb", x, y).seconds, mapXyToFx("flanger", x, y).seconds)
  assert.equal(mapXyToFx("filter", x, y).pos, x)
  assert.equal(mapXyToFx("reverb", x, y).pos, 0)
  assert.equal(mapXyToFx("trans", x, y).depth, y)
  assert.notEqual(mapXyToFx("roll", x, y).beats, mapXyToFx("trans", x, y).beats)
})

test("touching the pad drives wet even when the FX switch is off", () => {
  assert.equal(xyPadLiveWet(false, 0.8, 0.4), 0.8)
  assert.equal(xyPadLiveWet(false, 0, 0.4), 0)
  assert.equal(xyPadLiveWet(false, null, 0.4), 0)
  assert.equal(xyPadLiveWet(true, null, 0.4), 0.4)
  assert.equal(xyPadLiveWet(true, 0.9, 0.1), 0.9)
})

const FX_BEAT_STEPS = [1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8, 16, 32] as const

test("nearestBeatIndex snaps a pad rate onto the FX step list", () => {
  assert.equal(nearestBeatIndex(1, FX_BEAT_STEPS), 5)
  assert.equal(nearestBeatIndex(1 / 16, FX_BEAT_STEPS), 1)
  assert.equal(nearestBeatIndex(4, FX_BEAT_STEPS), 7)
  assert.equal(nearestBeatIndex(mapXyToFx("trans", -1, 1).beats, FX_BEAT_STEPS), 1)
  assert.equal(nearestBeatIndex(mapXyToFx("roll", 1, 1).beats, FX_BEAT_STEPS), 7)
})

test("knob edits override the pad, and a later pad touch takes control again", () => {
  assert.equal(fxDriver(false), "knobs")
  assert.equal(fxDriver(true), "pad")

  const locked = { wet: 0.82, beat: 0.25 }
  assert.equal(xyPadLiveWet(true, locked.wet, 0.1), locked.wet)

  const afterWet = knobAdjustTakesFx(true)
  assert.equal(afterWet.driver, "knobs")
  assert.equal(afterWet.releasePad, true)
  assert.equal(fxDriver(afterWet.driver === "pad"), "knobs")
  assert.equal(xyPadLiveWet(true, afterWet.releasePad ? null : locked.wet, 0.35), 0.35)

  const afterRate = knobAdjustTakesFx(true)
  assert.equal(afterRate.releasePad, true)
  assert.equal(xyPadLiveWet(true, null, 0.35), 0.35)

  const idleKnob = knobAdjustTakesFx(false)
  assert.equal(idleKnob.releasePad, false)
  assert.equal(idleKnob.driver, "knobs")

  const retake = padTouchTakesFx()
  assert.equal(retake.driver, "pad")
  assert.equal(retake.releasePad, false)
  assert.equal(fxDriver(true), "pad")
  assert.equal(xyPadLiveWet(true, 0.64, 0.35), 0.64)
})
