// Mobile MP3 decode worker. MPEGDecoder runs here so the UI thread never holds
// a full-track Float32 AudioBuffer. No SharedArrayBuffer, no COOP/COEP.

import { decodeMp3Streamed } from "./mp3-stream-decode.ts"

type DecodeReq = {
  id: number
  bytes: ArrayBuffer
  mono: boolean
  chunkSize: number
}

const reply = (msg: unknown, transfer: Transferable[] = []) => {
  ;(self as unknown as Worker).postMessage(msg, transfer)
}

self.onmessage = (ev: MessageEvent<DecodeReq>) => {
  const { id, bytes, mono, chunkSize } = ev.data
  void decodeMp3Streamed(bytes, { mono, chunkSize })
    .then((out) => {
      const transfer: Transferable[] = [out.l.buffer]
      if (out.r) transfer.push(out.r.buffer)
      reply(
        {
          id,
          ok: true,
          l: out.l.buffer,
          r: out.r ? out.r.buffer : null,
          sampleRate: out.sampleRate,
          channels: out.channels,
          samples: out.l.length
        },
        transfer
      )
    })
    .catch((err: unknown) => {
      reply({ id, ok: false, error: err instanceof Error ? err.message : "decode" })
    })
}
