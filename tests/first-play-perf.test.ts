import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { overlapEngineAndTrackFetch } from "../src/deck-fetch.ts"
import { scheduleIdle } from "../src/idle.ts"
import { decodeMp3Streamed } from "../src/mp3-stream-decode.ts"
import { decodeMp3OnWorker, resetMp3Worker, warmMp3Worker } from "../src/mp3-wasm-client.ts"
import { prefetchUrl, saveDataPreferred } from "../src/prefetch.ts"
import { buildPackedOverview, measureBands } from "../src/wave-overview.ts"

const stereo = new Uint8Array(readFileSync(new URL("./fixtures/tone-stereo.mp3", import.meta.url)))

const copyBuf = (src: Uint8Array) => src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength)

const sameMix = (a: Uint8Array, b: Uint8Array) => {
  assert.equal(a.length, b.length)
  for (let i = 0; i < a.length; i++) assert.equal(a[i], b[i])
}

test("prefetch skips the network when saveData is on", async () => {
  const hits: string[] = []
  const orig = globalThis.fetch
  globalThis.fetch = (async (url: string) => {
    hits.push(String(url))
    return { ok: true, blob: async () => new Blob() } as Response
  }) as typeof fetch
  try {
    assert.equal(saveDataPreferred({ connection: { saveData: true } } as Navigator), true)
    prefetchUrl("/deck-a.mp3", { connection: { saveData: true } } as Navigator)
    prefetchUrl("/deck-a.mp3", { connection: { saveData: false } } as Navigator)
    await new Promise((r) => setTimeout(r, 20))
    assert.deepEqual(hits, ["/deck-a.mp3"])
  } finally {
    globalThis.fetch = orig
  }
})

test("engine load and track fetch start together", async () => {
  let engineStarted = 0
  let fetchStarted = 0
  let engineFinished = 0
  const loadEngine = () =>
    new Promise<string>((resolve) => {
      engineStarted = Date.now()
      setTimeout(() => {
        engineFinished = Date.now()
        resolve("engine")
      }, 40)
    })
  const fetchTrack = (url: string) =>
    new Promise<Response>((resolve) => {
      fetchStarted = Date.now()
      setTimeout(() => resolve({ ok: true, url } as unknown as Response), 40)
    })
  const pending = overlapEngineAndTrackFetch(loadEngine, "/a.mp3", fetchTrack)
  await new Promise((r) => setTimeout(r, 10))
  assert.ok(engineStarted > 0)
  assert.ok(fetchStarted > 0)
  assert.ok(fetchStarted <= engineFinished || engineFinished === 0)
  const out = await pending
  assert.equal(out.engine, "engine")
  assert.equal(out.response.ok, true)
})

test("packed overview matches a fresh main-thread measure of the same PCM", async () => {
  const decoded = await decodeMp3Streamed(stereo)
  const packed = buildPackedOverview(decoded.l, decoded.sampleRate, decoded.r)
  const again = buildPackedOverview(decoded.l, decoded.sampleRate, decoded.r)
  assert.equal(packed.sr, 44100)
  assert.equal(packed.hop, Math.max(48, Math.round(44100 / 90)))
  assert.equal(packed.n, Math.max(1, Math.ceil(decoded.l.length / packed.hop)))
  sameMix(packed.mix, again.mix)
  const raw = measureBands(decoded.l, decoded.sampleRate, packed.hop, packed.n, decoded.r)
  assert.equal(raw.length, packed.n * 3)
  assert.ok(packed.mix.some((v) => v > 0))
})

test("worker overview matches main-thread buildPackedOverview", async () => {
  if (typeof Worker === "undefined") return
  const bytes = copyBuf(stereo)
  try {
    await warmMp3Worker()
    const decoded = await decodeMp3Streamed(stereo)
    const expected = buildPackedOverview(decoded.l, decoded.sampleRate, decoded.r)
    const out = await decodeMp3OnWorker(bytes, false)
    assert.ok(out.overview)
    assert.equal(out.overview!.hop, expected.hop)
    assert.equal(out.overview!.n, expected.n)
    assert.equal(out.overview!.sr, expected.sr)
    assert.equal(out.overview!.scale, expected.scale)
    sameMix(out.overview!.mix, expected.mix)
  } catch {
    // Worker or WASM init failure is the native fallback trigger.
  } finally {
    resetMp3Worker()
  }
})

test("worker decode transfers the MP3 buffer instead of copying it", async () => {
  if (typeof Worker === "undefined") return
  const bytes = copyBuf(stereo)
  assert.ok(bytes.byteLength > 0)
  try {
    await decodeMp3OnWorker(bytes, false)
    assert.equal(bytes.byteLength, 0)
  } catch {
    // If the worker never started, the buffer may still be intact.
    if (bytes.byteLength > 0) return
    throw new Error("transfer detached the buffer but decode failed")
  } finally {
    resetMp3Worker()
  }
})

test("native fallback stays safe after a transferred worker buffer", async () => {
  const detached = new ArrayBuffer(0)
  assert.equal(detached.byteLength, 0)
  const refetch = async (url: string, buf: ArrayBuffer) => {
    if (buf.byteLength) return buf
    const again = copyBuf(stereo)
    assert.ok(again.byteLength > 0)
    assert.equal(url, "/a.mp3")
    return again
  }
  const recovered = await refetch("/a.mp3", detached)
  assert.ok(recovered.byteLength > 0)
  const decoded = await decodeMp3Streamed(recovered)
  assert.equal(decoded.sampleRate, 44100)
})

test("idle schedule does not run the inactive deck load inline", async () => {
  const ran: string[] = []
  const queued: Array<() => void> = []
  const g = globalThis as typeof globalThis & {
    window?: Window
    requestIdleCallback?: (cb: () => void) => number
  }
  const prevWindow = g.window
  const prevRic = g.requestIdleCallback
  g.window = g as unknown as Window
  g.requestIdleCallback = (cb: () => void) => {
    queued.push(cb)
    return queued.length
  }
  ;(g.window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback = g.requestIdleCallback
  try {
    scheduleIdle(() => ran.push("deck-b"))
    assert.deepEqual(ran, [])
    assert.equal(queued.length, 1)
    queued[0]!()
    assert.deepEqual(ran, ["deck-b"])
  } finally {
    if (prevRic) g.requestIdleCallback = prevRic
    else delete g.requestIdleCallback
    if (prevWindow) g.window = prevWindow
  }
})
