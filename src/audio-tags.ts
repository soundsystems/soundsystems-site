// Read title / artist from an audio file's tags (ID3v2, ID3v1, MP4 ilst).
// Used by /admin on upload so the artist field can be filled from the file.

export type AudioTags = { title?: string; artist?: string }

const ID3_HEAD = 10
const ID3V1_LEN = 128
const FRAME_HEAD = 10
const V22_HEAD = 6
const MAX_READ = 15 * 1024 * 1024

const latin1 = (bytes: Uint8Array) => {
  let s = ""
  for (const b of bytes) s += String.fromCharCode(b)
  return s
}

const decodeText = (encoding: number, bytes: Uint8Array): string => {
  if (!bytes.length) return ""
  try {
    if (encoding === 1) return new TextDecoder("utf-16").decode(bytes)
    if (encoding === 2) return new TextDecoder("utf-16be").decode(bytes)
    if (encoding === 3) return new TextDecoder("utf-8").decode(bytes)
    return latin1(bytes)
  } catch {
    return latin1(bytes)
  }
}

const clean = (s: string) => s.replace(/\0/g, "").replace(/\s+/g, " ").trim()

const synchsafe = (b: Uint8Array, i: number) =>
  ((b[i]! & 0x7f) << 21) | ((b[i + 1]! & 0x7f) << 14) | ((b[i + 2]! & 0x7f) << 7) | (b[i + 3]! & 0x7f)

const u32 = (b: Uint8Array, i: number) => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0

const u24 = (b: Uint8Array, i: number) => (b[i]! << 16) | (b[i + 1]! << 8) | b[i + 2]!

const frameText = (data: Uint8Array): string => {
  if (data.length < 2) return ""
  return clean(decodeText(data[0]!, data.subarray(1)))
}

const readId3v2 = (buf: Uint8Array): AudioTags => {
  if (buf.length < ID3_HEAD) return {}
  if (buf[0] !== 0x49 || buf[1] !== 0x44 || buf[2] !== 0x33) return {}
  const ver = buf[3]!
  const flags = buf[5]!
  const size = synchsafe(buf, 6)
  if (size <= 0) return {}
  let start = ID3_HEAD
  if (flags & 0x40) {
    if (ver >= 4) {
      if (buf.length < start + 4) return {}
      start += synchsafe(buf, start)
    } else {
      if (buf.length < start + 4) return {}
      start += 4 + u32(buf, start)
    }
  }
  const end = Math.min(buf.length, ID3_HEAD + size)
  const out: AudioTags = {}
  let i = start
  if (ver === 2) {
    while (i + V22_HEAD <= end) {
      const id = latin1(buf.subarray(i, i + 3))
      if (id === "\0\0\0" || id.charCodeAt(0) === 0) break
      const len = u24(buf, i + 3)
      i += V22_HEAD
      if (len <= 0 || i + len > end) break
      const text = frameText(buf.subarray(i, i + len))
      if (text) {
        if (id === "TT2" && !out.title) out.title = text
        if (id === "TP1" && !out.artist) out.artist = text
      }
      i += len
    }
    return out
  }
  while (i + FRAME_HEAD <= end) {
    const id = latin1(buf.subarray(i, i + 4))
    if (id === "\0\0\0\0" || id.charCodeAt(0) === 0) break
    const len = ver >= 4 ? synchsafe(buf, i + 4) : u32(buf, i + 4)
    i += FRAME_HEAD
    if (len <= 0 || i + len > end) break
    const text = frameText(buf.subarray(i, i + len))
    if (text) {
      if (id === "TIT2" && !out.title) out.title = text
      if (id === "TPE1" && !out.artist) out.artist = text
    }
    i += len
  }
  return out
}

const readId3v1 = (buf: Uint8Array): AudioTags => {
  if (buf.length < ID3V1_LEN) return {}
  const tag = buf.subarray(buf.length - ID3V1_LEN)
  if (tag[0] !== 0x54 || tag[1] !== 0x41 || tag[2] !== 0x47) return {}
  const title = clean(latin1(tag.subarray(3, 33)))
  const artist = clean(latin1(tag.subarray(33, 63)))
  const out: AudioTags = {}
  if (title) out.title = title
  if (artist) out.artist = artist
  return out
}

const atomName = (buf: Uint8Array, i: number) => latin1(buf.subarray(i, i + 4))

const readMp4Tags = (buf: Uint8Array): AudioTags => {
  const out: AudioTags = {}
  const walk = (from: number, to: number) => {
    let i = from
    while (i + 8 <= to) {
      let size = u32(buf, i)
      const name = atomName(buf, i + 4)
      let head = 8
      if (size === 1) {
        if (i + 16 > to) return
        const hi = u32(buf, i + 8)
        const lo = u32(buf, i + 8 + 4)
        if (hi !== 0) return
        size = lo
        head = 16
      } else if (size === 0) size = to - i
      if (size < head || i + size > to) return
      const body = i + head
      const next = i + size
      if (name === "moov" || name === "udta" || name === "ilst" || name === "trak" || name === "mdia") {
        walk(body, next)
      } else if (name === "meta") {
        walk(body + 4, next)
      } else if (name === "\u00a9nam" || name === "\u00a9ART") {
        let j = body
        while (j + 8 <= next) {
          const dsz = u32(buf, j)
          const dnm = atomName(buf, j + 4)
          if (dsz < 8 || j + dsz > next) break
          if (dnm === "data" && dsz > 16) {
            const text = clean(new TextDecoder("utf-8").decode(buf.subarray(j + 16, j + dsz)))
            if (text) {
              if (name === "\u00a9nam" && !out.title) out.title = text
              if (name === "\u00a9ART" && !out.artist) out.artist = text
            }
          }
          j += dsz
        }
      }
      i = next
    }
  }
  walk(0, buf.length)
  return out
}

export const parseAudioTags = (buf: Uint8Array): AudioTags => {
  const v2 = readId3v2(buf)
  if (v2.title || v2.artist) return v2
  const mp4 = readMp4Tags(buf)
  if (mp4.title || mp4.artist) return mp4
  return readId3v1(buf)
}

export const readAudioTags = async (file: Blob): Promise<AudioTags> => {
  const n = Math.min(file.size, MAX_READ)
  return parseAudioTags(new Uint8Array(await file.slice(0, n).arrayBuffer()))
}
