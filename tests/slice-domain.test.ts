import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import {
  SLICE_DOMAIN_BEATS,
  SLICE_DOMAIN_DEFAULT,
  pointerAngleDeg,
  sliceDomainAngle,
  sliceDomainFromAngle,
  sliceIndexAt,
  sliceLenSamples,
  sliceSeconds,
  snapSliceDomainBeats,
  stepSliceDomain
} from "../src/slice-domain.ts"

test("slicer domain steps are 2, 4, 8 and 16 beats with default 4", () => {
  assert.deepEqual([...SLICE_DOMAIN_BEATS], [2, 4, 8, 16])
  assert.equal(SLICE_DOMAIN_DEFAULT, 4)
  assert.equal(sliceSeconds(0.5, SLICE_DOMAIN_DEFAULT), 0.25)
})

test("detents snap to the nearest of the 4 notch positions", () => {
  assert.equal(snapSliceDomainBeats(2), 2)
  assert.equal(snapSliceDomainBeats(3), 2)
  assert.equal(snapSliceDomainBeats(5), 4)
  assert.equal(snapSliceDomainBeats(7), 8)
  assert.equal(snapSliceDomainBeats(11), 8)
  assert.equal(snapSliceDomainBeats(15), 16)
  assert.equal(snapSliceDomainBeats(99), 16)
  assert.equal(stepSliceDomain(4, 1), 8)
  assert.equal(stepSliceDomain(4, -1), 2)
  assert.equal(stepSliceDomain(2, -1), 2)
  assert.equal(stepSliceDomain(16, 1), 16)
})

test("dial angles land on the 4 detents and snap between them", () => {
  assert.equal(sliceDomainAngle(2), -135)
  assert.equal(sliceDomainAngle(4), -45)
  assert.equal(sliceDomainAngle(8), 45)
  assert.equal(sliceDomainAngle(16), 135)
  assert.equal(sliceDomainFromAngle(-135), 2)
  assert.equal(sliceDomainFromAngle(-100), 2)
  assert.equal(sliceDomainFromAngle(-80), 4)
  assert.equal(sliceDomainFromAngle(-45), 4)
  assert.equal(sliceDomainFromAngle(0), 8)
  assert.equal(sliceDomainFromAngle(45), 8)
  assert.equal(sliceDomainFromAngle(100), 16)
  assert.equal(sliceDomainFromAngle(200), 16)
  assert.equal(sliceDomainFromAngle(pointerAngleDeg(0, -10)), 8)
  assert.equal(sliceDomainFromAngle(pointerAngleDeg(-10, 10)), 2)
  assert.equal(sliceDomainFromAngle(pointerAngleDeg(10, 10)), 16)
})

test("slice length is (beat * domainBeats / 8) and default matches half a beat", () => {
  const beat = 0.5
  const sr = 48000
  assert.equal(sliceSeconds(beat, 2), (beat * 2) / 8)
  assert.equal(sliceSeconds(beat, 4), (beat * 4) / 8)
  assert.equal(sliceSeconds(beat, 8), (beat * 8) / 8)
  assert.equal(sliceSeconds(beat, 16), (beat * 16) / 8)
  assert.equal(sliceSeconds(beat, 4), beat / 2)
  assert.equal(sliceLenSamples(beat, 4, sr), (beat * 4 / 8) * sr)
  assert.equal(sliceLenSamples(beat, 8, sr), (beat * 8 / 8) * sr)
  assert.equal(sliceLenSamples(beat, 2, sr), (beat * 2 / 8) * sr)
  assert.equal(sliceLenSamples(beat, 16, sr), (beat * 16 / 8) * sr)
  assert.equal(sliceIndexAt(0, beat, 4), 0)
  assert.equal(sliceIndexAt(0.25, beat, 4), 1)
  assert.equal(sliceIndexAt(0.5, beat, 8), 1)
  assert.equal(sliceIndexAt(1, beat, 8), 2)
})

const workletSource = () => {
  const source = readFileSync(new URL("../src/sound-engine.ts", import.meta.url), "utf8")
  const code = source.split("const WORKLET = " + String.fromCharCode(96))[1]?.split(String.fromCharCode(96))[0]
  assert.ok(code)
  return code
}

test("worklet slice length uses domain beats instead of a hardcoded half beat", () => {
  const code = workletSource()
  assert.match(code, /sliceLen = Math\.max\(32, \(v\.sb \* v\.sdom \/ 8\) \* v\.sr\)/)
  assert.doesNotMatch(code, /v\.sb \* 0\.5 \* v\.sr/)
  assert.match(code, /sdom: 4/)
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
  const ramp = new Float32Array(sr * 8)
  for (let i = 0; i < ramp.length; i++) ramp[i] = i / ramp.length
  send({ load: ramp, sr })
  const render = (blocks: number, rate = 1) => {
    const out = new Float32Array(blocks * 256)
    for (let b = 0; b < blocks; b++) {
      const buf = new Float32Array(256)
      deck.process([], [[buf]], { rate: [rate] })
      out.set(buf, b * 256)
    }
    return out
  }
  return { sr, send, render, ramp }
}

const posOf = (sample: number, len: number) => sample * len

test("queued slice jumps on the domain grid for 4 and 8 beat domains", () => {
  for (const domain of [4, 8] as const) {
    const { sr, send, render, ramp } = makeDeck()
    const beat = 0.5
    const slice = sliceSeconds(beat, domain)
    send({ slice: { index: 3, beat, domain } })
    const before = Math.floor((slice * sr) / 256) - 1
    render(Math.max(1, before))
    const crossed = render(4)
    const jumped = posOf(crossed[crossed.length - 1]!, ramp.length)
    const expect = 3 * slice * sr
    assert.ok(Math.abs(jumped - expect) < slice * sr, `domain ${domain} jumped to ${jumped}, expected near ${expect}`)
  }
})
