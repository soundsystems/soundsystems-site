// Mobile MP3 decode worker. MPEGDecoder runs here so the UI thread never holds
// a full-track Float32 AudioBuffer. No SharedArrayBuffer, no COOP/COEP.

import { MPEGDecoder } from "mpg123-decoder"
import { decodeMp3Streamed } from "./mp3-stream-decode.ts"
import { buildPackedOverview } from "./wave-overview.ts"

type DecodeReq = {
  id: number
  bytes: ArrayBuffer
  mono: boolean
  stem?: boolean
  chunkSize: number
}
type WarmReq = { id: number; warm: true }

const reply = (msg: unknown, transfer: Transferable[] = []) => {
  ;(self as unknown as Worker).postMessage(msg, transfer)
}

const warmDecoder = async () => {
  const dec = new MPEGDecoder()
  try {
    await dec.ready
  } finally {
    try {
      dec.free()
    } catch {}
  }
}

self.onmessage = (ev: MessageEvent<DecodeReq | WarmReq>) => {
  const data = ev.data
  if ("warm" in data && data.warm) {
    void warmDecoder()
      .then(() => reply({ id: data.id, ok: true, warm: true }))
      .catch((err: unknown) => {
        reply({ id: data.id, ok: false, error: err instanceof Error ? err.message : "warm" })
      })
    return
  }
  const { id, bytes, mono, stem, chunkSize } = data as DecodeReq
  void decodeMp3Streamed(bytes, { mono, chunkSize })
    .then((out) => {
      const transfer: Transferable[] = [out.l.buffer]
      if (out.r) transfer.push(out.r.buffer)
      const overview = mono || stem ? null : buildPackedOverview(out.l, out.sampleRate, out.r)
      if (overview) transfer.push(overview.mix.buffer)
      reply(
        {
          id,
          ok: true,
          l: out.l.buffer,
          r: out.r ? out.r.buffer : null,
          sampleRate: out.sampleRate,
          channels: out.channels,
          samples: out.l.length,
          overview: overview
            ? {
                hop: overview.hop,
                sr: overview.sr,
                n: overview.n,
                scale: overview.scale,
                mix: overview.mix.buffer,
                duration: overview.duration
              }
            : null
        },
        transfer
      )
    })
    .catch((err: unknown) => {
      reply({ id, ok: false, error: err instanceof Error ? err.message : "decode" })
    })
}
