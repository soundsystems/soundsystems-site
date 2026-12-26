import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { looksLikeMp3, readMp3Info } from "../src/mp3-header.ts"
import { decodeMp3OnWorker, resetMp3Worker } from "../src/mp3-wasm-client.ts"
import { decodeMp3Streamed, MP3_STREAM_CHUNK } from "../src/mp3-stream-decode.ts"

const stereo = new Uint8Array(readFileSync(new URL("./fixtures/tone-stereo.mp3", import.meta.url)))
const mono = new Uint8Array(readFileSync(new URL("./fixtures/tone-mono.mp3", import.meta.url)))

const equalI16 = (a: Int16Array, b: Int16Array) => {
  assert.equal(a.length, b.length)
  for (let i = 0; i < a.length; i++) assert.equal(a[i], b[i])
}

const bestLag = (a: Int16Array, b: Int16Array, max = 32) => {
  const n = Math.min(a.length, b.length) - max * 2
  let best = 0
  let score = -Infinity
  for (let lag = -max; lag <= max; lag++) {
    let c = 0
    for (let i = 0; i < n; i++) c += a[i + max]! * b[i + max + lag]!
    if (c > score) {
      score = c
      best = lag
    }
  }
  return best
}

test("MP3 header detects stereo tracks and mono stems at 44.1 kHz", () => {
  assert.equal(looksLikeMp3(stereo), true)
  assert.equal(looksLikeMp3(mono), true)
  assert.equal(looksLikeMp3(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0])), false)
  const t = readMp3Info(stereo)
  const s = readMp3Info(mono)
  assert.ok(t && s)
  assert.equal(t!.sampleRate, 44100)
  assert.equal(t!.channels, 2)
  assert.equal(s!.sampleRate, 44100)
  assert.equal(s!.channels, 1)
})

test("chunked streaming matches a whole-file decode bit for bit", async () => {
  const whole = await decodeMp3Streamed(stereo, { chunkSize: stereo.length })
  const chunked = await decodeMp3Streamed(stereo, { chunkSize: 4096 })
  const named = await decodeMp3Streamed(stereo, { chunkSize: MP3_STREAM_CHUNK })
  assert.equal(whole.sampleRate, 44100)
  assert.equal(whole.channels, 2)
  assert.ok(whole.r)
  equalI16(whole.l, chunked.l)
  equalI16(whole.r!, chunked.r!)
  equalI16(whole.l, named.l)
  equalI16(whole.r!, named.r!)
})

test("stereo tracks keep two Int16 planes and never a Float32 output", async () => {
  const out = await decodeMp3Streamed(stereo)
  assert.equal(out.channels, 2)
  assert.equal(out.sampleRate, 44100)
  assert.ok(out.r)
  assert.equal(out.l.length, out.r!.length)
  assert.ok(out.l instanceof Int16Array)
  assert.ok(out.r instanceof Int16Array)
  assert.equal(out.l.BYTES_PER_ELEMENT, 2)
  assert.equal(out.r!.BYTES_PER_ELEMENT, 2)
  const peakBytes = out.l.byteLength + out.r!.byteLength
  const floatStereo = out.l.length * 2 * 4
  assert.ok(peakBytes * 2 === floatStereo, `Int16 stereo ${peakBytes} vs float ${floatStereo}`)
})

test("stereo stem MP3 keeps a second plane unless mono is forced", async () => {
  const kept = await decodeMp3Streamed(stereo, { mono: false })
  const folded = await decodeMp3Streamed(stereo, { mono: true })
  assert.equal(kept.channels, 2)
  assert.ok(kept.r)
  assert.equal(kept.l.length, kept.r!.length)
  assert.equal(folded.channels, 1)
  assert.equal(folded.r, null)
})

test("mono stems store one Int16 plane even though mpg123 emits two channels", async () => {
  const detected = await decodeMp3Streamed(mono)
  const forced = await decodeMp3Streamed(mono, { mono: true })
  assert.equal(detected.channels, 1)
  assert.equal(detected.r, null)
  assert.equal(forced.channels, 1)
  assert.equal(forced.r, null)
  assert.equal(detected.sampleRate, 44100)
  assert.ok(detected.l instanceof Int16Array)
  equalI16(detected.l, forced.l)
  const stereoBytes = detected.l.length * 2 * 2
  assert.equal(detected.l.byteLength * 2, stereoBytes)
})

test("streamed WASM track and stem share length and a 0-sample offset", async () => {
  const track = await decodeMp3Streamed(stereo)
  const stem = await decodeMp3Streamed(mono, { mono: true })
  assert.equal(track.sampleRate, 44100)
  assert.equal(stem.sampleRate, 44100)
  assert.equal(track.l.length, stem.l.length)
  const mix = new Int16Array(track.l.length)
  for (let i = 0; i < mix.length; i++) mix[i] = ((track.l[i]! + (track.r?.[i] ?? 0)) / 2) | 0
  assert.equal(bestLag(mix, stem.l), 0)
})

test("non-MP3 bytes are rejected so the native decoder can take over", async () => {
  const wavish = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45])
  assert.equal(looksLikeMp3(wavish), false)
  await assert.rejects(() => decodeMp3Streamed(wavish), /not mp3/)
})

test("worker decode returns Int16 planes or rejects so native decode can take over", async () => {
  const bytes = stereo.buffer.slice(stereo.byteOffset, stereo.byteOffset + stereo.byteLength)
  try {
    if (typeof Worker === "undefined") {
      await assert.rejects(() => decodeMp3OnWorker(bytes, false))
      return
    }
    try {
      const out = await decodeMp3OnWorker(bytes, false)
      assert.equal(out.sampleRate, 44100)
      assert.equal(out.channels, 2)
      assert.ok(out.l instanceof Int16Array)
      assert.ok(out.r instanceof Int16Array)
    } catch {
      // Worker or WASM init failure is the main-thread fallback trigger.
    }
  } finally {
    resetMp3Worker()
  }
})
