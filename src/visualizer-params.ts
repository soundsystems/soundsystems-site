// Audio -> uniform mapping for the sndsys vgpu visualizer.
// Pure TS, no DOM and no GPU, so the browser loop and the headless Node
// renderer share exactly the same packing. Band edges and the tanh lift
// come from phosphor-levels.ts; beat phase uses the same helper.

import { BANDS, bandLevel, beatPhase } from "./phosphor-levels.ts"

export { BANDS, bandLevel, beatPhase }

export type DeckBands = {
  sub: number
  bass: number
  lowMid: number
  mid: number
  highMid: number
  presence: number
  air: number
  /** overall deck level 0..1 (post up-fader, pre crossfader) */
  level: number
}

export type Tint = readonly [number, number, number, number]

export type VisualizerState = {
  deckA: DeckBands
  deckB: DeckBands
  /** crossfader, 0 = all A, 0.5 = both open, 1 = all B (engine setXfade) */
  crossfader: number
  /** beat phase 0..1 of the master deck (phosphor-levels beatPhase) */
  beatPhase: number
  bpm: number
  /** seconds */
  time: number
  reducedMotion: boolean
  /** device pixel ratio the dither grid locks to */
  dpr: number
  tintA?: Tint
  tintB?: Tint
}

export type DeckView = {
  /** 0 = Deck A, 1 = Deck B */
  deck: 0 | 1
  /** platter spin in turns, follows --cd-spin */
  spin: number
  /** label radius as a fraction of the disc radius */
  label: number
}

export type VisualizerParams = {
  resolution: [number, number]
  time: number
  reduced: number
  deckA: [number, number, number, number]
  deckA2: [number, number, number, number]
  deckB: [number, number, number, number]
  deckB2: [number, number, number, number]
  mix: [number, number, number, number]
  tintA: [number, number, number, number]
  tintB: [number, number, number, number]
  deck: [number, number, number, number]
}

export const LABEL_A = 0.74
export const LABEL_B = 0.38

const LEVEL_DIV = 4.2
const NEUTRAL_TINT: Tint = [1, 1, 1, 0]

export const silentDeck = (): DeckBands => ({
  sub: 0,
  bass: 0,
  lowMid: 0,
  mid: 0,
  highMid: 0,
  presence: 0,
  air: 0,
  level: 0
})

const deckLevel = (b: readonly number[]) =>
  Math.min(1, (b[0]! + b[1]! + b[2]! + b[3]! + b[4]! + b[5]! + b[6]!) / LEVEL_DIV)

/** Byte FFT (analyser.getByteFrequencyData) -> 7 phosphor bands + level. */
export const bandsFromFft = (
  freq: Uint8Array,
  sampleRate: number,
  fftSize: number,
  level?: number
): DeckBands => {
  const b = BANDS.map(([lo, hi]) => bandLevel(freq, sampleRate, fftSize, lo, hi))
  return {
    sub: b[0]!,
    bass: b[1]!,
    lowMid: b[2]!,
    mid: b[3]!,
    highMid: b[4]!,
    presence: b[5]!,
    air: b[6]!,
    level: level ?? deckLevel(b)
  }
}

const deckPair = (d: DeckBands): [[number, number, number, number], [number, number, number, number]] => [
  [d.sub, d.bass, d.lowMid, d.mid],
  [d.highMid, d.presence, d.air, d.level]
]

const tintOf = (t: Tint | undefined): [number, number, number, number] => {
  const src = t ?? NEUTRAL_TINT
  return [src[0], src[1], src[2], src[3]]
}

const wrapTurn = (spin: number) => {
  const t = spin % 1
  return t < 0 ? t + 1 : t
}

/** Uniform object for vgpu effect.set({ params }). Same layout in browser and Node. */
export const paramsFor = (
  s: VisualizerState,
  width: number,
  height: number,
  view: DeckView = { deck: 0, spin: 0, label: LABEL_A }
): VisualizerParams => {
  const [deckA, deckA2] = deckPair(s.deckA)
  const [deckB, deckB2] = deckPair(s.deckB)
  return {
    resolution: [width, height],
    time: s.reducedMotion ? 0 : s.time,
    reduced: s.reducedMotion ? 1 : 0,
    deckA,
    deckA2,
    deckB,
    deckB2,
    mix: [s.crossfader, s.beatPhase, s.bpm, s.dpr],
    tintA: tintOf(s.tintA),
    tintB: tintOf(s.tintB),
    deck: [view.deck, wrapTurn(view.spin), view.label, 0]
  }
}

export const deckEnergy = (d: DeckBands) =>
  d.sub + d.bass + d.lowMid + d.mid + d.highMid + d.presence + d.air + d.level
