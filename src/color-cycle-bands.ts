// Hits, heard per deck in three bands of its spectrum: a kick down low, a
// snare's crack in the upper mids, hi-hats and cymbals up top. Each band
// lights its own part of the letters.
const BANDS = { kick: [40, 140], snare: [1500, 5000], hat: [7000, 16000] } as const
export type Band = keyof typeof BANDS
export const BAND_NAMES = Object.keys(BANDS) as Band[]
export const RELEASES: Record<Band, number> = { kick: 0.14, snare: 0.12, hat: 0.08 }
// A band's hit tracker: how far it jumps above its recent average, against
// its loudest recent jump. A loud but steady sound stays low; a hit shoots up.
export type Onset = { level: number; ref: number; avg: number }
export const onsetNew = (): Onset => ({ level: 0, ref: 1e-4, avg: 0 })

const GAIN_DECAY = 3 // seconds for the meter's loudest-recent reference to fall
const AVERAGE = 0.3 // seconds the meter's running average looks back
let spectrum: Float32Array<ArrayBuffer> | null = null

// How loud each band of one deck is right now, as linear magnitude.
export const bands = (an: AnalyserNode | undefined): Record<Band, number> | null => {
  if (!an) return null
  if (!spectrum || spectrum.length !== an.frequencyBinCount) spectrum = new Float32Array(an.frequencyBinCount)
  an.getFloatFrequencyData(spectrum)
  const hz = an.context.sampleRate / an.fftSize
  const out = { kick: 0, snare: 0, hat: 0 }
  for (const b of BAND_NAMES) {
    const lo = Math.max(1, Math.floor(BANDS[b][0] / hz))
    const hi = Math.min(spectrum.length - 1, Math.max(lo, Math.ceil(BANDS[b][1] / hz)))
    let sum = 0
    for (let i = lo; i <= hi; i++) sum += 10 ** (spectrum[i]! / 20)
    out[b] = sum / (hi - lo + 1)
  }
  return out
}

export const onsetStep = (o: Onset, v: number, dt: number, release: number) => {
  o.ref = Math.max(v, o.ref * Math.exp(-dt / GAIN_DECAY), 1e-4)
  o.avg += (v - o.avg) * (1 - Math.exp(-dt / AVERAGE))
  const floor = o.avg * 1.15
  const t = Math.min(1, Math.max(0, (v - floor) / Math.max(o.ref * 0.1, o.ref - floor)))
  const was = o.level
  o.level = t > o.level ? t : o.level * Math.exp(-dt / release)
  if (o.level < 0.005) o.level = 0
  return t - was // how sharply it rose this frame
}
