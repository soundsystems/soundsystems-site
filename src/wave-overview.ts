// Packed three-band waveform overview. Shared by the mixer canvas (native
// decode fallback) and the mobile WASM worker, which already holds the Int16
// PCM after decode.

export const COLS_PER_SEC = 90
const LOW_HZ = 180
const MID_HZ = 2200

export type PackedOverview = {
  hop: number
  sr: number
  n: number
  scale: number
  mix: Uint8Array
  duration: number
}

/** Band peaks for `n` columns of `hop` samples. Columns past the buffer stay 0. */
export const measureBands = (pcm: Int16Array, sr: number, hop: number, n: number, pcmR: Int16Array | null = null) => {
  const raw = new Float32Array(n * 3)
  const aL = 1 - Math.exp((-2 * Math.PI * LOW_HZ) / sr)
  const aM = 1 - Math.exp((-2 * Math.PI * MID_HZ) / sr)
  let lp = 0
  let mp = 0
  let pkL = 0
  let pkM = 0
  let pkH = 0
  let count = 0
  let col = 0
  const commit = () => {
    if (col >= n) return
    const i = col * 3
    raw[i] = pkL
    raw[i + 1] = pkM
    raw[i + 2] = pkH
    pkL = 0
    pkM = 0
    pkH = 0
    count = 0
    col++
  }
  const last = pcm.length
  for (let i = 0; i < last && col < n; i++) {
    const sample = pcmR ? ((pcm[i]! + (pcmR[i] ?? 0)) >> 1) : pcm[i]!
    const x = sample * (1 / 32768)
    lp += aL * (x - lp)
    mp += aM * (x - mp)
    const lo = lp < 0 ? -lp : lp
    const mid = mp - lp
    const hi = x - mp
    const am = mid < 0 ? -mid : mid
    const ah = hi < 0 ? -hi : hi
    if (lo > pkL) pkL = lo
    if (am > pkM) pkM = am
    if (ah > pkH) pkH = ah
    if (++count === hop) commit()
  }
  if (count) commit()
  return raw
}

export const scaleOf = (raw: Float32Array, n: number) => {
  const levels = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const o = i * 3
    const a = raw[o]!
    const b = raw[o + 1]!
    const c = raw[o + 2]!
    levels[i] = a > b ? (a > c ? a : c) : b > c ? b : c
  }
  const sorted = levels.slice().sort()
  const p = sorted[Math.min(n - 1, Math.floor((n - 1) * 0.95))]!
  return p > 1e-5 ? p : 1
}

export const packBands = (raw: Float32Array, scale: number) => {
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i]! / scale
    out[i] = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0
  }
  return out
}

/** Packed mix overview for a decoded track. */
export const buildPackedOverview = (
  pcm: Int16Array,
  sr: number,
  pcmR: Int16Array | null = null
): PackedOverview => {
  const hop = Math.max(48, Math.round(sr / COLS_PER_SEC))
  const n = Math.max(1, Math.ceil(pcm.length / hop))
  const raw = measureBands(pcm, sr, hop, n, pcmR)
  const scale = scaleOf(raw, n)
  return { hop, sr, n, scale, mix: packBands(raw, scale), duration: pcm.length / sr }
}
