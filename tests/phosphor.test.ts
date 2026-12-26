import assert from "node:assert/strict"
import { test } from "node:test"
import {
  BANDS,
  CLIP,
  N,
  TAU,
  advancePadGlow,
  bandLevel,
  beatPhase,
  clipHot,
  dbLevel,
  decay,
  lightPadGlow,
  meterZone,
  padCellAt,
  padGlowAbove,
  padTrailAbove,
  phaseDelta,
  rowLit
} from "../src/phosphor-levels.ts"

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

const EPS = 0.02
const STEP = 1 / 60

const glowAt = (glow: Float32Array, x: number, y: number) => {
  const { col, row } = padCellAt(x, y)
  return glow[row * N + col]!
}

const settle = (glow: Float32Array, seconds: number, state: Parameters<typeof advancePadGlow>[2]) => {
  const steps = Math.round(seconds / STEP)
  for (let i = 0; i < steps; i++) advancePadGlow(glow, STEP, state)
}

test("latched XY pad glow stays lit after the afterglow window", () => {
  const glow = new Float32Array(N * N)
  const x = 0.55
  const y = 0.8
  lightPadGlow(glow, x, y, 1)
  settle(glow, 2.2, { snap: false, dragging: false, latched: true, x, y, clearIdle: false })
  assert.ok(glowAt(glow, x, y) > 0.95)
  assert.equal(padTrailAbove(glow, x, y, EPS), false)
  assert.equal(padGlowAbove(glow, EPS), true)
})

test("locked drag lets the old trail fade while the new point stays lit", () => {
  const glow = new Float32Array(N * N)
  const fromX = -0.7
  const fromY = 0.2
  const toX = 0.7
  const toY = 0.85
  lightPadGlow(glow, fromX, fromY, 1)
  advancePadGlow(glow, STEP, { snap: false, dragging: true, latched: true, x: toX, y: toY, clearIdle: false })
  assert.ok(glowAt(glow, fromX, fromY) > 0.9)
  settle(glow, 0.35, { snap: false, dragging: false, latched: true, x: toX, y: toY, clearIdle: false })
  assert.ok(glowAt(glow, fromX, fromY) < glowAt(glow, toX, toY))
  assert.ok(glowAt(glow, fromX, fromY) > EPS)
  settle(glow, 2.2, { snap: false, dragging: false, latched: true, x: toX, y: toY, clearIdle: false })
  assert.ok(glowAt(glow, toX, toY) > 0.95)
  assert.ok(glowAt(glow, fromX, fromY) < EPS)
  assert.equal(padTrailAbove(glow, toX, toY, EPS), false)
})

test("a knob override unlocks the pad so the held glow can fade out", () => {
  const glow = new Float32Array(N * N)
  const x = -0.35
  const y = 0.9
  lightPadGlow(glow, x, y, 1)
  settle(glow, 0.2, { snap: false, dragging: false, latched: true, x, y, clearIdle: false })
  assert.ok(glowAt(glow, x, y) > 0.95)
  settle(glow, 2.2, { snap: false, dragging: false, latched: false, x: 0, y: 0.5, clearIdle: true })
  assert.ok(glowAt(glow, x, y) < EPS)
  assert.equal(padGlowAbove(glow, EPS), false)
})

test("unlocking the XY pad lets the held glow fade out", () => {
  const glow = new Float32Array(N * N)
  const x = 0.4
  const y = 0.7
  lightPadGlow(glow, x, y, 1)
  settle(glow, 0.2, { snap: false, dragging: false, latched: true, x, y, clearIdle: false })
  assert.ok(glowAt(glow, x, y) > 0.95)
  settle(glow, 2.2, { snap: false, dragging: false, latched: false, x: 0, y: 0.5, clearIdle: true })
  assert.ok(glowAt(glow, x, y) < EPS)
  assert.equal(padGlowAbove(glow, EPS), false)
})

test("reduced motion snaps a latched pad to the hold splash", () => {
  const glow = new Float32Array(N * N)
  lightPadGlow(glow, -0.6, 0.25, 1)
  lightPadGlow(glow, 0.6, 0.8, 1)
  advancePadGlow(glow, STEP, { snap: true, dragging: false, latched: true, x: 0.6, y: 0.8, clearIdle: false })
  assert.ok(glowAt(glow, 0.6, 0.8) > 0.95)
  assert.ok(glowAt(glow, -0.6, 0.25) < EPS)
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
