import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import {
  VU_CSS_W,
  VU_DPR_CAP,
  VU_PEAK_FALL_TAU,
  VU_PEAK_HOLD_FALLBACK_S,
  VU_PERSIST_TAU,
  VU_RED_HUE_GUARD_DEG,
  VU_RED_SAT_GUARD,
  VU_SEGS_MIN,
  VU_SEGS_TARGET,
  clearVuPeaks,
  dbLevel,
  newVuMeter,
  stepVuColumn,
  stepVuMeter,
  vuAfterglow,
  vuAriaNow,
  vuBackingSize,
  vuClipHot,
  vuClipMix,
  vuClipRgb,
  vuClipY,
  vuCoolWhite,
  vuFallbackSize,
  vuHeardBpm,
  vuHueDist,
  vuHueSat,
  vuMeterLive,
  vuMeterTint,
  vuPeakHoldS,
  vuPeakRgb,
  vuRgbFrom255,
  vuSegmentCount,
  vuSegmentRgb,
  vuStereoLevels,
  vuTintFollow,
  vuTintSafe,
  vuTintSettled
} from "../src/phosphor-levels.ts"

const app = readFileSync(new URL("../src/App.ts", import.meta.url), "utf8")
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")
const phosphor = readFileSync(new URL("../src/phosphor.ts", import.meta.url), "utf8")

test("VU levels map the -36 dB to CLIP channel scale", () => {
  assert.equal(dbLevel(0), 0)
  assert.equal(vuStereoLevels(0).l, 0)
  assert.equal(vuStereoLevels(0).r, 0)
  const mid = 10 ** (-18 / 20)
  const mapped = vuStereoLevels(mid)
  const span = 35
  assert.ok(Math.abs(mapped.l - 18 / span) < 1e-9)
  assert.equal(mapped.l, mapped.r)
  const stereo = vuStereoLevels(1, mid)
  assert.equal(stereo.l, 1)
  assert.ok(Math.abs(stereo.r - 18 / span) < 1e-9)
  assert.equal(vuStereoLevels(10 ** (-1 / 20)).l, 1)
})

test("peak hold lasts one beat at the deck BPM, then falls", () => {
  const col = newVuMeter().l
  const dt = 1 / 60
  const holdS = vuPeakHoldS(vuHeardBpm(90, 1))
  let now = 0
  stepVuColumn(col, 0.92, dt, now, false, holdS)
  assert.ok(col.peak >= 0.92)
  const held = col.peak
  now = holdS * 0.5
  stepVuColumn(col, 0.1, dt, now, false, holdS)
  assert.ok(Math.abs(col.peak - held) < 1e-9, `peak should still hold, got ${col.peak}`)
  now = holdS + 0.05
  const beforeFall = col.peak
  stepVuColumn(col, 0.1, dt, now, false, holdS)
  assert.ok(col.peak < beforeFall, "peak should fall after the hold window")
  for (let i = 0; i < 90; i++) {
    now += dt
    const prev = col.peak
    stepVuColumn(col, 0, dt, now, false, holdS)
    assert.ok(col.peak <= prev + 1e-9)
  }
  assert.ok(Math.abs(holdS - 60 / 90) < 1e-9)
  assert.equal(vuPeakHoldS(null), VU_PEAK_HOLD_FALLBACK_S)
  assert.equal(vuPeakHoldS(undefined), 0.5)
  assert.equal(VU_PEAK_HOLD_FALLBACK_S, 0.5)
  assert.ok(VU_PEAK_FALL_TAU > 0.2)
})

test("persistence decays in real time after the live level drops", () => {
  const col = newVuMeter().l
  const dt = 1 / 60
  let now = 0
  for (let i = 0; i < 20; i++) {
    now += dt
    stepVuColumn(col, 0.88, dt, now)
  }
  assert.ok(col.persist > 0.8)
  const start = col.persist
  now += dt
  stepVuColumn(col, 0, dt, now)
  assert.ok(col.persist < start, "persist should start falling once the sample drops")
  assert.ok(col.persist > col.level, "phosphor trail should lag the live level")
  let prev = col.persist
  for (let i = 0; i < 48; i++) {
    now += dt
    stepVuColumn(col, 0, dt, now)
    assert.ok(col.persist <= prev + 1e-9)
    prev = col.persist
  }
  assert.ok(col.persist < 0.2)
  for (let i = 0; i < 180; i++) {
    now += dt
    stepVuColumn(col, 0, dt, now)
  }
  assert.equal(col.persist, 0)
  assert.equal(col.level, 0)
  assert.equal(vuMeterLive(newVuMeter(), 0), false)
  assert.ok(VU_PERSIST_TAU > 0.2)
})

test("reduced motion snaps the VU column to the live sample with no peak fall", () => {
  const meter = newVuMeter()
  stepVuMeter(meter, 0.8, 0.55, 1 / 60, 0, true)
  assert.equal(meter.l.level, 0.8)
  assert.equal(meter.l.persist, 0.8)
  assert.equal(meter.l.peak, 0.8)
  assert.equal(meter.r.persist, 0.55)
  stepVuMeter(meter, 0.2, 0.2, 1 / 60, 1 / 60, true)
  assert.equal(meter.l.level, 0.2)
  assert.equal(meter.l.persist, 0.2)
  assert.equal(meter.l.peak, 0.2)
  assert.equal(meter.l.peakHoldUntil, 0)
})

test("fallback sizing matches the reserved fader-track box", () => {
  const box = vuFallbackSize(44, 136)
  assert.equal(box.cssW, VU_CSS_W)
  assert.equal(box.cssH, 136)
  assert.equal(box.segs, vuSegmentCount(136))
  assert.ok(box.segs >= VU_SEGS_MIN)
  assert.notEqual(box.segs, 11)
  assert.equal(vuSegmentCount(0), VU_SEGS_TARGET)
  assert.ok(vuSegmentCount(80) >= VU_SEGS_MIN)
  const back = vuBackingSize(box.cssW, box.cssH, 3)
  assert.equal(back.dpr, VU_DPR_CAP)
  assert.equal(back.w, Math.round(VU_CSS_W * VU_DPR_CAP))
  assert.equal(back.h, Math.round(136 * VU_DPR_CAP))
})

test("afterglow sits above the lit level and the top of the column is the red zone", () => {
  assert.ok(vuAfterglow(0.4, 0.4) > 0.4)
  assert.ok(vuAfterglow(0.7, 0.4) < vuAfterglow(0.45, 0.4))
  const segs = VU_SEGS_TARGET
  assert.equal(vuClipMix(0.5, segs), 0)
  assert.equal(vuClipMix(0.99, segs), 1)
  assert.ok(vuClipY(segs) < 1)
  assert.ok(vuClipY(segs) > 0.8)
  assert.equal(vuClipHot(0.5), false)
  assert.equal(vuClipHot(1), true)
  assert.equal(vuClipHot(1.02), true)
})

test("heard BPM follows cruise and missing BPM uses the half-second hold", () => {
  assert.equal(vuHeardBpm(null), null)
  assert.equal(vuHeardBpm(90, 1), 90)
  assert.ok(Math.abs((vuHeardBpm(90, 1.1) ?? 0) - 99) < 1e-9)
  assert.equal(vuPeakHoldS(vuHeardBpm(null)), 0.5)
})

test("ESC peak clear drops the hairline to the current trail", () => {
  const meter = newVuMeter()
  meter.l.persist = 0.4
  meter.l.peak = 0.9
  meter.l.peakHoldUntil = 4
  meter.r.persist = 0.3
  meter.r.peak = 0.7
  clearVuPeaks(meter)
  assert.equal(meter.l.peak, 0.4)
  assert.equal(meter.r.peak, 0.3)
  assert.equal(meter.l.peakHoldUntil, 0)
})

test("aria value follows the louder column", () => {
  const meter = newVuMeter()
  meter.l.persist = 0.25
  meter.r.persist = 0.5
  assert.equal(vuAriaNow(meter), 50)
})

test("channel VU canvas lives in the volume fader track and the old head meter is gone", () => {
  const vol = app.slice(app.indexOf("const VolumeFader"), app.indexOf("// Round dial"))
  assert.match(vol, /class: "dj-ch-meter"/)
  assert.match(vol, /role: "meter"/)
  assert.match(vol, /aria-valuemin": "0"/)
  assert.match(vol, /aria-valuemax": "100"/)
  const mixer = app.slice(app.indexOf("const MixerChannel"), app.indexOf("const SlipButton"))
  assert.match(mixer, /mixer-head-vol/)
  assert.match(mixer, /DeckChip\(h, deck\)/)
  assert.doesNotMatch(mixer, /dj-ch-meter-slot/)
  assert.doesNotMatch(mixer, /h\.canvas\.attrs\(\{ class: "dj-ch-meter"/)
  assert.match(css, /\.dj-ch-meter \{[\s\S]*pointer-events:\s*none/)
  assert.doesNotMatch(css, /\.dj-ch-meter-slot/)
  assert.match(css, /\.mixer-chan-head \{[\s\S]*min-height:\s*70px/)
  assert.match(css, /\.mixer-head-vol \{[\s\S]*width:\s*44px/)
  assert.match(phosphor, /powerPreference: "low-power"/)
  assert.match(phosphor, /preserveDrawingBuffer: true/)
  assert.match(phosphor, /webglcontextlost/)
  assert.doesNotMatch(phosphor, /createAnalyser/)
  assert.match(phosphor, /artTint/)
  assert.match(phosphor, /vuMeterTint/)
  assert.match(phosphor, /uTint/)
  assert.match(phosphor, /uOver/)
  assert.match(css, /rgb\(255 92 56\)/)
  assert.doesNotMatch(phosphor, /getImageData/)
  assert.doesNotMatch(phosphor, /uClipY/)
})

test("red and orange cover tints rotate away from the clip hue", () => {
  const clip = vuClipRgb()
  const clipH = vuHueSat(clip).h
  const red = vuTintSafe({ r: 0.86, g: 0.18, b: 0.16 })
  const orange = vuTintSafe({ r: 0.92, g: 0.42, b: 0.14 })
  const warm = vuTintSafe(vuRgbFrom255([220, 105, 25]))
  const blue = { r: 0.22, g: 0.34, b: 0.9 }
  const kept = vuTintSafe(blue)
  const gray = vuTintSafe({ r: 0.5, g: 0.5, b: 0.5 })
  assert.ok(vuHueDist(vuHueSat(red).h, clipH) > VU_RED_HUE_GUARD_DEG)
  assert.ok(vuHueDist(vuHueSat(orange).h, clipH) > VU_RED_HUE_GUARD_DEG)
  assert.ok(vuHueDist(vuHueSat(warm).h, clipH) > VU_RED_HUE_GUARD_DEG)
  assert.ok(vuHueSat(red).s <= 0.4 + 1e-6)
  assert.deepEqual(kept, blue)
  assert.deepEqual(gray, { r: 0.5, g: 0.5, b: 0.5 })
  assert.ok(VU_RED_SAT_GUARD > 0.2 && VU_RED_SAT_GUARD < 0.25)
  assert.equal(VU_RED_HUE_GUARD_DEG, 40)
})

test("in-track segments stay tinted phosphor below the red zone", () => {
  const tint = vuMeterTint({ r: 0.2, g: 0.7, b: 0.95 })
  const segs = VU_SEGS_TARGET
  const clip = vuClipRgb()
  const firstRedY = vuClipY(segs) + 0.5 / segs
  const top = vuSegmentRgb(firstRedY, tint, segs, 1, 0, 1, 0)
  const idleTop = vuSegmentRgb(firstRedY, tint, segs, 1, 0, 0, 0)
  const trail = vuSegmentRgb(0.4, tint, segs, 0, 0.3)
  const lit = vuSegmentRgb(0.4, tint, segs, 1, 0)
  const peak = vuPeakRgb(0.5, tint, segs)
  assert.deepEqual(top, clip)
  assert.notDeepEqual(idleTop, clip)
  assert.notDeepEqual(peak, clip)
  assert.notDeepEqual(trail, clip)
  assert.ok(lit.r > trail.r && lit.g > trail.g)
  const cool = vuCoolWhite()
  assert.ok(Math.abs(lit.r - cool.r) < Math.abs(trail.r - cool.r) + 0.2)
})

test("cover tint crossfades instead of popping to the next colour", () => {
  const from = vuCoolWhite()
  const to = vuMeterTint({ r: 0.2, g: 0.45, b: 0.9 })
  const mid = vuTintFollow(from, to, 1 / 60, false)
  assert.equal(vuTintSettled(from, to), false)
  assert.equal(vuTintSettled(mid, to), false)
  assert.ok(Math.abs(mid.r - to.r) < Math.abs(from.r - to.r))
  assert.ok(Math.abs(mid.g - to.g) < Math.abs(from.g - to.g))
  const snapped = vuTintFollow(from, to, 1 / 60, true)
  assert.deepEqual(snapped, to)
})
