import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import { brakeCurve, stepSharedBrake, type SharedBrake } from "../src/logo-brake.ts"
import { DEG_PER_SEC_AT_1X } from "../src/sound-engine-consts.ts"

const playerSrc = readFileSync(new URL("../src/player.ts", import.meta.url), "utf8")
const dragSrc = readFileSync(new URL("../src/cd-drag.ts", import.meta.url), "utf8")
const engineSrc = readFileSync(new URL("../src/sound-engine.ts", import.meta.url), "utf8")
const soundSrc = readFileSync(new URL("../src/sound.ts", import.meta.url), "utf8")

const CRUISE = 0.78
const STOP = 1
const QUANTUM = 1 / 60
const CYCLES = 50
const HOLD_S = 0.37
const GAP_S = 0.21
const TOL = 1e-9

type DeckClock = { pos: number; rate: number }

const wind = (velocity: number, spinningUp: boolean): SharedBrake => {
  const curve = brakeCurve(STOP, spinningUp)
  return { velocity, target: spinningUp ? DEG_PER_SEC_AT_1X * CRUISE : 0, rate: curve.rate, decel: curve.decel }
}

const advance = (deck: DeckClock, dt: number) => {
  deck.pos += deck.rate * dt
}

/** Old path: deck A publishes, one audio quantum runs, then deck B publishes. */
const sequentialCycle = (a: DeckClock, b: DeckClock, releaseEarly: boolean) => {
  let va = DEG_PER_SEC_AT_1X * CRUISE
  let vb = va
  let downA = wind(va, false)
  let downB = wind(vb, false)
  const brakeFor = releaseEarly ? HOLD_S : STOP
  for (let t = 0; t < brakeFor; t += QUANTUM) {
    downA = stepSharedBrake({ ...downA, velocity: va }, QUANTUM)
    va = downA.velocity
    a.rate = va / DEG_PER_SEC_AT_1X
    advance(a, QUANTUM)
    advance(b, QUANTUM)
    downB = stepSharedBrake({ ...downB, velocity: vb }, QUANTUM)
    vb = downB.velocity
    b.rate = vb / DEG_PER_SEC_AT_1X
  }
  let upA = wind(va, true)
  let upB = wind(vb, true)
  for (let t = 0; t < STOP; t += QUANTUM) {
    upA = stepSharedBrake({ ...upA, velocity: va }, QUANTUM)
    va = upA.velocity
    a.rate = va / DEG_PER_SEC_AT_1X
    advance(a, QUANTUM)
    advance(b, QUANTUM)
    upB = stepSharedBrake({ ...upB, velocity: vb }, QUANTUM)
    vb = upB.velocity
    b.rate = vb / DEG_PER_SEC_AT_1X
  }
  a.rate = CRUISE
  b.rate = CRUISE
  for (let t = 0; t < GAP_S; t += QUANTUM) {
    advance(a, QUANTUM)
    advance(b, QUANTUM)
  }
}

/** Fixed path: both decks share one velocity and publish together. */
const pairedCycle = (a: DeckClock, b: DeckClock, releaseEarly: boolean) => {
  let shared = wind(DEG_PER_SEC_AT_1X * CRUISE, false)
  const brakeFor = releaseEarly ? HOLD_S : STOP
  for (let t = 0; t < brakeFor; t += QUANTUM) {
    shared = stepSharedBrake(shared, QUANTUM)
    a.rate = b.rate = shared.velocity / DEG_PER_SEC_AT_1X
    advance(a, QUANTUM)
    advance(b, QUANTUM)
  }
  shared = wind(shared.velocity, true)
  for (let t = 0; t < STOP; t += QUANTUM) {
    shared = stepSharedBrake(shared, QUANTUM)
    a.rate = b.rate = shared.velocity / DEG_PER_SEC_AT_1X
    advance(a, QUANTUM)
    advance(b, QUANTUM)
  }
  a.rate = b.rate = CRUISE
  for (let t = 0; t < GAP_S; t += QUANTUM) {
    advance(a, QUANTUM)
    advance(b, QUANTUM)
  }
}

test("sequential deck-rate publishes accumulate phase drift across logo-brake cycles", () => {
  const a = { pos: 0, rate: CRUISE }
  const b = { pos: 0, rate: CRUISE }
  const offsets: number[] = []
  for (let i = 0; i < CYCLES; i++) {
    sequentialCycle(a, b, i % 2 === 1)
    offsets.push(Math.abs(a.pos - b.pos))
  }
  assert.ok(offsets[0]! > TOL, `first cycle already offsets: ${offsets[0]}`)
  assert.ok(offsets[CYCLES - 1]! > offsets[0]! * 10, `drift should grow: ${offsets[0]} -> ${offsets[CYCLES - 1]}`)
})

test("paired audio-clock brake keeps deck phase locked across 50 cycles", () => {
  const a = { pos: 0, rate: CRUISE }
  const b = { pos: 0, rate: CRUISE }
  let peak = 0
  for (let i = 0; i < CYCLES; i++) {
    pairedCycle(a, b, i % 3 === 0)
    peak = Math.max(peak, Math.abs(a.pos - b.pos))
  }
  assert.ok(peak <= TOL, `phase offset grew to ${peak}`)
  assert.ok(Math.abs(a.rate - b.rate) <= TOL)
  assert.ok(Math.abs(a.rate - CRUISE) <= TOL)
})

test("logo brake path publishes both decks from one paired transport and audio clock", () => {
  assert.match(playerSrc, /setPairedTransport\(transportOf\("a"\), transportOf\("b"\)\)/)
  assert.match(playerSrc, /setPlatterAudioClock\(\(\) => eng\.ctx\.currentTime \* 1000\)/)
  assert.match(playerSrc, /sharedLogoCurve\(false\)/)
  assert.match(dragSrc, /export const setPairedTransport/)
  assert.match(dragSrc, /spinBatch\?\.begin\(\)/)
  assert.match(dragSrc, /spinBatch\?\.end\(\)/)
  assert.match(engineSrc, /track\.port\.postMessage\(\{ deckRates: \{ a, b \} \}\)/)
  assert.match(engineSrc, /beginRateBatch\(\)/)
  assert.match(engineSrc, /endRateBatch\(\)/)
  assert.match(soundSrc, /setSpinBatch\(/)
})

const workletSource = () => {
  const code = engineSrc.split("const WORKLET = " + String.fromCharCode(96))[1]?.split(String.fromCharCode(96))[0]
  assert.ok(code)
  return code
}

test("worklet applies both deck rates from one message so a quantum cannot split them", () => {
  const sr = 44100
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
  const sine = new Float32Array(sr)
  for (let i = 0; i < sine.length; i++) sine[i] = Math.sin((2 * Math.PI * 220 * i) / sr)
  send({ load: sine, sr, voice: 0 })
  send({ load: sine, sr, voice: 1 })
  const render = (rateA: number, rateB: number) => {
    const a = new Float32Array(64)
    const b = new Float32Array(64)
    deck.process([], [[a], [b]], { rate: [rateA], rateB: [rateB] })
  }
  for (let i = 0; i < 40; i++) render(CRUISE, CRUISE)
  const beforeA = deck.v[0].pos as number
  const beforeB = deck.v[1].pos as number
  send({ deckRates: { a: 0.2, b: 0.2 } })
  // Stale k-rate params must not split the pair: both voices follow the message.
  for (let i = 0; i < 30; i++) render(CRUISE, 0.05)
  const movedA = (deck.v[0].pos as number) - beforeA
  const movedB = (deck.v[1].pos as number) - beforeB
  assert.ok(Math.abs(movedA - movedB) < 1e-6, `paired worklet rates drifted: ${movedA} vs ${movedB}`)
  send({ deckRates: null })
  const midA = deck.v[0].pos as number
  const midB = deck.v[1].pos as number
  for (let i = 0; i < 30; i++) render(CRUISE, CRUISE)
  const afterA = (deck.v[0].pos as number) - midA
  const afterB = (deck.v[1].pos as number) - midB
  assert.ok(Math.abs(afterA - afterB) < 1e-6, `param rates drifted after clear: ${afterA} vs ${afterB}`)
})
