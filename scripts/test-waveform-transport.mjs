import assert from "node:assert/strict"
import { test } from "node:test"
import * as platter from "../src/cd-drag.ts"

test("waveform motion drives the same signed per-deck frames as the record", () => {
  // A controlled frame clock lets the test see what the real platter model
  // sends to the audio engine, without browser timing or external fixtures.
  const listeners = new Map()
  const targets = new Map()
  const view = {
    getElementById: () => ({}),
    querySelector: () => null,
    hidden: false,
    addEventListener: (name, fn) => listeners.set(name, fn)
  }
  Object.assign(globalThis, {
    document: view,
    window: { addEventListener() {} },
    MutationObserver: class { observe() {} },
    requestAnimationFrame(fn) { targets.set("next", fn); return 1 }
  })
  const seen = new Map()
  const touched = []
  platter.setSpinListener((frame, deck) => seen.set(deck, frame))
  platter.onPlatterTouch(deck => touched.push(deck))
  platter.setTransport({ velocity: 200, rate: 10 }, "a")
  platter.setTransport({ velocity: 0, rate: 10 }, "b")
  platter.installCdDrag()
  let now = performance.now()
  const tick = () => { now += 20; targets.get("next")(now) }

  assert.equal(platter.beginWaveformDrag("a"), true)
  assert.equal(platter.beginWaveformDrag("a"), false)
  platter.moveWaveformDrag("a", 20)
  tick()
  assert.ok(seen.get("a").omega > 900)
  assert.equal(seen.get("a").held, true)
  assert.equal(seen.get("b").omega, 0)
  platter.moveWaveformDrag("a", -20)
  tick()
  assert.ok(seen.get("a").omega < -900)
  tick()
  assert.equal(seen.get("a").omega, 0)
  assert.equal(seen.get("a").held, true)

  // A second pointer can work the other deck; releasing A does not release B.
  assert.equal(platter.beginWaveformDrag("b"), true)
  platter.moveWaveformDrag("b", -16)
  platter.endWaveformDrag("a")
  tick()
  assert.equal(seen.get("a").omega, 200)
  assert.equal(seen.get("a").held, false)
  assert.equal(seen.get("b").held, true)
  assert.ok(seen.get("b").omega < -700)
  platter.endWaveformDrag("b")
  tick()
  assert.equal(seen.get("b").omega, 0)
  assert.equal(seen.get("b").held, false)
  assert.deepEqual(touched, ["a", "b"])

  // A horizontal move and its release can both land between two frames.
  // The paused deck emits the signed scratch before it parks; the
  // independent playing deck is never held or interrupted.
  const landed = []
  assert.equal(platter.beginWaveformDrag("b"), true)
  platter.moveWaveformDrag("b", -20)
  platter.endWaveformDrag("b", settle => landed.push(settle))
  assert.deepEqual(landed, [])
  tick()
  assert.equal(seen.get("b").held, true)
  assert.ok(seen.get("b").omega < -900)
  assert.equal(seen.get("a").omega, 200)
  assert.deepEqual(landed, [])
  tick()
  assert.equal(seen.get("b").omega, 0)
  assert.equal(seen.get("b").held, false)
  assert.deepEqual(landed, [true])

  assert.equal(platter.beginWaveformDrag("b"), true)
  platter.moveWaveformDrag("b", 20)
  platter.endWaveformDrag("b", settle => landed.push(settle))
  platter.cancelWaveformRelease("b")
  tick()
  assert.equal(seen.get("b").omega, 0)
  assert.deepEqual(landed, [true, false])

  // A real disc pointer owns the same deck until it is released.
  const disc = {
    closest: () => disc,
    getAttribute: () => "b",
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    classList: { remove() {} }
  }
  listeners.get("pointerdown")({ target: disc, pointerType: "mouse", pointerId: 1, button: 0, clientX: 30, clientY: 50 })
  assert.equal(platter.isHeld("b"), true)
  assert.equal(platter.beginWaveformDrag("b"), false)
  platter.endWaveformDrag("b")
  assert.equal(platter.isHeld("b"), true)
  listeners.get("pointerup")({ pointerId: 1, type: "pointerup" })
  assert.equal(platter.isHeld("b"), false)
})

// Exercise the actual inline processor rather than mocking its playhead.
// A residual signed AudioParam can survive the release message for a render
// quantum. It must not push either a paused landing or the Slip line forward.
test("waveform release lands and resets velocity inside the audio worklet", async () => {
  const { readFileSync } = await import("node:fs")
  const { runInNewContext } = await import("node:vm")
  const source = readFileSync(new URL("../src/sound-engine.ts", import.meta.url), "utf8")
  const code = source.split("const WORKLET = `")[1].split("\n`")[0]
  const messages = []
  let Processor
  const sr = 48000
  runInNewContext(code, {
    sampleRate: sr,
    AudioWorkletProcessor: class {
      port = { postMessage: (message) => messages.push(message) }
    },
    registerProcessor(_name, getProcessor) { Processor = getProcessor }
  })
  const makeDeck = () => {
    const deck = new Processor({ processorOptions: { voices: 2 } })
    const bins = Array.from({ length: 2 }, () => [new Float32Array(128), new Float32Array(128)])
    const send = (data) => deck.port.onmessage({ data })
    const render = (a, b) => deck.process([], bins, { rate: [a], rateB: [b] })
    const fixture = Float32Array.from({ length: sr * 12 }, (_, i) => Math.sin(i / 13))
    send({ voice: 0, load: fixture, sr, start: 5 })
    send({ voice: 1, load: fixture, sr, start: 2 })
    return { deck, send, render }
  }
  const at = (deck, d = 0) => deck.v[d].pos / sr
  const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.0001, `${actual} != ${expected}`)
  for (const direction of [1, -1]) {
    const { deck, send, render } = makeDeck()
    send({ voice: 0, waveformHold: true })
    for (let i = 0; i < 48; i++) render(0, 1)
    for (let i = 0; i < 4; i++) render(direction * 20, 1)
    assert.ok((at(deck) - 5) * direction > 0.04)
    const other = at(deck, 1)
    send({ voice: 0, waveformRelease: { seconds: 5 + direction, rate: 0 } })
    for (let i = 0; i < 3; i++) render(direction * 20, 1)
    for (let i = 0; i < 32; i++) render(0, 1)
    close(at(deck), 5 + direction)
    close(at(deck, 1), other + 35 * 128 / sr)
    assert.equal(deck.v[0].r, 0)
  }

  // Instant Double during Slip must not return to the replaced track's hidden playhead.
  for (const cancel of ["playing", "paused", "worklet-only"]) {
    const { deck, send, render } = makeDeck()
    send({ voice: 1, slip: { on: true, divert: true, cruise: 1 } })
    send({ voice: 1, waveformHold: true })
    for (let i = 0; i < 16; i++) render(1, 20)
    const source = at(deck)
    const endSlip = () => send({ voice: 1, slip: { on: true, divert: false, cruise: 1 } })
    if (cancel !== "worklet-only") {
      send({ voice: 1, waveformRelease: { seconds: null, rate: cancel === "paused" ? 0 : 1 } })
      if (cancel === "playing") endSlip()
    }
    send({ double: { from: 0, to: 1 } })
    if (cancel !== "playing") endSlip()
    close(at(deck, 1), source)
    assert.equal(deck.v[1].waveformHold, false)
    for (let i = 0; i < 3; i++) render(1, 20)
    for (let i = 0; i < 10; i++) render(1, 1)
    close(at(deck, 1), at(deck))
  }

  const { deck, send, render } = makeDeck()
  send({ voice: 1, slip: { on: true, divert: true, cruise: 1 } })
  send({ voice: 1, waveformHold: true })
  for (let i = 0; i < 16; i++) render(0, -17)
  assert.ok(at(deck, 1) < 1.8)
  send({ voice: 1, waveformRelease: { seconds: null, rate: 1 } })
  send({ voice: 1, slip: { on: true, divert: false, cruise: 1 } })
  for (let i = 0; i < 3; i++) render(0, -17)
  for (let i = 0; i < 32; i++) render(0, 1)
  close(at(deck, 1), 2 + 51 * 128 / sr)
  close(at(deck), 5)

  send({ voice: 0, waveformHold: true })
  for (let i = 0; i < 16; i++) render(23, 1)
  send({ voice: 0, waveformRelease: { seconds: 11.82, rate: 1 } })
  for (let i = 0; i < 3; i++) render(23, 1)
  for (let i = 0; i < 32; i++) render(1, 1)
  close(at(deck), 11.82 + 35 * 128 / sr)
  assert.equal(messages.some((m) => m.ended === true), false)
  // A natural end still advances after the resumed deck actually reaches it.
  for (let i = 0; i < 48; i++) render(1, 1)
  assert.equal(messages.filter((m) => m.ended && m.voice === 0).length, 1)
})
