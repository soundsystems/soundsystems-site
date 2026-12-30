import assert from "node:assert/strict"
import { test } from "node:test"
import { clampPlayScale, clampPlayScaleY, crossfadeWordmark, deckMotion, maxPlayScaleForLayout, playScaleColorsLift, playScaleShiftX, playScaleWordmark, scalePlayBox, stepTitleColor, stretchWordmark, titlePlayOmega, WORDMARK_PLAY_CLEARANCE, WORDMARK_PLAY_COLORS_GAP } from "../src/color-cycle-motion.ts"
import { newAudibleHold, stepAudibleHold, titleLightColor } from "../src/color-cycle-volume.ts"

test("startup and braking follow the platter through the same speeds", () => {
  const opacity = (speeds: number[]) => speeds.map((omega) => deckMotion(true, omega, 0, 0.8).color)
  const startup = opacity([0, 50, 100, 150, 200])
  const braking = opacity([200, 150, 100, 50, 0])
  startup.forEach((color, i) => assert.ok(Math.abs(color - i * 0.2) < 1e-8))
  assert.deepEqual(braking, [...startup].reverse())
  assert.deepEqual(deckMotion(true, 0, 0, 1), { speed: 0, color: 0 })
})

test("full color is reached at pitched cruise without altering sweep direction", () => {
  assert.deepEqual(deckMotion(true, 180, -0.1, 0.5), { speed: 0.9, color: 0.5 })
  assert.deepEqual(deckMotion(true, -240, 0.2, 0.5), { speed: -1.2, color: 0.5 })
  assert.deepEqual(deckMotion(true, -1440, 0, 0), { speed: -7.2, color: 0 })
})

test("decorative motion on an unloaded idle deck does not light the word", () => {
  assert.deepEqual(deckMotion(false, 200, 0, 1), { speed: 0, color: 0 })
})

test("play press starts title lights at cruise before wind-up or audio", () => {
  assert.equal(titlePlayOmega(false, true, false, false, 0, 200), 200)
  assert.equal(titlePlayOmega(true, false, true, false, 40, 200), 200)
  assert.equal(titlePlayOmega(true, false, false, true, 0, 200), 0)
  assert.equal(titlePlayOmega(true, false, false, false, 200, 200), 200)
  assert.equal(titlePlayOmega(false, false, false, false, 80, 200), 80)
  const started = deckMotion(true, titlePlayOmega(true, false, true, false, 0, 200), 0, 1)
  assert.equal(started.color, 1)
  let color = 0
  color = stepTitleColor(color, started.color, 1 / 30)
  assert.ok(color > 0.3, `play press should start the ease immediately, got ${color}`)
  color = stepTitleColor(color, 0, 1 / 30)
  assert.equal(color, 0)
  assert.equal(stepTitleColor(0, 1, 1 / 30, true), 1)
})

test("visual mix follows the fader linearly at both stops and between them", () => {
  for (const [position, a, b] of [[0, 1, 0], [0.25, 0.75, 0.25], [0.5, 0.5, 0.5], [0.75, 0.25, 0.75], [1, 0, 1]]) {
    assert.deepEqual(crossfadeWordmark(position!), { a, b })
  }
  assert.deepEqual(crossfadeWordmark(-1), { a: 1, b: 0 })
  assert.deepEqual(crossfadeWordmark(2), { a: 0, b: 1 })
  assert.deepEqual(crossfadeWordmark(NaN), { a: 0.5, b: 0.5 })
})

test("responsive stretch follows the mixed motor envelope; reduced motion stays at rest", () => {
  for (const max of [.88, 1.33]) {
    assert.equal(stretchWordmark(0, 0, .5, false, max), 1)
    assert.equal(stretchWordmark(1, 0, 0, false, max), 1 + max)
    assert.equal(stretchWordmark(1, 0, .5, false, max), 1 + max / 2)
    assert.equal(stretchWordmark(1, 0, 1, false, max), 1)
    assert.equal(stretchWordmark(1, 1, .5, true, max), 1)
  }
})

test("play zoom follows the stronger deck motor; reduced motion stays at rest", () => {
  for (const max of [1.66, 2.22, 3.33]) {
    assert.equal(playScaleWordmark(0, 0, false, max), 1)
    assert.equal(playScaleWordmark(1, 0, false, max), max)
    assert.equal(playScaleWordmark(0, 1, false, max), max)
    assert.equal(playScaleWordmark(0.5, 0, false, max), 1 + (max - 1) / 2)
    assert.equal(playScaleWordmark(1, 1, true, max), 1)
  }
})

test("play zoom uses phone, tablet and wide desktop tiers", () => {
  assert.equal(maxPlayScaleForLayout(true, 390), 1.66)
  assert.equal(maxPlayScaleForLayout(false, 768), 2.22)
  assert.equal(maxPlayScaleForLayout(false, 1024), 2.22)
  assert.equal(maxPlayScaleForLayout(false, 1279), 2.22)
  assert.equal(maxPlayScaleForLayout(false, 1280), 2.22)
  assert.equal(maxPlayScaleForLayout(false, 1440), 2.22)
  assert.equal(maxPlayScaleForLayout(false, 1512), 2.22)
  assert.equal(maxPlayScaleForLayout(false, 1710), 2.22)
  assert.equal(maxPlayScaleForLayout(false, 1727), 2.22)
  assert.equal(maxPlayScaleForLayout(false, 1728), 3.33)
  assert.equal(maxPlayScaleForLayout(false, 1920), 3.33)
})

test("play zoom lifts the open mark a little above the colors select on phones", () => {
  assert.equal(WORDMARK_PLAY_COLORS_GAP, 6.66)
  assert.equal(playScaleColorsLift(1, 1.66, undefined, 390), 0)
  assert.equal(playScaleColorsLift(1.66, 1.66, undefined, 390), 6.66)
  assert.equal(playScaleColorsLift(1.66, 1.66, undefined, 375), 6.66)
  const mid = playScaleColorsLift(1.33, 1.66, undefined, 390)
  assert.ok(mid > 0)
  assert.ok(mid < 6.66)
  assert.equal(playScaleColorsLift(1.66, 1.66, 0, 390), 0)
  assert.equal(playScaleColorsLift(2.22, 2.22, undefined, 768), 0)
  assert.equal(playScaleColorsLift(2.22, 2.22, undefined, 1440), 0)
  assert.equal(playScaleColorsLift(3.33, 3.33, undefined, 2560), 0)
})

test("play zoom stays inside the resting header and selected-works gap", () => {
  assert.equal(WORDMARK_PLAY_CLEARANCE, 11)
  const originY = 170.56
  const fitted = clampPlayScaleY(3.33, originY, 110.73, 230.39, 88 + 11, 252 - 11)
  assert.ok(fitted < 3.33)
  assert.ok(fitted > 1)
  const visual = scalePlayBox({ left: 352.5, top: 110.73, right: 758.38, bottom: 230.39 }, 555.44, originY, fitted)
  assert.ok(visual.top >= 88 + 11 - 1e-6)
  assert.ok(visual.bottom <= 252 - 11 + 1e-6)
  assert.equal(clampPlayScaleY(1.66, 248, 170, 334, 99, 404), 1.66)
})

test("play zoom clamps to the padded viewport and shifts back on screen", () => {
  assert.equal(clampPlayScale(3.33, 405.875, 1440), 3.33)
  assert.equal(clampPlayScale(1.66, 182.64, 390), 1.66)
  assert.ok(clampPlayScale(3.33, 500, 390) < 3.33)
  assert.equal(clampPlayScale(1, 405.875, 1440), 1)
  const desktopShift = playScaleShiftX(352.5, 405.875, 3.33, 1440)
  const desktopLeft = 352.5 + 405.875 / 2 - (405.875 * 3.33) / 2 + desktopShift
  const desktopRight = desktopLeft + 405.875 * 3.33
  assert.ok(desktopLeft >= 24 - 1e-6)
  assert.ok(desktopRight <= 1440 - 24 + 1e-6)
  const mobileShift = playScaleShiftX(24, 182.64, 1.66, 390)
  const mobileLeft = 24 + 182.64 / 2 - (182.64 * 1.66) / 2 + mobileShift
  const mobileRight = mobileLeft + 182.64 * 1.66
  assert.ok(mobileLeft >= 24 - 1e-6)
  assert.ok(mobileRight <= 390 - 24 + 1e-6)
})

test("play zoom centers the scaled wordmark in the viewport", () => {
  assert.equal(playScaleShiftX(360, 405.875, 1, 1440, 2.22), 0)
  const cases = [
    { left: 24, width: 182.64, scale: 1.66, max: 1.66, viewport: 390 },
    { left: 48, width: 405.875, scale: 2.22, max: 2.22, viewport: 768 },
    { left: 176, width: 405.875, scale: 2.22, max: 2.22, viewport: 1024 },
    { left: 360, width: 405.875, scale: 2.22, max: 2.22, viewport: 1440 },
    { left: 396, width: 405.875, scale: 2.22, max: 2.22, viewport: 1512 },
    { left: 600, width: 405.875, scale: 3.33, max: 3.33, viewport: 1920 }
  ]
  for (const c of cases) {
    const scale = clampPlayScale(c.scale, c.width, c.viewport)
    const max = clampPlayScale(c.max, c.width, c.viewport)
    const shift = playScaleShiftX(c.left, c.width, scale, c.viewport, max)
    const scaled = c.width * scale
    const left = c.left + c.width / 2 - scaled / 2 + shift
    const right = c.viewport - (left + scaled)
    assert.ok(Math.abs(left - right) < 1e-6, `${c.viewport}: ${left} vs ${right}`)
    assert.ok(left >= 24 - 1e-6)
    assert.ok(left + scaled <= c.viewport - 24 + 1e-6)
  }
  const mid = playScaleShiftX(360, 405.875, 1.61, 1440, 2.22)
  const full = playScaleShiftX(360, 405.875, 2.22, 1440, 2.22)
  assert.ok(Math.abs(mid) > 0)
  assert.ok(Math.abs(mid) < Math.abs(full))
})

test("play zoom opens on the press and stays open through a quiet valley", () => {
  const dt = 1 / 30
  const max = 2.22
  const motor = deckMotion(true, titlePlayOmega(true, false, true, false, 0, 200), 0, 1).color
  let color = 0
  let prev = playScaleWordmark(color, 0, false, max)
  assert.equal(prev, 1)

  color = stepTitleColor(color, motor, dt)
  let scale = playScaleWordmark(color, 0, false, max)
  assert.ok(scale > prev, `play press should open play zoom, got ${scale}`)
  prev = scale
  for (let i = 0; i < 10; i++) {
    color = stepTitleColor(color, motor, dt)
    scale = playScaleWordmark(color, 0, false, max)
    assert.ok(scale + 1e-9 >= prev, `play zoom should rise once, ${prev} -> ${scale}`)
    prev = scale
  }
  assert.ok(scale > 2)
  let hold = newAudibleHold()
  const live = { active: true, playing: true, ready: true, trackId: "mini-sound-start" }
  hold = stepAudibleHold(hold, 0.08, dt, live)
  for (let i = 0; i < 16; i++) hold = stepAudibleHold(hold, 0, dt, live)
  assert.ok(hold.gate > 0.95)
  scale = playScaleWordmark(color, 0, false, max)
  assert.ok(scale > 2)
})
