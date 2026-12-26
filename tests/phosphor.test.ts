import assert from "node:assert/strict"
import { test } from "node:test"
import { BANDS, CLIP, N, TAU, bandLevel, beatPhase, clipHot, dbLevel, decay, meterZone, phaseDelta, rowLit } from "../src/phosphor-levels.ts"

test("seven log bands run from sub to air", () => {
  assert.equal(BANDS.length, N)
  assert.equal(BANDS[0]![0], 30)
  assert.equal(BANDS[N - 1]![1], 14000)
  for (let i = 1; i < BANDS.length; i++) {
    assert.ok(BANDS[i]![0] >= BANDS[i - 1]![1])
    assert.ok(BANDS[i]![1] > BANDS[i]![0])
  }
})

test("bandLevel reads the peak bin inside the band", () => {
  const fftSize = 2048
  const sampleRate = 48000
  const freq = new Uint8Array(fftSize / 2)
  const binHz = sampleRate / fftSize
  const bassBin = Math.round(90 / binHz)
  freq[bassBin] = 200
  const bass = bandLevel(freq, sampleRate, fftSize, 60, 120)
  const air = bandLevel(freq, sampleRate, fftSize, 4000, 14000)
  assert.ok(bass > 0.5)
  assert.equal(air, 0)
})

test("rowLit fills from the floor as amplitude rises", () => {
  assert.equal(rowLit(0, 0), false)
  assert.equal(rowLit(1, 0), true)
  assert.equal(rowLit(1, N - 1), true)
  assert.equal(rowLit(0.2, 3), false)
})

test("afterglow decays toward zero over the phosphor tau", () => {
  const half = decay(1, TAU)
  assert.ok(half < 0.38 && half > 0.36)
  assert.ok(decay(1, TAU * 4) < 0.02)
})

test("beat phase wraps and lock delta stays signed", () => {
  assert.equal(beatPhase(0.5, 120, 0), 0)
  assert.ok(Math.abs(beatPhase(0.25, 120, 0) - 0.5) < 1e-9)
  assert.ok(Math.abs(phaseDelta(0.02, 0.98) - 0.04) < 1e-9)
  assert.ok(phaseDelta(0.1, 0.1) === 0)
})

test("channel meters use a -36 dB to 0 dB scale and clip above -1 dBFS", () => {
  assert.equal(dbLevel(0), 0)
  assert.equal(dbLevel(10 ** (-36 / 20)), 0)
  assert.ok(Math.abs(dbLevel(10 ** (-18 / 20)) - 0.5) < 1e-9)
  assert.equal(dbLevel(1), 1)
  assert.equal(meterZone(0), "g")
  assert.equal(meterZone(6), "y")
  assert.equal(meterZone(8), "r")
  assert.ok(CLIP > 0.89 && CLIP < 0.90)
  assert.equal(clipHot(0.5), false)
  assert.equal(clipHot(0.95), true)
})
