// Slicer beat domain: 8 pads divide 2, 4, 8 or 16 beats. Pure so tests can
// check detents and slice length without the mixer or the audio worklet.

export const SLICE_PADS = 8
export const SLICE_DOMAIN_BEATS = [2, 4, 8, 16] as const
export type SliceDomainBeats = (typeof SLICE_DOMAIN_BEATS)[number]
export const SLICE_DOMAIN_DEFAULT: SliceDomainBeats = 4
export const SLICE_DOMAIN_ANGLE_MIN = -135
export const SLICE_DOMAIN_ANGLE_MAX = 135

const LAST = SLICE_DOMAIN_BEATS.length - 1

export const isSliceDomainBeats = (n: number): n is SliceDomainBeats =>
  (SLICE_DOMAIN_BEATS as readonly number[]).includes(n)

/** Nearest domain step. Ties fall to the shorter domain. */
export const snapSliceDomainBeats = (n: number): SliceDomainBeats => {
  let best: SliceDomainBeats = SLICE_DOMAIN_DEFAULT
  let dist = Infinity
  for (const step of SLICE_DOMAIN_BEATS) {
    const d = Math.abs(step - n)
    if (d < dist) {
      dist = d
      best = step
    }
  }
  return best
}

export const sliceDomainIndex = (beats: number) => SLICE_DOMAIN_BEATS.indexOf(snapSliceDomainBeats(beats))

export const sliceDomainBeatsAt = (index: number): SliceDomainBeats => {
  const i = Math.max(0, Math.min(LAST, Math.round(index)))
  return SLICE_DOMAIN_BEATS[i]!
}

export const stepSliceDomain = (beats: number, dir: number): SliceDomainBeats =>
  sliceDomainBeatsAt(sliceDomainIndex(beats) + Math.sign(dir))

export const sliceDomainAngle = (beats: number) => {
  const i = sliceDomainIndex(beats)
  return SLICE_DOMAIN_ANGLE_MIN + ((SLICE_DOMAIN_ANGLE_MAX - SLICE_DOMAIN_ANGLE_MIN) * i) / LAST
}

/** Snap a knob angle in degrees onto the nearest of the 4 detents. */
export const sliceDomainFromAngle = (deg: number): SliceDomainBeats => {
  const span = SLICE_DOMAIN_ANGLE_MAX - SLICE_DOMAIN_ANGLE_MIN
  const clamped = Math.max(SLICE_DOMAIN_ANGLE_MIN, Math.min(SLICE_DOMAIN_ANGLE_MAX, deg))
  return sliceDomainBeatsAt(((clamped - SLICE_DOMAIN_ANGLE_MIN) / span) * LAST)
}

/** Pointer offset from the dial centre to the same angle space as the knob needle. */
export const pointerAngleDeg = (dx: number, dy: number) => (Math.atan2(dx, -dy) * 180) / Math.PI

/** Seconds per pad: domain beats split across the 8 slicer pads. */
export const sliceSeconds = (beatSeconds: number, domainBeats: number) =>
  (beatSeconds * snapSliceDomainBeats(domainBeats)) / SLICE_PADS

/** Worklet slice length in samples: (beat * domainBeats / 8) * sr. */
export const sliceLenSamples = (beatSeconds: number, domainBeats: number, sampleRate: number) =>
  Math.max(32, sliceSeconds(beatSeconds, domainBeats) * sampleRate)

export const sliceIndexAt = (trackSeconds: number, beatSeconds: number, domainBeats: number) => {
  const slice = sliceSeconds(beatSeconds, domainBeats)
  if (!(slice > 0)) return -1
  return ((Math.floor(trackSeconds / slice) % SLICE_PADS) + SLICE_PADS) % SLICE_PADS
}
