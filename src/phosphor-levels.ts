// Pure mapping for the master phosphor meter. Kept free of DOM and audio so
// the band, row and afterglow maths can be tested in Node.

export const N = 7
export const TAU = 0.52 // seconds, Hairline Phosphor's default afterglow

// Column edges in Hz: sub, bass, low-mid, mid, high-mid, presence, air.
export const BANDS: ReadonlyArray<readonly [number, number]> = [
  [30, 60],
  [60, 120],
  [120, 250],
  [250, 500],
  [500, 1200],
  [1200, 4000],
  [4000, 14000]
]

export const bandLevel = (freq: Uint8Array, sampleRate: number, fftSize: number, lo: number, hi: number) => {
  const binHz = sampleRate / fftSize
  const i0 = Math.max(1, Math.floor(lo / binHz))
  const i1 = Math.min(freq.length - 1, Math.ceil(hi / binHz))
  let peak = 0
  for (let i = i0; i <= i1; i++) if (freq[i]! > peak) peak = freq[i]!
  // Music sits well below full scale; lift and soft-clip so quiet passages
  // still light a row without slamming every column on a loud master.
  const n = peak / 255
  return Math.tanh(n * 2.4)
}

export const rowLit = (level: number, rowFromBottom: number) => level >= (rowFromBottom + 0.35) / N

export const decay = (value: number, dt: number, tau = TAU) => value * Math.exp(-dt / tau)

/** Peak absolute sample in a time-domain buffer, 0..1+. */
export const peakAbs = (buf: Float32Array) => {
  let p = 0
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i]!
    const a = v < 0 ? -v : v
    if (a > p) p = a
  }
  return p
}

/** -1 dBFS: the limiter is being pushed. */
export const CLIP = 10 ** (-1 / 20)

export const clipHot = (peak: number) => peak > CLIP

/** Map a linear peak onto the 7-row meter. Quiet program still lights a few rows. */
export const meterLevel = (peak: number) => Math.min(1, Math.max(0, peak) * 6.5)

/** Beat phase 0..1 from track time, BPM and first-downbeat offset. */
export const beatPhase = (time: number, bpm: number, offset: number) => {
  if (!(bpm > 0)) return 0
  const beats = (time - offset) / (60 / bpm)
  return ((beats % 1) + 1) % 1
}

/** Signed phase error in beats, wrapped to -0.5..0.5. */
export const phaseDelta = (a: number, b: number) => {
  let d = a - b
  if (d > 0.5) d -= 1
  if (d < -0.5) d += 1
  return d
}

export const PHASE_LOCK = 0.045

/** LVL columns: 0-1 deck A, 2-4 master, 5-6 deck B. */
export const lvlColumn = (col: number): "a" | "m" | "b" => (col < 2 ? "a" : col < 5 ? "m" : "b")
