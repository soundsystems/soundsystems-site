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

test("key lock stays eligible while a roll is running", () => {
  const code = workletSource()
  assert.match(code, /const klOk = \(v\.kl \|\| shifted\) && !v\.vinyl && !scratching && r > 0\.45 && r < 2/)
  assert.doesNotMatch(code, /klOk = \(v\.kl \|\| shifted\) && !v\.vinyl && !scratching && !v\.loop && !v\.bl && !v\.sa/)
  assert.doesNotMatch(code, /klOk = v\.kl && !v\.loop && !v\.rolling/)
})

const makeDeck = () => {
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
  const deck = new Deck({ processorOptions: { voices: 1 } })
  const send = (data: Record<string, unknown>) => deck.port.onmessage({ data })
  const sine = new Float32Array(sr * 2)
  for (let i = 0; i < sine.length; i++) sine[i] = Math.sin((2 * Math.PI * 440 * i) / sr)
  send({ load: sine, sr })
  const render = (blocks: number, rate: number) => {
    const out = new Float32Array(blocks * 256)
    for (let b = 0; b < blocks; b++) {
      const buf = new Float32Array(256)
      deck.process([], [[buf]], { rate: [rate] })
      out.set(buf, b * 256)
    }
    return out
  }
  return { sr, send, render }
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

test("pitched key-locked playback keeps pitch through roll engage, wrap, and release", () => {
  const { sr, send, render } = makeDeck()
  const rate = 1.4
  send({ keyLock: true })
  render(80, rate)
  const locked = pitchHz(render(40, rate), sr)
  assert.ok(locked > 400 && locked < 490, `key lock pitch ${locked}`)

  send({ fx: { kind: 2, on: true, depth: 1, steps: [0.08, 0.08], voices: null } })
  const rolled = render(50, rate)
  const rollPitch = pitchHz(rolled, sr)
  assert.ok(rollPitch > 400 && rollPitch < 500, `roll pitch ${rollPitch}`)
  assert.ok(Math.abs(rollPitch - locked) < 40, `roll jumped from ${locked} to ${rollPitch}`)
  assert.ok(peakJump(rolled) < 0.85, `roll wrap click ${peakJump(rolled)}`)

  send({ fx: { kind: 2, on: false, depth: 0, steps: [0.08, 0.08], voices: null } })
  const released = pitchHz(render(40, rate), sr)
  assert.ok(released > 400 && released < 500, `release pitch ${released}`)
  assert.ok(Math.abs(released - locked) < 40, `release jumped from ${locked} to ${released}`)
})

test("without key lock a pitched roll follows needle pitch", () => {
  const { sr, send, render } = makeDeck()
  send({ keyLock: false })
  render(40, 1.4)
  const needle = pitchHz(render(30, 1.4), sr)
  assert.ok(needle > 560 && needle < 680, `needle pitch ${needle}`)
})
