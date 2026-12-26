import assert from "node:assert/strict"
import { test } from "node:test"
import { mapXyToFx, ROLL_XY_BEATS, TRANS_XY_BEATS, XY_BEATS, XY_FX, xyWet } from "../src/xy-pad.ts"

test("every selector FX maps Y to wet and keeps wet in range", () => {
  for (const type of XY_FX) {
    assert.equal(mapXyToFx(type, 0, 0).wet, 0)
    assert.equal(mapXyToFx(type, 0, 1).wet, 1)
    assert.ok(mapXyToFx(type, -1, 0.4).wet > 0.39 && mapXyToFx(type, 1, 0.4).wet < 0.41)
    assert.equal(xyWet(-0.2), 0)
    assert.equal(xyWet(1.4), 1)
  }
})

test("reverb X lengthens decay and Y does not change decay", () => {
  const short = mapXyToFx("reverb", -1, 0.8)
  const mid = mapXyToFx("reverb", 0, 0.8)
  const long = mapXyToFx("reverb", 1, 0.8)
  assert.ok(short.seconds < mid.seconds)
  assert.ok(mid.seconds < long.seconds)
  assert.equal(mapXyToFx("reverb", 0.3, 0.1).seconds, mapXyToFx("reverb", 0.3, 0.9).seconds)
  assert.equal(short.type, "reverb")
})

test("flanger X slows the LFO and Y deepens the sweep", () => {
  const fast = mapXyToFx("flanger", -1, 0.5)
  const slow = mapXyToFx("flanger", 1, 0.5)
  assert.ok(fast.seconds < slow.seconds)
  assert.ok(mapXyToFx("flanger", 0, 0.1).depth < mapXyToFx("flanger", 0, 0.9).depth)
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
  assert.ok(mapXyToFx("roll", 0, 0.2).wet < mapXyToFx("roll", 0, 0.8).wet)
  assert.equal(mapXyToFx("roll", -1, 0).beats, ROLL_XY_BEATS[0])
  assert.equal(mapXyToFx("roll", 1, 0).beats, ROLL_XY_BEATS[ROLL_XY_BEATS.length - 1])
  assert.equal(mapXyToFx("roll", 0.4, 0.1).beats, mapXyToFx("roll", 0.4, 0.9).beats)
})

test("filter X sweeps low-pass to high-pass and Y sets wet", () => {
  const lp = mapXyToFx("filter", -1, 0.7)
  const bp = mapXyToFx("filter", 0, 0.7)
  const hp = mapXyToFx("filter", 1, 0.7)
  assert.equal(lp.pos, -1)
  assert.equal(bp.pos, 0)
  assert.equal(hp.pos, 1)
  assert.ok(lp.wet === hp.wet)
  assert.ok(mapXyToFx("filter", 0.2, 0.15).wet < mapXyToFx("filter", 0.2, 0.85).wet)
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
  assert.equal(mapXyToFx("reverb", x, y).beats, XY_BEATS[Math.round(((x + 1) / 2) * (XY_BEATS.length - 1))])
  assert.notEqual(mapXyToFx("roll", x, y).beats, mapXyToFx("trans", x, y).beats)
})
