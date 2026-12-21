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
