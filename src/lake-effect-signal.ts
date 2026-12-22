export type Deck = "a" | "b"
export type MuralBeat = { deck: Deck; bpm: number; beats: number }
export type MuralAudioFrame = { bass: number; mid: number; high: number; rms: number; subBass: number }

export type Candidate = { deck: Deck; gain: number; beat: MuralBeat | null }

/** Keep the currently dominant deck in the center overlap; never substitute a faint
 * gridded deck for a clearly louder, ungridded one. */
export const chooseMuralBeat = (a: Candidate, b: Candidate, previous: Deck | null) => {
  const last = previous === "a" ? a : previous === "b" ? b : null
  const loudest = a.gain >= b.gain ? a : b
  const selected = last && last.gain > 0.035 && loudest.gain - last.gain < 0.08 ? last : loudest
  return selected.gain > 0.035 ? selected : null
}

export const silence: Readonly<MuralAudioFrame> = { bass: 0, mid: 0, high: 0, rms: 0, subBass: 0 }
const clamp = (n: number) => Math.min(1, Math.max(0, n))

/** Peak FFT magnitude in the inclusive band; fixed floor/reference, no gain riding. */
export const muralBandLevel = (bins: Float32Array, binHz: number, lo: number, hi: number) => {
  let peakDb = -Infinity
  for (let i = Math.max(1, Math.ceil(lo / binHz)); i <= Math.floor(hi / binHz) && i < bins.length; i++) {
    if (bins[i] > peakDb) peakDb = bins[i]
  }
  return clamp((peakDb + 66) / 45)
}

export const muralRmsLevel = (samples: Float32Array) => {
  let energy = 0
  for (const sample of samples) energy += sample * sample
  return samples.length ? clamp(Math.sqrt(energy / samples.length) * 2.5) : 0
}

