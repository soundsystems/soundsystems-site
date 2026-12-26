import { DEG_PER_SEC_AT_1X } from "./sound-engine-consts.ts"

/** Map the signed audio/platter velocity to the sweep, and its magnitude at
 * this deck's pitched cruising speed to opacity. Reverse scratches stay
 * bright, but drive the sweep backward. The mixer gain remains independent.
 */
export const deckMotion = (active: boolean, omega: number, pitch: number, gain: number) => {
  if (!active) return { speed: 0, color: 0 }
  const speed = omega / DEG_PER_SEC_AT_1X
  const motor = Math.min(1, Math.abs(speed) / Math.max(0.01, 1 + pitch))
  return { speed, color: motor * Math.min(1, Math.max(0, gain)) }
}

/** The visual layers follow the physical fader position linearly. The audio
 * mixer keeps its existing equal-power curve.
 */
export const crossfadeWordmark = (position: number) => {
  const b = Number.isFinite(position) ? Math.max(0, Math.min(1, position)) : 0.5
  return { a: 1 - b, b }
}

export const WORDMARK_MOBILE_STRETCH = 0.88
export const WORDMARK_DESKTOP_STRETCH = 1.33

/** Play-state zoom of the resting wordmark. Rest stays 1. */
export const WORDMARK_MOBILE_PLAY_SCALE = 1.66
export const WORDMARK_DESKTOP_PLAY_SCALE = 3.33
export const WORDMARK_PLAY_SCALE_PAD = 24

/** Height follows the same mixed motor envelope as the colors. */
export const stretchWordmark = (a: number, b: number, position: number, still: boolean, maxStretch: number) => {
  if (still) return 1
  const w = crossfadeWordmark(position)
  return 1 + maxStretch * (w.a * a + w.b * b)
}

/** Uniform play zoom follows the stronger deck's motor envelope, so pressing
 * play reaches the full size even with the crossfader in the centre. */
export const playScaleWordmark = (a: number, b: number, still: boolean, maxScale: number) => {
  if (still) return 1
  const mix = Math.min(1, Math.max(0, a, b))
  return 1 + (maxScale - 1) * mix
}

/** Keep the scaled mark inside the viewport. Never shrink below rest. */
export const clampPlayScale = (scale: number, width: number, viewport: number, pad = WORDMARK_PLAY_SCALE_PAD) => {
  if (!(scale > 1) || !(width > 0) || !(viewport > 0)) return scale
  const maxFit = Math.max(1, (viewport - 2 * pad) / width)
  return Math.min(scale, maxFit)
}

/** Horizontal shift that keeps a center-scaled box inside the padded viewport. */
export const playScaleShiftX = (left: number, width: number, scale: number, viewport: number, pad = WORDMARK_PLAY_SCALE_PAD) => {
  if (!(scale > 1) || !(width > 0) || !(viewport > 0)) return 0
  const scaled = width * scale
  const visualLeft = left + width / 2 - scaled / 2
  const visualRight = visualLeft + scaled
  let shift = 0
  if (visualLeft < pad) shift += pad - visualLeft
  if (visualRight + shift > viewport - pad) shift += viewport - pad - (visualRight + shift)
  return shift
}
