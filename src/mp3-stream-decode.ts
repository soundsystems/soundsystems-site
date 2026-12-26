// Streamed MP3 decode into pre-sized Int16 planes. Each WASM float chunk is
// converted immediately and dropped so a full-track Float32 buffer is never
// allocated. Mono MP3s keep one plane even when mpg123 duplicates to stereo.

import { MPEGDecoder } from "mpg123-decoder"
import { looksLikeMp3, readMp3Info } from "./mp3-header.ts"

export const MP3_STREAM_CHUNK = 65536

export type StreamedPcm = {
  l: Int16Array<ArrayBuffer>
  r: Int16Array<ArrayBuffer> | null
  sampleRate: number
  channels: 1 | 2
}

export type MpegChunkDecoder = {
  ready: Promise<unknown>
  decode: (mpegData: Uint8Array) => {
    channelData: Float32Array[]
    samplesDecoded: number
    sampleRate: number
  }
  free: () => void
}

const toInt16 = (v: number) => (v < -1 ? -32768 : v > 1 ? 32767 : Math.round(v * 32767))

const grow = (src: Int16Array<ArrayBuffer>, cap: number) => {
  const next = new Int16Array(cap)
  next.set(src)
  return next
}

const ensure = (buf: Int16Array<ArrayBuffer>, need: number) => {
  if (need <= buf.length) return buf
  let cap = buf.length || 1152
  while (cap < need) cap *= 2
  return grow(buf, cap)
}

const trim = (buf: Int16Array<ArrayBuffer>, n: number) => {
  if (buf.length === n) return buf
  const out = new Int16Array(n)
  out.set(buf.subarray(0, n))
  return out
}

export type StreamDecodeOpts = {
  /** Keep a single Int16 plane (stems, or a mono MP3). */
  mono?: boolean
  chunkSize?: number
  Decoder?: new () => MpegChunkDecoder
}

/** Decode MPEG bytes in chunks straight into Int16. Frees the decoder when done. */
export const decodeMp3Streamed = async (data: ArrayBuffer | Uint8Array, opts: StreamDecodeOpts = {}): Promise<StreamedPcm> => {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  if (!looksLikeMp3(bytes)) throw new Error("not mp3")
  const info = readMp3Info(bytes)
  const wantMono = !!opts.mono || info?.channels === 1
  const chunkSize = opts.chunkSize && opts.chunkSize > 0 ? opts.chunkSize : MP3_STREAM_CHUNK
  const Decoder = opts.Decoder ?? (MPEGDecoder as unknown as new () => MpegChunkDecoder)
  const dec = new Decoder()
  try {
    await dec.ready
    let cap = Math.max(info?.samplesEstimate ?? 0, info?.samplesPerFrame ?? 1152)
    let left: Int16Array<ArrayBuffer> = new Int16Array(cap)
    let right: Int16Array<ArrayBuffer> | null = wantMono ? null : new Int16Array(cap)
    let written = 0
    let sampleRate = info?.sampleRate ?? 0
    for (let off = 0; off < bytes.length; off += chunkSize) {
      const chunk = bytes.subarray(off, Math.min(bytes.length, off + chunkSize))
      const decoded = dec.decode(chunk)
      if (decoded.sampleRate) sampleRate = decoded.sampleRate
      const n = decoded.samplesDecoded
      if (!n) continue
      const ch0 = decoded.channelData[0]
      const ch1 = decoded.channelData[1]
      if (!ch0) continue
      const need = written + n
      left = ensure(left, need)
      if (right) right = ensure(right, need)
      for (let i = 0; i < n; i++) {
        const a = ch0[i] ?? 0
        if (wantMono) {
          const b = ch1 ? (ch1[i] ?? a) : a
          left[written + i] = toInt16(ch1 ? (a + b) * 0.5 : a)
        } else {
          left[written + i] = toInt16(a)
          right![written + i] = toInt16(ch1 ? (ch1[i] ?? a) : a)
        }
      }
      written += n
      decoded.channelData.length = 0
    }
    if (!written || !sampleRate) throw new Error("empty mp3")
    return {
      l: trim(left, written),
      r: right ? trim(right, written) : null,
      sampleRate,
      channels: wantMono ? 1 : 2
    }
  } finally {
    try {
      dec.free()
    } catch {}
  }
}
