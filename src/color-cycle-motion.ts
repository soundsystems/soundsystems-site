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

/** Height follows the same mixed motor envelope as the colors. */
export const stretchWordmark = (a: number, b: number, position: number, still: boolean, maxStretch: number) => {
  if (still) return 1
  const w = crossfadeWordmark(position)
  return 1 + maxStretch * (w.a * a + w.b * b)
}
