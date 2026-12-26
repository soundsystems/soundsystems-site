// Master-bus y-axis meter for the playing wordmark. Pure mapping so Node
// tests can check quiet vs average-peak height without a canvas or audio.

export const VOLUME_DIM_FLOOR = 0.32
export const VOLUME_PEAK_SEED = 0.16
export const VOLUME_PEAK_FLOOR = 0.045
export const VOLUME_ATTACK = 0.028
export const VOLUME_RELEASE = 0.22
export const VOLUME_PEAK_ATTACK = 0.4
export const VOLUME_PEAK_RELEASE = 3.6

export type VolumeMeter = {
  env: number
  avgPeak: number
  height: number
}

export const newVolumeMeter = (): VolumeMeter => ({
  env: 0,
  avgPeak: VOLUME_PEAK_SEED,
  height: 0
})

/** RMS of a time-domain buffer, 0..1+. */
export const rmsLevel = (buf: Float32Array) => {
  if (!buf.length) return 0
  let sum = 0
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i]!
    sum += v * v
  }
  return Math.sqrt(sum / buf.length)
}

const follow = (current: number, target: number, dt: number, tau: number) =>
  current + (target - current) * (1 - Math.exp(-Math.max(0, dt) / Math.max(1e-4, tau)))

/** Fast attack, musical release. Height is live level over a running average
 * peak, so a quiet intro stays low and a typical peak fills the letters. */
export const stepVolumeMeter = (meter: VolumeMeter, level: number, dt: number): VolumeMeter => {
  const v = Number.isFinite(level) ? Math.max(0, level) : 0
  const env = follow(meter.env, v, dt, v > meter.env ? VOLUME_ATTACK : VOLUME_RELEASE)
  const peakTarget = Math.max(v, env)
  const avgPeak = Math.max(
    VOLUME_PEAK_FLOOR,
    follow(meter.avgPeak, peakTarget, dt, peakTarget > meter.avgPeak ? VOLUME_PEAK_ATTACK : VOLUME_PEAK_RELEASE)
  )
  const height = Math.max(0, Math.min(1, env / avgPeak))
  return { env, avgPeak, height }
}

/** Brightness of a canvas row. Lit rows stay full; rows above the meter keep
 * a dim floor so the wordmark stays readable. `meter` is 0..1 from the bottom. */
export const rowBrightness = (y: number, heightPx: number, meter: number, floor = VOLUME_DIM_FLOOR, rows = 23) => {
  const lit = Math.max(0, Math.min(1, meter))
  if (lit >= 0.999) return 1
  const cut = heightPx * (1 - lit)
  const edge = Math.max(1, heightPx / Math.max(1, rows))
  if (y >= cut) return 1
  if (y <= cut - edge) return floor
  return floor + (1 - floor) * ((y - (cut - edge)) / edge)
}

/** RMS floor: below this the deck is treated as silent (pause rest, track-swap gap). */
export const AUDIBLE_RMS_FLOOR = 0.003
/** Gate opens quickly once real audio is present. */
export const AUDIBLE_ATTACK = 0.045
/** Gate holds through brief gaps, then falls once the deck is actually quiet. */
export const AUDIBLE_RELEASE = 0.26
/** Snap residual gate to rest so a silent word cannot stick half-lit. */
export const AUDIBLE_SETTLE = 0.008

/** Held-open sample: any value above the RMS floor keeps the gate from releasing. */
export const AUDIBLE_HOLD_RMS = AUDIBLE_RMS_FLOOR + AUDIBLE_SETTLE

export type AudibleHold = {
  gate: number
  latched: boolean
  trackId: string | null
}

export type AudibleHoldLive = {
  active: boolean
  playing: boolean
  ready: boolean
  trackId: string | null
}

export const newAudibleHold = (): AudibleHold => ({
  gate: 0,
  latched: false,
  trackId: null
})

const heardLevel = (rms: number) => Number.isFinite(rms) && rms > AUDIBLE_RMS_FLOOR

/**
 * Follow whether a deck is actually audible. Title lights use this so a
 * playing boolean or a cruising platter cannot light the word before sound
 * returns after a brake, pause, or track swap.
 */
export const stepAudibleGate = (gate: number, rms: number, dt: number, snap = false) => {
  const heard = heardLevel(rms)
  const target = heard ? 1 : 0
  const current = Number.isFinite(gate) ? Math.max(0, Math.min(1, gate)) : 0
  if (snap) return target
  const tau = target > current ? AUDIBLE_ATTACK : AUDIBLE_RELEASE
  const next = current + (target - current) * (1 - Math.exp(-Math.max(0, dt) / Math.max(1e-4, tau)))
  if (target <= 0 && next < AUDIBLE_SETTLE) return 0
  return next
}

/**
 * Title-light gate with a per-track hold. Cold start, unpause and track swap
 * stay shut until real audio arrives. After a playing, ready deck has been
 * heard, quiet musical valleys keep the gate open so the wordmark does not
 * collapse and spring a second time. Stop, brake rest, skip-load and a track
 * change clear the hold. Brake wind-down stays latched while the deck is
 * still active, so the word closes with motor * gain rather than a second
 * RMS dip.
 */
export const stepAudibleHold = (
  hold: AudibleHold,
  rms: number,
  dt: number,
  live: AudibleHoldLive,
  snap = false
): AudibleHold => {
  const trackId = live.trackId
  // The first sample adopts the live track id. A later id change is a swap.
  const knownTrack = hold.latched || hold.gate > 0 || hold.trackId !== null
  const trackChanged = knownTrack && hold.trackId !== trackId
  const reset = !live.active || !live.ready || trackChanged
  let latched = reset ? false : hold.latched
  const sampleRms = live.active ? rms : 0
  if (!reset && live.playing && live.ready && heardLevel(sampleRms)) latched = true
  const gateRms = latched && live.active ? Math.max(sampleRms, AUDIBLE_HOLD_RMS) : sampleRms
  const gate = stepAudibleGate(hold.gate, gateRms, dt, snap || !live.active)
  return { gate, latched, trackId }
}

/** Motor envelope times the audible gate. Silence keeps the word plain. */
export const titleLightColor = (motorColor: number, audible: number) => {
  const motor = Number.isFinite(motorColor) ? Math.max(0, Math.min(1, motorColor)) : 0
  const gate = Number.isFinite(audible) ? Math.max(0, Math.min(1, audible)) : 0
  return motor * gate
}

/** Dim unlit upper dots in a packed RGBA wordmark buffer. */
export const dimWordRows = (
  dst: Uint32Array,
  width: number,
  heightPx: number,
  meter: number,
  floor = VOLUME_DIM_FLOOR,
  rows = 23
) => {
  if (!(width > 0) || !(heightPx > 0) || meter >= 0.999) return
  for (let y = 0; y < heightPx; y++) {
    const k = rowBrightness(y, heightPx, meter, floor, rows)
    if (k >= 0.999) continue
    const row = y * width
    for (let x = 0; x < width; x++) {
      const p = dst[row + x]!
      if (!p) continue
      const r = Math.round((p & 255) * k)
      const g = Math.round(((p >> 8) & 255) * k)
      const b = Math.round(((p >> 16) & 255) * k)
      const a = (p >>> 24) & 255
      dst[row + x] = ((a << 24) | (b << 16) | (g << 8) | r) >>> 0
    }
  }
}
