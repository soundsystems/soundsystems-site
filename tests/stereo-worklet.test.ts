import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"

const workletSource = () => {
  const source = readFileSync(new URL("../src/sound-engine.ts", import.meta.url), "utf8")
  const code = source.split("const WORKLET = " + String.fromCharCode(96))[1]?.split(String.fromCharCode(96))[0]
  assert.ok(code)
  return code
}

const makeDeck = (sr: number) => {
  const code = workletSource()
  let Deck: any
  class Worklet {
    port = { onmessage: null as any, postMessage: (_d: unknown) => {} }
  }
  runInNewContext(code, {
    AudioWorkletProcessor: Worklet,
    sampleRate: sr,
    registerProcessor: (_: string, type: unknown) => {
      Deck = type
    }
  })
  const deck = new Deck({ processorOptions: { voices: 2 } })
  const send = (data: Record<string, unknown>) => deck.port.onmessage({ data })
  const render = (blocks: number, rate = 1, voice = 0) => {
    const left = new Float32Array(blocks * 128)
    const right = new Float32Array(blocks * 128)
    for (let b = 0; b < blocks; b++) {
      const a = new Float32Array(128)
      const r = new Float32Array(128)
      const bL = new Float32Array(128)
      const bR = new Float32Array(128)
      deck.process([], [[a, r], [bL, bR]], { rate: [rate], rateB: [rate] })
      if (voice === 0) {
        left.set(a, b * 128)
        right.set(r, b * 128)
      } else {
        left.set(bL, b * 128)
        right.set(bR, b * 128)
      }
    }
    return { left, right }
  }
  const rms = (buf: Float32Array) => {
    let s = 0
    for (let i = 0; i < buf.length; i++) s += buf[i]! * buf[i]!
    return Math.sqrt(s / buf.length)
  }
  const finite = (buf: Float32Array) => buf.every((x) => Number.isFinite(x))
  const corr = (a: Float32Array, b: Float32Array) => {
    let num = 0
    let da = 0
    let db = 0
    for (let i = 0; i < a.length; i++) {
      num += a[i]! * b[i]!
      da += a[i]! * a[i]!
      db += b[i]! * b[i]!
    }
    return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0
  }
  return { sr, send, render, rms, finite, corr, deck }
}

const fillTone = (n: number, sr: number, hz: number, amp: number) => {
  const out = new Int16Array(n)
  for (let i = 0; i < n; i++) out[i] = Math.round(Math.sin((2 * Math.PI * hz * i) / sr) * amp)
  return out
}

test("stereo playback keeps distinct L and R channels", () => {
  const sr = 44100
  const { send, render, rms, finite, corr } = makeDeck(sr)
  const n = sr
  const left = fillTone(n, sr, 440, 9000)
  const right = fillTone(n, sr, 660, 7000)
  send({ load: left, loadR: right, sr, voice: 0 })
  const out = render(24)
  assert.ok(finite(out.left) && finite(out.right), "stereo playback produced NaN")
  assert.ok(rms(out.left) > 0.05, `left rms ${rms(out.left)}`)
  assert.ok(rms(out.right) > 0.04, `right rms ${rms(out.right)}`)
  assert.ok(corr(out.left, out.right) < 0.35, `channels collapsed, corr ${corr(out.left, out.right)}`)
})

test("mono fallback writes the same sample to L and R", () => {
  const sr = 22050
  const { send, render, finite, corr } = makeDeck(sr)
  const mix = fillTone(sr, sr, 330, 8000)
  send({ load: mix, sr, voice: 0 })
  const out = render(20)
  assert.ok(finite(out.left) && finite(out.right))
  assert.ok(corr(out.left, out.right) > 0.999, `mono fallback split channels, corr ${corr(out.left, out.right)}`)
})

test("stereo 44.1 kHz track plays with mono stems on both channels", () => {
  const sr = 44100
  const { send, render, rms, finite, corr } = makeDeck(sr)
  const n = sr
  const voc = fillTone(n, sr, 440, 8000)
  const drm = fillTone(n, sr, 110, 6000)
  const mixL = new Int16Array(n)
  const mixR = new Int16Array(n)
  for (let i = 0; i < n; i++) {
    mixL[i] = voc[i]! + drm[i]!
    mixR[i] = voc[i]! + drm[i]!
  }
  send({ load: mixL, loadR: mixR, sr, voice: 0 })
  send({ stems: { v: voc, d: drm }, voice: 0 })
  send({ stemGain: { m: 1, v: -1, d: 0 }, voice: 0 })
  const muted = render(24)
  assert.ok(finite(muted.left) && finite(muted.right), "mono stem mute on stereo track produced NaN")
  assert.ok(corr(muted.left, muted.right) > 0.999, "mono stems split the stereo track")
  send({ stemGain: { m: 0, v: 1, d: 0 }, voice: 0 })
  const solo = render(24)
  assert.ok(rms(solo.left) > 0.02 && rms(solo.right) > 0.02, "mono vocal solo went silent")
})

test("stereo stem mute and solo keep L/R separation", () => {
  const sr = 44100
  const { send, render, rms, finite, corr } = makeDeck(sr)
  const n = sr
  const vocL = fillTone(n, sr, 440, 8000)
  const vocR = fillTone(n, sr, 550, 8000)
  const drmL = fillTone(n, sr, 110, 6000)
  const drmR = fillTone(n, sr, 165, 6000)
  const mixL = new Int16Array(n)
  const mixR = new Int16Array(n)
  for (let i = 0; i < n; i++) {
    mixL[i] = vocL[i]! + drmL[i]!
    mixR[i] = vocR[i]! + drmR[i]!
  }
  send({ load: mixL, loadR: mixR, sr, voice: 0 })
  send({ stems: { v: vocL, d: drmL, vR: vocR, dR: drmR }, voice: 0 })
  send({ stemGain: { m: 1, v: -1, d: 0 }, voice: 0 })
  const muted = render(28)
  assert.ok(finite(muted.left) && finite(muted.right), "stereo vocal mute produced NaN")
  assert.ok(corr(muted.left, muted.right) < 0.45, `muted stems lost stereo, corr ${corr(muted.left, muted.right)}`)

  send({ stemGain: { m: 0, v: 1, d: 0 }, voice: 0 })
  const solo = render(28)
  assert.ok(finite(solo.left) && finite(solo.right), "stereo vocal solo produced NaN")
  assert.ok(rms(solo.left) > 0.02 && rms(solo.right) > 0.02, "stereo solo went silent")
  assert.ok(corr(solo.left, solo.right) < 0.45, `solo stems lost stereo, corr ${corr(solo.left, solo.right)}`)
})

test("stereo key lock and key shift keep L/R phase locked", () => {
  const sr = 44100
  const { send, render, finite, corr } = makeDeck(sr)
  const n = sr
  const left = fillTone(n, sr, 220, 9000)
  const right = new Int16Array(n)
  for (let i = 0; i < n; i++) right[i] = left[i]!
  send({ load: left, loadR: right, sr, voice: 0 })
  send({ keyLock: true, voice: 0 })
  send({ keyShift: 3, voice: 0 })
  render(40, 1.08)
  const locked = render(30, 1.08)
  assert.ok(finite(locked.left) && finite(locked.right), "stereo key shift produced NaN")
  assert.ok(corr(locked.left, locked.right) > 0.98, `key shift drifted stereo phase, corr ${corr(locked.left, locked.right)}`)
})

test("instant doubles copy both stereo planes and stereo stems", () => {
  const sr = 44100
  const { send, render, finite, corr, deck } = makeDeck(sr)
  const n = sr
  const left = fillTone(n, sr, 440, 8000)
  const right = fillTone(n, sr, 660, 8000)
  const vocL = fillTone(n, sr, 440, 4000)
  const vocR = fillTone(n, sr, 660, 4000)
  const drmL = fillTone(n, sr, 110, 3000)
  const drmR = fillTone(n, sr, 165, 3000)
  send({ load: left, loadR: right, sr, voice: 0 })
  send({ stems: { v: vocL, d: drmL, vR: vocR, dR: drmR }, voice: 0 })
  send({ stemGain: { m: 0, v: 1, d: 0 }, voice: 0 })
  send({ double: { from: 0, to: 1 } })
  assert.ok(deck.v[1].bufR, "double did not copy the right plane")
  assert.ok(deck.v[1].svR, "double did not copy stereo vocals")
  const out = render(20, 1, 1)
  assert.ok(finite(out.left) && finite(out.right), "doubled stereo voice produced NaN")
  assert.ok(corr(out.left, out.right) < 0.45, `doubled voice lost stereo, corr ${corr(out.left, out.right)}`)
})

test("stereo scratch reverse stays finite and keeps channel identity", () => {
  const sr = 44100
  const { send, render, finite, corr } = makeDeck(sr)
  const n = sr
  send({ load: fillTone(n, sr, 440, 8000), loadR: fillTone(n, sr, 660, 8000), sr, voice: 0 })
  render(8, 1)
  send({ seek: 0.4, voice: 0 })
  const back = render(16, -1)
  assert.ok(finite(back.left) && finite(back.right), "reverse scratch produced NaN")
  assert.ok(corr(back.left, back.right) < 0.45, `reverse scratch swapped or collapsed channels, corr ${corr(back.left, back.right)}`)
})
