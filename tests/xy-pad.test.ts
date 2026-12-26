import assert from "node:assert/strict"
import { test } from "node:test"
import { mapXyToFx, XY_BEATS, XY_FX, xyWet } from "../src/xy-pad.ts"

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

test("trans and roll X step through beat sizes", () => {
  for (const type of ["trans", "roll"] as const) {
    assert.equal(mapXyToFx(type, -1, 1).beats, XY_BEATS[0])
    assert.equal(mapXyToFx(type, 1, 1).beats, XY_BEATS[XY_BEATS.length - 1])
    assert.ok(mapXyToFx(type, -1, 1).beats < mapXyToFx(type, 1, 1).beats)
    assert.ok(mapXyToFx(type, 0, 0.2).wet < mapXyToFx(type, 0, 0.8).wet)
  }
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
  assert.equal(mapXyToFx("roll", x, y).beats, mapXyToFx("trans", x, y).beats)
})
