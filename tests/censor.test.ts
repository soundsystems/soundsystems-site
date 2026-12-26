import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import {
  beginCensor,
  CENSOR_FALLBACK_SEC,
  censorBeatSeconds,
  clampHead,
  stepCensor,
  type CensorHeads
} from "../src/censor.ts"

const heads = (over: Partial<CensorHeads> = {}): CensorHeads => ({
  pos: 1000,
  bg: 1000,
  last: 48000,
  cruise: 1,
  censor: false,
  left: 0,
  slipOn: false,
  divert: false,
  ...over
})

test("one beat uses effective BPM and falls back when BPM is unknown", () => {
  assert.equal(censorBeatSeconds(100, 1), 0.6)
  assert.equal(censorBeatSeconds(100, 1.1), 60 / 110)
  assert.equal(censorBeatSeconds(null, 1), CENSOR_FALLBACK_SEC)
  assert.equal(censorBeatSeconds(0, 1), CENSOR_FALLBACK_SEC)
  assert.equal(censorBeatSeconds(100, 0), CENSOR_FALLBACK_SEC)
})

test("clampHead stays inside the buffer", () => {
  assert.equal(clampHead(-4, 100), 0)
  assert.equal(clampHead(140, 100), 100)
  assert.equal(clampHead(40, 100), 40)
})

test("censor reverse then rejoins the forward slip head after one beat", () => {
  const sr = 1000
  const start = beginCensor(heads({ pos: 200, bg: 200, last: 5000 }), 0.5, sr)
  const mid = stepCensor(start, 250, -1, sr, sr)
  assert.equal(mid.censor, true)
  assert.ok(mid.pos < 200)
  assert.ok(mid.bg > 200)
  const done = stepCensor(mid, 250, -1, sr, sr)
  assert.equal(done.censor, false)
  assert.equal(done.pos, done.bg)
  assert.equal(done.bg, 200 + 500)
})

test("double flip keeps the original slip head and restarts the reverse beat", () => {
  const sr = 1000
  const first = beginCensor(heads({ pos: 400, bg: 400, last: 8000 }), 0.4, sr)
  const mid = stepCensor(first, 200, -1, sr, sr)
  const slipAtFlip = mid.bg
  const reverseAtFlip = mid.pos
  const again = beginCensor(mid, 0.4, sr)
  assert.equal(again.bg, slipAtFlip)
  assert.equal(again.pos, reverseAtFlip)
  const done = stepCensor(again, 400, -1, sr, sr)
  assert.equal(done.censor, false)
  assert.equal(done.bg, 400 + 200 + 400)
  assert.equal(done.pos, done.bg)
})

test("reverse and slip heads clamp at the buffer edges", () => {
  const sr = 1000
  const nearStart = beginCensor(heads({ pos: 20, bg: 20, last: 4000 }), 0.2, sr)
  const hitStart = stepCensor(nearStart, 50, -1, sr, sr)
  assert.equal(hitStart.censor, true)
  assert.equal(hitStart.pos, 0)
  assert.equal(hitStart.bg, 70)
  const startDone = stepCensor(hitStart, 150, -1, sr, sr)
  assert.equal(startDone.censor, false)
  assert.equal(startDone.bg, 220)
  assert.equal(startDone.pos, 220)

  const nearEnd = beginCensor(heads({ pos: 3900, bg: 3900, last: 4000 }), 0.2, sr)
  const hitEnd = stepCensor(nearEnd, 200, -1, sr, sr)
  assert.equal(hitEnd.censor, false)
  assert.equal(hitEnd.bg, 4000)
  assert.equal(hitEnd.pos, 4000)
})

test("user slip divert keeps the hidden head after the censor beat", () => {
  const sr = 1000
  const start = beginCensor(heads({ pos: 300, bg: 300, slipOn: true, divert: true, last: 5000 }), 0.2, sr)
  const mid = stepCensor(start, 100, -1, sr, sr)
  const done = stepCensor(mid, 100, -1, sr, sr)
  assert.equal(done.censor, false)
  assert.ok(done.pos < 300)
  assert.equal(done.bg, 500)
})

const workletSource = () => {
  const source = readFileSync(new URL("../src/sound-engine.ts", import.meta.url), "utf8")
  const code = source.split("const WORKLET = " + String.fromCharCode(96))[1]?.split(String.fromCharCode(96))[0]
  assert.ok(code)
  return code
}

const makeDeck = () => {
  const sr = 48000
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
  const deck = new Deck({ processorOptions: { voices: 1 } })
  const send = (data: Record<string, unknown>) => deck.port.onmessage({ data })
  const sine = new Float32Array(sr * 2)
  for (let i = 0; i < sine.length; i++) sine[i] = Math.sin((2 * Math.PI * 440 * i) / sr)
  send({ load: sine, sr })
  const render = (blocks: number, rate: number) => {
    for (let b = 0; b < blocks; b++) {
      const buf = new Float32Array(256)
      deck.process([], [[buf]], { rate: [rate] })
    }
  }
  const lastPos = () => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const t = messages[i]?.t
      if (Array.isArray(t) && typeof t[0] === "number") return t[0]
    }
    return 0
  }
  return { sr, send, render, lastPos, messages }
}

test("worklet censor plays reverse for one beat then rejoins slip", () => {
  const { sr, send, render, lastPos, messages } = makeDeck()
  render(40, 1)
  const before = lastPos()
  send({ censor: { on: true, dur: 0.05, cruise: 1 } })
  render(8, -1)
  const reversing = lastPos()
  assert.ok(reversing < before, `expected reverse, ${before} -> ${reversing}`)
  const blocks = Math.ceil((0.05 * sr) / 256) + 16
  render(blocks, 1)
  assert.ok(messages.some((m) => m.censorDone === true))
  const after = lastPos()
  assert.ok(after > before, `rejoin should land ahead of the start, ${before} -> ${after}`)
})

test("worklet double flip keeps the slip timeline", () => {
  const { sr, send, render, lastPos } = makeDeck()
  render(30, 1)
  const start = lastPos()
  send({ censor: { on: true, dur: 0.04, cruise: 1 } })
  render(6, -1)
  send({ censor: { on: true, dur: 0.04, cruise: 1 } })
  const blocks = Math.ceil((0.04 * sr) / 256) + 16
  render(blocks, 1)
  const after = lastPos()
  assert.ok(after > start, `slip should keep moving forward, ${start} -> ${after}`)
})

test("worklet censor clamps reverse at the start of the buffer", () => {
  const { send, render, lastPos } = makeDeck()
  send({ seek: 0.002 })
  render(2, 1)
  send({ censor: { on: true, dur: 0.03, cruise: 1 } })
  render(20, -1)
  assert.ok(lastPos() >= 0)
})
