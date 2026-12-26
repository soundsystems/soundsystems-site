import assert from "node:assert/strict"
import { test } from "node:test"
import { fitStem, stemLag, takeProbe } from "../src/stem-align.ts"

const tone = (n: number, _hz: number, _sr: number, shift = 0) => {
  const out = new Int16Array(n)
  for (let i = 0; i < n; i++) {
    const src = i - shift
    // A chirp, not a pure tone: a sine repeats every period and the lag
    // search can lock onto the wrong cycle.
    out[i] = src < 0 || src >= n ? 0 : Math.round(Math.sin(src * 0.017 + src * src * 1e-7) * 12000)
  }
  return out
}

test("stemLag yields between windows and still finds a known shift", async () => {
  const sr = 22050
  const n = sr * 7
  const mix = tone(n, 220, sr)
  const probe = takeProbe(mix, sr)
  assert.ok(probe)
  let yields = 0
  const lag = await stemLag(probe, tone(n, 220, sr, 11), tone(n, 220, sr, 11), sr, async () => {
    yields++
  })
  assert.ok(yields >= 3, `expected a yield per window, got ${yields}`)
  assert.equal(lag, 11)
})

test("fitStem pads or trims onto the track length", () => {
  const src = new Int16Array([1, 2, 3, 4, 5])
  const fitted = fitStem(src, 7, 0)
  assert.equal(fitted.length, 7)
  assert.equal(fitted[0], 1)
  assert.equal(fitted[4], 5)
  assert.equal(fitted[6], 0)
})

test("fitStem returns the same buffer when no shift or pad is needed", () => {
  const src = new Int16Array([1, 2, 3, 4, 5])
  assert.equal(fitStem(src, 5, 0), src)
})

test("stereo probe and lag use the mono sum and the same shift fits both planes", async () => {
  const sr = 22050
  const n = sr * 7
  const left = tone(n, 220, sr)
  const right = tone(n, 220, sr)
  const probe = takeProbe(left, sr, right)
  assert.ok(probe)
  const lag = await stemLag(probe, tone(n, 220, sr, 11), tone(n, 220, sr, 11), sr, async () => {}, tone(n, 220, sr, 11), tone(n, 220, sr, 11))
  assert.equal(lag, 11)
  const fittedL = fitStem(left, n, lag)
  const fittedR = fitStem(right, n, lag)
  assert.equal(fittedL.length, n)
  assert.equal(fittedR.length, n)
})
