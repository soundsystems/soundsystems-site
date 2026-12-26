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

const makeDeck = () => {
  const sr = 22050
  const code = workletSource()
  let Deck: any
  const posted: unknown[] = []
  class Worklet {
    port = { onmessage: null as any, postMessage: (d: unknown) => { posted.push(d) } }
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
  const n = sr
  const mix = new Int16Array(n)
  const voc = new Int16Array(n)
  const drm = new Int16Array(n)
  for (let i = 0; i < n; i++) {
    const t = i / sr
    voc[i] = Math.round(Math.sin(2 * Math.PI * 440 * t) * 8000)
    drm[i] = Math.round(Math.sin(2 * Math.PI * 110 * t) * 6000)
    mix[i] = voc[i]! + drm[i]!
  }
  send({ load: mix, sr, voice: 0 })
  send({ load: mix, sr, voice: 1 })
  const render = (blocks: number, rate = 1, voice = 0, rateB = rate) => {
    const out = new Float32Array(blocks * 128)
    for (let b = 0; b < blocks; b++) {
      const a = new Float32Array(128)
      const bbuf = new Float32Array(128)
      deck.process([], [[a], [bbuf]], { rate: [rate], rateB: [rateB] })
      out.set(voice === 0 ? a : bbuf, b * 128)
    }
    return out
  }
  const rms = (buf: Float32Array) => {
    let s = 0
    for (let i = 0; i < buf.length; i++) s += buf[i]! * buf[i]!
    return Math.sqrt(s / buf.length)
  }
  const finite = (buf: Float32Array) => buf.every((x) => Number.isFinite(x))
  return { sr, send, render, rms, finite, deck, voc, drm, mix, posted }
}

test("stem mute subtracts vocals and stays finite", () => {
  const { send, render, rms, finite, voc, drm } = makeDeck()
  const plain = rms(render(20))
  send({ stems: { v: voc, d: drm }, voice: 0 })
  send({ stemGain: { m: 1, v: -1, d: 0 }, voice: 0 })
  const muted = render(24)
  assert.ok(finite(muted), "muted stem output stayed finite")
  const mutedRms = rms(muted)
  assert.ok(mutedRms < plain * 0.85, `vocal mute rms ${mutedRms} vs plain ${plain}`)
})

test("stem solo keeps the chosen stem audible", () => {
  const { send, render, rms, finite, voc, drm } = makeDeck()
  send({ stems: { v: voc, d: drm }, voice: 0 })
  send({ stemGain: { m: 0, v: 1, d: 0 }, voice: 0 })
  const solo = render(24)
  assert.ok(finite(solo), "solo stem output stayed finite")
  assert.ok(rms(solo) > 0.02, `vocal solo rms ${rms(solo)}`)
})

test("empty or detached stem buffers do not arm the stem mix", () => {
  const { send, render, finite, deck } = makeDeck()
  send({ stems: { v: new Int16Array(0), d: new Int16Array(0) }, voice: 0 })
  send({ stemGain: { m: 1, v: -1, d: 0 }, voice: 0 })
  assert.equal(deck.v[0].sv, null)
  const out = render(16)
  assert.ok(finite(out), "empty stem load produced NaN")
  assert.ok(out.some((x) => x !== 0), "empty stem load silenced the deck")
})

test("key shift plus stem mute stays finite and moving", () => {
  const { send, render, finite, voc, drm } = makeDeck()
  send({ keyLock: true, voice: 0 })
  send({ keyShift: 3, voice: 0 })
  send({ stems: { v: voc, d: drm }, voice: 0 })
  render(30)
  send({ stemGain: { m: 1, v: 0, d: -1 }, voice: 0 })
  const out = render(30)
  assert.ok(finite(out), "key-shifted stem mute produced NaN")
  assert.ok(out.some((x) => Math.abs(x) > 0.001), "key-shifted stem mute went silent")
})

test("reloading a track drops stems so a later mute cannot read a detached buffer", () => {
  const { send, render, finite, voc, drm, mix, sr, deck } = makeDeck()
  send({ stems: { v: voc, d: drm }, voice: 0 })
  send({ stemGain: { m: 1, v: -1, d: 0 }, voice: 0 })
  render(8)
  send({ load: mix, sr, voice: 0 })
  assert.equal(deck.v[0].sv, null)
  assert.equal(deck.v[0].st, false)
  send({ stemGain: { m: 1, v: -1, d: 0 }, voice: 0 })
  const out = render(16)
  assert.ok(finite(out), "stem gain after reload produced NaN")
})

test("instant doubles copy stem buffers onto the other voice", () => {
  const { send, render, finite, voc, drm, deck } = makeDeck()
  send({ stems: { v: voc, d: drm }, voice: 0 })
  send({ stemGain: { m: 1, v: -1, d: 0 }, voice: 0 })
  send({ double: { from: 0, to: 1 } })
  assert.ok(deck.v[1].sv, "double did not copy vocals")
  const out = render(16, 1, 1)
  assert.ok(finite(out), "doubled stem voice produced NaN")
})

test("loading stems on a paused voice does not break the playing voice", () => {
  const { send, render, rms, finite, voc, drm, deck } = makeDeck()
  const before = render(20, 1, 0, 0)
  send({ stems: { v: voc, d: drm }, voice: 1 })
  send({ stemGain: { m: 1, v: -1, d: 0 }, voice: 1 })
  const after = render(24, 1, 0, 0)
  assert.ok(finite(after), "playing voice produced NaN after the other deck loaded stems")
  assert.ok(rms(after) > rms(before) * 0.5, "playing voice dropped out after the other deck loaded stems")
  assert.equal(deck.v[1].sv?.length, deck.v[1].len)
  const paused = render(16, 1, 1, 0)
  assert.ok(finite(paused), "paused stem voice produced NaN")
})

test("mismatched stem lengths are ignored so the audio thread never copies a track", () => {
  const { send, render, finite, voc, deck } = makeDeck()
  send({ stems: { v: voc.subarray(0, 32), d: voc.subarray(0, 32) }, voice: 1 })
  send({ stemGain: { m: 1, v: -1, d: 0 }, voice: 1 })
  assert.equal(deck.v[1].sv, null)
  const playing = render(16, 1, 0)
  assert.ok(finite(playing), "playing voice produced NaN after a mismatched stem load")
  assert.ok(playing.some((x) => x !== 0), "playing voice went silent after a mismatched stem load")
})

test("stem load posts an ack so a rejected buffer cannot look ready", () => {
  const { send, voc, drm, posted, deck } = makeDeck()
  posted.length = 0
  send({ stems: { v: voc, d: drm }, voice: 0 })
  const okAck = posted.at(-1) as { stemsLoaded?: boolean; voice?: number; ok?: boolean }
  assert.equal(okAck.stemsLoaded, true)
  assert.equal(okAck.voice, 0)
  assert.equal(okAck.ok, true)
  assert.ok(deck.v[0].sv)
  posted.length = 0
  send({ stems: { v: voc.subarray(0, 32), d: voc.subarray(0, 32) }, voice: 1 })
  const badAck = posted.at(-1) as { stemsLoaded?: boolean; voice?: number; ok?: boolean }
  assert.equal(badAck.stemsLoaded, true)
  assert.equal(badAck.voice, 1)
  assert.equal(badAck.ok, false)
  assert.equal(deck.v[1].sv, null)
})
