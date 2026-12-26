// Stems are subtracted from the full mix (mix - vocals mutes the vocals), so
// they have to line up with it to the sample. Decoders don't always agree on
// where an MP3 starts (priming, resampling), and a few samples off turns a
// mute into a phasey double. A few short windows of the mix are kept when the
// track loads; when the stems arrive, vocals + drums are cross-correlated
// against them and the stems are shifted onto the mix.

const WIN = 1.5 // seconds per window
const AT = [0.3, 0.5, 0.7] // where in the track
const MAX = 0.1 // largest shift searched, seconds
const DEC = 4 // coarse pass decimation

export type StemProbe = { at: number[]; win: Int16Array[] }

const monoAt = (l: Int16Array, r: Int16Array | null | undefined, i: number) => {
  const a = l[i] ?? 0
  if (!r) return a
  return (a + (r[i] ?? 0)) >> 1
}

/** Copy a few windows of the track (call before its samples are handed off). */
export const takeProbe = (pcm: Int16Array, sr: number, pcmR: Int16Array | null = null): StemProbe | null => {
  const w = Math.round(WIN * sr)
  if (pcm.length < w * 4) return null
  const at = AT.map((f) => Math.round(f * pcm.length))
  if (!pcmR) return { at, win: at.map((a) => pcm.slice(a, a + w)) }
  return {
    at,
    win: at.map((a) => {
      const win = new Int16Array(w)
      for (let i = 0; i < w; i++) win[i] = monoAt(pcm, pcmR, a + i)
      return win
    })
  }
}

// Best lag of y against x (x[i] ~ y[i + r + lag], y covering lags -r..r),
// by normalised cross-correlation; the energy of y is a running sum.
const best = (x: Float32Array, y: Float32Array, r: number) => {
  const m = x.length
  let ex = 0
  for (let i = 0; i < m; i++) ex += x[i]! * x[i]!
  let ey = 0
  for (let i = 0; i < m; i++) ey += y[i]! * y[i]!
  let bl = 0
  let bs = -2
  for (let o = 0; o <= 2 * r; o++) {
    if (o > 0) ey += y[o + m - 1]! * y[o + m - 1]! - y[o - 1]! * y[o - 1]!
    let c = 0
    for (let i = 0; i < m; i++) c += x[i]! * y[o + i]!
    const sc = ex > 0 && ey > 0 ? c / Math.sqrt(ex * ey) : -2
    if (sc > bs) {
      bs = sc
      bl = o - r
    }
  }
  return { lag: bl, score: bs }
}

const yieldNow = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** Samples to shift the stems by (out[i] = stem[i + lag]); 0 when unsure. */
export const stemLag = async (
  p: StemProbe | null,
  v: Int16Array,
  d: Int16Array,
  sr: number,
  yieldMain: () => Promise<void> = yieldNow,
  vR: Int16Array | null = null,
  dR: Int16Array | null = null
) => {
  if (!p) return 0
  const n = Math.min(v.length, d.length, vR?.length ?? v.length, dR?.length ?? d.length)
  const s = (i: number) => (i < 0 || i >= n ? 0 : monoAt(v, vR, i) + monoAt(d, dR, i))
  const r = Math.ceil((MAX * sr) / DEC)
  const lags: number[] = []
  for (let k = 0; k < p.at.length; k++) {
    await yieldMain()
    const a = p.at[k]!
    const w = p.win[k]!
    // coarse: both sides box-averaged by DEC
    const m = Math.floor(w.length / DEC)
    const xc = new Float32Array(m)
    for (let i = 0; i < m; i++) for (let q = 0; q < DEC; q++) xc[i] += w[i * DEC + q]!
    const yc = new Float32Array(m + 2 * r)
    for (let i = 0; i < yc.length; i++) for (let q = 0; q < DEC; q++) yc[i] += s(a + (i - r) * DEC + q)
    const coarse = best(xc, yc, r)
    if (coarse.score < 0.2) continue
    // fine: every sample, around the coarse lag
    const c0 = coarse.lag * DEC
    const f = DEC + 1
    const x = Float32Array.from(w)
    const y = new Float32Array(w.length + 2 * f)
    for (let i = 0; i < y.length; i++) y[i] = s(a + c0 - f + i)
    const fine = best(x, y, f)
    if (fine.score >= 0.2) lags.push(c0 + fine.lag)
  }
  if (lags.length < 2) return 0
  lags.sort((x, y) => x - y)
  const mid = lags[Math.floor(lags.length / 2)]!
  // the windows have to agree
  return lags.filter((l) => Math.abs(l - mid) <= 2).length >= 2 ? mid : 0
}

/** The stem shifted by lag and fitted to the track's length. */
export const fitStem = (a: Int16Array, n: number, lag: number) => {
  if (!lag && a.length === n) return a
  const out = new Int16Array(n)
  const from = Math.max(0, lag)
  const to = Math.max(0, -lag)
  out.set(a.subarray(from, from + n - to), to)
  return out
}
