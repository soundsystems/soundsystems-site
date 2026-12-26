import assert from "node:assert/strict"
import { test } from "node:test"
import {
  VOLUME_DIM_FLOOR,
  VOLUME_PEAK_SEED,
  dimWordRows,
  newVolumeMeter,
  rmsLevel,
  rowBrightness,
  stepVolumeMeter
} from "../src/color-cycle-volume.ts"

const tone = (amp: number, n = 2048) => {
  const buf = new Float32Array(n)
  for (let i = 0; i < n; i++) buf[i] = amp * Math.sin((i / n) * Math.PI * 8)
  return buf
}

test("rmsLevel is near zero for silence and tracks tone amplitude", () => {
  assert.equal(rmsLevel(new Float32Array(64)), 0)
  const quiet = rmsLevel(tone(0.05))
  const loud = rmsLevel(tone(0.4))
  assert.ok(quiet > 0.02 && quiet < 0.05)
  assert.ok(loud > quiet * 6)
})

test("a quiet intro stays low and an average-peak level fills the y-axis", () => {
  let meter = newVolumeMeter()
  for (let i = 0; i < 12; i++) meter = stepVolumeMeter(meter, 0.03, 1 / 30)
  assert.ok(meter.height < 0.35, `quiet height ${meter.height}`)
  for (let i = 0; i < 24; i++) meter = stepVolumeMeter(meter, VOLUME_PEAK_SEED, 1 / 30)
  assert.ok(meter.height > 0.9, `peak height ${meter.height}`)
})

test("the meter attacks faster than it releases", () => {
  let meter = newVolumeMeter()
  meter = stepVolumeMeter(meter, 0.2, 1 / 30)
  const risen = meter.height
  const afterAttack = meter.env
  meter = stepVolumeMeter(meter, 0, 1 / 30)
  const fallen = afterAttack - meter.env
  assert.ok(afterAttack > 0.1)
  assert.ok(fallen < afterAttack * 0.35, "release should lag the attack")
  assert.ok(risen > 0.4)
})

test("quiet level lights only the bottom rows; peak level reaches the top", () => {
  const heightPx = 230
  const quietTop = rowBrightness(8, heightPx, 0.22)
  const quietBottom = rowBrightness(heightPx - 8, heightPx, 0.22)
  const peakTop = rowBrightness(8, heightPx, 1)
  const peakBottom = rowBrightness(heightPx - 8, heightPx, 1)
  assert.equal(quietBottom, 1)
  assert.equal(quietTop, VOLUME_DIM_FLOOR)
  assert.equal(peakTop, 1)
  assert.equal(peakBottom, 1)
})

test("dimWordRows keeps a faint floor on unlit upper dots", () => {
  const width = 4
  const heightPx = 20
  const dst = new Uint32Array(width * heightPx)
  const white = ((255 << 24) | (200 << 16) | (200 << 8) | 200) >>> 0
  dst.fill(white)
  dimWordRows(dst, width, heightPx, 0.25)
  const top = dst[0]! & 255
  const bottom = dst[(heightPx - 1) * width]! & 255
  assert.equal(bottom, 200)
  assert.ok(top > 0)
  assert.ok(top < 200)
  assert.ok(Math.abs(top - Math.round(200 * VOLUME_DIM_FLOOR)) <= 1)
})
