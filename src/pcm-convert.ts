// Convert a decoded AudioBuffer (as channel planes) into 16-bit PCM at the
// target rate in one pass. Stereo keeps L/R; a mono source is duplicated onto
// both desktop channels. Mobile folds every source down to one plane.

export type PcmPlanes = {
  l: Int16Array
  r: Int16Array | null
}

const toInt16 = (v: number) => (v < -1 ? -32768 : v > 1 ? 32767 : Math.round(v * 32767))

const mixAt = (planes: Float32Array[], i: number) => {
  const n = planes.length
  if (n <= 1) return planes[0]?.[i] ?? 0
  let v = 0
  for (let c = 0; c < n; c++) v += planes[c]![i] ?? 0
  return v / n
}

const leftAt = (planes: Float32Array[], i: number) => planes[0]?.[i] ?? 0

const rightAt = (planes: Float32Array[], i: number) =>
  planes.length > 1 ? (planes[1]?.[i] ?? 0) : leftAt(planes, i)

const sampleAt = (planes: Float32Array[], i: number, stereo: boolean, ch: 0 | 1) => {
  if (!stereo) return mixAt(planes, i)
  return ch === 0 ? leftAt(planes, i) : rightAt(planes, i)
}

/** One-pass fold / duplicate / resample into Int16 planes. */
export const convertDecodedPlanes = (
  planes: Float32Array[],
  srcN: number,
  srcSr: number,
  targetSr: number,
  stereo: boolean
): PcmPlanes => {
  const same = srcSr === targetSr || srcN === 0
  const n = same ? srcN : Math.max(1, Math.round((srcN * targetSr) / srcSr))
  const l = new Int16Array(n)
  const r = stereo ? new Int16Array(n) : null
  if (same) {
    for (let i = 0; i < n; i++) {
      l[i] = toInt16(sampleAt(planes, i, stereo, 0))
      if (r) r[i] = toInt16(sampleAt(planes, i, stereo, 1))
    }
    return { l, r }
  }
  const k = srcSr / targetSr
  const last = Math.max(0, srcN - 1)
  for (let i = 0; i < n; i++) {
    const x = i * k
    const j = Math.min(Math.floor(x), last)
    const f = x - j
    const j1 = Math.min(j + 1, last)
    const y0l = sampleAt(planes, j, stereo, 0)
    const y1l = sampleAt(planes, j1, stereo, 0)
    l[i] = toInt16(y0l + (y1l - y0l) * f)
    if (r) {
      const y0r = sampleAt(planes, j, stereo, 1)
      const y1r = sampleAt(planes, j1, stereo, 1)
      r[i] = toInt16(y0r + (y1r - y0r) * f)
    }
  }
  return { l, r }
}

/** Mono sum of L/R without allocating a full extra track buffer. */
export const monoSample = (l: Int16Array, r: Int16Array | null | undefined, i: number) => {
  const a = l[i] ?? 0
  if (!r) return a
  return (a + (r[i] ?? 0)) >> 1
}
