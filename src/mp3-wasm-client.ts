// Lazy mobile client for the streamed WASM decoder. Desktop never imports this
// module, so the ~51 KB brotli worker bundle stays off the desktop path.

import { looksLikeMp3 } from "./mp3-header.ts"
import { MP3_STREAM_CHUNK, type StreamedPcm } from "./mp3-stream-decode.ts"
import type { PackedOverview } from "./wave-overview.ts"

type WorkerOverview = {
  hop: number
  sr: number
  n: number
  scale: number
  mix: ArrayBuffer
  duration: number
}
type WorkerOk = {
  id: number
  ok: true
  l: ArrayBuffer
  r: ArrayBuffer | null
  sampleRate: number
  channels: 1 | 2
  samples: number
  overview: WorkerOverview | null
}
type WorkerWarmOk = { id: number; ok: true; warm: true }
type WorkerBad = { id: number; ok: false; error: string }

export type DecodedTrackPcm = StreamedPcm & { overview?: PackedOverview }

let worker: Worker | null = null
let seq = 0
export const MP3_WORKER_DECODE_MS = 45000
type PendingDecode = {
  resolve: (v: DecodedTrackPcm) => void
  reject: (e: Error) => void
  timer: ReturnType<typeof setTimeout>
}
const pending = new Map<number, PendingDecode>()
const warming = new Map<number, { resolve: () => void; reject: (e: Error) => void }>()

const failAll = (err: Error) => {
  for (const p of pending.values()) {
    clearTimeout(p.timer)
    p.reject(err)
  }
  pending.clear()
  for (const p of warming.values()) p.reject(err)
  warming.clear()
}

const packedFromWorker = (raw: WorkerOverview | null | undefined): PackedOverview | undefined => {
  if (!raw || !raw.mix) return undefined
  return {
    hop: raw.hop,
    sr: raw.sr,
    n: raw.n,
    scale: raw.scale,
    mix: new Uint8Array(raw.mix),
    duration: raw.duration
  }
}

const ensureWorker = () => {
  if (worker) return worker
  if (typeof Worker === "undefined") throw new Error("no worker")
  worker = new Worker(new URL("./mp3-decode-worker.ts", import.meta.url), { type: "module" })
  worker.onmessage = (ev: MessageEvent<WorkerOk | WorkerWarmOk | WorkerBad>) => {
    const msg = ev.data
    const warm = warming.get(msg.id)
    if (warm) {
      warming.delete(msg.id)
      if (!msg.ok) warm.reject(new Error(msg.error || "warm"))
      else warm.resolve()
      return
    }
    const wait = pending.get(msg.id)
    if (!wait) return
    pending.delete(msg.id)
    clearTimeout(wait.timer)
    if (!msg.ok) {
      wait.reject(new Error(msg.error || "decode"))
      return
    }
    const ok = msg as WorkerOk
    const overview = packedFromWorker(ok.overview)
    wait.resolve({
      l: new Int16Array(ok.l),
      r: ok.r ? new Int16Array(ok.r) : null,
      sampleRate: ok.sampleRate,
      channels: ok.channels,
      ...(overview ? { overview } : {})
    })
  }
  worker.onerror = () => {
    failAll(new Error("worker"))
    worker?.terminate()
    worker = null
  }
  return worker
}

/** Spin up the worker and compile the WASM decoder without an AudioContext. */
export const warmMp3Worker = (): Promise<void> => {
  let w: Worker
  try {
    w = ensureWorker()
  } catch (err) {
    return Promise.reject(err instanceof Error ? err : new Error("no worker"))
  }
  const id = ++seq
  return new Promise<void>((resolve, reject) => {
    warming.set(id, { resolve, reject })
    try {
      w.postMessage({ id, warm: true })
    } catch (err) {
      warming.delete(id)
      reject(err instanceof Error ? err : new Error("warm"))
    }
  })
}

/** Decode an MP3 on the WASM worker. Transfers `data`; the caller must not reuse it.
 * Rejects so the caller can fall back (re-fetch if the buffer was transferred). */
export const decodeMp3OnWorker = (
  data: ArrayBuffer,
  mono: boolean,
  opts: { timeoutMs?: number; stem?: boolean } = {}
): Promise<DecodedTrackPcm> => {
  if (!looksLikeMp3(data)) return Promise.reject(new Error("not mp3"))
  let w: Worker
  try {
    w = ensureWorker()
  } catch (err) {
    return Promise.reject(err instanceof Error ? err : new Error("no worker"))
  }
  const id = ++seq
  const timeoutMs = opts.timeoutMs && opts.timeoutMs > 0 ? opts.timeoutMs : MP3_WORKER_DECODE_MS
  return new Promise<DecodedTrackPcm>((resolve, reject) => {
    const timer = setTimeout(() => {
      if (!pending.has(id)) return
      pending.delete(id)
      reject(new Error("timeout"))
      resetMp3Worker()
    }, timeoutMs)
    pending.set(id, { resolve, reject, timer })
    try {
      w.postMessage({ id, bytes: data, mono, stem: !!opts.stem, chunkSize: MP3_STREAM_CHUNK }, [data])
    } catch (err) {
      pending.delete(id)
      clearTimeout(timer)
      reject(err instanceof Error ? err : new Error("decode"))
    }
  })
}

export const resetMp3Worker = () => {
  failAll(new Error("reset"))
  worker?.terminate()
  worker = null
}
