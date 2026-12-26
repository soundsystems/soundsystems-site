// MP3 frame-header helpers for the mobile WASM path. Used to reject non-MP3
// files, size the Int16 output, and keep mono stems on a single plane.

export type Mp3Info = {
  sampleRate: number
  channels: 1 | 2
  bitrateKbps: number
  samplesPerFrame: number
  frameCount: number | null
  delay: number
  padding: number
  dataOffset: number
  samplesEstimate: number
}

const MPEG1_L3_KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
const MPEG2_L3_KBPS = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
const RATES: Record<number, number[]> = {
  3: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  0: [11025, 12000, 8000]
}

const id3v2Size = (bytes: Uint8Array) => {
  if (bytes.length < 10) return 0
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return 0
  const size = ((bytes[6]! & 0x7f) << 21) | ((bytes[7]! & 0x7f) << 14) | ((bytes[8]! & 0x7f) << 7) | (bytes[9]! & 0x7f)
  const footer = bytes[5]! & 0x10 ? 10 : 0
  return Math.min(bytes.length, 10 + size + footer)
}

const frameAt = (bytes: Uint8Array, i: number) => {
  if (i + 4 > bytes.length) return null
  const b0 = bytes[i]!
  const b1 = bytes[i + 1]!
  const b2 = bytes[i + 2]!
  const b3 = bytes[i + 3]!
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return null
  const version = (b1 >> 3) & 3
  const layer = (b1 >> 1) & 3
  if (version === 1 || layer !== 1) return null
  const bitrateIdx = (b2 >> 4) & 0x0f
  const rateIdx = (b2 >> 2) & 3
  if (bitrateIdx === 0 || bitrateIdx === 15 || rateIdx === 3) return null
  const padding = (b2 >> 1) & 1
  const sampleRate = RATES[version]?.[rateIdx]
  if (!sampleRate) return null
  const bitrateKbps = (version === 3 ? MPEG1_L3_KBPS : MPEG2_L3_KBPS)[bitrateIdx] ?? 0
  if (!bitrateKbps) return null
  const samplesPerFrame = version === 3 ? 1152 : 576
  const frameLen = Math.floor(((version === 3 ? 144000 : 72000) * bitrateKbps) / sampleRate) + padding
  if (frameLen < 4) return null
  const channels: 1 | 2 = ((b3 >> 6) & 3) === 3 ? 1 : 2
  const crc = (b1 & 1) === 0 ? 2 : 0
  const mono = channels === 1
  const side = version === 3 ? (mono ? 17 : 32) : mono ? 9 : 17
  return { version, sampleRate, bitrateKbps, samplesPerFrame, frameLen, channels, crc, side, padding }
}

const latin1 = (bytes: Uint8Array, i: number, n: number) => {
  let s = ""
  for (let k = 0; k < n; k++) s += String.fromCharCode(bytes[i + k] ?? 0)
  return s
}

const readXing = (bytes: Uint8Array, frameOff: number, frame: NonNullable<ReturnType<typeof frameAt>>) => {
  const tagAt = frameOff + 4 + frame.crc + frame.side
  if (tagAt + 8 > bytes.length) return null
  const tag = latin1(bytes, tagAt, 4)
  if (tag !== "Xing" && tag !== "Info") return null
  const flags = ((bytes[tagAt + 4]! << 24) | (bytes[tagAt + 5]! << 16) | (bytes[tagAt + 6]! << 8) | bytes[tagAt + 7]!) >>> 0
  let p = tagAt + 8
  let frames: number | null = null
  if (flags & 1) {
    if (p + 4 > bytes.length) return null
    frames = ((bytes[p]! << 24) | (bytes[p + 1]! << 16) | (bytes[p + 2]! << 8) | bytes[p + 3]!) >>> 0
    p += 4
  }
  if (flags & 2) p += 4
  if (flags & 4) p += 100
  if (flags & 8) p += 4
  let delay = 0
  let padding = 0
  if (p + 24 <= bytes.length) {
    const enc = latin1(bytes, p, 4)
    if (enc.startsWith("LAME") || enc.startsWith("Lavc") || enc.startsWith("Lavf")) {
      const d0 = bytes[p + 21]!
      const d1 = bytes[p + 22]!
      const d2 = bytes[p + 23]!
      delay = (d0 << 4) | (d1 >> 4)
      padding = ((d1 & 0x0f) << 8) | d2
    }
  }
  return { frames, delay, padding }
}

const findFrame = (bytes: Uint8Array, from: number) => {
  const last = Math.min(bytes.length - 4, from + 8192)
  for (let i = from; i <= last; i++) {
    const frame = frameAt(bytes, i)
    if (!frame) continue
    const next = i + frame.frameLen
    if (next + 4 <= bytes.length && !frameAt(bytes, next)) continue
    return { offset: i, frame }
  }
  return null
}

/** True when the buffer looks like MPEG Layer III, including ID3-prefixed files. */
export const looksLikeMp3 = (data: ArrayBuffer | Uint8Array) => {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  if (bytes.length < 4) return false
  return findFrame(bytes, id3v2Size(bytes)) !== null
}

/** Sample rate, channel mode, and a sample-count estimate for Int16 pre-size. */
export const readMp3Info = (data: ArrayBuffer | Uint8Array): Mp3Info | null => {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  const dataOffset = id3v2Size(bytes)
  const hit = findFrame(bytes, dataOffset)
  if (!hit) return null
  const { offset, frame } = hit
  const xing = readXing(bytes, offset, frame)
  const audioBytes = Math.max(0, bytes.length - offset)
  const cbrFrames = Math.max(1, Math.floor(audioBytes / frame.frameLen))
  const frameCount = xing?.frames && xing.frames > 0 ? xing.frames : cbrFrames
  const delay = xing?.delay ?? 0
  const padding = xing?.padding ?? 0
  const raw = frameCount * frame.samplesPerFrame
  const samplesEstimate = Math.max(frame.samplesPerFrame, raw - delay - padding)
  return {
    sampleRate: frame.sampleRate,
    channels: frame.channels,
    bitrateKbps: frame.bitrateKbps,
    samplesPerFrame: frame.samplesPerFrame,
    frameCount,
    delay,
    padding,
    dataOffset: offset,
    samplesEstimate
  }
}
