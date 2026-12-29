import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { BANDS, bandLevel, beatPhase } from "../src/phosphor-levels.ts"
import {
  bandsFromFft,
  paramsFor,
  silentDeck,
  type VisualizerState
} from "../src/visualizer-params.ts"

const idle = (): VisualizerState => ({
  deckA: silentDeck(),
  deckB: silentDeck(),
  crossfader: 0.5,
  beatPhase: 0,
  bpm: 90,
  time: 3.5,
  reducedMotion: false,
  dpr: 1
})

test("visualizer bands reuse the seven phosphor edges", () => {
  assert.equal(BANDS.length, 7)
  const fftSize = 2048
  const sampleRate = 48000
  const freq = new Uint8Array(fftSize / 2)
  const bassBin = Math.round(90 / (sampleRate / fftSize))
  freq[bassBin] = 200
  const bands = bandsFromFft(freq, sampleRate, fftSize)
  assert.ok(bands.bass > 0.5)
  assert.equal(bands.air, 0)
  assert.equal(bands.bass, bandLevel(freq, sampleRate, fftSize, BANDS[1]![0], BANDS[1]![1]))
})

test("paramsFor packs deck, mix, and reduced-motion uniforms", () => {
  const packed = paramsFor(
    {
      ...idle(),
      deckA: { ...silentDeck(), sub: 0.9, bass: 0.8, level: 0.7 },
      crossfader: 0.25,
      beatPhase: beatPhase(0.25, 90, 0),
      dpr: 2
    },
    256,
    256,
    { deck: 1, spin: 0.25, label: 0.38 }
  )
  assert.deepEqual(packed.resolution, [256, 256])
  assert.equal(packed.deckA[0], 0.9)
  assert.equal(packed.deckA[1], 0.8)
  assert.equal(packed.deckA2[3], 0.7)
  assert.equal(packed.mix[0], 0.25)
  assert.equal(packed.mix[3], 2)
  assert.equal(packed.reduced, 0)
  assert.equal(packed.deck[0], 1)
  assert.equal(packed.deck[2], 0.38)
})

test("reduced motion freezes shader time and sets the reduced flag", () => {
  const packed = paramsFor({ ...idle(), reducedMotion: true, time: 8.5 }, 64, 64)
  assert.equal(packed.time, 0)
  assert.equal(packed.reduced, 1)
})

test("visualizer.wgsl keeps dither locked to dpr and freezes motion", () => {
  const wgsl = readFileSync(new URL("../src/visualizer.wgsl", import.meta.url), "utf8")
  assert.match(wgsl, /let dpr = max\(params\.mix\.w, 1\.0\)/)
  assert.match(wgsl, /let dp = floor\(px \/ dpr\)/)
  assert.match(wgsl, /let motion = 1\.0 - step\(0\.5, params\.reduced\)/)
  assert.match(wgsl, /let inLabel = 1\.0 - smoothstep/)
  assert.match(wgsl, /@fragment fn fs_main/)
})
