// XY pad mapping onto the selected mixer FX. Pure so Node tests can check
// every effect without a canvas or an audio graph.

import type { FxType } from "./sound-engine.ts"

export const XY_FX: readonly FxType[] = ["reverb", "flanger", "trans", "roll", "filter"]

/** XY pad trans chops: fast stutter on the left, slower rhythmic gate on the right. */
export const TRANS_XY_BEATS = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2] as const

/** XY pad roll sizes: skip the 1/32 buzz and the multi-bar 8/16/32 loops. */
export const ROLL_XY_BEATS = [1 / 8, 1 / 4, 1 / 2, 1, 2, 4] as const

/** Quantized reverb tails so dragging X does not rebuild the impulse every frame. */
export const XY_REVERB_TAILS = [0.2, 0.32, 0.48, 0.7, 1, 1.45, 2.05, 2.85, 3.9, 5.1, 6.5] as const

/** Flanger LFO period: left is a fast sweep, right is a slow sweep. */
export const XY_FLANGER_FAST = 0.1
export const XY_FLANGER_SLOW = 4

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

const beatAt = (steps: readonly number[], u: number) => steps[Math.round(u * (steps.length - 1))]!

/** Closest step index, used when a knob takes the pad's rate back. */
export const nearestBeatIndex = (beats: number, steps: readonly number[]) => {
  let best = 0
  let dist = Infinity
  for (let i = 0; i < steps.length; i++) {
    const d = Math.abs(steps[i]! - beats)
    if (d < dist) {
      dist = d
      best = i
    }
  }
  return best
}

export type FxDriver = "pad" | "knobs"

/** Who currently owns amount, rate, and filter position. */
export const fxDriver = (padActive: boolean): FxDriver => (padActive ? "pad" : "knobs")

/** A wet / beat / pos knob move always returns FX to the knobs. */
export const knobAdjustTakesFx = (padActive: boolean) => ({
  driver: "knobs" as const,
  releasePad: padActive
})

/** Touching the pad again gives it the FX parameters. */
export const padTouchTakesFx = () => ({
  driver: "pad" as const,
  releasePad: false
})

/** Pad wet wins while the pad is held or latched, even if the FX on switch is off. */
export const xyPadLiveWet = (fxOn: boolean, padWet: number | null, knobWet: number) =>
  padWet !== null ? padWet : fxOn ? knobWet : 0

/** Map pad x (-1..1) and y (0..1) onto the selected effect.
 * Y is always intensity / dry-wet. X is the effect's character axis. */
export const mapXyToFx = (type: FxType, x: number, y: number): XyFxMap => {
  const u = xyUnit(x)
  const wet = xyWet(y)
  switch (type) {
    case "reverb": {
      // Left: short room. Right: long tail. Quantized so X drags stay glitch-free.
      const seconds = beatAt(XY_REVERB_TAILS, u)
      return { type, wet, seconds, pos: 0, depth: 0.5, beats: seconds }
    }
    case "flanger": {
      // Left: fast sweep. Right: slow sweep. Y is wet and LFO depth together.
      const seconds = XY_FLANGER_FAST * (XY_FLANGER_SLOW / XY_FLANGER_FAST) ** u
      return { type, wet, seconds, pos: 0, depth: wet, beats: seconds }
    }
    case "trans": {
      // Left: 1/16 stutter. Right: 2-beat gate. Y is gate depth across the full pad.
      const transBeats = beatAt(TRANS_XY_BEATS, u)
      return { type, wet, seconds: transBeats, pos: 0, depth: wet, beats: transBeats }
    }
    case "roll": {
      // Left: 1/8 roll. Right: 4-beat roll. Y engages the roll.
      const rollBeats = beatAt(ROLL_XY_BEATS, u)
      return { type, wet, seconds: rollBeats, pos: 0, depth: wet, beats: rollBeats }
    }
    case "filter":
      // X: low-pass to high-pass around a centre band-pass. Y: dry/wet.
      return { type, wet, seconds: 1, pos: clamp(x, -1, 1), depth: 0.5, beats: 1 }
  }
}
