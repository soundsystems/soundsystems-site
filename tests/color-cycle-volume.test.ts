import assert from "node:assert/strict"
import { test } from "node:test"
import {
  AUDIBLE_ATTACK,
  AUDIBLE_RELEASE,
  AUDIBLE_RMS_FLOOR,
  VOLUME_DIM_FLOOR,
  VOLUME_PEAK_SEED,
  dimWordRows,
  newVolumeMeter,
  rmsLevel,
  rowBrightness,
  newAudibleHold,
  stepAudibleGate,
  stepAudibleHold,
  stepVolumeMeter,
  titleLightColor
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

test("audible gate stays shut through silence even if a deck is marked playing", () => {
  let gate = 0
  for (let i = 0; i < 11; i++) gate = stepAudibleGate(gate, 0, 1 / 30)
  assert.equal(gate, 0)
  assert.equal(titleLightColor(1, gate), 0)
})

test("audible gate opens only after real level arrives, then title lights follow the brake", () => {
  let gate = 0
  const dt = 1 / 30
  // Resume: platter already winding, but the analyser is still silent.
  for (let i = 0; i < 8; i++) gate = stepAudibleGate(gate, 0.0004, dt)
  assert.equal(gate, 0)
  assert.equal(titleLightColor(0.55, gate), 0)

  // First audible samples after the brake wind-up begins.
  gate = stepAudibleGate(gate, 0.04, dt)
  assert.ok(gate > 0.4, `attack should open quickly, got ${gate}`)
  const winding = titleLightColor(0.55, gate)
  assert.ok(winding > 0.2 && winding < 0.55)

  for (let i = 0; i < 10; i++) gate = stepAudibleGate(gate, 0.08, dt)
  assert.ok(gate > 0.95)
  assert.ok(Math.abs(titleLightColor(0.55, gate) - 0.55) < 0.03)
  assert.equal(titleLightColor(1, gate) > 0.95, true)
})

test("audible gate holds through a brief quiet gap and settles after a pause", () => {
  let gate = 1
  const dt = 1 / 30
  gate = stepAudibleGate(gate, 0.001, dt)
  assert.ok(gate > 0.85, `brief gap should not dump the lights, got ${gate}`)
  for (let i = 0; i < 24; i++) gate = stepAudibleGate(gate, 0, dt)
  assert.ok(gate < 0.08, `pause should fade the gate, got ${gate}`)
  for (let i = 0; i < 30; i++) gate = stepAudibleGate(gate, 0, dt)
  assert.equal(gate, 0)
  assert.ok(AUDIBLE_ATTACK < AUDIBLE_RELEASE)
  assert.ok(AUDIBLE_RMS_FLOOR < 0.01)
})

test("reduced motion snaps the audible gate to the live sample", () => {
  assert.equal(stepAudibleGate(0, 0.05, 1 / 30, true), 1)
  assert.equal(stepAudibleGate(1, 0, 1 / 30, true), 0)
  assert.equal(titleLightColor(1, 0), 0)
})

test("track-swap cruise cannot light the word until the new deck is heard", () => {
  const cruise = 1
  let gate = 1
  // Load gap: platter still at 1x, analyser silent.
  for (let i = 0; i < 40; i++) gate = stepAudibleGate(gate, 0, 1 / 30)
  assert.equal(titleLightColor(cruise, gate), 0)
  // New track becomes audible: lights return with the gate, not with the playing flag.
  gate = stepAudibleGate(gate, 0.06, 1 / 30)
  assert.ok(titleLightColor(cruise, gate) > 0.4)
})

const playingReady = (trackId: string | null) => ({
  active: true,
  playing: true,
  ready: true,
  trackId
})

test("held audible gate stays closed on a cold start before audio arrives", () => {
  let hold = newAudibleHold()
  const live = playingReady("cold-start")
  const dt = 1 / 30
  for (let i = 0; i < 11; i++) hold = stepAudibleHold(hold, 0, dt, live)
  assert.equal(hold.gate, 0)
  assert.equal(hold.latched, false)
  assert.equal(titleLightColor(1, hold.gate), 0)
  for (let i = 0; i < 8; i++) hold = stepAudibleHold(hold, 0.0004, dt, live)
  assert.equal(hold.gate, 0)
  assert.equal(hold.latched, false)
})

test("held audible gate stays open through a quiet valley after the first peak", () => {
  let hold = newAudibleHold()
  const live = playingReady("peak-valley")
  const dt = 1 / 30
  for (let i = 0; i < 8; i++) hold = stepAudibleHold(hold, 0, dt, live)
  assert.equal(hold.gate, 0)

  let prev = hold.gate
  hold = stepAudibleHold(hold, 0.04, dt, live)
  assert.ok(hold.gate > prev, `first peak should open the gate, got ${hold.gate}`)
  prev = hold.gate
  for (let i = 0; i < 10; i++) {
    hold = stepAudibleHold(hold, 0.08, dt, live)
    assert.ok(hold.gate + 1e-9 >= prev, `attack should rise monotonically, ${prev} -> ${hold.gate}`)
    prev = hold.gate
  }
  assert.equal(hold.latched, true)
  assert.ok(hold.gate > 0.95)

  for (let i = 0; i < 24; i++) {
    hold = stepAudibleHold(hold, 0, dt, live)
    assert.ok(hold.gate + 1e-9 >= prev, `quiet valley must not dip the gate, ${prev} -> ${hold.gate}`)
    prev = hold.gate
  }
  assert.ok(hold.gate > 0.95)
  assert.equal(hold.latched, true)
  assert.ok(titleLightColor(1, hold.gate) > 0.95)

  // A startup buffer can peak on the first heard frame and drop right after.
  hold = newAudibleHold()
  hold = stepAudibleHold(hold, 0.08, dt, live)
  assert.equal(hold.latched, true)
  prev = hold.gate
  for (let i = 0; i < 16; i++) {
    hold = stepAudibleHold(hold, 0, dt, live)
    assert.ok(hold.gate + 1e-9 >= prev, `first-frame peak then valley must not re-spring, ${prev} -> ${hold.gate}`)
    prev = hold.gate
  }
  assert.ok(hold.gate > 0.95)
})

test("held audible gate resets on track swap until the new track is heard", () => {
  let hold = newAudibleHold()
  const dt = 1 / 30
  const first = playingReady("track-one")
  for (let i = 0; i < 10; i++) hold = stepAudibleHold(hold, 0.08, dt, first)
  assert.equal(hold.latched, true)
  assert.ok(hold.gate > 0.95)

  const loading = { active: true, playing: true, ready: false, trackId: "track-two" }
  hold = stepAudibleHold(hold, 0, dt, loading)
  assert.equal(hold.latched, false)
  for (let i = 0; i < 40; i++) hold = stepAudibleHold(hold, 0, dt, loading)
  assert.equal(hold.gate, 0)
  assert.equal(titleLightColor(1, hold.gate), 0)

  const next = playingReady("track-two")
  for (let i = 0; i < 8; i++) hold = stepAudibleHold(hold, 0, dt, next)
  assert.equal(hold.gate, 0)
  assert.equal(hold.latched, false)
  hold = stepAudibleHold(hold, 0.06, dt, next)
  assert.equal(hold.latched, true)
  assert.ok(titleLightColor(1, hold.gate) > 0.4)
})

test("held audible gate closes and resets when the deck stops", () => {
  let hold = newAudibleHold()
  const dt = 1 / 30
  const live = playingReady("stop-reset")
  for (let i = 0; i < 10; i++) hold = stepAudibleHold(hold, 0.08, dt, live)
  assert.equal(hold.latched, true)
  assert.ok(hold.gate > 0.95)

  const winding = { active: true, playing: false, ready: true, trackId: "stop-reset" }
  hold = stepAudibleHold(hold, 0, dt, winding)
  assert.equal(hold.latched, true, "brake wind-down keeps the hold so motor * gain can close the word")
  assert.ok(hold.gate > 0.95)

  const stopped = { active: false, playing: false, ready: true, trackId: "stop-reset" }
  hold = stepAudibleHold(hold, 0, dt, stopped)
  assert.equal(hold.gate, 0)
  assert.equal(hold.latched, false)
  assert.equal(titleLightColor(1, hold.gate), 0)
})
