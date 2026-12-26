import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import {
  clampKeyShift,
  formatKeyShift,
  grainPitchRatio,
  heardCamelot,
  KEY_SHIFT_MAX,
  KEY_SHIFT_MIN,
  keyRatio,
  keyShiftAngle,
  SEMITONES_PER_OCTAVE,
  shiftCamelot,
  shiftCamelotByRate,
  wsolaNeeded
} from "../src/key-shift.ts"

test("key shift clamps to a full octave, -12..+12", () => {
  assert.equal(KEY_SHIFT_MIN, -12)
  assert.equal(KEY_SHIFT_MAX, 12)
  assert.equal(SEMITONES_PER_OCTAVE, 12)
  assert.equal(clampKeyShift(0), 0)
  assert.equal(clampKeyShift(2.4), 2)
  assert.equal(clampKeyShift(-3.6), -4)
  assert.equal(clampKeyShift(99), 12)
  assert.equal(clampKeyShift(-99), -12)
  assert.equal(clampKeyShift(Number.NaN), 0)
})

test("semitone ratio is 2 ** (n / octave), and the ends are a true octave", () => {
  assert.equal(keyRatio(0), 1)
  assert.ok(Math.abs(keyRatio(1) - 2 ** (1 / SEMITONES_PER_OCTAVE)) < 1e-12)
  assert.ok(Math.abs(keyRatio(-1) - 2 ** (-1 / SEMITONES_PER_OCTAVE)) < 1e-12)
  assert.equal(keyRatio(12), 2)
  assert.equal(keyRatio(-12), 0.5)
  assert.ok(Math.abs(keyRatio(2) * keyRatio(-2) - 1) < 1e-12)
  assert.ok(Math.abs(keyRatio(12) * keyRatio(-12) - 1) < 1e-12)
})

test("WSOLA grain ratio keeps tempo independent of key shift", () => {
  assert.equal(grainPitchRatio(true, 1.2, 0), 1)
  assert.ok(Math.abs(grainPitchRatio(true, 1.2, 2) - keyRatio(2)) < 1e-12)
  assert.ok(Math.abs(grainPitchRatio(false, 1.2, 0) - 1.2) < 1e-12)
  assert.ok(Math.abs(grainPitchRatio(false, 1.2, 2) - 1.2 * keyRatio(2)) < 1e-12)
  assert.equal(wsolaNeeded(false, 1, 0), false)
  assert.equal(wsolaNeeded(true, 1, 0), false)
  assert.equal(wsolaNeeded(true, 1.1, 0), true)
  assert.equal(wsolaNeeded(false, 1, 2), true)
  assert.equal(wsolaNeeded(true, 1, -3), true)
})

test("Camelot wheel moves 7 steps per semitone", () => {
  assert.equal(shiftCamelot("8A", 0), "8A")
  assert.equal(shiftCamelot("8A", 1), "3A")
  assert.equal(shiftCamelot("8A", -1), "1A")
  assert.equal(shiftCamelot("1A", -1), "6A")
  assert.equal(shiftCamelot("8B", 1), "3B")
  assert.equal(shiftCamelot(null, 2), null)
  assert.equal(shiftCamelot("--", 2), null)
})

test("a full octave wraps Camelot back to the original key", () => {
  assert.equal(shiftCamelot("8A", 12), "8A")
  assert.equal(shiftCamelot("8A", -12), "8A")
  assert.equal(shiftCamelot("1B", 12), "1B")
  assert.equal(shiftCamelot("12A", -12), "12A")
  assert.equal(heardCamelot("8A", 12, true, 1), "8A")
  assert.equal(heardCamelot("8A", -12, true, 1.06), "8A")
})

test("heard key applies shift, then vinyl pitch when unlocked", () => {
  assert.equal(heardCamelot("8A", 1, true, 1.06), "3A")
  assert.equal(heardCamelot("8A", 0, true, 1.06), "8A")
  assert.equal(heardCamelot("8A", 0, false, 1), "8A")
  assert.equal(shiftCamelotByRate("8A", 2 ** (1 / SEMITONES_PER_OCTAVE)), "3A")
  assert.equal(heardCamelot("8A", 1, false, 2 ** (1 / SEMITONES_PER_OCTAVE)), "10A")
})

test("dial readout and centre detent", () => {
  assert.equal(formatKeyShift(0), "0")
  assert.equal(formatKeyShift(2), "+2")
  assert.equal(formatKeyShift(-3), "\u22123")
  assert.equal(formatKeyShift(11), "+11")
  assert.equal(formatKeyShift(-11), "\u221211")
  assert.equal(formatKeyShift(12), "+11.1")
  assert.equal(formatKeyShift(-12), "\u221211.1")
  for (let n = KEY_SHIFT_MIN; n <= KEY_SHIFT_MAX; n++) {
    assert.equal(formatKeyShift(n).includes("12"), false)
  }
  assert.equal(keyShiftAngle(0), 0)
  assert.equal(keyShiftAngle(-12), -135)
  assert.equal(keyShiftAngle(12), 135)
  assert.equal(KEY_SHIFT_MAX - KEY_SHIFT_MIN + 1, 25)
})

const workletSource = () => {
  const source = readFileSync(new URL("../src/sound-engine.ts", import.meta.url), "utf8")
  const code = source.split("const WORKLET = " + String.fromCharCode(96))[1]?.split(String.fromCharCode(96))[0]
  assert.ok(code)
  return code
}

const makeDeck = (voices = 1) => {
  const sr = 48000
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
  const sine = new Float32Array(sr * 2)
  for (let i = 0; i < sine.length; i++) sine[i] = Math.sin((2 * Math.PI * 440 * i) / sr)
  send({ load: sine, sr })
  if (voices === 2) send({ load: sine, sr, voice: 1 })
  const render = (blocks: number, rate: number, voice = 0) => {
    const out = new Float32Array(blocks * 256)
    for (let b = 0; b < blocks; b++) {
      const buf = new Float32Array(256)
      const outs = voices === 2 ? [[new Float32Array(256)], [new Float32Array(256)]] : [[buf]]
      deck.process([], outs, { rate: [rate], rateB: [rate] })
      out.set(outs[voice]![0]!, b * 256)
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

test("key shift raises pitch at 1x with key lock on, playhead stays at tempo", () => {
  const { sr, send, render, deck } = makeDeck()
  send({ keyLock: true })
  send({ keyShift: 2 })
  render(80, 1)
  const hz = pitchHz(render(40, 1), sr)
  const want = 440 * keyRatio(2)
  assert.ok(Math.abs(hz - want) < 35, `shifted pitch ${hz}, want ~${want}`)
  const pos = deck.v[0].pos / sr
  assert.ok(pos > 0.55 && pos < 0.75, `playhead ${pos}s after ~0.64s at 1x`)
})

test("key shift with key lock off still moves pitch without changing 1x tempo", () => {
  const { sr, send, render, deck } = makeDeck()
  send({ keyLock: false })
  send({ keyShift: -2 })
  render(80, 1)
  const hz = pitchHz(render(40, 1), sr)
  const want = 440 * keyRatio(-2)
  assert.ok(Math.abs(hz - want) < 35, `unlocked shift pitch ${hz}, want ~${want}`)
  const pos = deck.v[0].pos / sr
  assert.ok(pos > 0.55 && pos < 0.75, `playhead ${pos}s`)
})

test("zero key shift at 1x stays on the plain needle path", () => {
  const { sr, send, render } = makeDeck()
  send({ keyLock: false })
  send({ keyShift: 0 })
  render(40, 1)
  const hz = pitchHz(render(30, 1), sr)
  assert.ok(hz > 420 && hz < 460, `plain pitch ${hz}`)
})

test("loading a new buffer resets key shift; instant doubles copy it", () => {
  const { send, deck } = makeDeck(2)
  send({ keyShift: 4, voice: 0 })
  assert.equal(deck.v[0].ks, 4)
  send({ double: { from: 0, to: 1 } })
  assert.equal(deck.v[1].ks, 4)
  const sine = new Float32Array(48000)
  send({ load: sine, sr: 48000, voice: 0 })
  assert.equal(deck.v[0].ks, 0)
})

test("worklet accepts a full octave of key shift and clamps past it", () => {
  const { send, deck } = makeDeck()
  send({ keyShift: 12 })
  assert.equal(deck.v[0].ks, 12)
  send({ keyShift: -12 })
  assert.equal(deck.v[0].ks, -12)
  send({ keyShift: 99 })
  assert.equal(deck.v[0].ks, 12)
  send({ keyShift: -99 })
  assert.equal(deck.v[0].ks, -12)
})

test("octave up doubles pitch at 1x with key lock on, playhead stays at tempo", () => {
  const { sr, send, render, deck } = makeDeck()
  send({ keyLock: true })
  send({ keyShift: 12 })
  render(80, 1)
  const hz = pitchHz(render(40, 1), sr)
  const want = 440 * keyRatio(12)
  assert.ok(Math.abs(hz - want) < 45, `octave-up pitch ${hz}, want ~${want}`)
  const pos = deck.v[0].pos / sr
  assert.ok(pos > 0.55 && pos < 0.75, `playhead ${pos}s after ~0.64s at 1x`)
})

test("octave down halves pitch at 1x with key lock on, playhead stays at tempo", () => {
  const { sr, send, render, deck } = makeDeck()
  send({ keyLock: true })
  send({ keyShift: -12 })
  render(80, 1)
  const hz = pitchHz(render(40, 1), sr)
  const want = 440 * keyRatio(-12)
  assert.ok(Math.abs(hz - want) < 35, `octave-down pitch ${hz}, want ~${want}`)
  const pos = deck.v[0].pos / sr
  assert.ok(pos > 0.55 && pos < 0.75, `playhead ${pos}s`)
})
