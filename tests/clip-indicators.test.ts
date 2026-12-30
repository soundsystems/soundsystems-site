import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import {
  CLIP,
  VU_PEAK_HOLD_FALLBACK_S,
  clearClipLamp,
  clipHot,
  clipLampOn,
  newClipLamp,
  stepClipLamp,
  vuHeardBpm,
  vuPeakHoldS
} from "../src/phosphor-levels.ts"
import {
  VOL_CLIP_BAND_PX,
  VOL_TRACK_PX,
  volFromTrackY,
  volToTrackY,
  volTravelPx
} from "../src/vol-fader.ts"

const app = readFileSync(new URL("../src/App.ts", import.meta.url), "utf8")
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")
const phosphor = readFileSync(new URL("../src/phosphor.ts", import.meta.url), "utf8")

test("clip lamp stays lit for one beat after peak drops through CLIP", () => {
  const lamp = newClipLamp()
  const holdS = vuPeakHoldS(vuHeardBpm(90, 1))
  assert.ok(Math.abs(holdS - 60 / 90) < 1e-9)
  assert.equal(clipHot(CLIP), false)
  assert.equal(clipHot(CLIP + 0.01), true)

  stepClipLamp(lamp, CLIP + 0.02, 0, holdS)
  assert.equal(clipLampOn(lamp, 0), true)
  assert.equal(clipLampOn(lamp, holdS * 0.5), true)
  stepClipLamp(lamp, 0.2, holdS * 0.5, holdS)
  assert.equal(clipLampOn(lamp, holdS * 0.5), true)
  assert.equal(clipLampOn(lamp, holdS - 0.001), true)
  assert.equal(clipLampOn(lamp, holdS), false)
  assert.equal(clipLampOn(lamp, holdS + 0.05), false)
})

test("missing BPM holds the clip lamp for half a second", () => {
  const lamp = newClipLamp()
  const holdS = vuPeakHoldS(null)
  assert.equal(holdS, VU_PEAK_HOLD_FALLBACK_S)
  assert.equal(holdS, 0.5)
  stepClipLamp(lamp, 1, 1, holdS)
  assert.equal(clipLampOn(lamp, 1.4), true)
  assert.equal(clipLampOn(lamp, 1.5), false)
})

test("a later clip refreshes the hold window", () => {
  const lamp = newClipLamp()
  const holdS = 0.4
  stepClipLamp(lamp, 1, 0, holdS)
  stepClipLamp(lamp, 1, 0.25, holdS)
  assert.equal(clipLampOn(lamp, 0.6), true)
  assert.equal(clipLampOn(lamp, 0.65), false)
  clearClipLamp(lamp)
  assert.equal(clipLampOn(lamp, 0), false)
})

test("volume mapping hits 100% at the new top stop below the clip band", () => {
  assert.equal(VOL_TRACK_PX, 136)
  assert.equal(VOL_CLIP_BAND_PX, 13)
  const travel = volTravelPx()
  assert.equal(travel, VOL_TRACK_PX - VOL_CLIP_BAND_PX)
  assert.equal(volFromTrackY(0), 1)
  assert.equal(volFromTrackY(VOL_CLIP_BAND_PX), 1)
  assert.equal(volFromTrackY(VOL_CLIP_BAND_PX + travel), 0)
  assert.equal(volFromTrackY(VOL_TRACK_PX), 0)
  assert.ok(Math.abs(volFromTrackY(VOL_CLIP_BAND_PX + travel / 2) - 0.5) < 1e-9)
  assert.equal(volToTrackY(1), VOL_CLIP_BAND_PX)
  assert.equal(volToTrackY(0), VOL_TRACK_PX)
  assert.equal(volFromTrackY(volToTrackY(1)), 1)
  assert.equal(volFromTrackY(volToTrackY(0)), 0)
  assert.ok(Math.abs(volFromTrackY(volToTrackY(0.25)) - 0.25) < 1e-9)
})

test("clip LEDs, glowing plus and cap share one is-clip class on the volume fader", () => {
  const vol = app.slice(app.indexOf("const VolumeFader"), app.indexOf("// Round dial"))
  assert.match(vol, /class\("dj-fader is-vol"\)/)
  assert.match(vol, /dj-vol-plus/)
  assert.match(vol, /dj-clip-leds/)
  assert.match(vol, /dj-clip-led/)
  assert.match(css, /--vol-clip-band:\s*13px/)
  assert.match(css, /\.mixer \.dj-fader-track \{\s*height:\s*8\.5rem;/)
  assert.match(css, /\.dj-vol \{[\s\S]*height:\s*calc\(100% - var\(--vol-clip-band, 13px\)\)/)
  assert.match(css, /\.dj-ch-meter \{[\s\S]*top:\s*var\(--vol-clip-band, 13px\)/)
  assert.match(css, /\.dj-fader\.is-vol\.is-clip \.dj-vol-plus/)
  assert.match(css, /\.dj-fader\.is-vol\.is-clip-top \.dj-clip-led/)
  assert.match(css, /--clip-glow/)
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*\.dj-clip-led/)
  assert.match(phosphor, /stepClipLadder/)
  assert.match(phosphor, /clipLadderOn/)
  assert.match(phosphor, /classList\.toggle\("is-clip"/)
  assert.match(phosphor, /uOver/)
  assert.doesNotMatch(phosphor, /uClipY/)
})
