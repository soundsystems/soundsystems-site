import assert from "node:assert/strict"
import { test } from "node:test"
import {
  DESKTOP_DECODE_RATE,
  MOBILE_DECODE_RATE,
  pickDecodeProfile
} from "../src/decode-profile.ts"
import { convertDecodedPlanes, monoSample } from "../src/pcm-convert.ts"

test("desktop browsers keep stereo 44.1 kHz", () => {
  const desk = pickDecodeProfile({
    ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    platform: "MacIntel",
    maxTouchPoints: 0,
    coarsePointer: false,
    hoverNone: false,
    deviceMemory: 8
  })
  assert.equal(desk.stereo, true)
  assert.equal(desk.channels, 2)
  assert.equal(desk.sampleRate, DESKTOP_DECODE_RATE)
  assert.equal(desk.sampleRate, 44100)

  const win = pickDecodeProfile({
    ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    platform: "Win32",
    maxTouchPoints: 0,
    deviceMemory: 16
  })
  assert.equal(win.stereo, true)
  assert.equal(win.sampleRate, 44100)

  const linux = pickDecodeProfile({
    ua: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    platform: "Linux x86_64",
    maxTouchPoints: 0
  })
  assert.equal(linux.channels, 2)
})

test("iPhone, iPad, iPadOS, and Android phones stay on compact mono 22.05 kHz", () => {
  const iphone = pickDecodeProfile({
    ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15",
    platform: "iPhone",
    maxTouchPoints: 5
  })
  assert.equal(iphone.stereo, false)
  assert.equal(iphone.channels, 1)
  assert.equal(iphone.sampleRate, MOBILE_DECODE_RATE)
  assert.equal(iphone.sampleRate, 22050)

  const ipad = pickDecodeProfile({
    ua: "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15",
    platform: "iPad",
    maxTouchPoints: 5
  })
  assert.equal(ipad.sampleRate, 22050)

  const ipados = pickDecodeProfile({
    ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
    platform: "MacIntel",
    maxTouchPoints: 5
  })
  assert.equal(ipados.channels, 1)
  assert.equal(ipados.sampleRate, 22050)

  const android = pickDecodeProfile({
    ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36",
    platform: "Linux armv8l",
    maxTouchPoints: 5,
    coarsePointer: true,
    hoverNone: true
  })
  assert.equal(android.stereo, false)
  assert.equal(android.sampleRate, 22050)
})

test("coarse-pointer mobile devices and low deviceMemory stay mono", () => {
  const coarse = pickDecodeProfile({
    ua: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    platform: "Linux armv8l",
    maxTouchPoints: 5,
    coarsePointer: true,
    hoverNone: true,
    deviceMemory: 8
  })
  assert.equal(coarse.channels, 1)

  const lowMem = pickDecodeProfile({
    ua: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    platform: "Linux x86_64",
    maxTouchPoints: 0,
    coarsePointer: false,
    hoverNone: false,
    deviceMemory: 4
  })
  assert.equal(lowMem.stereo, false)
  assert.equal(lowMem.sampleRate, 22050)
})

test("stereo conversion keeps L/R and duplicates a mono source", () => {
  const left = new Float32Array([0.5, -0.25, 0.125])
  const right = new Float32Array([-0.5, 0.25, -0.125])
  const stereo = convertDecodedPlanes([left, right], 3, 44100, 44100, true)
  assert.ok(stereo.r)
  assert.equal(stereo.l[0], Math.round(0.5 * 32767))
  assert.equal(stereo.r![0], Math.round(-0.5 * 32767))
  assert.notEqual(stereo.l[1], stereo.r![1])

  const monoSrc = convertDecodedPlanes([left], 3, 44100, 44100, true)
  assert.ok(monoSrc.r)
  assert.equal(monoSrc.l[0], monoSrc.r![0])
  assert.equal(monoSrc.l[2], monoSrc.r![2])
})

test("mobile conversion folds stereo to one plane and resamples in the same pass", () => {
  const left = new Float32Array([1, 0, -1, 0])
  const right = new Float32Array([-1, 0, 1, 0])
  const mono = convertDecodedPlanes([left, right], 4, 44100, 44100, false)
  assert.equal(mono.r, null)
  assert.equal(mono.l[0], 0)

  const ramp = new Float32Array([0, 1])
  const up = convertDecodedPlanes([ramp], 2, 22050, 44100, false)
  assert.equal(up.l.length, 4)
  assert.equal(up.r, null)
  assert.ok(up.l[1]! > 0 && up.l[1]! < 32767)
})

test("monoSample averages stereo without a full extra buffer", () => {
  const l = new Int16Array([100, -40])
  const r = new Int16Array([50, -10])
  assert.equal(monoSample(l, r, 0), 75)
  assert.equal(monoSample(l, r, 1), -25)
  assert.equal(monoSample(l, null, 0), 100)
})
