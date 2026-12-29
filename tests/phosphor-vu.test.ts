import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import {
  VU_CSS_W,
  VU_DPR_CAP,
  VU_PEAK_FALL_TAU,
  VU_PEAK_HOLD_S,
  VU_PERSIST_TAU,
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
  vuFallbackSize,
  vuHotMix,
  vuMeterLive,
  vuSegmentCount,
  vuStereoLevels
} from "../src/phosphor-levels.ts"

const app = readFileSync(new URL("../src/App.ts", import.meta.url), "utf8")
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")
const phosphor = readFileSync(new URL("../src/phosphor.ts", import.meta.url), "utf8")

test("VU levels map the existing -36 dB to 0 dB channel scale", () => {
  assert.equal(dbLevel(0), 0)
  assert.equal(vuStereoLevels(0).l, 0)
  assert.equal(vuStereoLevels(0).r, 0)
  const mid = 10 ** (-18 / 20)
  const mapped = vuStereoLevels(mid)
  assert.ok(Math.abs(mapped.l - 0.5) < 1e-9)
  assert.equal(mapped.l, mapped.r)
  const stereo = vuStereoLevels(1, mid)
  assert.equal(stereo.l, 1)
  assert.ok(Math.abs(stereo.r - 0.5) < 1e-9)
})

test("peak hold stays for about a second, then falls", () => {
  const col = newVuMeter().l
  const dt = 1 / 60
  let now = 0
  stepVuColumn(col, 0.92, dt, now)
  assert.ok(col.peak >= 0.92)
  const held = col.peak
  now = VU_PEAK_HOLD_S * 0.5
  stepVuColumn(col, 0.1, dt, now)
  assert.ok(Math.abs(col.peak - held) < 1e-9, `peak should still hold, got ${col.peak}`)
  now = VU_PEAK_HOLD_S + 0.05
  const beforeFall = col.peak
  stepVuColumn(col, 0.1, dt, now)
  assert.ok(col.peak < beforeFall, "peak should fall after the hold window")
  for (let i = 0; i < 90; i++) {
    now += dt
    const prev = col.peak
    stepVuColumn(col, 0, dt, now)
    assert.ok(col.peak <= prev + 1e-9)
  }
  assert.ok(VU_PEAK_HOLD_S >= 0.9 && VU_PEAK_HOLD_S <= 1.1)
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

test("afterglow sits above the lit level and the hot zone warms the top", () => {
  assert.ok(vuAfterglow(0.4, 0.4) > 0.4)
  assert.ok(vuAfterglow(0.7, 0.4) < vuAfterglow(0.45, 0.4))
  assert.equal(vuHotMix(0.5), 0)
  assert.equal(vuHotMix(0.95), 1)
  assert.ok(vuHotMix(0.88) > 0 && vuHotMix(0.88) < 1)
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
})
