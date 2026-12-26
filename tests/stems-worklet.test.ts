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

const voiceLiteralKeys = (code: string) => {
  const start = code.indexOf("this.v.push({")
  assert.ok(start >= 0, "worklet voice initializer is missing")
  const from = start + "this.v.push(".length
  const end = code.indexOf("\n      })", from)
  assert.ok(end > from, "worklet voice initializer is unterminated")
  const stripped = code.slice(from, end + 1).replace(/\/\/.*$/gm, "")
  return [...stripped.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*:/g)].map((m) => m[1]!)
}

test("worklet voice object has zero duplicate keys", () => {
  const keys = voiceLiteralKeys(workletSource())
  const seen = new Set<string>()
  const dupes: string[] = []
  for (const key of keys) {
    if (seen.has(key)) dupes.push(key)
    seen.add(key)
  }
  assert.deepEqual(dupes, [], `duplicate worklet voice keys: ${dupes.join(", ")}`)
  assert.ok(seen.has("sdom"), "slice domain must live on sdom")
  assert.ok(seen.has("sd"), "drums stem buffer must stay on sd")
})

const makeLongDeck = (seconds: number) => {
  const sr = 22050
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
  const n = sr * seconds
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
  const render = (blocks: number, rate = 1) => {
    const out = new Float32Array(blocks * 128)
    for (let b = 0; b < blocks; b++) {
      const a = new Float32Array(128)
      const bbuf = new Float32Array(128)
      deck.process([], [[a], [bbuf]], { rate: [rate], rateB: [0] })
      out.set(a, b * 128)
    }
    return out
  }
  return { sr, send, render, deck, voc, drm, mix, n }
}

test("loaded drums stems do not stringify sd or stall the playhead", () => {
  const { sr, send, render, deck, voc, drm } = makeLongDeck(8)
  send({ stems: { v: voc, d: drm }, voice: 0 })
  assert.ok(deck.v[0].sd instanceof Int16Array, "drums stem buffer missing after load")
  assert.equal(deck.v[0].sd.length, deck.v[0].len)
  send({ stemGain: { m: 1, v: -1, d: 0 }, voice: 0 })
  render(8)
  send({ stemGain: { m: 0, v: 0, d: 1 }, voice: 0 })

  let stringified = 0
  const proto = Int16Array.prototype
  const original = proto.toString
  proto.toString = function () {
    stringified++
    return original.apply(this, arguments as unknown as [])
  }
  const blocks = 32
  const pos0 = deck.v[0].pos
  const t0 = performance.now()
  let out: Float32Array
  try {
    out = render(blocks)
  } finally {
    proto.toString = original
  }
  const elapsed = performance.now() - t0
  const advanced = deck.v[0].pos - pos0
  const expect = blocks * 128
  const budgetMs = (expect / sr) * 1000 * 8
  assert.equal(stringified, 0, "render stringified an Int16Array drums stem")
  assert.ok(deck.v[0].sd instanceof Int16Array, "drums stem sd was overwritten during render")
  assert.ok(out.every((x) => Number.isFinite(x)), "stem render produced NaN")
  assert.ok(elapsed < budgetMs, `stem render took ${elapsed.toFixed(1)} ms, over the ${budgetMs.toFixed(1)} ms budget`)
  assert.ok(advanced > expect * 0.9, `playhead advanced ${advanced} samples, expected near ${expect}`)
})

test("slice pads keep the drums stem buffer and compute sliceLen from sdom", () => {
  const sr = 22050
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
  const n = sr * 8
  const ramp = new Int16Array(n)
  const voc = new Int16Array(n)
  const drm = new Int16Array(n)
  for (let i = 0; i < n; i++) {
    ramp[i] = Math.round((i / n) * 20000)
    voc[i] = 0
    drm[i] = 1000
  }
  send({ load: ramp, sr })
  send({ stems: { v: voc, d: drm } })
  const drums = deck.v[0].sd
  assert.ok(drums instanceof Int16Array, "drums stem buffer missing before slice pads")
  const beat = 0.5
  const domain = 8
  send({ slice: { index: 3, beat, domain } })
  assert.equal(deck.v[0].sd, drums, "slice pads overwrote the drums stem buffer")
  assert.equal(deck.v[0].sdom, domain)
  const sliceLen = Math.max(32, (deck.v[0].sb * deck.v[0].sdom / 8) * deck.v[0].sr)
  assert.equal(sliceLen, (beat * domain / 8) * sr)
  assert.ok(sliceLen > 32, `sliceLen collapsed to ${sliceLen}`)

  const render = (blocks: number) => {
    const out = new Float32Array(blocks * 128)
    for (let b = 0; b < blocks; b++) {
      const buf = new Float32Array(128)
      deck.process([], [[buf]], { rate: [1] })
      out.set(buf, b * 128)
    }
    return out
  }
  const slice = (beat * domain) / 8
  const before = Math.floor((slice * sr) / 128) - 1
  render(Math.max(1, before))
  render(4)
  const jumped = deck.v[0].pos
  const expect = 3 * sliceLen
  assert.equal(deck.v[0].sa, true, "slice pad did not start playing a slice")
  assert.ok(Math.abs(jumped - expect) < sliceLen, `slice jump landed at ${jumped}, expected near ${expect}`)
  assert.equal(deck.v[0].sd, drums, "slice playback overwrote the drums stem buffer")
  assert.ok(deck.v[0].sd instanceof Int16Array)
  assert.equal(deck.v[0].sdom, domain)
})
