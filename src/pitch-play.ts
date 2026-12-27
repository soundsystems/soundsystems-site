// Serato-style Pitch Play: 8 pads, 3 ranges, integer semitones on the
// existing key-shift dial (a full octave). Cue targeting prefers the selected
// hot cue, then the last used / first set slot, then the deck cue, then
// the playhead, then 0:00.

import { clampKeyShift, formatKeyShift, KEY_SHIFT_MAX, KEY_SHIFT_MIN } from "./key-shift.ts"

export const PITCH_PAD_COUNT = 8
export const HOT_CUE_COUNT = 8

export const PITCH_RANGES = ["down", "mid", "up"] as const
export type PitchRange = (typeof PITCH_RANGES)[number]
export const PITCH_RANGE_DEFAULT: PitchRange = "mid"

/** Pad semitones for each range, Serato DJ Pro 2x4 order: pads 0..3 top row,
 * pads 4..7 bottom row. Higher pitches sit on the top row. All values sit
 * inside the key-shift dial, in 1-semitone steps. */
export const PITCH_PADS: Record<PitchRange, readonly number[]> = {
  down: [-3, -2, -1, 0, -7, -6, -5, -4],
  mid: [0, 1, 2, 3, -4, -3, -2, -1],
  up: [4, 5, 6, 7, 0, 1, 2, 3]
}

export const PITCH_RANGE_LABEL: Record<PitchRange, string> = {
  down: "\u2212",
  mid: "0",
  up: "+"
}

export const isPitchRange = (v: unknown): v is PitchRange =>
  v === "down" || v === "mid" || v === "up"

export const clampPitchSemitone = (n: number) => clampKeyShift(n)

export const pitchPadIndex = (pad: number) => {
  if (!Number.isFinite(pad)) return 0
  return Math.max(0, Math.min(PITCH_PAD_COUNT - 1, Math.round(pad)))
}

export const pitchPadSemitone = (range: PitchRange, pad: number) => {
  const table = PITCH_PADS[isPitchRange(range) ? range : PITCH_RANGE_DEFAULT]
  return clampPitchSemitone(table[pitchPadIndex(pad)] ?? 0)
}

export const pitchPadLabel = (range: PitchRange, pad: number) => formatKeyShift(pitchPadSemitone(range, pad))

export const pitchRootPad = (range: PitchRange) => PITCH_PADS[range].indexOf(0)

export const nextPitchRange = (range: PitchRange): PitchRange => {
  const i = PITCH_RANGES.indexOf(isPitchRange(range) ? range : PITCH_RANGE_DEFAULT)
  return PITCH_RANGES[(i + 1) % PITCH_RANGES.length]!
}

export type HotCueBank = {
  slots: (number | null)[]
  selected: number | null
  lastUsed: number | null
}

export const emptyHotCues = (): HotCueBank => ({
  slots: Array.from({ length: HOT_CUE_COUNT }, () => null),
  selected: null,
  lastUsed: null
})

export const cueSlotIndex = (slot: number) => {
  if (!Number.isFinite(slot)) return 0
  return Math.max(0, Math.min(HOT_CUE_COUNT - 1, Math.round(slot)))
}

const slotTime = (bank: HotCueBank, slot: number | null) => {
  if (slot == null) return null
  const i = cueSlotIndex(slot)
  const t = bank.slots[i]
  return t != null && Number.isFinite(t) ? Math.max(0, t) : null
}

export const firstSetCueSlot = (bank: HotCueBank): number | null => {
  const i = bank.slots.findIndex((t) => t != null && Number.isFinite(t))
  return i < 0 ? null : i
}

/** Selected slot if set, else last used, else the first set slot. */
export const selectPitchCueSlot = (bank: HotCueBank): number | null => {
  if (slotTime(bank, bank.selected) != null) return cueSlotIndex(bank.selected!)
  if (slotTime(bank, bank.lastUsed) != null) return cueSlotIndex(bank.lastUsed!)
  return firstSetCueSlot(bank)
}

export const setHotCue = (bank: HotCueBank, slot: number, seconds: number): HotCueBank => {
  const i = cueSlotIndex(slot)
  const t = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
  const slots = bank.slots.slice()
  slots[i] = t
  return { slots, selected: i, lastUsed: i }
}

/** Drop the locked Pitch Play cue so the next pad tap re-anchors. */
export const clearPitchAnchor = (): HotCueBank => emptyHotCues()

/** Lock Pitch Play to a newly stored deck cue. */
export const lockPitchCue = (seconds: number): HotCueBank =>
  setHotCue(emptyHotCues(), 0, Number.isFinite(seconds) ? Math.max(0, seconds) : 0)

export const pickHotCueSlot = (bank: HotCueBank, slot: number): HotCueBank => {
  const i = cueSlotIndex(slot)
  return { slots: bank.slots.slice(), selected: i, lastUsed: slotTime(bank, i) != null ? i : bank.lastUsed }
}

export type PitchCueSource = "selected" | "last" | "first" | "cue" | "playhead" | "start"

export type PitchCuePick = {
  seconds: number
  slot: number | null
  source: PitchCueSource
}

export const selectPitchCueTime = (input: {
  bank: HotCueBank
  cuePoint: number
  cueSet: boolean
  playhead: number
}): PitchCuePick => {
  const selected = slotTime(input.bank, input.bank.selected)
  if (selected != null) return { seconds: selected, slot: cueSlotIndex(input.bank.selected!), source: "selected" }
  const last = slotTime(input.bank, input.bank.lastUsed)
  if (last != null) return { seconds: last, slot: cueSlotIndex(input.bank.lastUsed!), source: "last" }
  const first = firstSetCueSlot(input.bank)
  if (first != null) return { seconds: slotTime(input.bank, first)!, slot: first, source: "first" }
  if (input.cueSet && Number.isFinite(input.cuePoint)) {
    return { seconds: Math.max(0, input.cuePoint), slot: null, source: "cue" }
  }
  if (Number.isFinite(input.playhead) && input.playhead > 0) {
    return { seconds: input.playhead, slot: null, source: "playhead" }
  }
  return { seconds: 0, slot: null, source: "start" }
}

/** After a fallback hit, remember the origin so later pads jump to the same cue. */
export const rememberPitchCue = (bank: HotCueBank, pick: PitchCuePick): HotCueBank => {
  if (pick.slot != null) {
    const i = cueSlotIndex(pick.slot)
    return { slots: bank.slots.slice(), selected: i, lastUsed: i }
  }
  return setHotCue(bank, bank.selected ?? 0, pick.seconds)
}

export const pitchShiftInRange = (n: number) => n >= KEY_SHIFT_MIN && n <= KEY_SHIFT_MAX
