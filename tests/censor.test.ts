import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import {
  beginCensor,
  CENSOR_FALLBACK_SEC,
  censorBeatSeconds,
  censorTrackSeconds,
  censorWallSeconds,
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

test("beat-grid rejoin uses remaining time, and a late tap extends one beat", () => {
  const bpm = 100
  const beat = 0.6
  assert.equal(censorTrackSeconds(bpm, 0, 0), beat)
  assert.equal(censorTrackSeconds(bpm, beat, 0), beat)
  assert.ok(Math.abs((censorTrackSeconds(bpm, 0.1, 0) ?? 0) - 0.5) < 1e-9)
  assert.ok(Math.abs((censorTrackSeconds(bpm, 0.4, 0) ?? 0) - 0.8) < 1e-9)
  assert.equal(censorTrackSeconds(null, 0.2, 0), null)
  assert.equal(censorTrackSeconds(0, 0.2, 0), null)
})

test("grid offset shifts the beat boundaries used for rejoin", () => {
  const bpm = 100
  const grid = 0.05
  assert.ok(Math.abs((censorTrackSeconds(bpm, grid, grid) ?? 0) - 0.6) < 1e-9)
  assert.ok(Math.abs((censorTrackSeconds(bpm, grid + 0.1, grid) ?? 0) - 0.5) < 1e-9)
  assert.ok(Math.abs((censorTrackSeconds(bpm, grid + 0.4, grid) ?? 0) - 0.8) < 1e-9)
})

test("wall-clock censor length divides quantized track time by cruise", () => {
  assert.equal(censorWallSeconds(100, 1, 0, 0), 0.6)
  assert.equal(censorWallSeconds(100, 1.1, 0, 0), 0.6 / 1.1)
  assert.equal(censorWallSeconds(100, 0.78, 0, 0), 0.6 / 0.78)
  assert.equal(censorWallSeconds(null, 1, 0.2, 0), CENSOR_FALLBACK_SEC)
  assert.equal(censorWallSeconds(100, 0, 0, 0), CENSOR_FALLBACK_SEC)
})

test("censor length follows the selected beat step, including 1/4, 2 and 4", () => {
  const bpm = 100
  const beat = 0.6
  assert.equal(censorBeatSeconds(bpm, 1, 1 / 4), beat / 4)
  assert.equal(censorBeatSeconds(bpm, 1, 1), beat)
  assert.equal(censorBeatSeconds(bpm, 1, 2), beat * 2)
  assert.equal(censorBeatSeconds(bpm, 1, 4), beat * 4)
  assert.equal(censorBeatSeconds(bpm, 1.1, 1 / 4), (beat / 4) / 1.1)
  assert.equal(censorTrackSeconds(bpm, 0, 0, 1 / 4), beat / 4)
  assert.equal(censorTrackSeconds(bpm, 0, 0, 2), beat * 2)
  assert.equal(censorTrackSeconds(bpm, 0, 0, 4), beat * 4)
  assert.ok(Math.abs((censorTrackSeconds(bpm, 0.1, 0, 1 / 4) ?? 0) - 0.2) < 1e-9)
  assert.ok(Math.abs((censorTrackSeconds(bpm, 0.14, 0, 1 / 4) ?? 0) - 0.16) < 1e-9)
  assert.equal(censorWallSeconds(bpm, 1, 0, 0, 1 / 4), beat / 4)
  assert.equal(censorWallSeconds(bpm, 1, 0, 0, 2), beat * 2)
  assert.equal(censorWallSeconds(bpm, 1.1, 0, 0, 4), (beat * 4) / 1.1)
  assert.equal(censorWallSeconds(null, 1, 0.2, 0, 1 / 4), CENSOR_FALLBACK_SEC / 4)
  assert.equal(censorWallSeconds(null, 1, 0.2, 0, 4), CENSOR_FALLBACK_SEC * 4)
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

test("slip mode still rejoins the hidden head after the censor beat", () => {
  const sr = 1000
  const start = beginCensor(heads({ pos: 300, bg: 300, slipOn: true, divert: true, last: 5000 }), 0.2, sr)
  const mid = stepCensor(start, 100, -1, sr, sr)
  const done = stepCensor(mid, 100, -1, sr, sr)
  assert.equal(done.censor, false)
  assert.equal(done.bg, 500)
  assert.equal(done.pos, done.bg)
})

const workletSource = () => {
  const source = readFileSync(new URL("../src/sound-engine.ts", import.meta.url), "utf8")
  const code = source.split("const WORKLET = " + String.fromCharCode(96))[1]?.split(String.fromCharCode(96))[0]
  assert.ok(code)
  return code
}

const makeDeck = (opts: { stereo?: boolean; voices?: number; sr?: number; seconds?: number; grid?: number; voice?: number } = {}) => {
  const sr = opts.sr ?? 48000
  const seconds = opts.seconds ?? 4
  const voice = opts.voice ?? 0
  const voices = opts.voices ?? (opts.stereo || voice === 1 ? 2 : 1)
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
  let rejoinPos: number | null = null
  const innerPost = deck.port.postMessage.bind(deck.port)
  deck.port.postMessage = (d: Record<string, unknown>) => {
    innerPost(d)
    if (d.censorDone === true) rejoinPos = deck.v[voice].pos / deck.v[voice].sr
  }
  const send = (data: Record<string, unknown>) => deck.port.onmessage({ data: { voice, ...data } })
  const n = Math.round(sr * seconds)
  const sine = new Float32Array(n)
  const sineR = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    sine[i] = Math.sin((2 * Math.PI * 440 * i) / sr)
    sineR[i] = Math.sin((2 * Math.PI * 660 * i) / sr)
  }
  send(opts.stereo ? { load: sine, loadR: sineR, sr, grid: opts.grid ?? 0 } : { load: sine, sr, grid: opts.grid ?? 0 })
  const render = (blocks: number, rate: number) => {
    const left = new Float32Array(blocks * 128)
    const right = new Float32Array(blocks * 128)
    for (let b = 0; b < blocks; b++) {
      const buf = new Float32Array(128)
      const bufR = new Float32Array(128)
      const outs = voices === 2 ? [[buf, bufR], [new Float32Array(128), new Float32Array(128)]] : [opts.stereo ? [buf, bufR] : [buf]]
      if (voice === 1 && voices === 2) {
        const bBuf = new Float32Array(128)
        deck.process([], [[new Float32Array(128)], [bBuf]], { rate: [rate], rateB: [rate] })
        left.set(bBuf, b * 128)
        right.set(bBuf, b * 128)
      } else {
        deck.process([], outs, { rate: [rate], rateB: [rate] })
        left.set(buf, b * 128)
        right.set(opts.stereo ? bufR : buf, b * 128)
      }
    }
    return { left, right }
  }
  const lastPos = () => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const t = messages[i]?.t
      if (Array.isArray(t) && typeof t[voice] === "number") return t[voice]
    }
    return deck.v[voice].pos / deck.v[voice].sr
  }
  const posSec = () => deck.v[voice].pos / deck.v[voice].sr
  const bgSec = () => deck.v[voice].bg / deck.v[voice].sr
  const rateNow = () => deck.v[voice].r as number
  const lastGhost = () => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const r = messages[i]?.r
      if (Array.isArray(r) && typeof r[voice] === "number") return r[voice]
    }
    return 0
  }
  const rejoinAt = () => rejoinPos
  return { sr, send, render, lastPos, posSec, bgSec, rateNow, lastGhost, rejoinAt, messages, deck }
}

const nearestBeat = (pos: number, bpm: number, grid: number, beats = 1) => {
  const step = (beats * 60) / bpm
  return grid + Math.round((pos - grid) / step) * step
}

const runUntilDone = (
  render: (blocks: number, rate: number) => { left: Float32Array; right: Float32Array },
  messages: Array<Record<string, unknown>>,
  rate: number,
  maxBlocks = 400
) => {
  const chunks: Float32Array[] = []
  for (let b = 0; b < maxBlocks; b++) {
    const out = render(1, rate)
    chunks.push(out.left)
    if (messages.some((m) => m.censorDone === true)) return chunks
  }
  throw new Error("censor did not finish")
}

const blocksForSeconds = (seconds: number, sr = 48000) => Math.ceil((seconds * sr) / 128) + 32

test("worklet censor plays reverse for one beat then rejoins slip", () => {
  const { send, render, lastPos, messages } = makeDeck()
  render(40, 1)
  const before = lastPos()
  send({ censor: { on: true, dur: 0.05, cruise: 1 } })
  render(8, -1)
  const reversing = lastPos()
  assert.ok(reversing < before, `expected reverse, ${before} -> ${reversing}`)
  const blocks = Math.ceil((0.05 * 48000) / 128) + 16
  render(blocks, 1)
  assert.ok(messages.some((m) => m.censorDone === true))
  const after = lastPos()
  assert.ok(after > before, `rejoin should land ahead of the start, ${before} -> ${after}`)
})

test("worklet double flip keeps the slip timeline", () => {
  const { send, render, lastPos } = makeDeck()
  render(30, 1)
  const start = lastPos()
  send({ censor: { on: true, dur: 0.04, cruise: 1 } })
  render(6, -1)
  send({ censor: { on: true, dur: 0.04, cruise: 1 } })
  const blocks = Math.ceil((0.04 * 48000) / 128) + 16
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

const assertOnBeat = (pos: number, bpm: number, grid: number, sr: number, beats = 1) => {
  const beat = nearestBeat(pos, bpm, grid, beats)
  const err = Math.abs(pos - beat)
  assert.ok(err < 3 / sr, `rejoin ${pos} missed ${beats} beat step ${beat} by ${err}s`)
}

test("worklet quantized rejoin lands on the beat for on-beat, early, and late taps", () => {
  const bpm = 100
  const grid = 0.05
  const cases = [
    { name: "on-beat", seek: grid },
    { name: "early", seek: grid + 0.1 },
    { name: "late", seek: grid + 0.4 }
  ]
  for (const c of cases) {
    const { sr, send, render, rejoinAt, messages } = makeDeck({ grid, seconds: 6 })
    send({ seek: c.seek })
    send({ censor: { on: true, cruise: 1, bpm, grid } })
    runUntilDone(render, messages, -1)
    assertOnBeat(rejoinAt() ?? -1, bpm, grid, sr)
  }
})

test("worklet quantized rejoin still lands on the beat at pitched and 300-mode cruise", () => {
  const bpm = 100
  const grid = 0.02
  for (const cruise of [1.1, 0.78]) {
    const { sr, send, render, rejoinAt, messages } = makeDeck({ grid, seconds: 6 })
    send({ seek: grid + 0.1 })
    send({ censor: { on: true, cruise, bpm, grid } })
    runUntilDone(render, messages, -cruise)
    assertOnBeat(rejoinAt() ?? -1, bpm, grid, sr)
  }
})

test("worklet retrigger keeps the slip head and snaps to the next beat", () => {
  const bpm = 100
  const grid = 0
  const { sr, send, render, rejoinAt, deck, messages } = makeDeck({ grid, seconds: 6 })
  send({ seek: 0.1 })
  send({ censor: { on: true, cruise: 1, bpm, grid } })
  render(8, -1)
  const slipAtFlip = deck.v[0].bg / deck.v[0].sr
  send({ censor: { on: true, cruise: 1, bpm, grid } })
  assert.ok(Math.abs(deck.v[0].bg / deck.v[0].sr - slipAtFlip) < 1 / sr)
  runUntilDone(render, messages, -1)
  const landed = rejoinAt() ?? -1
  assertOnBeat(landed, bpm, grid, sr)
  assert.ok(landed > slipAtFlip, "rejoin should stay ahead of the retrigger slip head")
})

test("worklet resumes forward at +cruise on the rejoin sample even if params.rate is still reverse", () => {
  const { send, render, posSec, rateNow, rejoinAt, messages, deck } = makeDeck({ seconds: 4 })
  send({ seek: 0.2 })
  send({ censor: { on: true, cruise: 1, bpm: 100, grid: 0 } })
  runUntilDone(render, messages, -1)
  const rejoin = rejoinAt() ?? posSec()
  assert.ok(rateNow() > 0.9, `rate after rejoin should be forward, got ${rateNow()}`)
  render(6, -1)
  const later = posSec()
  assert.ok(later > rejoin, `must not reverse past the rejoin point, ${rejoin} -> ${later}`)
  assert.ok(deck.v[0].r > 0.9, `held reverse param must not pull rate negative, got ${deck.v[0].r}`)
})

const finite = (buf: Float32Array) => buf.every((x) => Number.isFinite(x))
const maxJump = (buf: Float32Array) => {
  let m = 0
  for (let i = 1; i < buf.length; i++) m = Math.max(m, Math.abs(buf[i]! - buf[i - 1]!))
  return m
}

test("censor audio stays finite and click-clean on mono and stereo voices", () => {
  for (const stereo of [false, true]) {
    const { send, render, messages } = makeDeck({ stereo, seconds: 4 })
    const before = render(10, 1)
    send({ censor: { on: true, cruise: 1, bpm: 100, grid: 0 } })
    const chunks = [before.left, before.right]
    for (let b = 0; b < 400; b++) {
      const out = render(1, -1)
      chunks.push(out.left, out.right)
      if (messages.some((m) => m.censorDone === true)) break
    }
    const after = render(8, -1)
    chunks.push(after.left, after.right)
    for (const buf of chunks) {
      assert.ok(finite(buf), `${stereo ? "stereo" : "mono"} censor produced NaN`)
      assert.ok(maxJump(buf) < 0.45, `${stereo ? "stereo" : "mono"} censor click ${maxJump(buf)}`)
    }
  }
})

test("worklet slip-on divert still rejoins after the censor beat", () => {
  const { send, render, posSec, bgSec, messages } = makeDeck({ seconds: 6 })
  send({ seek: 0.25 })
  send({ slip: { on: true, divert: true, cruise: 1 } })
  render(8, 0)
  const held = posSec()
  send({ censor: { on: true, cruise: 1, bpm: 100, grid: 0 } })
  render(8, -1)
  assert.ok(posSec() < held, "audible head should reverse while slip divert is on")
  assert.ok(bgSec() > held, "hidden slip head should keep cruising")
  runUntilDone(render, messages, -1)
  assert.equal(messages.some((m) => m.censorDone === true), true)
  assert.ok(Math.abs(posSec() - bgSec()) < 1 / 48000, `slip-on censor must rejoin, pos ${posSec()} bg ${bgSec()}`)
  assert.ok(posSec() > held, "rejoin should land ahead of the tap")
})

test("worklet slip-off tap censor still rejoins the hidden head", () => {
  const { send, render, posSec, bgSec, messages } = makeDeck({ seconds: 6 })
  send({ seek: 0.25 })
  send({ slip: { on: false, divert: false, cruise: 1 } })
  render(6, 1)
  const before = posSec()
  send({ censor: { on: true, cruise: 1, bpm: 100, grid: 0 } })
  runUntilDone(render, messages, -1)
  assert.ok(Math.abs(posSec() - bgSec()) < 1 / 48000)
  assert.ok(posSec() > before)
})

test("ending slip divert during censor does not jump the reverse head", () => {
  const { send, render, posSec, bgSec } = makeDeck({ seconds: 6 })
  send({ seek: 0.3 })
  send({ slip: { on: true, divert: true, cruise: 1 } })
  render(6, 0)
  send({ censor: { on: true, cruise: 1, bpm: 100, grid: 0 } })
  render(6, -1)
  const reverseAt = posSec()
  const slipAt = bgSec()
  assert.ok(reverseAt < slipAt)
  send({ slip: { on: true, divert: false, cruise: 1 } })
  assert.ok(Math.abs(posSec() - reverseAt) < 1 / 48000, "divert release must not abort the reverse")
  render(4, -1)
  assert.ok(posSec() < reverseAt, "reverse should continue after divert ends")
  assert.ok(bgSec() > slipAt, "slip head should keep moving")
})

test("worklet reports the slip ghost while flip censor is running", () => {
  const { send, render, posSec, bgSec, lastGhost } = makeDeck({ seconds: 6 })
  send({ seek: 0.2 })
  send({ slip: { on: true, divert: false, cruise: 1 } })
  render(16, 1)
  send({ censor: { on: true, cruise: 1, bpm: 100, grid: 0 } })
  render(16, -1)
  const ghost = lastGhost()
  assert.ok(ghost > 0.01, `ghost offset should be ahead of the reverse head, got ${ghost}`)
  assert.ok(Math.abs(posSec() + ghost - bgSec()) < 0.01, `timeline ghost ${posSec()}+${ghost} should match slip head ${bgSec()}`)
})

test("slip scratch still rejoins when divert ends and censor is idle", () => {
  const { send, render, posSec, bgSec } = makeDeck({ seconds: 4 })
  send({ seek: 0.2 })
  send({ slip: { on: true, divert: false, cruise: 1 } })
  render(10, 1)
  send({ slip: { on: true, divert: true, cruise: 1 } })
  render(10, 0)
  assert.ok(bgSec() > posSec())
  send({ slip: { on: true, divert: false, cruise: 1 } })
  assert.ok(Math.abs(posSec() - bgSec()) < 1 / 48000, "scratch release should still slip-rejoin")
})

const rms = (buf: Float32Array) => {
  let s = 0
  for (let i = 0; i < buf.length; i++) s += buf[i]! * buf[i]!
  return Math.sqrt(s / buf.length)
}

const minWindowRms = (buf: Float32Array, win = 64) => {
  let m = Infinity
  for (let i = 0; i + win <= buf.length; i += win) m = Math.min(m, rms(buf.subarray(i, i + win)))
  return m
}

const assertContinuous = (buf: Float32Array, label: string) => {
  assert.ok(finite(buf), `${label} produced NaN`)
  assert.ok(rms(buf) > 0.35, `${label} cut out, rms ${rms(buf)}`)
  assert.ok(minWindowRms(buf) > 0.08, `${label} had a silent window, rms ${minWindowRms(buf)}`)
  assert.ok(maxJump(buf) < 0.45, `${label} click ${maxJump(buf)}`)
}

test("censor entry and rejoin stay continuous with key-lock off and on", () => {
  for (const locked of [false, true]) {
    for (const cruise of [1, 1.08, 0.78]) {
      const { send, render, messages } = makeDeck({ seconds: 6 })
      if (locked) send({ keyLock: true })
      send({ seek: 1.1 })
      const before = render(16, cruise)
      assertContinuous(before.left, `cruise ${cruise} lock ${locked} before`)
      send({ censor: { on: true, cruise, bpm: 100, grid: 0 } })
      const entry = render(4, cruise)
      assertContinuous(entry.left, `cruise ${cruise} lock ${locked} entry`)
      const chunks: Float32Array[] = [entry.left]
      for (let b = 0; b < 400; b++) {
        const out = render(1, -cruise)
        chunks.push(out.left)
        if (messages.some((m) => m.censorDone === true)) break
      }
      const reverse = new Float32Array(chunks.reduce((n, c) => n + c.length, 0))
      let o = 0
      for (const c of chunks) {
        reverse.set(c, o)
        o += c.length
      }
      assertContinuous(reverse, `cruise ${cruise} lock ${locked} reverse`)
      const after = render(8, cruise)
      assertContinuous(after.left, `cruise ${cruise} lock ${locked} rejoin`)
    }
  }
})

test("censor stays continuous on stereo, slip, and active stems", () => {
  const stereo = makeDeck({ stereo: true, seconds: 6 })
  stereo.send({ seek: 1.1 })
  stereo.render(10, 1)
  stereo.send({ censor: { on: true, cruise: 1, bpm: 100, grid: 0 } })
  const stereoEntry = stereo.render(4, -1)
  assertContinuous(stereoEntry.left, "stereo left entry")
  assertContinuous(stereoEntry.right, "stereo right entry")

  const slipped = makeDeck({ seconds: 6 })
  slipped.send({ seek: 1.1 })
  slipped.send({ slip: { on: true, divert: false, cruise: 1 } })
  slipped.render(10, 1)
  slipped.send({ censor: { on: true, cruise: 1, bpm: 100, grid: 0 } })
  assertContinuous(slipped.render(4, -1).left, "slip entry")
  runUntilDone(slipped.render, slipped.messages, -1)
  assertContinuous(slipped.render(8, 1).left, "slip rejoin")

  const stems = makeDeck({ seconds: 4 })
  const n = stems.sr * 4
  const voc = new Float32Array(n)
  const drm = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    voc[i] = Math.sin((2 * Math.PI * 440 * i) / stems.sr)
    drm[i] = Math.sin((2 * Math.PI * 110 * i) / stems.sr)
  }
  stems.send({ stems: { v: voc, d: drm } })
  stems.send({ stemGain: { m: 1, v: 0, d: 0 } })
  stems.send({ seek: 1.1 })
  stems.render(10, 1)
  stems.send({ censor: { on: true, cruise: 1, bpm: 100, grid: 0 } })
  assertContinuous(stems.render(4, -1).left, "stems entry")
  runUntilDone(stems.render, stems.messages, -1)
  assertContinuous(stems.render(8, 1).left, "stems rejoin")
})

test("parking the worklet at rate 0 is what cuts audio before reverse", () => {
  const { render } = makeDeck({ seconds: 4 })
  render(10, 1)
  const parked = render(24, 0)
  assert.ok(rms(parked.left.subarray(parked.left.length - 256)) < 0.08, `rate 0 should mute, rms ${rms(parked.left)}`)
})

test("worklet censor rejoins on the selected 1/4, 1, 2 and 4 beat steps", () => {
  const bpm = 100
  const grid = 0.05
  for (const beats of [1 / 4, 1, 2, 4]) {
    for (const seek of [grid, grid + 0.1, grid + 0.4]) {
      const { sr, send, render, rejoinAt, messages } = makeDeck({ grid, seconds: 10 })
      send({ seek })
      send({ censor: { on: true, cruise: 1, bpm, grid, beats } })
      runUntilDone(render, messages, -1, blocksForSeconds(beats * 1.6 + 0.4))
      assertOnBeat(rejoinAt() ?? -1, bpm, grid, sr, beats)
    }
  }
})

test("1/4 beat censor stays audible and shorter than a full beat", () => {
  const bpm = 180
  const beats = 1 / 4
  const quarter = (beats * 60) / bpm
  const { send, render, messages } = makeDeck({ seconds: 4 })
  send({ seek: 0.4 })
  send({ censor: { on: true, cruise: 1, bpm, grid: 0, beats } })
  const chunks = runUntilDone(render, messages, -1, blocksForSeconds(quarter * 2))
  const reverse = new Float32Array(chunks.reduce((n, c) => n + c.length, 0))
  let o = 0
  for (const c of chunks) {
    reverse.set(c, o)
    o += c.length
  }
  const dur = reverse.length / 48000
  assert.ok(dur < 0.2, `1/4 censor ran too long: ${dur}s`)
  assert.ok(dur > quarter * 0.45, `1/4 censor ended too soon: ${dur}s`)
  assertContinuous(reverse, "1/4 beat reverse")
  const rampSec = 96 / 48000
  assert.ok(rampSec * 4 < quarter, `declick ramp ${rampSec}s would swallow a 1/4 beat`)
})

test("2 and 4 beat censor finish without a duration cap on both decks", () => {
  const bpm = 100
  for (const voice of [0, 1]) {
    for (const beats of [2, 4]) {
      const { sr, send, render, rejoinAt, messages } = makeDeck({ seconds: 10, voice, grid: 0 })
      send({ seek: 0.2 })
      send({ censor: { on: true, cruise: 1, bpm, grid: 0, beats } })
      runUntilDone(render, messages, -1, blocksForSeconds((beats * 60) / bpm + 0.8))
      const landed = rejoinAt() ?? -1
      assertOnBeat(landed, bpm, 0, sr, beats)
      assert.ok(landed > 0.2, `deck voice ${voice} ${beats}-beat censor should land ahead`)
    }
  }
})

test("pitched 1/4 and 4 beat censor still rejoin on the selected step", () => {
  const bpm = 100
  const grid = 0.02
  for (const beats of [1 / 4, 4]) {
    for (const cruise of [1.1, 0.78]) {
      const { sr, send, render, rejoinAt, messages } = makeDeck({ grid, seconds: 10 })
      send({ seek: grid + 0.1 })
      send({ censor: { on: true, cruise, bpm, grid, beats } })
      runUntilDone(render, messages, -cruise, blocksForSeconds(((beats * 60) / bpm) * 1.6 / cruise + 0.4))
      assertOnBeat(rejoinAt() ?? -1, bpm, grid, sr, beats)
    }
  }
})
