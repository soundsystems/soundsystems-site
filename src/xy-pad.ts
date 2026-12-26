// XY pad mapping onto the selected mixer FX. Pure so Node tests can check
// every effect without a canvas or an audio graph.

import type { FxType } from "./sound-engine.ts"

export const XY_FX: readonly FxType[] = ["reverb", "flanger", "trans", "roll", "filter"]

/** Same beat steps as the mixer dial, 1/32 beat to 32 beats. */
export const XY_BEATS = [1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8, 16, 32] as const

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

export const xyWet = (y: number) => clamp(y, 0, 1)

export const xyUnit = (x: number) => (clamp(x, -1, 1) + 1) / 2

export type XyFxMap = {
  type: FxType
  wet: number
  seconds: number
  pos: number
  depth: number
  beats: number
}

const beatAt = (u: number) => XY_BEATS[Math.round(u * (XY_BEATS.length - 1))]!

/** Map pad x (-1..1) and y (0..1) onto the selected effect.
 * Y is always intensity / dry-wet. X is the effect's character axis. */
export const mapXyToFx = (type: FxType, x: number, y: number): XyFxMap => {
  const u = xyUnit(x)
  const wet = xyWet(y)
  const beats = beatAt(u)
  switch (type) {
    case "reverb":
      // Left: short room. Right: long tail.
      return { type, wet, seconds: 0.15 + u * u * 6.5, pos: 0, depth: 0.5, beats }
    case "flanger":
      // Left: fast sweep. Right: slow sweep. Wetter also deepens the LFO.
      return { type, wet, seconds: 0.0625 * 32 ** u, pos: 0, depth: 0.2 + 0.8 * wet, beats }
    case "trans":
      // Left: short gate. Right: long gate. Y is gate depth.
      return { type, wet, seconds: beats, pos: 0, depth: wet, beats }
    case "roll":
      // Left: short loop. Right: long loop. Y engages the roll.
      return { type, wet, seconds: beats, pos: 0, depth: wet, beats }
    case "filter":
      // X: low-pass to high-pass around a centre band-pass. Y: dry/wet.
      return { type, wet, seconds: beats, pos: clamp(x, -1, 1), depth: 0.5, beats }
  }
}
