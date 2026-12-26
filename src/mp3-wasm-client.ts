// Lazy mobile client for the streamed WASM decoder. Desktop never imports this
// module, so the ~51 KB brotli worker bundle stays off the desktop path.

import { looksLikeMp3 } from "./mp3-header.ts"
import { MP3_STREAM_CHUNK, type StreamedPcm } from "./mp3-stream-decode.ts"

type WorkerOk = {
  id: number
  ok: true
  l: ArrayBuffer
  r: ArrayBuffer | null
  sampleRate: number
  channels: 1 | 2
  samples: number
}
type WorkerBad = { id: number; ok: false; error: string }

let worker: Worker | null = null
let seq = 0
const pending = new Map<number, { resolve: (v: StreamedPcm) => void; reject: (e: Error) => void }>()

const failAll = (err: Error) => {
  for (const p of pending.values()) p.reject(err)
  pending.clear()
}

const ensureWorker = () => {
  if (worker) return worker
  if (typeof Worker === "undefined") throw new Error("no worker")
  worker = new Worker(new URL("./mp3-decode-worker.ts", import.meta.url), { type: "module" })
  worker.onmessage = (ev: MessageEvent<WorkerOk | WorkerBad>) => {
    const msg = ev.data
    const wait = pending.get(msg.id)
    if (!wait) return
    pending.delete(msg.id)
    if (!msg.ok) {
      wait.reject(new Error(msg.error || "decode"))
      return
    }
    wait.resolve({
      l: new Int16Array(msg.l),
      r: msg.r ? new Int16Array(msg.r) : null,
      sampleRate: msg.sampleRate,
      channels: msg.channels
    })
  }
  worker.onerror = () => {
    failAll(new Error("worker"))
    worker?.terminate()
    worker = null
  }
  return worker
}

/** Decode an MP3 on the WASM worker. Rejects so the caller can fall back. */
export const decodeMp3OnWorker = (data: ArrayBuffer, mono: boolean): Promise<StreamedPcm> => {
  if (!looksLikeMp3(data)) return Promise.reject(new Error("not mp3"))
  let w: Worker
  try {
    w = ensureWorker()
  } catch (err) {
    return Promise.reject(err instanceof Error ? err : new Error("no worker"))
  }
  const id = ++seq
  const copy = data.slice(0)
  return new Promise<StreamedPcm>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    try {
      w.postMessage({ id, bytes: copy, mono, chunkSize: MP3_STREAM_CHUNK }, [copy])
    } catch (err) {
      pending.delete(id)
      reject(err instanceof Error ? err : new Error("decode"))
    }
  })
}

export const resetMp3Worker = () => {
  failAll(new Error("reset"))
  worker?.terminate()
  worker = null
}
