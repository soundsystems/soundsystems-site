import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { afterEach, test } from "node:test"
import { decodeMp3OnWorker, resetMp3Worker } from "../src/mp3-wasm-client.ts"

const stereo = new Uint8Array(readFileSync(new URL("./fixtures/tone-stereo.mp3", import.meta.url)))
const copyBuf = () => stereo.buffer.slice(stereo.byteOffset, stereo.byteOffset + stereo.byteLength)

const OriginalWorker = globalThis.Worker

afterEach(() => {
  resetMp3Worker()
  if (OriginalWorker) globalThis.Worker = OriginalWorker
  else delete (globalThis as { Worker?: unknown }).Worker
})

test("WASM decode timeout resets a hung worker so the next decode can start", async () => {
  let constructed = 0
  let terminated = 0
  class HangWorker {
    onmessage: ((ev: MessageEvent) => void) | null = null
    onerror: ((ev: unknown) => void) | null = null
    constructor() {
      constructed++
    }
    postMessage() {}
    terminate() {
      terminated++
    }
  }
  globalThis.Worker = HangWorker as unknown as typeof Worker

  await assert.rejects(() => decodeMp3OnWorker(copyBuf(), false, { timeoutMs: 40 }), /timeout/)
  assert.equal(constructed, 1)
  assert.ok(terminated >= 1, "hung worker was terminated")

  const second = decodeMp3OnWorker(copyBuf(), false, { timeoutMs: 40 })
  await assert.rejects(() => second, /timeout/)
  assert.equal(constructed, 2, "timeout reset the worker so a later decode constructs a new one")
})
