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

type Voice = {
  pos: number
  slip: number
  sr: number
  rolling: boolean
  rollSlip: boolean
  slipOn: boolean
}

const makeDeck = (opts: { voices?: number; seconds?: number; stereo?: boolean } = {}) => {
  const sr = 48000
  const voices = opts.voices ?? 2
  const seconds = opts.seconds ?? 2
  const code = workletSource()
  let Deck: any
  const messages: Array<Record<string, unknown>> = []
  class Worklet {
    port = {
      onmessage: null as any,
      postMessage: (d: Record<string, unknown>) => {
        messages.push(d)
      }
    }
  }
  runInNewContext(code, {
    AudioWorkletProcessor: Worklet,
    sampleRate: sr,
    registerProcessor: (_: string, type: unknown) => {
      Deck = type
    }
  })
  const deck = new Deck({ processorOptions: { voices } })
  const send = (data: Record<string, unknown>) => deck.port.onmessage({ data })
  const n = Math.round(sr * seconds)
  const sine = new Float32Array(n)
  const sineR = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    sine[i] = Math.sin((2 * Math.PI * 440 * i) / sr)
    sineR[i] = Math.sin((2 * Math.PI * 660 * i) / sr)
  }
  for (let voice = 0; voice < voices; voice++) {
    send(opts.stereo ? { load: sine, loadR: sineR, sr, grid: 0, voice } : { load: sine, sr, grid: 0, voice })
  }
  const render = (blocks: number, rate = 1, rateB = rate) => {
    const left = new Float32Array(blocks * 256)
    const right = new Float32Array(blocks * 256)
    for (let b = 0; b < blocks; b++) {
      const a = new Float32Array(256)
      const bbuf = new Float32Array(256)
      const outs = voices === 2 ? [[a], [bbuf]] : [[a]]
      deck.process([], outs, { rate: [rate], rateB: [rateB] })
      left.set(a, b * 256)
      right.set(bbuf, b * 256)
    }
    return { left, right }
  }
  const voice = (i = 0) => deck.v[i] as Voice
  const posSec = (i = 0) => voice(i).pos / voice(i).sr
  const slipSec = (i = 0) => voice(i).slip / voice(i).sr
  const lastGhost = (i = 0) => {
    for (let m = messages.length - 1; m >= 0; m--) {
      const r = messages[m]?.r
      if (Array.isArray(r) && typeof r[i] === "number") return r[i] as number
    }
    return 0
  }
  const finite = (buf: Float32Array) => buf.every((x) => Number.isFinite(x))
  return { sr, send, render, posSec, slipSec, lastGhost, finite, voice, deck, messages, sine }
}

const holdRoll = (
  d: ReturnType<typeof makeDeck>,
  voice: number,
  blocks: number,
  len = 0.05
) => {
  d.send({ roll: { on: true, len }, voice })
  d.render(blocks, voice === 0 ? 1 : 0, voice === 1 ? 1 : 0)
}

const releaseRoll = (d: ReturnType<typeof makeDeck>, voice: number) => {
  d.send({ roll: { on: false, len: 0 }, voice })
  d.render(1, voice === 0 ? 1 : 0, voice === 1 ? 1 : 0)
}

test("pad roll follows Slip: default Slip off continues from the audible playhead", () => {
  const d = makeDeck()
  d.send({ seek: 0.4, voice: 0 })
  d.render(8)
  const start = d.posSec(0)
  holdRoll(d, 0, 40)
  assert.equal(d.voice(0).rolling, true)
  assert.equal(d.voice(0).rollSlip, false)
  const held = d.posSec(0)
  assert.ok(held >= 0.4 - 1e-4 && held < 0.45 + 0.002, `looped head stayed in the roll window, ${held}`)
  assert.ok(Math.abs(d.lastGhost(0)) < 0.002, `Slip off must not show a ghost, ${d.lastGhost(0)}`)
  releaseRoll(d, 0)
  const after = d.posSec(0)
  assert.ok(Math.abs(after - held) < 0.01, `release stayed on the audible head ${held} -> ${after}`)
  assert.ok(after < start + 0.08, `release must not jump to a hidden slip head, ${start} -> ${after}`)
  d.render(8)
  assert.ok(d.posSec(0) > after, "playback continues forward after a non-slip roll")
})

test("pad roll with Slip on rejoins the hidden slip playhead", () => {
  const d = makeDeck()
  d.send({ slip: { on: true, divert: false, cruise: 1 }, voice: 0 })
  d.send({ seek: 0.4, voice: 0 })
  d.render(8)
  const start = d.posSec(0)
  holdRoll(d, 0, 40)
  assert.equal(d.voice(0).rollSlip, true)
  const held = d.posSec(0)
  const hidden = d.slipSec(0)
  assert.ok(hidden > start + 0.15, `hidden slip head advanced, ${start} -> ${hidden}`)
  assert.ok(held < start + 0.06, `audible head stayed in the roll, ${held}`)
  assert.ok(d.lastGhost(0) > 0.1, `Slip on shows the ghost slip playhead, ${d.lastGhost(0)}`)
  releaseRoll(d, 0)
  const after = d.posSec(0)
  assert.ok(after > start + 0.15, `release rejoined the hidden head, ${start} -> ${after}`)
  assert.ok(Math.abs(after - hidden) < 0.01, `release landed on the slip head ${hidden}, got ${after}`)
})

test("deck B pad roll follows that deck's Slip toggle", () => {
  const off = makeDeck()
  off.send({ seek: 0.4, voice: 1 })
  off.render(8, 0, 1)
  holdRoll(off, 1, 40)
  const heldOff = off.posSec(1)
  assert.ok(Math.abs(off.lastGhost(1)) < 0.002, "deck B Slip off has no ghost")
  releaseRoll(off, 1)
  assert.ok(Math.abs(off.posSec(1) - heldOff) < 0.01, "deck B Slip off stays on the audible head")

  const on = makeDeck()
  on.send({ slip: { on: true, divert: false, cruise: 1 }, voice: 1 })
  on.send({ seek: 0.4, voice: 1 })
  on.render(8, 0, 1)
  const start = on.posSec(1)
  holdRoll(on, 1, 40)
  const hidden = on.slipSec(1)
  assert.ok(on.lastGhost(1) > 0.1, "deck B Slip on shows the ghost")
  releaseRoll(on, 1)
  assert.ok(on.posSec(1) > start + 0.15, "deck B Slip on rejoins the hidden head")
  assert.ok(Math.abs(on.posSec(1) - hidden) < 0.01)
})

test("toggling Slip while a pad roll is held keeps release state clean", () => {
  const d = makeDeck()
  d.send({ seek: 0.4, voice: 0 })
  d.render(8)
  holdRoll(d, 0, 24)
  d.send({ slip: { on: true, divert: false, cruise: 1 }, voice: 0 })
  d.render(24)
  assert.equal(d.voice(0).rollSlip, true)
  const hidden = d.slipSec(0)
  const held = d.posSec(0)
  assert.ok(hidden > held + 0.05, `Slip on during the hold started a hidden head, ${held} vs ${hidden}`)
  releaseRoll(d, 0)
  assert.ok(Math.abs(d.posSec(0) - hidden) < 0.015, "release after turning Slip on rejoins the hidden head")

  const e = makeDeck()
  e.send({ slip: { on: true, divert: false, cruise: 1 }, voice: 0 })
  e.send({ seek: 0.4, voice: 0 })
  e.render(8)
  holdRoll(e, 0, 24)
  e.send({ slip: { on: false, divert: false, cruise: 1 }, voice: 0 })
  e.render(16)
  assert.equal(e.voice(0).rollSlip, false)
  const stay = e.posSec(0)
  assert.ok(Math.abs(e.lastGhost(0)) < 0.002, "turning Slip off drops the ghost")
  releaseRoll(e, 0)
  assert.ok(Math.abs(e.posSec(0) - stay) < 0.01, "release after turning Slip off stays on the audible head")
})

test("Slip toggles between pad rolls do not stick", () => {
  const d = makeDeck()
  d.send({ seek: 0.4, voice: 0 })
  d.render(8)
  holdRoll(d, 0, 32)
  const firstHeld = d.posSec(0)
  releaseRoll(d, 0)
  assert.ok(Math.abs(d.posSec(0) - firstHeld) < 0.01)

  d.send({ slip: { on: true, divert: false, cruise: 1 }, voice: 0 })
  d.render(8)
  const secondStart = d.posSec(0)
  holdRoll(d, 0, 32)
  const hidden = d.slipSec(0)
  releaseRoll(d, 0)
  assert.ok(d.posSec(0) > secondStart + 0.1, "the next roll with Slip on rejoins")
  assert.ok(Math.abs(d.posSec(0) - hidden) < 0.015)

  d.send({ slip: { on: false, divert: false, cruise: 1 }, voice: 0 })
  d.render(8)
  holdRoll(d, 0, 32)
  const thirdHeld = d.posSec(0)
  releaseRoll(d, 0)
  assert.ok(Math.abs(d.posSec(0) - thirdHeld) < 0.01, "turning Slip off before the next roll stays non-slip")
  assert.equal(d.voice(0).rolling, false)
  assert.equal(d.voice(0).rollSlip, false)
})

test("pad rolls stay finite with stems and stereo on both decks", () => {
  const d = makeDeck({ stereo: true, seconds: 2 })
  const voc = new Int16Array(d.sine.length)
  const drm = new Int16Array(d.sine.length)
  for (let i = 0; i < d.sine.length; i++) {
    voc[i] = Math.round(d.sine[i]! * 8000)
    drm[i] = Math.round(Math.sin((2 * Math.PI * 110 * i) / d.sr) * 6000)
  }
  d.send({ stems: { v: voc, d: drm, vR: voc, dR: drm }, voice: 0 })
  d.send({ stems: { v: voc, d: drm, vR: voc, dR: drm }, voice: 1 })
  d.send({ stemGain: { m: 1, v: -1, d: 0 }, voice: 0 })
  d.send({ stemGain: { m: 0, v: 1, d: 0 }, voice: 1 })
  d.send({ seek: 0.3, voice: 0 })
  d.send({ seek: 0.3, voice: 1 })
  d.send({ slip: { on: true, divert: false, cruise: 1 }, voice: 1 })
  d.render(8)
  d.send({ roll: { on: true, len: 0.05 }, voice: 0 })
  d.send({ roll: { on: true, len: 0.05 }, voice: 1 })
  const held = d.render(32)
  assert.ok(d.finite(held.left) && d.finite(held.right), "held rolls with stems produced NaN")
  const aHeld = d.posSec(0)
  const bHidden = d.slipSec(1)
  d.send({ roll: { on: false, len: 0 }, voice: 0 })
  d.send({ roll: { on: false, len: 0 }, voice: 1 })
  const released = d.render(1)
  assert.ok(d.finite(released.left) && d.finite(released.right), "released rolls with stems produced NaN")
  assert.ok(Math.abs(d.posSec(0) - aHeld) < 0.015, "deck A Slip off stayed put with stems")
  assert.ok(Math.abs(d.posSec(1) - bHidden) < 0.02, "deck B Slip on rejoined with stems")
  const continued = d.render(8)
  assert.ok(d.finite(continued.left) && d.finite(continued.right), "playback after stemmed rolls produced NaN")
})

test("Beat FX roll still slip-rejoins when Slip is off", () => {
  const d = makeDeck({ voices: 1 })
  d.send({ seek: 0.4 })
  d.render(8)
  const start = d.posSec(0)
  d.send({ fx: { kind: 2, on: true, depth: 1, steps: [0.05, 0.05], voices: null } })
  d.render(40)
  assert.equal(d.voice(0).rollSlip, true)
  const hidden = d.slipSec(0)
  d.send({ fx: { kind: 2, on: false, depth: 0, steps: [0.05, 0.05], voices: null } })
  d.render(1)
  assert.ok(d.posSec(0) > start + 0.15, "FX roll still rejoins the hidden head")
  assert.ok(Math.abs(d.posSec(0) - hidden) < 0.015)
})
