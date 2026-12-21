import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"

type Repeats = Array<number | null>
const worklet = () => {
  const sr = 48000
  const source = readFileSync(new URL("../src/sound-engine.ts", import.meta.url), "utf8")
  const code = source.split("const WORKLET = " + String.fromCharCode(96))[1]?.split(String.fromCharCode(96))[0]
  assert.ok(code)
  let Deck: any
  const reported: Repeats[] = []
  class Worklet {
    port = { onmessage: null, postMessage: (d: { b?: Repeats }) => { if (d.b) reported.push(Array.from(d.b)) } }
  }
  runInNewContext(code, {
    AudioWorkletProcessor: Worklet,
    sampleRate: sr,
    registerProcessor: (_: string, type: unknown) => { Deck = type }
  })
  const deck = new Deck({ processorOptions: { voices: 2 } })
  const send = (data: Record<string, unknown>) => deck.port.onmessage({ data })
  const step = (blocks: number, rate = 0) => {
    for (let i = 0; i < blocks; i++) {
      deck.process([], [[new Float32Array(128)], [new Float32Array(128)]], { rate: [rate], rateB: [0] })
    }
  }
  send({ load: new Float32Array(sr * 2), sr })
  send({ load: new Float32Array(sr * 2), sr, voice: 1 })
  return { reported, send, step }
}

test("only the advancing worklet playhead consumes counted bar repeats", () => {
  const { reported, send, step } = worklet()
  send({ barLoop: { on: true, len: 0.05, bar: 0.05, times: 3 } })
  step(240)
  assert.ok(reported.every((pair) => pair[0] === 2 && pair[1] === null))
  step(112, 1)
  assert.deepEqual([...new Set(reported.map(([left]) => left))], [2, 1, 0, null])
})

test("held roll supersedes a counted bar loop without waiting for a timer", () => {
  const { reported, send, step } = worklet()
  send({ barLoop: { on: true, len: 0.05, bar: 0.05, times: 3 } })
  step(8)
  assert.deepEqual(reported.at(-1), [2, null])
  send({ roll: { on: true, len: 0.1 } })
  step(8)
  assert.deepEqual(reported.at(-1), [null, null])
})
