import assert from "node:assert/strict"
import { test } from "node:test"
import {
  BANDS,
  CLIP,
  METER_ATTACK_TAU,
  METER_RELEASE_TAU,
  METER_ROWS,
  N,
  TAU,
  advancePadGlow,
  bandLevel,
  beatPhase,
  channelMeterLive,
  clipHot,
  dbLevel,
  decay,
  lightPadGlow,
  meterDelta,
  meterLedAmount,
  meterLedFillPx,
  meterZone,
  newChannelMeter,
  padCellAt,
  padGlowAbove,
  padTrailAbove,
  phaseDelta,
  rowLit,
  stepChannelMeter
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

test("channel meter attack is faster than exponential release", () => {
  let meter = newChannelMeter()
  stepChannelMeter(meter, 1, 1 / 60, 0)
  const afterAttack = meter.level
  assert.ok(afterAttack > 0.55, `attack should jump quickly, got ${afterAttack}`)
  const held = meter.level
  stepChannelMeter(meter, 0, 1 / 60, 1 / 60)
  const fallen = held - meter.level
  assert.ok(fallen < held * 0.08, `release should lag, dropped ${fallen}`)
  assert.ok(METER_ATTACK_TAU < METER_RELEASE_TAU)
})

test("pause decay is monotonic, smooth, and settles to zero with no residue", () => {
  let meter = newChannelMeter()
  const dt = 1 / 60
  let now = 0
  for (let i = 0; i < 11; i++) {
    now += dt
    stepChannelMeter(meter, 0.94, dt, now)
  }
  assert.ok(meter.level > 0.9)
  assert.ok(meter.peak > 0.9)
  let prevLevel = meter.level
  let prevPeak = meter.peak
  const drops: number[] = []
  for (let i = 0; i < 90; i++) {
    now += dt
    stepChannelMeter(meter, 0, dt, now)
    assert.ok(meter.level <= prevLevel + 1e-9, "pause must not raise the bar")
    assert.ok(meter.peak <= prevPeak + 1e-9, "pause must not raise the peak pip")
    const drop = prevLevel - meter.level
    drops.push(drop)
    assert.ok(drop < 0.07, `pause step too coarse: ${drop}`)
    prevLevel = meter.level
    prevPeak = meter.peak
  }
  assert.ok(meter.level < 0.08, `bar should have fallen after the pause window, got ${meter.level}`)
  const early = drops[2]!
  const late = drops[40]!
  assert.ok(late < early, "exponential release should slow as the bar falls")
  for (let i = 0; i < 240; i++) {
    now += dt
    stepChannelMeter(meter, 0, dt, now)
    assert.ok(meter.level <= prevLevel + 1e-9)
    prevLevel = meter.level
  }
  assert.equal(meter.level, 0)
  assert.equal(meter.peak, 0)
  assert.equal(channelMeterLive(meter, 0, now, 0), false)
})

test("pause decay stays frame-rate independent and never sticks above rest", () => {
  const run = (hz: number, seconds: number, sample: number) => {
    const meter = newChannelMeter()
    const dt = 1 / hz
    let now = 0
    const steps = Math.round(seconds * hz)
    for (let i = 0; i < steps; i++) {
      now += dt
      stepChannelMeter(meter, sample, dt, now)
    }
    return meter
  }
  const attack30 = run(30, 0.25, 0.88)
  const attack60 = run(60, 0.25, 0.88)
  const attack120 = run(120, 0.25, 0.88)
  assert.ok(Math.abs(attack30.level - attack60.level) < 0.02, `attack 30/60 ${attack30.level} vs ${attack60.level}`)
  assert.ok(Math.abs(attack60.level - attack120.level) < 0.02, `attack 60/120 ${attack60.level} vs ${attack120.level}`)

  const decay = (hz: number) => {
    const meter = run(hz, 0.25, 0.88)
    const dt = 1 / hz
    let now = 0.25
    const steps = Math.round(0.5 * hz)
    let prev = meter.level
    for (let i = 0; i < steps; i++) {
      now += dt
      stepChannelMeter(meter, 0, dt, now)
      assert.ok(meter.level <= prev + 1e-9)
      prev = meter.level
    }
    return meter
  }
  const fine = decay(60)
  const coarse = decay(30)
  const fast = decay(120)
  assert.ok(Math.abs(fine.level - coarse.level) < 0.02, `decay 30/60 ${coarse.level} vs ${fine.level}`)
  assert.ok(Math.abs(fine.level - fast.level) < 0.02, `decay 60/120 ${fine.level} vs ${fast.level}`)
  let meter = fine
  let now = 0.75
  for (let i = 0; i < 300; i++) {
    now += 1 / 60
    stepChannelMeter(meter, 0, 1 / 60, now)
  }
  assert.equal(meter.level, 0)
  assert.equal(meter.peak, 0)
})

test("meterDelta uses wall-clock time and does not assume 60 fps", () => {
  assert.equal(meterDelta(1000, 0), 1 / 30)
  assert.ok(Math.abs(meterDelta(1033.333, 1000) - 1 / 30) < 1e-4)
  assert.ok(Math.abs(meterDelta(1016.667, 1000) - 1 / 60) < 1e-4)
  assert.ok(Math.abs(meterDelta(1008.333, 1000) - 1 / 120) < 1e-4)
  assert.equal(meterDelta(1200, 1000), 0.1)
})

test("reduced motion snaps the channel meter to the live sample", () => {
  let meter = newChannelMeter()
  stepChannelMeter(meter, 0.8, 1 / 60, 0, true)
  assert.equal(meter.level, 0.8)
  assert.equal(meter.peak, 0.8)
  stepChannelMeter(meter, 0, 1 / 60, 1 / 60, true)
  assert.equal(meter.level, 0)
  assert.equal(meter.peak, 0)
})

test("30 fps pause decay stays monotonic and settles without a stuck residue", () => {
  const meter = newChannelMeter()
  const dt = 1 / 30
  let now = 0
  for (let i = 0; i < 11; i++) {
    now += dt
    stepChannelMeter(meter, 0.91, dt, now)
  }
  assert.ok(meter.level > 0.85)
  let prevLevel = meter.level
  let prevPeak = meter.peak
  for (let i = 0; i < 90; i++) {
    now += dt
    stepChannelMeter(meter, 0, dt, now)
    assert.ok(meter.level <= prevLevel + 1e-9)
    assert.ok(meter.peak <= prevPeak + 1e-9)
    assert.ok(prevLevel - meter.level < 0.14, `30 fps pause step too coarse: ${prevLevel - meter.level}`)
    prevLevel = meter.level
    prevPeak = meter.peak
  }
  assert.equal(meter.level, 0)
  assert.equal(meter.peak, 0)
  assert.equal(channelMeterLive(meter, 0, now, 0), false)
})

test("LED rows fade through a fractional edge instead of popping off", () => {
  assert.equal(meterLedAmount(0, 0), 0)
  assert.equal(meterLedAmount(1, METER_ROWS - 1), 1)
  const mid = meterLedAmount(0.5, 4)
  assert.ok(mid > 0.4 && mid < 0.6, `leading row should be partial, got ${mid}`)
  assert.equal(meterLedAmount(0.5, 3), 1)
  assert.equal(meterLedAmount(0.5, 5), 0)
})

test("pause falloff recedes through the top LED instead of dropping a whole block", () => {
  const ledH = 8
  let prevFill = meterLedFillPx(0.62, 5, ledH)
  assert.ok(prevFill > 0 && prevFill < ledH)
  const meter = newChannelMeter()
  meter.level = 0.62
  meter.peak = 0.7
  meter.peakHoldUntil = 0.16
  let now = 0.2
  const dt = 1 / 60
  for (let i = 0; i < 24; i++) {
    now += dt
    stepChannelMeter(meter, 0, dt, now)
    const fill = meterLedFillPx(meter.level, 5, ledH)
    assert.ok(fill <= prevFill + 1e-9)
    assert.ok(prevFill - fill < ledH * 0.45, `top LED dropped a whole block: ${prevFill} -> ${fill}`)
    prevFill = fill
  }
  assert.ok(meter.peak <= 0.7)
  assert.ok(meter.peak >= meter.level)
})
