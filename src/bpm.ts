// Tempo estimate for a decoded track (mono Int16, or the L/R sum of stereo). Loaded lazily with a track.
// 1. Onset strength: per 128-sample hop, log energy in a high band (snare/hats)
//    and, weighted less, a low band (kick); sum of the rises.
// 2. Autocorrelation of the onset curve over lags for 60-160 BPM, each lag also
//    credited with its half (8th notes) and its double (bars), so 3:2 "dotted"
//    periods (common with trap hats and triplet flows) lose; times a log-normal
//    prior around 120 BPM. Half/double-time is still a judgement call, which
//    is why /admin has a manual BPM field that overrides this.
// 3. Parabolic peak refine; snap to a whole BPM when within 0.25.
// Runs in a few tens of ms on a phone for a 60s window.

const MIN_BPM = 60
const MAX_BPM = 160
const LO_W = 0.3 // kick band weight; hats/snares define the grid better
const PRIOR_C = 120 // tempo prior: log-normal around 120 BPM, one octave wide
const HALF_W = 0.5
const DBL_W = 0.25
const PS = 1

export const detectBpm = (pcm: Int16Array, sr: number, pcmR: Int16Array | null = null): number | null => {
  const total = pcm.length / sr
  if (total < 6) return null
  // Analyse up to 75s from the middle-ish of the track (skips quiet intros).
  const win = Math.min(total, 75)
  const start = Math.max(0, Math.min(total * 0.2, total - win))
  const s0 = Math.floor(start * sr)
  const n = Math.floor(win * sr)
  const hop = 128
  const frames = Math.floor(n / hop)
  const fps = sr / hop

  // One-pole filters: low band < ~150 Hz, high band = signal minus < ~2 kHz.
  const aLo = Math.exp((-2 * Math.PI * 150) / sr)
  const aMid = Math.exp((-2 * Math.PI * 2000) / sr)
  let lo = 0
  let lo2 = 0
  let mid = 0
  const eLo = new Float32Array(frames)
  const eHi = new Float32Array(frames)
  for (let f = 0; f < frames; f++) {
    let sl = 0
    let sh = 0
    const base = s0 + f * hop
    for (let i = 0; i < hop; i++) {
      const sample = pcmR ? ((pcm[base + i]! + (pcmR[base + i] ?? 0)) >> 1) : pcm[base + i]!
      const x = sample / 32768
      lo = aLo * lo + (1 - aLo) * x
      lo2 = aLo * lo2 + (1 - aLo) * lo
      mid = aMid * mid + (1 - aMid) * x
      const hi = x - mid
      sl += lo2 * lo2
      sh += hi * hi
    }
    eLo[f] = Math.log(1e-9 + sl)
    eHi[f] = Math.log(1e-9 + sh)
  }
  // Onset strength: half-wave rectified rise over ~3 hops, both bands.
  const onset = new Float32Array(frames)
  let mean = 0
  for (let f = 3; f < frames; f++) {
    const dl = eLo[f] - eLo[f - 3]
    const dh = eHi[f] - eHi[f - 3]
    onset[f] = (dl > 0 ? dl : 0) * LO_W + (dh > 0 ? dh : 0)
    mean += onset[f]
  }
  mean /= frames
  for (let f = 0; f < frames; f++) onset[f] -= mean

  const minLag = Math.floor((60 * fps) / MAX_BPM)
  const maxLag = Math.ceil((60 * fps) / MIN_BPM)
  const ac = new Float32Array(maxLag * 4 + 2)
  for (let lag = 1; lag < ac.length && lag < frames; lag++) {
    let s = 0
    for (let f = 0; f + lag < frames; f++) s += onset[f] * onset[f + lag]
    ac[lag] = s / (frames - lag)
  }
  const at = (x: number) => {
    const i = Math.floor(x)
    const fr = x - i
    return (ac[i] ?? 0) * (1 - fr) + (ac[i + 1] ?? 0) * fr
  }
  let best = -Infinity
  let bestLag = 0
  const score = new Float32Array(maxLag + 1)
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * fps) / lag
    // Gentle preference for common tempos (log-normal around 105 BPM).
    const o = Math.log2(bpm / PRIOR_C)
    const prior = Math.exp(-0.5 * (o / PS) ** 2)
    // A real beat period also lines up at twice the lag (bars) and at half the
    // lag (8th notes); a dotted / 3:2 period only scores on itself.
    const sc = (ac[lag] + DBL_W * at(lag * 2) + HALF_W * at(lag / 2)) * prior
    score[lag] = sc
    if (sc > best) {
      best = sc
      bestLag = lag
    }
  }
  if (!bestLag || !(best > 0)) return null
  // Parabolic refine around the best lag (on the raw autocorrelation).
  const y0 = ac[bestLag - 1] ?? ac[bestLag]
  const y1 = ac[bestLag]
  const y2 = ac[bestLag + 1] ?? ac[bestLag]
  const den = y0 - 2 * y1 + y2
  const shift = den !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / den)) : 0
  // Refine further with the 4-beat lag, which has 4x the resolution.
  let lag = bestLag + shift
  const l4 = Math.round(lag * 4)
  if (l4 + 1 < ac.length) {
    let pk = l4
    for (let d = -3; d <= 3; d++) if ((ac[l4 + d] ?? -Infinity) > (ac[pk] ?? -Infinity)) pk = l4 + d
    const a0 = ac[pk - 1]
    const a1 = ac[pk]
    const a2 = ac[pk + 1]
    const dd = a0 - 2 * a1 + a2
    const sh = dd !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a0 - a2)) / dd)) : 0
    const l = (pk + sh) / 4
    if (Math.abs(l - lag) < 0.75) lag = l
  }
  let bpm = (60 * fps) / lag
  const r = Math.round(bpm)
  if (Math.abs(bpm - r) < 0.25) bpm = r
  return Math.round(bpm * 10) / 10
}

// Per-track cache (localStorage), keyed by the track URL (unique per upload).
const KEY = "ss-bpm:"
export const cachedBpm = (url: string): number | null => {
  try {
    const v = Number(localStorage.getItem(KEY + url))
    return Number.isFinite(v) && v > 0 ? v : null
  } catch {
    return null
  }
}
export const saveBpm = (url: string, bpm: number) => {
  try {
    localStorage.setItem(KEY + url, String(bpm))
  } catch {}
}
