import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import { keyRatio } from "../src/key-shift.ts"

const workletSource = () => {
  const source = readFileSync(new URL("../src/sound-engine.ts", import.meta.url), "utf8")
  const code = source.split("const WORKLET = " + String.fromCharCode(96))[1]?.split(String.fromCharCode(96))[0]
  assert.ok(code)
  return code
}

test("key lock stays eligible during slice, bar loop, loop, and roll", () => {
  const code = workletSource()
  assert.match(code, /const klOk = \(v\.kl \|\| shifted\) && !v\.vinyl && !scratching && r > 0\.45 && r < 2/)
  const klLine = code.split("\n").find((line) => line.includes("const klOk ="))
  assert.ok(klLine)
  assert.equal(klLine.includes("v.sa"), false)
  assert.equal(klLine.includes("v.bl"), false)
  assert.equal(klLine.includes("v.loop"), false)
  assert.match(code, /this\.resetGrains\(v\)/)
  assert.match(code, /else if \(v\.bl && v\.bll > 0\)/)
})

const QUANTUM = 256

const makeDeck = (opts: { voices?: number; loop?: boolean; seconds?: number; stems?: boolean } = {}) => {
  const sr = 48000
  const voices = opts.voices ?? 2
  const seconds = opts.seconds ?? 4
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
  const deck = new Deck({ processorOptions: { voices } })
  const send = (data: Record<string, unknown>) => deck.port.onmessage({ data })
  const n = sr * seconds
  const sine = new Float32Array(n)
  for (let i = 0; i < n; i++) sine[i] = Math.sin((2 * Math.PI * 440 * i) / sr)
  const load = { load: sine, sr, loop: !!opts.loop }
  send({ ...load, voice: 0 })
  if (voices === 2) send({ ...load, voice: 1 })
  if (opts.stems) {
    const voc = new Int16Array(n)
    const drm = new Int16Array(n)
    const mix = new Int16Array(n)
    for (let i = 0; i < n; i++) {
      voc[i] = Math.round(Math.sin((2 * Math.PI * 440 * i) / sr) * 8000)
      drm[i] = Math.round(Math.sin((2 * Math.PI * 110 * i) / sr) * 4000)
      mix[i] = voc[i]! + drm[i]!
    }
    send({ load: mix, sr, loop: !!opts.loop, voice: 0 })
    if (voices === 2) send({ load: mix, sr, loop: !!opts.loop, voice: 1 })
    send({ stems: { v: voc, d: drm }, voice: 0 })
    if (voices === 2) send({ stems: { v: voc, d: drm }, voice: 1 })
  }
  const render = (blocks: number, rate: number, voice = 0) => {
    const out = new Float32Array(blocks * QUANTUM)
    for (let b = 0; b < blocks; b++) {
      const a = new Float32Array(QUANTUM)
      const bBuf = new Float32Array(QUANTUM)
      const outs = voices === 2 ? [[a], [bBuf]] : [[a]]
      deck.process([], outs, { rate: [voice === 0 ? rate : 1], rateB: [voice === 1 ? rate : 1] })
      out.set(outs[voice]![0]!, b * QUANTUM)
    }
    return out
  }
  return { sr, send, render, deck }
}

const pitchHz = (buf: Float32Array, sr: number) => {
  let crosses = 0
  for (let i = 1; i < buf.length; i++) {
    if ((buf[i - 1]! < 0 && buf[i]! >= 0) || (buf[i - 1]! >= 0 && buf[i]! < 0)) crosses++
  }
  return (crosses * sr) / (2 * buf.length)
}

const peakJump = (buf: Float32Array) => {
  let jump = 0
  for (let i = 1; i < buf.length; i++) jump = Math.max(jump, Math.abs(buf[i]! - buf[i - 1]!))
  return jump
}

const finite = (buf: Float32Array) => buf.every((x) => Number.isFinite(x))

const waitForSlice = (deck: any, render: (blocks: number, rate: number, voice?: number) => Float32Array, rate: number, voice: number) => {
  for (let i = 0; i < 80; i++) {
    render(1, rate, voice)
    if (deck.v[voice].sa) return
  }
  assert.equal(deck.v[voice].sa, true, `voice ${voice} never entered a slice`)
}

const shiftedHz = (semitones: number) => 440 * keyRatio(semitones)

test("key shift stays active while a slice pad is held on both decks", () => {
  for (const voice of [0, 1]) {
    const { sr, send, render, deck } = makeDeck()
    send({ keyLock: false, voice })
    send({ keyShift: 3, voice })
    render(40, 1, voice)
    const before = pitchHz(render(24, 1, voice), sr)
    const want = shiftedHz(3)
    assert.ok(Math.abs(before - want) < 40, `deck ${voice} shifted pitch ${before}, want ~${want}`)

    send({ slice: { index: 3, beat: 0.5, domain: 4 }, voice })
    waitForSlice(deck, render, 1, voice)
    const sliced = render(30, 1, voice)
    const slicePitch = pitchHz(sliced, sr)
    assert.ok(deck.v[voice].sa, `deck ${voice} dropped the slice before pitch was measured`)
    assert.ok(Math.abs(slicePitch - want) < 45, `deck ${voice} slice pitch ${slicePitch} snapped off ${want}`)
    assert.ok(Math.abs(slicePitch - 440) > 30, `deck ${voice} slice fell back to OG key ${slicePitch}`)
    assert.ok(deck.v[voice].kw > 0.8, `deck ${voice} key-shift blend ${deck.v[voice].kw} dropped during slice`)
    assert.ok(finite(sliced), `deck ${voice} slice produced NaN`)
    assert.ok(peakJump(sliced) < 0.9, `deck ${voice} slice click ${peakJump(sliced)}`)
  }
})

test("key lock keeps pitch through a slice jump on both decks", () => {
  for (const voice of [0, 1]) {
    const { sr, send, render, deck } = makeDeck()
    const rate = 1.35
    send({ keyLock: true, voice })
    render(50, rate, voice)
    const locked = pitchHz(render(24, rate, voice), sr)
    assert.ok(locked > 400 && locked < 490, `deck ${voice} locked pitch ${locked}`)

    send({ slice: { index: 2, beat: 0.5, domain: 4 }, voice })
    waitForSlice(deck, render, rate, voice)
    const sliced = render(30, rate, voice)
    const slicePitch = pitchHz(sliced, sr)
    assert.ok(slicePitch > 400 && slicePitch < 500, `deck ${voice} slice pitch ${slicePitch}`)
    assert.ok(Math.abs(slicePitch - locked) < 45, `deck ${voice} slice jumped from ${locked} to ${slicePitch}`)
    assert.ok(finite(sliced), `deck ${voice} locked slice produced NaN`)
  }
})

test("key shift and key lock stay active through a counted bar loop wrap", () => {
  for (const voice of [0, 1]) {
    const shiftedDeck = makeDeck()
    shiftedDeck.send({ keyShift: 2, voice })
    shiftedDeck.render(40, 1, voice)
    const want = shiftedHz(2)
    shiftedDeck.send({ barLoop: { on: true, bar: 0.2, len: 0.2, times: 6 }, voice })
    const looped = shiftedDeck.render(90, 1, voice)
    const loopPitch = pitchHz(looped.subarray(looped.length - 24 * QUANTUM), shiftedDeck.sr)
    assert.equal(shiftedDeck.deck.v[voice].bl, true, `deck ${voice} bar loop ended too soon`)
    assert.ok(Math.abs(loopPitch - want) < 45, `deck ${voice} bar-loop shift pitch ${loopPitch}, want ~${want}`)
    assert.ok(shiftedDeck.deck.v[voice].kw > 0.8, `deck ${voice} blend dropped in bar loop`)
    assert.ok(finite(looped), `deck ${voice} bar loop produced NaN`)
    assert.ok(peakJump(looped) < 0.9, `deck ${voice} bar-loop click ${peakJump(looped)}`)

    const lockedDeck = makeDeck()
    const rate = 1.35
    lockedDeck.send({ keyLock: true, voice })
    lockedDeck.render(50, rate, voice)
    lockedDeck.send({ barLoop: { on: true, bar: 0.2, len: 0.2, times: 6 }, voice })
    const lockedLoop = lockedDeck.render(90, rate, voice)
    const lockedPitch = pitchHz(lockedLoop.subarray(lockedLoop.length - 24 * QUANTUM), lockedDeck.sr)
    assert.ok(lockedPitch > 400 && lockedPitch < 500, `deck ${voice} locked bar-loop pitch ${lockedPitch}`)
    assert.ok(finite(lockedLoop), `deck ${voice} locked bar loop produced NaN`)
  }
})

test("key shift stays active on a looping platter buffer", () => {
  const { sr, send, render, deck } = makeDeck({ loop: true, seconds: 1, voices: 1 })
  send({ keyShift: 3 })
  render(40, 1)
  const want = shiftedHz(3)
  const before = pitchHz(render(20, 1), sr)
  assert.ok(Math.abs(before - want) < 40, `looping shift pitch ${before}, want ~${want}`)
  const wrapped = render(80, 1)
  const after = pitchHz(wrapped.subarray(wrapped.length - 20 * QUANTUM), sr)
  assert.ok(Math.abs(after - want) < 45, `loop wrap pitch ${after} snapped off ${want}`)
  assert.ok(deck.v[0].kw > 0.8, `loop wrap blend ${deck.v[0].kw}`)
  assert.ok(finite(wrapped), "loop wrap produced NaN")
})

test("key shift stays active through roll engage, wrap, and release", () => {
  const { sr, send, render, deck } = makeDeck({ voices: 1 })
  send({ keyShift: 3 })
  render(40, 1)
  const want = shiftedHz(3)
  send({ roll: { on: true, len: 0.08 } })
  const rolled = render(50, 1)
  const rollPitch = pitchHz(rolled, sr)
  assert.equal(deck.v[0].rolling, true)
  assert.ok(Math.abs(rollPitch - want) < 45, `roll shift pitch ${rollPitch}, want ~${want}`)
  assert.ok(peakJump(rolled) < 0.9, `roll wrap click ${peakJump(rolled)}`)
  send({ roll: { on: false, len: 0.08 } })
  const released = pitchHz(render(30, 1), sr)
  assert.ok(Math.abs(released - want) < 45, `roll release pitch ${released}, want ~${want}`)
})

test("vinyl brake and a held scratch still bypass key lock and key shift", () => {
  const vinyl = makeDeck({ voices: 1 })
  vinyl.send({ keyLock: true })
  vinyl.send({ keyShift: 3 })
  vinyl.send({ slip: { vinyl: true } })
  vinyl.render(40, 0.7)
  const vinylPitch = pitchHz(vinyl.render(24, 0.7), vinyl.sr)
  assert.ok(vinylPitch > 270 && vinylPitch < 360, `vinyl pitch ${vinylPitch} should follow the platter`)
  assert.ok(vinyl.deck.v[0].kw < 0.2, `vinyl blend ${vinyl.deck.v[0].kw} should drop`)

  const scratch = makeDeck({ voices: 1 })
  scratch.send({ keyLock: true })
  scratch.send({ keyShift: 3 })
  scratch.send({ scratchHold: true })
  scratch.render(20, 1.35)
  const scratchPitch = pitchHz(scratch.render(24, 1.35), scratch.sr)
  assert.ok(scratchPitch > 540 && scratchPitch < 660, `scratch pitch ${scratchPitch} should follow the needle`)
  assert.ok(scratch.deck.v[0].kw < 0.2, `scratch blend ${scratch.deck.v[0].kw} should drop`)
})

test("slice key shift stays shifted with stems on both decks", () => {
  for (const voice of [0, 1]) {
    const { sr, send, render, deck } = makeDeck({ stems: true })
    send({ stemGain: { m: 1, v: 0, d: 0 }, voice })
    send({ keyShift: 3, voice })
    render(40, 1, voice)
    send({ slice: { index: 1, beat: 0.5, domain: 4 }, voice })
    waitForSlice(deck, render, 1, voice)
    const sliced = render(30, 1, voice)
    const slicePitch = pitchHz(sliced, sr)
    const want = shiftedHz(3)
    assert.ok(finite(sliced), `deck ${voice} stem slice produced NaN`)
    assert.ok(Math.abs(slicePitch - want) < 55, `deck ${voice} stem slice pitch ${slicePitch}, want ~${want}`)
    assert.ok(deck.v[voice].kw > 0.8, `deck ${voice} stem slice blend ${deck.v[voice].kw}`)
  }
})

test("hot-cue skip restarts grains and keeps the shifted key", () => {
  const { sr, send, render, deck } = makeDeck({ voices: 1 })
  send({ keyShift: 3 })
  render(40, 1)
  send({ skip: 0.4 })
  assert.equal(deck.v[0].gon, false)
  const after = render(36, 1)
  const hz = pitchHz(after.subarray(8 * QUANTUM), sr)
  const want = shiftedHz(3)
  assert.ok(Math.abs(hz - want) < 45, `post-cue pitch ${hz}, want ~${want}`)
  assert.ok(finite(after), "cue jump produced NaN")
})
