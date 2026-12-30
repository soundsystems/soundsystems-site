// Two-deck controls, loaded lazily once the playlist has tracks (player.ts).
// Deck A is the big disc (top record), deck B the small one (bottom record):
// two independent decks, each with its own track, platter and pitch fader.
// Outside the drawer: the beat tools (aim, skip back / forward, jump size and
// the instant doubles). The mixer drawer (a native <dialog> bottom sheet, see
// MixerDrawer in App.ts) holds, per channel, an up-fader (volume before the
// crossfader), the pitch fader, a filter knob and a brake knob; one shared FX
// block (type, dry/wet, step, filter position, on/off); rec, play, previous track, the
// 33/66 range (per deck beside the pitch fader on wide screens, shared in the
// tools row below 64rem), per-deck pitch sync, and beat sync;
// and the crossfader along the bottom.

import { syncCoverTint } from "./color-cycle-art.ts"
import { beginWaveformDrag, endWaveformDrag, moveWaveformDrag, nudgePlatter, onPlatterTouch, type Deck } from "./cd-drag.ts"
import { deckMoved } from "./deck-moves.ts"
import { DEG_PER_SEC_AT_1X } from "./sound-engine-consts.ts"
import { readText, setText } from "./roll.ts"
import {
  bpmIsManual,
  BRAKE_DEFAULT,
  brakeSeconds,
  currentBpm,
  currentKey,
  cueHoldEnd,
  cueHoldStart,
  cueWasSet,
  getCuePoint,
  getKeyShift,
  heardKey,
  seekPlayhead,
  settleWaveformDrag,
  setKeyShift,
  deckCruise,
  gridOffset,
  currentTrack,
  doubleDeck,
  getActive,
  getBrake,
  getKeyLock,
  getMode300,
  getPitch,
  getSlip,
  isPlaying,
  mixChanged,
  onPlayerChange,
  playDeck,
  stepDeck,
  setActive,
  setBrake,
  setKeyLock,
  setSlip,
  setPitch,
  stemSolo,
  stemTap,
  stemView,
  syncDeck,
  trackReady,
  type StemKind
} from "./player.ts"
import { getEngine, onSoundChange } from "./sound.ts"
import { installMidi, type MidiHost } from "./midi.ts"
import { modalDialogOpen, PITCH_STEP_PCT, type HotkeyAction } from "./serato-hotkeys.ts"
import { STEM_DOUBLE_MS, STEM_HOLD_MS, stemHoldStillActive, stemMovedTooFar, stemReleaseAction } from "./stem-press.ts"
import { CHIP_MUTE_FADE_S, chipMuteLabel, chipMuteTitle, chipTap } from "./chip-mute.ts"
import {
  clampKeyShift,
  formatKeyShift,
  heardCamelot,
  KEY_SHIFT_DEFAULT,
  KEY_SHIFT_MAX,
  KEY_SHIFT_MIN,
  keyShiftAngle
} from "./key-shift.ts"
import {
  formatTrimDb,
  snapTrimPos,
  TRIM_DB_MAX,
  TRIM_DB_MIN,
  TRIM_POS_DEFAULT,
  TRIM_POS_MAX,
  TRIM_POS_MIN,
  trimMidiToPos,
  trimPosToDb
} from "./trim.ts"
import {
  clearPitchAnchor,
  emptyHotCues,
  isPitchRange,
  lockPitchCue,
  PITCH_RANGE_DEFAULT,
  pitchPadLabel,
  pitchPadSemitone,
  rememberPitchCue,
  selectPitchCueTime,
  type HotCueBank,
  type PitchRange
} from "./pitch-play.ts"
import { holdPhosphor, installPhosphor, setXyPadHandler, yieldXyPad } from "./phosphor.ts"
import { mapXyToFx, nearestBeatIndex, xyPadLiveWet } from "./xy-pad.ts"
import {
  beatIntervalWord,
  cycleBeatInterval,
  selectedBeatInterval,
  selectedBeatLabel
} from "./beat-interval.ts"
import { holdScope, installScope } from "./scope.ts"
import {
  SLICE_DOMAIN_DEFAULT,
  pointerAngleDeg,
  sliceDomainAngle,
  sliceDomainFromAngle,
  sliceDomainIndex,
  sliceSeconds,
  snapSliceDomainBeats,
  stepSliceDomain,
  type SliceDomainBeats
} from "./slice-domain.ts"
import {
  clampPitchPct,
  pitchSyncRange,
  pitchSyncTap,
  startPitchGlide,
  type DeckId
} from "./pitch-sync.ts"

// Stacked waveforms live with the tempo readout. On phones they take no space
// there; while the sheet is open they sit in .dj-waves-slot, above the controls.
// Same node the whole time (the draw loop follows it). Not a glide: it is
// hidden on the phone page, so it just appears with the sheet.
let refreshWave = () => {}
const parkWaves = (where: "sheet" | "home") => {
  const el = document.querySelector<HTMLElement>(".dj-waves")
  if (!el) return
  if (where === "sheet") {
    const slot = document.querySelector(".dj-waves-slot")
    if (slot && el.parentElement !== slot) slot.appendChild(el)
  } else {
    const tempo = document.querySelector(".cd-readouts .dj-tempo")
    if (tempo && el.nextElementSibling !== tempo) tempo.before(el)
  }
  refreshWave()
}
import type { FxType } from "./sound-engine.ts"

const RANGES = [33, 66] as const // pitch fader range, +/- percent
const DETENT = 0.3 // snap to 0 within this many percent
// Power-of-two beat steps, 1/32 beat to 32 beats.
const BEATS = [
  { v: 1 / 32, label: "1/32" },
  { v: 1 / 16, label: "1/16" },
  { v: 1 / 8, label: "1/8" },
  { v: 1 / 4, label: "1/4" },
  { v: 1 / 2, label: "1/2" },
  { v: 1, label: "1" },
  { v: 2, label: "2" },
  { v: 4, label: "4" },
  { v: 8, label: "8" },
  { v: 16, label: "16" },
  { v: 32, label: "32" }
] as const
// Each deck has its own pitch fader range. The shared 33/66 button in the
// mixer tools row toggles the selected (last touched / chip-selected) deck.
// On wide screens each channel also has its own 33/66 beside the pitch fader.
const rangeIx: Record<Deck, number> = { a: 0, b: 0 }
const range = (d: Deck) => RANGES[rangeIx[d]]
const other = (d: Deck): Deck => (d === "a" ? "b" : "a")
const clampPct = (d: Deck, pct: number) => Math.max(-range(d), Math.min(range(d), pct))
let fxType: FxType = "reverb"
let fxWet = 0 // percent (depth for trans and roll)
let fxBeat = 5 // index into BEATS (1 beat)
let fxPos = 0 // filter FX position, -100 (low-pass side) .. 100 (high-pass side), 0 = band-pass
let fxOn = true // master FX switch (keeps the dry/wet and type while off)
let fxSecOverride: number | null = null
let fxDepth = 0.5
/** Live XY pad override. Null when the pad is idle, so the knobs own the FX. */
let padHold: { x: number; y: number } | null = null
const PAD_BPM = 110
const vol: Record<Deck, number> = { a: 1, b: 1 } // up-faders, 0..1
const muted: Record<Deck, boolean> = { a: false, b: false } // chip mute, independent of vol
const chanFilter: Record<Deck, number> = { a: 0, b: 0 } // -100 (low-pass) .. 100 (high-pass), 0 = off
const chanTrim: Record<Deck, number> = { a: TRIM_POS_DEFAULT, b: TRIM_POS_DEFAULT } // knob travel, 0 = 0 dB
const pendingChanTrim: Record<Deck, number | undefined> = { a: undefined, b: undefined }
let chanTrimRaf = 0
let linked = false // pitch link: moving one pitch fader moves the other
let syncLead: Deck | null = null // deck the follower matched when pitch sync locked
let xf = 0.5
let installed = false
let seenMode300 = false
let pitchGlideCancel: (() => void) | null = null

// ---- pad layers ----------------------------------------------------------
// One chip cycles what the FX block shows: the effect dials, hold-to-roll pads,
// slice pads, or Pitch Play. It only swaps what is visible. Audio is never
// touched by a mode change: a latched FX keeps running with its settings, a
// held roll keeps rolling, and the dials always read the live values.
type PadMode = "fx" | "roll" | "slice" | "pitch"
const MODES: readonly PadMode[] = ["fx", "roll", "slice", "pitch"]
let padMode: PadMode = "fx"
let pitchRange: PitchRange = PITCH_RANGE_DEFAULT
const hotCues: Record<Deck, HotCueBank> = { a: emptyHotCues(), b: emptyHotCues() }
const hotCueTrack: Record<Deck, string | null> = { a: null, b: null }
const pitchCueMark: Record<Deck, string | null> = { a: null, b: null }
const ROLL_BEATS = [1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4] as const
let rollHold: { id: number; deck: Deck; pad: number } | null = null
let keyRoll: { deck: Deck; pad: number } | null = null
let sliceDomain: SliceDomainBeats = SLICE_DOMAIN_DEFAULT
/** Seconds per beat in track time (the pitch fader moves the clock, not the grid).
 * Beats count from the track's first downbeat (gridOffset). */
const beatSeconds = (d: Deck) => 60 / (currentBpm(d) || 120)
const fxLive = () => {
  if (padHold) return mapXyToFx(fxType, padHold.x, padHold.y).wet > 0
  return fxOn && fxWet > 0
}

const syncModes = () => {
  document.querySelectorAll<HTMLElement>(".mixer-fx").forEach((fx) => {
    fx.dataset.mode = padMode
    fx.querySelectorAll<HTMLElement>(".mixer-layer").forEach((l) => {
      const off = l.dataset.layer !== padMode
      l.toggleAttribute("inert", off)
      l.setAttribute("aria-hidden", off ? "true" : "false")
    })
    const on = fx.querySelector<HTMLElement>(".dj-fx-on")
    on?.toggleAttribute("inert", padMode !== "fx")
    const dial = fx.querySelector<HTMLElement>(".dj-slice-dial")
    if (dial) {
      const off = padMode !== "slice"
      dial.toggleAttribute("inert", off)
      dial.setAttribute("aria-hidden", off ? "true" : "false")
      dial.tabIndex = off ? -1 : 0
    }
    const range = fx.querySelector<HTMLElement>(".dj-pitch-range")
    if (range) {
      const off = padMode !== "pitch"
      range.toggleAttribute("inert", off)
      range.setAttribute("aria-hidden", off ? "true" : "false")
      range.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
        b.tabIndex = off ? -1 : 0
        if (b.dataset.range) b.setAttribute("aria-pressed", b.dataset.range === pitchRange ? "true" : "false")
      })
    }
    const fd = fx.querySelector<HTMLElement>(".dj-fx-deck")
    if (fd) {
      fd.dataset.deck = fxDeck
      const name = (d: FxDeck) => (d === "both" ? "A and B" : d.toUpperCase())
      const label = "Effect on deck" + (fxDeck === "both" ? "s " : " ") + name(fxDeck) + ". Tap for " + name(nextFxDeck(fxDeck))
      if (fd.getAttribute("aria-label") !== label) fd.setAttribute("aria-label", label)
    }
    const chip = fx.querySelector<HTMLElement>(".dj-mode")
    if (chip) {
      const next = MODES[(MODES.indexOf(padMode) + 1) % MODES.length]
      chip.dataset.mode = padMode
      const live = padMode !== "fx" && fxLive()
      chip.dataset.live = live ? "true" : "false"
      const label = `Pad mode: ${padMode}${live ? ", effect running" : ""}. Tap for ${next}`
      if (chip.getAttribute("aria-label") !== label) chip.setAttribute("aria-label", label)
    }
  })
}

const markRollPad = (i: number | null) => {
  document.querySelectorAll<HTMLElement>('.dj-pad[data-layer="roll"]').forEach((el) => {
    el.setAttribute("aria-pressed", String(Number(el.dataset.pad) === i))
  })
}
const rollStart = (id: number, deck: Deck, pad: number) => {
  rollHold = { id, deck, pad }
  getEngine()?.roll(deck, true, ROLL_BEATS[pad] * beatSeconds(deck))
  markRollPad(pad)
  deckMoved({ kind: "loop", deck, beats: ROLL_BEATS[pad] })
}
const rollEnd = () => {
  if (!rollHold) return
  getEngine()?.roll(rollHold.deck, false, 0)
  deckMoved({ kind: "loop", deck: rollHold.deck, beats: 0 })
  rollHold = null
  keyRoll = null
  markRollPad(null)
}
const sliceHit = (deck: Deck, i: number, el?: HTMLElement | null) => {
  getEngine()?.slice(deck, i, beatSeconds(deck), sliceDomain)
  if (el && !reduceMotion.matches) {
    el.classList.add("is-hit")
    window.setTimeout(() => el.classList.remove("is-hit"), 160)
  }
}

// Slicer light: one pad is lit for the slice that is playing now, and steps
// along as the track runs through the domain (8 slices, same grid as the
// slice jump). It reads the audible playhead the engine reports, so while a
// slice is being replayed the light sits on that slice. Reduced motion keeps
// the light itself (it is a position, not an animation) but drops the fade
// and the tap flash.
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)")
let sliceLit = -1
let sliceRaf = 0
const sliceTick = () => {
  sliceRaf = 0
  if (padMode !== "slice") {
    setSliceLit(-1)
    return
  }
  const d = getActive()
  const e = getEngine()
  let lit = -1
  if (e && trackReady(d) && currentBpm(d)) {
    const t = e.trackTime(d) - gridOffset(d)
    const slice = sliceSeconds(beatSeconds(d), sliceDomain)
    lit = ((Math.floor(t / slice) % 8) + 8) % 8
  }
  setSliceLit(lit)
  sliceRaf = requestAnimationFrame(sliceTick)
}
const setSliceLit = (i: number) => {
  if (i === sliceLit) return
  sliceLit = i
  document.querySelectorAll<HTMLElement>('.dj-pad[data-layer="slice"]').forEach((el) => {
    el.classList.toggle("is-now", Number(el.dataset.pad) === i)
  })
}
const watchSlice = () => {
  if (padMode === "slice" && !sliceRaf) sliceRaf = requestAnimationFrame(sliceTick)
}

const resetHotCuesIfTrackChanged = (d: Deck) => {
  const id = currentTrack(d)?.id ?? null
  if (hotCueTrack[d] === id) return
  hotCueTrack[d] = id
  hotCues[d] = emptyHotCues()
  pitchCueMark[d] = null
}

const pitchCueStamp = (d: Deck) =>
  `${currentTrack(d)?.id ?? ""}:${cueWasSet(d) ? "1" : "0"}:${getCuePoint(d)}`

const syncPitchCueAnchor = (d: Deck) => {
  resetHotCuesIfTrackChanged(d)
  const stamp = pitchCueStamp(d)
  const prev = pitchCueMark[d]
  pitchCueMark[d] = stamp
  if (prev == null || prev === stamp) return
  if (cueWasSet(d)) hotCues[d] = lockPitchCue(getCuePoint(d))
}

const syncPitchPads = () => {
  const shift = getKeyShift(getActive())
  document.querySelectorAll<HTMLElement>('.dj-pad[data-layer="pitch"]').forEach((el) => {
    const i = Number(el.dataset.pad) || 0
    const semis = pitchPadSemitone(pitchRange, i)
    const label = pitchPadLabel(pitchRange, i)
    if (el.textContent !== label) el.textContent = label
    el.dataset.shift = String(semis)
    el.classList.toggle("is-root", semis === 0)
    el.setAttribute("aria-pressed", String(semis === shift))
    const aria = `Pitch Play ${label} semitones`
    if (el.getAttribute("aria-label") !== aria) el.setAttribute("aria-label", aria)
    el.title = `pitch ${label}`
  })
}

const setPitchPlayRange = (range: PitchRange) => {
  pitchRange = range
  syncPitchPads()
}

const resetPitchPlay = () => {
  const deck = getActive()
  hotCues[deck] = clearPitchAnchor()
  setKeyShift(deck, KEY_SHIFT_DEFAULT)
  setPitchPlayRange(PITCH_RANGE_DEFAULT)
}

const pitchHit = (deck: Deck, pad: number, el?: HTMLElement | null) => {
  if (!currentTrack(deck)) return
  syncPitchCueAnchor(deck)
  const pick = selectPitchCueTime({
    bank: hotCues[deck],
    cuePoint: getCuePoint(deck),
    cueSet: cueWasSet(deck),
    playhead: getEngine()?.trackTime(deck) ?? 0
  })
  hotCues[deck] = rememberPitchCue(hotCues[deck], pick)
  const semis = pitchPadSemitone(pitchRange, pad)
  // Key shift always stretches, so tempo stays locked while pitch moves.
  setKeyShift(deck, semis)
  seekPlayhead(deck, pick.seconds)
  deckMoved({ kind: "cue", deck })
  if (!isPlaying(deck)) playDeck(deck)
  if (el && !reduceMotion.matches) {
    el.classList.add("is-hit")
    window.setTimeout(() => el.classList.remove("is-hit"), 160)
  }
  sync()
}

const setSliceDomain = (beats: number) => {
  sliceDomain = snapSliceDomainBeats(beats)
  syncSliceDomain()
}

const syncSliceDomain = () => {
  const shown = `${sliceDomain}b`
  const angle = `${sliceDomainAngle(sliceDomain)}deg`
  const ix = sliceDomainIndex(sliceDomain)
  document.querySelectorAll<HTMLElement>(".dj-slice-dial").forEach((el) => {
    el.style.setProperty("--knob", angle)
    el.setAttribute("aria-valuenow", String(sliceDomain))
    el.setAttribute("aria-valuetext", `${sliceDomain} beats`)
    const val = el.parentElement?.querySelector(".dj-knob-val")
    if (val && val.textContent !== shown) val.textContent = shown
    el.querySelectorAll<HTMLElement>(".dj-slice-tick").forEach((tick, i) => {
      tick.classList.toggle("is-on", i === ix)
    })
  })
}

/** Seconds per jump at the current BPM and interval (pitch not included:
 * the jump is in track time, which is what stays on the beat grid). */
export const jumpSeconds = () => {
  const bpm = currentBpm(getActive())
  return bpm ? (60 / bpm) * selectedBeatInterval() : 0
}

// Fader position x in [-1, 1] <-> pitch in percent: pct = R * sign(x) * x^2,
// so the middle of the fader is fine-grained and the ends are fast.
const posToPct = (d: Deck, x: number) => {
  const r = range(d)
  const v = Math.round(r * Math.sign(x) * x * x * 10) / 10
  return Math.abs(v) < DETENT ? 0 : Math.max(-r, Math.min(r, v))
}
const pctToPos = (d: Deck, pct: number) => Math.sign(pct) * Math.sqrt(Math.min(1, Math.abs(pct) / range(d)))

/** Step length in seconds at the playing tempo (deck A, or B when the
 * crossfader is on B's side). Falls back to 120 BPM. */
export const fxSeconds = () => {
  let d: Deck = xf > 0.5 ? "b" : "a"
  if (!isPlaying(d) && isPlaying(d === "a" ? "b" : "a")) d = d === "a" ? "b" : "a"
  const bpm = (currentBpm(d) || 120) * deckCruise(d)
  return (BEATS[fxBeat].v * 60) / bpm
}
// The filter FX keeps its cutoff still on the first (shortest) step; the rest
// make it wobble in time with the step.
const filterWobbles = () => fxType === "filter" && fxBeat > 0
// Which decks the FX are on: the fx deck chip (a+b, a, b) and set_fx deck.
export type FxDeck = "a" | "b" | "both"
let fxDeck: FxDeck = "both"
const padMap = () => (padHold ? mapXyToFx(fxType, padHold.x, padHold.y) : null)
const padBeatSeconds = (d: Deck, beats: number) => (beats * 60) / (currentBpm(d) || PAD_BPM)
const BEAT_STEPS = BEATS.map((b) => b.v)
const beatIndexFromPad = (pad: NonNullable<ReturnType<typeof padMap>>) => {
  if (fxType === "trans" || fxType === "roll") return nearestBeatIndex(pad.beats, BEAT_STEPS)
  if (fxType === "reverb" || fxType === "flanger") {
    let d: Deck = xf > 0.5 ? "b" : "a"
    if (!isPlaying(d) && isPlaying(d === "a" ? "b" : "a")) d = d === "a" ? "b" : "a"
    const bpm = (currentBpm(d) || 120) * deckCruise(d)
    return nearestBeatIndex((pad.seconds * bpm) / 60, BEAT_STEPS)
  }
  return fxBeat
}
const liveWetPct = () => {
  const pad = padMap()
  return pad ? Math.round(pad.wet * 100) : fxWet
}
const liveBeatIx = () => {
  const pad = padMap()
  return pad ? beatIndexFromPad(pad) : fxBeat
}
const livePos = () => {
  const pad = padMap()
  if (!(pad && fxType === "filter")) return fxPos
  const pct = Math.round(pad.pos * 100)
  return Math.abs(pct) < 4 ? 0 : pct
}
/** Copy the heard pad values onto the knobs, then let the pad animate off. */
const takeFxFromPad = (changed: "wet" | "beat" | "pos") => {
  const pad = padMap()
  if (!pad) return
  fxWet = Math.round(pad.wet * 100)
  fxDepth = pad.depth
  if (fxType === "filter") {
    const pct = Math.round(pad.pos * 100)
    fxPos = Math.abs(pct) < 4 ? 0 : pct
  } else if (fxType === "trans" || fxType === "roll") {
    fxBeat = nearestBeatIndex(pad.beats, BEAT_STEPS)
    fxSecOverride = null
  } else {
    fxBeat = beatIndexFromPad(pad)
    fxSecOverride = changed === "beat" ? null : pad.seconds
  }
  padHold = null
  yieldXyPad()
}
const applyFx = () => {
  const e = getEngine()
  if (!e) return
  // The pad no longer owns a private master filter. Keep that path bypassed
  // so a previous filter sweep cannot stick after the selected FX changes.
  e.setMasterFilter(0, 0.5)
  const pad = padMap()
  const beats = pad && (fxType === "trans" || fxType === "roll") ? pad.beats : BEATS[fxBeat].v
  e.setFx({
    type: fxType,
    wet: xyPadLiveWet(fxOn, pad ? pad.wet : null, fxWet / 100),
    seconds: pad && (fxType === "reverb" || fxType === "flanger") ? pad.seconds : (fxSecOverride ?? fxSeconds()),
    depth: pad ? pad.depth : fxDepth,
    // trans and roll run in each deck, on that deck's own beat grid (track time)
    steps: {
      a: pad && (fxType === "trans" || fxType === "roll") ? padBeatSeconds("a", beats) : (BEATS[fxBeat].v * 60) / (currentBpm("a") || PAD_BPM),
      b: pad && (fxType === "trans" || fxType === "roll") ? padBeatSeconds("b", beats) : (BEATS[fxBeat].v * 60) / (currentBpm("b") || PAD_BPM)
    },
    pos: pad && fxType === "filter" ? pad.pos : fxPos / 100,
    wobble: pad && fxType === "filter" ? false : filterWobbles(),
    decks: { a: fxDeck !== "b", b: fxDeck !== "a" }
  })
}
/** Drive the selected FX from the XY pad. `active` false restores the knobs. */
export const setXyPad = (x: number, y: number, active: boolean) => {
  padHold = active ? { x, y } : null
  applyFx()
  const mapped = padMap()
  document.querySelectorAll<HTMLElement>(".dj-xy").forEach((el) => {
    el.dataset.fx = fxType
    el.dataset.on = padHold ? "true" : "false"
    if (mapped) {
      el.dataset.wet = mapped.wet.toFixed(3)
      el.dataset.beats = String(mapped.beats)
      el.dataset.pos = mapped.pos.toFixed(3)
      el.dataset.seconds = mapped.seconds.toFixed(3)
    } else {
      delete el.dataset.wet
      delete el.dataset.beats
      delete el.dataset.pos
      delete el.dataset.seconds
    }
  })
  sync()
}
export const getFxDeck = () => fxDeck
const nextFxDeck = (d: FxDeck): FxDeck => (d === "both" ? "a" : d === "a" ? "b" : "both")
export const setFxDeck = (d: FxDeck) => {
  fxDeck = d
  applyFx()
}
const flushChanTrim = () => {
  chanTrimRaf = 0
  const e = getEngine()
  if (!e) return
  for (const d of ["a", "b"] as const) {
    const db = pendingChanTrim[d]
    if (db === undefined) continue
    pendingChanTrim[d] = undefined
    e.setChannelTrim(d, db)
  }
}

const queueChanTrim = (d: Deck, db: number) => {
  pendingChanTrim[d] = db
  if (chanTrimRaf) return
  chanTrimRaf = requestAnimationFrame(flushChanTrim)
}

const applyChanTrimNow = (d: Deck, db: number) => {
  pendingChanTrim[d] = undefined
  getEngine()?.setChannelTrim(d, db)
}

const applyMixer = () => {
  const e = getEngine()
  if (!e) return
  e.setXfade(xf)
  mixChanged()
  if (chanTrimRaf) {
    cancelAnimationFrame(chanTrimRaf)
    chanTrimRaf = 0
  }
  for (const d of ["a", "b"] as const) {
    e.setVolume(d, vol[d])
    e.setMute(d, muted[d], muted[d] ? CHIP_MUTE_FADE_S : 0)
    e.setChannelFilter(d, chanFilter[d] / 100)
    applyChanTrimNow(d, trimPosToDb(chanTrim[d]))
  }
  applyFx()
}

// Mirrors the clamps in sound-engine.ts setFx, so the readout matches what
// is heard: flanger LFO period 1/16 s to 64 s, reverb decay 0.12 s to 32 s.
const effectiveFxSeconds = (sec: number) =>
  fxType === "reverb" ? Math.max(0.12, Math.min(32, sec)) : Math.max(1 / 16, Math.min(64, sec))
const fmtFxSeconds = (sec: number) => (sec < 1 ? `${Math.round(sec * 1000)} ms` : `${sec.toFixed(sec < 10 ? 2 : 1)} s`)
let fxTimer = 0
const applyFxSoon = () => {
  window.clearTimeout(fxTimer)
  fxTimer = window.setTimeout(applyFx, 120)
}

const fmtPct = (p: number) => `${p > 0 ? "+" : p < 0 ? "\u2212" : "\u00b1"}${Math.abs(p * 100).toFixed(1)}%`

// ---- knobs -------------------------------------------------------------
// One table drives every dial: value range, drag sensitivity, readout and the
// thing it controls. Centre-detent dials (filters, FX position) snap to 0.
type Knob = {
  min: number
  max: number
  def: number
  /** value change per pixel of vertical drag */
  perPx: number
  step: number
  big: number
  get: () => number
  set: (v: number) => void
  show: () => string
  say: () => string
  /** centre dead zone (bipolar dials): keys step across it */
  dead?: boolean
}
const DEAD = 4 // percent, centre dead zone of the bipolar dials
const snap0 = (v: number) => (Math.abs(v) < DEAD ? 0 : v)
const bipolar = (v: number) => {
  const m = Math.round(Math.abs(v))
  return v === 0 ? "off" : `${v < 0 ? "lp" : "hp"} ${m}`
}
const brakeText = (d: Deck) => {
  const t = brakeSeconds(getBrake(d))
  return t === 0 ? "cut" : `${t.toFixed(1)}s`
}
const KNOBS: Record<string, Knob> = {
  wet: {
    min: 0, max: 100, def: 0, perPx: 1 / 1.5, step: 1, big: 10,
    get: () => liveWetPct(),
    set: (v) => {
      fxWet = Math.round(v)
      applyFx()
    },
    show: () => `${liveWetPct()}%`,
    say: () => {
      const wet = liveWetPct()
      return wet === 0 ? "0%, off" : `${wet}% ${fxType}${fxOn || padHold ? "" : ", fx switched off"}`
    }
  },
  beat: {
    min: 0, max: BEATS.length - 1, def: 5, perPx: 1 / 22, step: 1, big: 1,
    get: () => liveBeatIx(),
    set: (v) => {
      fxBeat = Math.round(v)
      fxSecOverride = null
      applyFx()
    },
    show: () => (fxType === "filter" && liveBeatIx() === 0 ? "still" : BEATS[liveBeatIx()]!.label),
    say: () => {
      const ix = liveBeatIx()
      return fxType === "filter" && ix === 0
        ? "filter cutoff stays still"
        : `${BEATS[ix]!.label} ${BEATS[ix]!.v > 1 ? "beats" : "beat"}, ${fmtFxSeconds(effectiveFxSeconds(fxSeconds()))}`
    }
  },
  pos: {
    min: -100, max: 100, def: 0, perPx: 200 / 150, step: 1, big: 10, dead: true,
    get: () => livePos(),
    set: (v) => {
      fxPos = Math.round(snap0(v))
      applyFx()
    },
    show: () => (livePos() === 0 ? "bp" : bipolar(livePos())),
    say: () => {
      const pos = livePos()
      return pos === 0
        ? "band-pass, narrowest"
        : pos < 0
          ? `low-pass opening, ${Math.abs(pos)}%`
          : `high-pass opening, ${pos}%`
    }
  }
}
for (const d of ["a", "b"] as const) {
  KNOBS[`filter-${d}`] = {
    min: -100, max: 100, def: 0, perPx: 200 / 150, step: 1, big: 10, dead: true,
    get: () => chanFilter[d],
    set: (v) => {
      chanFilter[d] = Math.round(snap0(v))
      getEngine()?.setChannelFilter(d, chanFilter[d] / 100)
    },
    show: () => bipolar(chanFilter[d]),
    say: () =>
      chanFilter[d] === 0
        ? "off"
        : chanFilter[d] < 0
          ? `low-pass sweep ${Math.abs(chanFilter[d])}%`
          : `high-pass sweep ${chanFilter[d]}%`
  }
  KNOBS[`brake-${d}`] = {
    min: 0, max: 100, def: Math.round(BRAKE_DEFAULT * 100), perPx: 100 / 150, step: 1, big: 10,
    get: () => Math.round(getBrake(d) * 100),
    set: (v) => setBrake(d, Math.round(v) / 100),
    show: () => brakeText(d),
    say: () => {
      const t = brakeSeconds(getBrake(d))
      return t === 0 ? "instant stop" : `${t.toFixed(1)} second stop and half that to start`
    }
  }
  KNOBS[`trim-${d}`] = {
    min: TRIM_POS_MIN, max: TRIM_POS_MAX, def: TRIM_POS_DEFAULT, perPx: 200 / 150, step: 1, big: 10, dead: true,
    get: () => chanTrim[d],
    set: (v) => {
      chanTrim[d] = snapTrimPos(v)
      queueChanTrim(d, trimPosToDb(chanTrim[d]))
      mixChanged()
    },
    show: () => formatTrimDb(trimPosToDb(chanTrim[d])),
    say: () => {
      const db = trimPosToDb(chanTrim[d])
      return db === 0 ? "0 dB" : `${formatTrimDb(db)} dB`
    }
  }
}
const knobOf = (el: Element | null) => {
  const id = (el as HTMLElement | null)?.dataset?.knob
  return id ? { id, k: KNOBS[id] } : null
}
const knobSet = (el: HTMLElement, v: number) => {
  const found = knobOf(el)
  if (!found) return
  const { id, k } = found
  if (id === "wet" || id === "beat" || id === "pos") takeFxFromPad(id)
  k.set(Math.max(k.min, Math.min(k.max, v)))
  sync()
}

const keyDialDeck = (el: HTMLElement): Deck => (el.dataset.deck === "b" ? "b" : "a")
const setKeyShiftDial = (d: Deck, n: number) => {
  setKeyShift(d, n)
  sync()
}
// Readout and aria-valuetext go through formatKeyShift, so a full octave
// shows as +11.1 / -11.1 and the number 12 never appears on the dial.
const setKeyDialEl = (el: HTMLElement) => {
  const d = keyDialDeck(el)
  const v = getKeyShift(d)
  el.style.setProperty("--knob", `${keyShiftAngle(v)}deg`)
  el.setAttribute("aria-valuemin", String(KEY_SHIFT_MIN))
  el.setAttribute("aria-valuemax", String(KEY_SHIFT_MAX))
  el.setAttribute("aria-valuenow", String(v))
  const heard = heardCamelot(currentKey(d), v, getKeyLock(d), deckCruise(d))
  const shift = formatKeyShift(v)
  el.setAttribute("aria-valuetext", heard ? `${shift} semitones, ${heard}` : `${shift} semitones`)
  el.classList.toggle("is-on", v !== 0)
  const val = el.parentElement?.querySelector(".dj-knob-val")
  if (val && val.textContent !== shift) val.textContent = shift
  el.querySelectorAll<HTMLElement>(".dj-key-tick").forEach((tick) => {
    tick.classList.toggle("is-on", Number(tick.dataset.shift) === v)
  })
}

const setKnobEl = (el: HTMLElement, k: Knob) => {
  const v = k.get()
  const frac = (v - k.min) / (k.max - k.min)
  el.style.setProperty("--knob", `${-135 + 270 * frac}deg`)
  const trim = el.dataset.knob?.startsWith("trim-")
  if (trim) {
    const db = trimPosToDb(v)
    el.setAttribute("aria-valuemin", String(TRIM_DB_MIN))
    el.setAttribute("aria-valuemax", String(TRIM_DB_MAX))
    el.setAttribute("aria-valuenow", String(db))
  } else {
    el.setAttribute("aria-valuemin", String(k.min))
    el.setAttribute("aria-valuemax", String(k.max))
    el.setAttribute("aria-valuenow", String(v))
  }
  el.setAttribute("aria-valuetext", k.say())
  const val = el.parentElement?.querySelector(".dj-knob-val")
  const shown = k.show()
  if (val && val.textContent !== shown) val.textContent = shown
}

// Stem toggles: hidden (space kept) until the deck's track has stems.
const STEM_NAME = { v: "Vocals", d: "Drums" } as const
const syncStems = () => {
  document.querySelectorAll<HTMLButtonElement>(".dj-stem").forEach((b) => {
    const d: Deck = b.dataset.deck === "b" ? "b" : "a"
    const k: StemKind = b.dataset.stem === "d" ? "d" : "v"
    const v = stemView(d)
    const state = v[k]
    b.toggleAttribute("data-off", !v.has)
    b.toggleAttribute("data-loading", v.has && v.loading && state !== "on")
    if (b.dataset.state !== state) b.dataset.state = state
    if (v.has) {
      b.removeAttribute("aria-hidden")
      b.removeAttribute("tabindex")
    } else {
      b.setAttribute("aria-hidden", "true")
      b.tabIndex = -1
    }
    b.setAttribute("aria-pressed", state === "on" ? "false" : "true")
    const label = `${STEM_NAME[k]} on deck ${d.toUpperCase()}: ${state === "on" ? "playing" : state === "mute" ? "muted" : "solo"}. Tap to ${state === "on" ? "mute" : "unmute"}, hold to solo`
    if (b.getAttribute("aria-label") !== label) b.setAttribute("aria-label", label)
  })
}
// Tap mutes; a hold (or a second tap right after) solos.
let stemPress: {
  id: number
  btn: HTMLButtonElement
  timer: number
  held: boolean
  x: number
  y: number
  t: number
} | null = null
let stemLast: { btn: HTMLButtonElement; at: number } | null = null
const stemOf = (b: HTMLElement) => ({ d: (b.dataset.deck === "b" ? "b" : "a") as Deck, k: (b.dataset.stem === "d" ? "d" : "v") as StemKind })
const installStems = () => {
  document.addEventListener("pointerdown", (e) => {
    const btn = (e.target as Element | null)?.closest?.<HTMLButtonElement>(".dj-stem")
    if (!btn || btn.hasAttribute("data-off") || e.button > 0) return
    if (stemPress) window.clearTimeout(stemPress.timer)
    try {
      btn.setPointerCapture(e.pointerId)
    } catch {}
    const press = { id: e.pointerId, btn, held: false, timer: 0, x: e.clientX, y: e.clientY, t: performance.now() }
    press.timer = window.setTimeout(() => {
      if (!stemHoldStillActive(stemPress, press)) return
      press.held = true
      const { d, k } = stemOf(btn)
      stemSolo(d, k)
    }, STEM_HOLD_MS)
    stemPress = press
  })
  document.addEventListener("pointermove", (e) => {
    const p = stemPress
    if (!p || p.id !== e.pointerId || p.held) return
    if (!stemMovedTooFar(e.clientX - p.x, e.clientY - p.y)) return
    window.clearTimeout(p.timer)
    stemPress = null
  })
  const end = (e: PointerEvent, cancel: boolean) => {
    const p = stemPress
    if (!p || p.id !== e.pointerId) return
    stemPress = null
    window.clearTimeout(p.timer)
    const { d, k } = stemOf(p.btn)
    const now = performance.now()
    const action = stemReleaseAction({
      held: p.held,
      cancel,
      elapsed: now - p.t,
      doubleTap: !!(stemLast && stemLast.btn === p.btn && now - stemLast.at < STEM_DOUBLE_MS)
    })
    if (action === "none") return
    if (action === "solo") {
      stemLast = null
      stemSolo(d, k)
      return
    }
    stemLast = { btn: p.btn, at: now }
    stemTap(d, k)
  }
  document.addEventListener("pointerup", (e) => end(e, false))
  document.addEventListener("pointercancel", (e) => end(e, true))
  document.addEventListener("click", (e) => {
    const btn = (e.target as Element | null)?.closest?.<HTMLButtonElement>(".dj-stem")
    // Pointer presses are handled above; this is the keyboard (Shift solos).
    if (!btn || e.detail !== 0 || btn.hasAttribute("data-off")) return
    const { d, k } = stemOf(btn)
    if (e.shiftKey) stemSolo(d, k)
    else stemTap(d, k)
  })
  document.addEventListener("contextmenu", (e) => {
    if ((e.target as Element | null)?.closest?.(".dj-stem")) e.preventDefault()
  })
}

const sync = (force = false) => {
  const target = getActive()
  const ready = trackReady(target)
  const bpm = currentBpm(target)
  document.querySelectorAll<HTMLElement>(".dj").forEach((root) => {
    for (const d of ["a", "b"] as const) {
      const p = getPitch(d)
      const dbpm = currentBpm(d)
      const input = root.querySelector<HTMLInputElement>(`.dj-pitch[data-deck="${d}"]`)
      if (input && (force || document.activeElement !== input || Math.abs(posToPct(d, Number(input.value)) - p * 100) > 0.05)) {
        const v = String(+pctToPos(d, p * 100).toFixed(3))
        if (input.value !== v) input.value = v
      }
      const out = root.querySelector<HTMLElement>(`.dj-pitch-val[data-deck="${d}"]`)
      if (out) {
        const text = fmtPct(p)
        if (readText(out) !== text) setText(out, text)
      }
      if (input) input.setAttribute("aria-valuetext", `${fmtPct(p)}${dbpm ? `, ${(dbpm * deckCruise(d)).toFixed(1)} BPM` : ""}`)
      const vin = root.querySelector<HTMLInputElement>(`.dj-vol[data-deck="${d}"]`)
      if (vin) {
        if (force || document.activeElement !== vin) vin.value = String(vol[d])
        vin.setAttribute("aria-valuetext", `${Math.round(vol[d] * 100)}%`)
      }
      const vout = root.querySelector<HTMLElement>(`.dj-vol-val[data-deck="${d}"]`)
      if (vout) {
        const text = `${Math.round(vol[d] * 100)}%`
        if (vout.textContent !== text) vout.textContent = text
      }
      const chip = root.querySelector<HTMLElement>(`.dj-chip[data-deck="${d}"]`)
      if (chip) {
        const selected = target === d
        chip.classList.toggle("is-target", selected)
        chip.classList.toggle("is-muted", muted[d])
        chip.setAttribute("aria-pressed", selected ? "true" : "false")
        const label = chipMuteLabel(d, selected, muted[d])
        if (chip.getAttribute("aria-label") !== label) chip.setAttribute("aria-label", label)
        chip.title = chipMuteTitle(d, selected, muted[d])
        syncCoverTint(chip, selected ? currentTrack(d)?.art ?? "" : "", "data-cover-tint")
      }
      const bpmEl = document.querySelector<HTMLElement>(`.dj-bpm[data-deck="${d}"]`)
      if (bpmEl) {
        const text = dbpm ? (dbpm * (1 + p)).toFixed(1) : "--.-"
        if (readText(bpmEl) !== text) setText(bpmEl, text)
      }
      const keyEl = document.querySelector<HTMLElement>(`.dj-key[data-deck="${d}"]`)
      if (keyEl) {
        const text = heardKey(d) ?? "--"
        if (readText(keyEl) !== text) setText(keyEl, text)
        keyEl.classList.toggle("is-shifted", getKeyShift(d) !== 0)
      }
    }
    const tempo = document.querySelector<HTMLElement>(".dj-tempo")
    if (tempo) {
      const a = currentBpm("a")
      const b = currentBpm("b")
      tempo.title = `a ${a ? `${+a.toFixed(1)} BPM${bpmIsManual("a") ? " (set in admin)" : " (detected)"}` : "BPM not known yet"}, b ${b ? `${+b.toFixed(1)} BPM${bpmIsManual("b") ? " (set in admin)" : " (detected)"}` : "BPM not known yet"}`
    }
    root.querySelector(".dj-disc")?.classList.toggle("is-target", target === "b")
    const aim = root.querySelector<HTMLButtonElement>(".dj-aim")
    if (aim) {
      if (aim.textContent !== target) aim.textContent = target
      const other = target === "a" ? "B" : "A"
      aim.setAttribute("aria-label", `Aimed at deck ${target.toUpperCase()}. Tap to aim beat jumps at deck ${other}`)
      aim.title = `aimed at deck ${target}`
    }
    const frac = root.querySelector<HTMLElement>(".dj-frac")
    const stepLabel = selectedBeatLabel()
    const stepWord = beatIntervalWord()
    if (frac && frac.textContent !== stepLabel) frac.textContent = stepLabel
    const ivBtn = root.querySelector<HTMLButtonElement>(".dj-interval")
    if (ivBtn) {
      const label = `Jump size: ${stepLabel} ${stepWord}. Tap to change`
      if (ivBtn.getAttribute("aria-label") !== label) ivBtn.setAttribute("aria-label", label)
      ivBtn.title = `jump ${stepLabel} ${stepWord}`
    }
    const deckName = target.toUpperCase()
    // Play/pause in the mixer acts on the selected deck (the lit chip).
    const playing = isPlaying(target)
    root.querySelectorAll<HTMLButtonElement>(".dj-play").forEach((b) => {
      b.classList.toggle("is-playing", playing)
      b.disabled = !currentTrack(target)
      const label = `${playing ? "Pause" : "Play"} deck ${deckName}`
      if (b.getAttribute("aria-label") !== label) b.setAttribute("aria-label", label)
      b.title = `${playing ? "pause" : "play"} ${target}`
    })
    // Previous in the mixer acts on the selected deck, same as play.
    root.querySelectorAll<HTMLButtonElement>(".dj-prev").forEach((b) => {
      b.disabled = !currentTrack(target)
      const label = `Previous track on deck ${deckName}`
      if (b.getAttribute("aria-label") !== label) b.setAttribute("aria-label", label)
      b.title = `previous ${target}`
    })
    root.querySelectorAll<HTMLButtonElement>(".dj-skip-back,.dj-skip-fwd").forEach((b) => {
      b.disabled = !ready || !bpm
      const back = b.classList.contains("dj-skip-back")
      const label = `Jump deck ${deckName} ${back ? "back" : "forward"} ${stepLabel} ${stepWord}`
      if (b.getAttribute("aria-label") !== label) b.setAttribute("aria-label", label)
      b.title = `${back ? "back" : "forward"} ${stepLabel} ${stepWord} (deck ${target})`
    })
    document.querySelectorAll<HTMLButtonElement>(".dj-slip").forEach((b) => {
      const d: Deck = b.dataset.deck === "b" ? "b" : "a"
      const on = b.classList.contains("dj-keylock") ? getKeyLock(d) : getSlip(d)
      b.setAttribute("aria-pressed", on ? "true" : "false")
    })
    syncRec()
    syncStems()
    root.querySelectorAll<HTMLButtonElement>(".dj-sync-deck").forEach((btn) => {
      const d: Deck = btn.dataset.deck === "b" ? "b" : "a"
      const follow = linked && syncLead !== null && other(syncLead) === d
      const lead = linked && syncLead === d
      btn.setAttribute("aria-pressed", follow ? "true" : "false")
      if (follow) btn.dataset.sync = "follow"
      else if (lead) btn.dataset.sync = "lead"
      else delete btn.dataset.sync
      btn.title = linked ? `unsync ${d}` : `sync ${d}`
    })
    // Shared mixer-tools 33/66 follows the selected deck. Per-deck buttons
    // beside each pitch fader always show that channel's own range.
    root.querySelectorAll<HTMLButtonElement>(".dj-range").forEach((rg) => {
      const own = rg.classList.contains("dj-range-deck")
      const d: Deck = own ? (rg.dataset.deck === "b" ? "b" : "a") : target
      const r = String(range(d))
      const next = RANGES[1 - rangeIx[d]]
      if (rg.textContent !== r) rg.textContent = r
      rg.dataset.deck = d
      rg.setAttribute("aria-pressed", rangeIx[d] === 1 ? "true" : "false")
      rg.setAttribute("aria-label", `Deck ${d.toUpperCase()} pitch range \u00b1${r}%. Tap for \u00b1${next}%`)
      rg.title = `deck ${d} pitch range`
    })
    root.querySelectorAll<HTMLButtonElement>(".dj-fx-type").forEach((b) => {
      b.setAttribute("aria-pressed", b.dataset.type === fxType ? "true" : "false")
    })
    const on = root.querySelector<HTMLButtonElement>(".dj-fx-on")
    if (on) {
      on.setAttribute("aria-pressed", fxOn ? "true" : "false")
      on.setAttribute("aria-label", `Effect ${fxOn ? "on" : "off"}. Tap to switch, hold for momentary`)
    }
    syncModes()
    watchSlice()
    syncSliceDomain()
    syncPitchCueAnchor("a")
    syncPitchCueAnchor("b")
    syncPitchPads()
    const posKnob = root.querySelector<HTMLElement>(".knob-pos")
    if (posKnob) posKnob.hidden = fxType !== "filter"
    root.querySelectorAll<HTMLElement>(".dj-knob").forEach((el) => {
      if (el.classList.contains("dj-key-dial")) {
        setKeyDialEl(el)
        return
      }
      const k = knobOf(el)?.k
      if (k) setKnobEl(el, k)
    })
    const to = target === "a" ? "B" : "A"
    const from = target.toUpperCase()
    const rs = root.querySelector<HTMLButtonElement>(".dj-resync")
    if (rs) {
      rs.disabled = !ready || !currentTrack(target === "a" ? "b" : "a")
      const label = `Sync deck ${to} to deck ${from}`
      if (rs.getAttribute("aria-label") !== label) rs.setAttribute("aria-label", label)
      rs.title = `sync ${to.toLowerCase()} to ${from.toLowerCase()}`
    }
    for (const d of ["a", "b"] as const) {
      const dbl = root.querySelector<HTMLButtonElement>(`.dj-double[data-from="${d}"]`)
      if (!dbl) continue
      const dst = d === "a" ? "B" : "A"
      dbl.disabled = !trackReady(d)
      const label = `Instant double: copy deck ${d.toUpperCase()} onto deck ${dst}`
      if (dbl.getAttribute("aria-label") !== label) dbl.setAttribute("aria-label", label)
      dbl.title = `instant double ${d} \u2192 ${dst.toLowerCase()}`
    }
    const art = root.querySelector<HTMLImageElement>(".dj-label-art")
    if (art) {
      const src = currentTrack("b")?.art ?? ""
      if ((art.getAttribute("src") ?? "") !== src) {
        if (src) art.setAttribute("src", src)
        else art.removeAttribute("src")
      }
      art.hidden = !src
    }
  })
}

const cancelPitchGlide = () => {
  pitchGlideCancel?.()
  pitchGlideCancel = null
}

const writeDeckPitch = (d: Deck, pct: number) => {
  setPitch(d, clampPct(d, pct) / 100)
  sync(true)
}

const glideDeckPitch = (d: Deck, targetPct: number) => {
  cancelPitchGlide()
  const to = clampPct(d, targetPct)
  pitchGlideCancel = startPitchGlide({
    from: getPitch(d) * 100,
    to,
    reduced: reducedMotion(),
    clock: {
      now: () => performance.now(),
      raf: (fn) => requestAnimationFrame(fn),
      caf: (id) => cancelAnimationFrame(id)
    },
    onFrame: (pct) => writeDeckPitch(d, pct),
    onDone: () => {
      pitchGlideCancel = null
      writeDeckPitch(d, to)
    }
  })
}

const unlockPitch = () => {
  cancelPitchGlide()
  linked = false
  syncLead = null
  sync()
}

// Tapped deck follows the other, then both faders stay locked until unsync.
const tapPitchSync = (d: Deck) => {
  const tap = pitchSyncTap(d as DeckId, linked)
  if (tap.action === "unlock") return unlockPitch()
  const leadPct = getPitch(tap.lead) * 100
  rangeIx[tap.follow] = pitchSyncRange(range(tap.follow) as 33 | 66, leadPct) === 66 ? 1 : rangeIx[tap.follow]
  linked = true
  syncLead = tap.lead
  sync()
  glideDeckPitch(tap.follow, clampPitchPct(range(tap.follow) as 33 | 66, leadPct))
}

const setTarget = (d: Deck) => {
  setActive(d)
  sync()
}

const applyDeckMute = (d: Deck) => {
  getEngine()?.setMute(d, muted[d], CHIP_MUTE_FADE_S)
  mixChanged()
}

const onChipTap = (d: Deck) => {
  const next = chipTap({ deck: d, selected: getActive(), muted: muted[d] })
  if (next.mute !== muted[d]) {
    muted[d] = next.mute
    applyDeckMute(d)
  }
  setTarget(next.select)
}

const jump = (dir: 1 | -1) => {
  const eng = getEngine()
  const secs = jumpSeconds()
  const target = getActive()
  if (!eng || !trackReady(target) || !secs) return
  eng.skip(target, secs * dir)
  // Turn the platter by the same amount of record, so disc and audio agree.
  nudgePlatter(target, secs * dir * DEG_PER_SEC_AT_1X)
  deckMoved({ kind: "jump", deck: target, beats: (secs * dir) / beatSeconds(target) })
}

// Sync: the other deck follows the last touched one. Same track: snapped onto
// its playhead and speed. Different tracks: pitch tempo matched (needs BPMs).
const resync = () => {
  cancelPitchGlide()
  const from = getActive()
  syncDeck(from, other(from), range(other(from)) / 100)
  sync()
}

// Linked decks share a pitch in percent, not a fader position, so decks with
// different ranges move together in % until one runs into its own limit.
const setDeckPct = (d: Deck, pct: number) => {
  const pct1 = Math.round(pct * 10) / 10
  setPitch(d, clampPct(d, pct1) / 100)
  if (linked) setPitch(other(d), clampPct(other(d), pct1) / 100)
}

const toggleRange = (d: Deck) => {
  // Same pitch in the new range, clamped if it doesn't fit. The other deck
  // keeps its range and pitch.
  cancelPitchGlide()
  rangeIx[d] = 1 - rangeIx[d]
  setPitch(d, clampPct(d, getPitch(d) * 100) / 100)
}

// A fader drag fires input faster than frames: redraw the readouts once a frame.
let syncRaf = 0
const syncSoon = () => {
  if (syncRaf) return
  syncRaf = requestAnimationFrame(() => {
    syncRaf = 0
    sync()
  })
}

const onPitchInput = (input: HTMLInputElement) => {
  cancelPitchGlide()
  const d: Deck = input.dataset.deck === "b" ? "b" : "a"
  let x = Number(input.value)
  if (!Number.isFinite(x)) x = 0
  const pct = posToPct(d, x)
  if (pct === 0 && input.value !== "0") input.value = "0"
  setDeckPct(d, pct)
  if (getActive() !== d) setActive(d)
  syncSoon()
}

const onVolInput = (input: HTMLInputElement) => {
  const d: Deck = input.dataset.deck === "b" ? "b" : "a"
  const v = Math.max(0, Math.min(1, Number(input.value) || 0))
  vol[d] = v
  getEngine()?.setVolume(d, v)
  mixChanged()
  sync()
}

const resetFader = (input: HTMLInputElement) => {
  input.value = input.classList.contains("dj-vol") ? "1" : "0"
  if (input.classList.contains("dj-vol")) onVolInput(input)
  else onPitchInput(input)
}

const xfText = () =>
  xf < 0.02 ? "deck A only" : xf > 0.98 ? "deck B only" : xf === 0.5 ? "both decks" : `${Math.round((1 - xf) * 100)}% A, ${Math.round(xf * 100)}% B`
// Two crossfaders can exist (the one on the page and the one in the inline
// mixer on wide screens); only one is visible at a time, both stay in step.
const syncXfade = () => {
  document.querySelectorAll<HTMLInputElement>(".dj-xfade").forEach((el) => {
    const v = String(xf)
    if (el.value !== v) el.value = v
    el.setAttribute("aria-valuetext", xfText())
  })
}

// ---- mixer drawer ---------------------------------------------------------
// On phones the mixer is a non-modal bottom sheet (the decks and the
// crossfader on the page stay usable while it is open). The page behind it
// does not scroll. On wide screens (>= 64rem) the same element is shown
// inline below both decks, always open, and the mixer button is hidden.
const wideMixer = window.matchMedia("(min-width: 64rem)")
let mixerOpener: HTMLElement | null = null

const syncMixerButton = () => {
  const open = !!document.querySelector<HTMLDialogElement>(".mixer-dialog")?.open
  document.querySelectorAll<HTMLElement>(".cd-mixer").forEach((b) => {
    b.setAttribute("aria-expanded", open ? "true" : "false")
  })
}

// Phones: the bottom sheet's open state is the class .is-sheet-in (styles.css
// slides it up from below the viewport and fades the backdrop in). It is added
// two animation frames after show(), so the closed position is painted first
// and the transition runs. Closing removes it, waits for transitionend (with a
// timeout fallback), then calls dialog.close(). Plain classes and transitions
// only, no @starting-style, so it behaves the same on iOS Safari and Chrome.
const SHEET_MS = 260
let closingTimer = 0
let sheetEnd: ((e: TransitionEvent) => void) | null = null
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

const clearClosing = (dlg: HTMLDialogElement) => {
  window.clearTimeout(closingTimer)
  closingTimer = 0
  if (sheetEnd) dlg.removeEventListener("transitionend", sheetEnd)
  sheetEnd = null
}

const slideSheetIn = (dlg: HTMLDialogElement) => {
  if (reducedMotion()) {
    dlg.classList.add("is-sheet-in")
    xfToSheet(dlg)
    return
  }
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (dlg.open && !closingTimer) {
        dlg.classList.add("is-sheet-in")
        xfToSheet(dlg) // same frame as the sheet starts sliding up
      }
    })
  })
}

// ---- phones: the crossfader and the tempo readout travel into the sheet ---
// On phones there is a single crossfader (.dj-xfade-main) and a single tempo
// readout (.dj-tempo, the two BPM lines with their scopes). When the mixer
// sheet opens each glides from its spot on the page into an invisible slot in
// the sheet (.dj-xfade-desk, which is only a visible crossfader in the inline
// mixer on wide screens, and .dj-tempo-slot). On close each glides back. It is
// the same DOM node the whole time (never reparented, so a drag in progress
// keeps its pointer and its value, and the scope loop and analysers stay
// single): it is switched to position: fixed on the viewport, a placeholder
// holds its spot on the page, and a transform moves it. The transform
// transition uses the same duration and easing as the sheet's slide. The
// tempo readout also grows from its page width to the slot's while it moves
// (sizeAnim), and sits above the sheet like the crossfader (z 70).
const XF_OPEN_EASE = "cubic-bezier(0.2, 0.7, 0.2, 1)"
const XF_CLOSE_EASE = "cubic-bezier(0.4, 0, 1, 1)"
type Rect4 = { left: number; top: number; width: number; height: number }
type Trav = {
  find: () => HTMLElement | null
  slot: string // selector of the slot inside the sheet
  ph: string // class of the placeholder that holds the spot on the page
  float: string // class of the floating element
  sizeAnim: boolean // the size glides too (else it snaps to the slot's size)
  where: "page" | "sheet"
  phEl: HTMLElement | null
  follow: number
  gen: number
}
const mkTrav = (t: Pick<Trav, "find" | "slot" | "ph" | "float" | "sizeAnim">): Trav => ({ ...t, where: "page", phEl: null, follow: 0, gen: 0 })
const xfT = mkTrav({ find: () => document.querySelector<HTMLElement>(".dj-xfade-main"), slot: ".dj-xfade-desk", ph: "dj-xfade-ph", float: "is-xf-float", sizeAnim: false })
const tpT = mkTrav({ find: () => document.querySelector<HTMLElement>(".dj-tempo"), slot: ".dj-tempo-slot", ph: "dj-tempo-ph", float: "is-tp-float", sizeAnim: true })
const travelers = [xfT, tpT]

// The resting spot of the slot: where it is once the sheet is fully up (no
// slide offset, no pull-down transform).
const slotRest = (t: Trav, dlg: HTMLDialogElement): Rect4 | null => {
  const slot = dlg.querySelector<HTMLElement>(t.slot)
  if (!slot) return null
  const s = slot.getBoundingClientRect()
  const d = dlg.getBoundingClientRect()
  const shift = d.top - (window.innerHeight - d.height)
  return { left: s.left, top: s.top - shift, width: s.width, height: s.height }
}
// Where the slot is right now (it moves with the sheet while it slides or is pulled).
const slotNow = (t: Trav, dlg: HTMLDialogElement): Rect4 | null => {
  const rest = slotRest(t, dlg)
  if (!rest) return null
  const d = dlg.getBoundingClientRect()
  return { ...rest, top: rest.top + (d.top - (window.innerHeight - d.height)) }
}

const tSetBase = (el: HTMLElement, r: Rect4) => {
  el.style.transition = "none"
  el.style.transform = ""
  el.style.left = `${r.left}px`
  el.style.top = `${r.top}px`
  el.style.width = `${r.width}px`
  el.style.height = `${r.height}px`
}

const tLift = (t: Trav, el: HTMLElement) => {
  if (t.phEl) return
  const r = el.getBoundingClientRect()
  const cs = getComputedStyle(el)
  const ph = document.createElement("div")
  ph.className = t.ph
  ph.setAttribute("aria-hidden", "true")
  ph.style.width = `${r.width}px`
  ph.style.height = `${r.height}px`
  ph.style.marginTop = cs.marginTop
  el.before(ph)
  t.phEl = ph
  el.classList.add(t.float)
  tSetBase(el, r)
}

const tLand = (t: Trav, el: HTMLElement) => {
  el.classList.remove(t.float)
  el.style.cssText = ""
  t.phEl?.remove()
  t.phEl = null
  if (t === tpT) {
    holdScope(false)
    holdPhosphor(false)
  }
}

const tStopFollow = (t: Trav) => {
  if (t.follow) cancelAnimationFrame(t.follow)
  t.follow = 0
}

// Docked in the open sheet: stay glued to the slot, which moves when the
// sheet is pulled down or its content scrolls.
const tStartFollow = (t: Trav, dlg: HTMLDialogElement) => {
  tStopFollow(t)
  const el = t.find()
  if (!el) return
  let last = ""
  const tick = () => {
    t.follow = 0
    if (t.where !== "sheet" || !dlg.open || closingTimer || wideMixer.matches) return
    const now = slotNow(t, dlg)
    if (now) {
      const key = `${now.left}|${now.top}|${now.width}|${now.height}`
      if (key !== last) {
        last = key
        tSetBase(el, now)
      }
    }
    t.follow = requestAnimationFrame(tick)
  }
  t.follow = requestAnimationFrame(tick)
}

// Glide the floating element from wherever it is drawn now to `to`.
const tGlide = (t: Trav, el: HTMLElement, to: Rect4, ease: string, done: () => void) => {
  const from = el.getBoundingClientRect()
  t.gen++
  tSetBase(el, t.sizeAnim ? from : { left: from.left, top: from.top, width: to.width, height: to.height })
  const dx = to.left - from.left
  const dy = to.top - from.top
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && (!t.sizeAnim || (Math.abs(to.width - from.width) < 0.5 && Math.abs(to.height - from.height) < 0.5))) {
    tSetBase(el, to)
    done()
    return
  }
  void el.offsetWidth // commit the start position before the transition
  const tr = `transform ${SHEET_MS}ms ${ease}`
  el.style.transition = t.sizeAnim ? `${tr}, width ${SHEET_MS}ms ${ease}, height ${SHEET_MS}ms ${ease}` : tr
  el.style.transform = `translate(${dx}px, ${dy}px)`
  if (t.sizeAnim) {
    el.style.width = `${to.width}px`
    el.style.height = `${to.height}px`
  }
  const gen = ++t.gen
  let finished = false
  const end = (e?: TransitionEvent) => {
    if (e && (e.target !== el || e.propertyName !== "transform")) return
    if (finished) return
    finished = true
    el.removeEventListener("transitionend", end)
    window.clearTimeout(timer)
    if (gen !== t.gen) return // a newer glide took over
    // Rebase onto the destination so later moves start from here.
    if (el.classList.contains(t.float)) tSetBase(el, to)
    done()
  }
  const timer = window.setTimeout(() => end(), SHEET_MS + 80)
  el.addEventListener("transitionend", end)
}

// Put it straight back on the page (sheet closed, wide screen).
const tSnapHome = (t: Trav) => {
  const el = t.find()
  t.where = "page"
  t.gen++
  tStopFollow(t)
  if (el && t.phEl) tLand(t, el)
}

// Called at the same moment the sheet starts sliding in.
const tToSheet = (t: Trav, dlg: HTMLDialogElement) => {
  const el = t.find()
  if (!el || wideMixer.matches) return
  t.where = "sheet"
  tStopFollow(t)
  tLift(t, el)
  if (t === tpT) {
    el.classList.add("is-tp-dock") // bigger scopes in the sheet
    holdScope(true) // the scope loop keeps drawing while it is in the sheet
    holdPhosphor(true)
  }
  const slot = slotRest(t, dlg)
  if (!slot) return
  if (reducedMotion()) {
    tSetBase(el, slot)
    tStartFollow(t, dlg)
    return
  }
  tGlide(t, el, slot, XF_OPEN_EASE, () => {
    if (t.where === "sheet" && !closingTimer) tStartFollow(t, dlg)
  })
}

// Called when the sheet starts sliding out.
const tToPage = (t: Trav) => {
  const el = t.find()
  if (!el || !t.phEl) return
  t.where = "page"
  tStopFollow(t)
  if (t === tpT) el.classList.remove("is-tp-dock")
  const home = t.phEl.getBoundingClientRect()
  if (reducedMotion()) {
    tLand(t, el)
    return
  }
  tGlide(t, el, home, XF_CLOSE_EASE, () => {
    if (t.where === "page") tLand(t, el)
  })
}
const xfToSheet = (dlg: HTMLDialogElement) => travelers.forEach((t) => tToSheet(t, dlg))
const xfToPage = () => travelers.forEach((t) => tToPage(t))
const xfSnapHome = () => {
  travelers.forEach((t) => tSnapHome(t))
  tpT.find()?.classList.remove("is-tp-dock")
}

// ---- keep the page still while the phone sheet is open -------------------
// show() does not make the dialog modal, so the document scrolls underneath:
// a drag on the dimmed page, a wheel, a scrolling key, or a drag on the sheet
// once it has nowhere left to scroll. That includes the iOS rubber-band, which
// then chains into the page. Two common locks are wrong here. overflow:hidden
// on the document drops the scroll offset and, where a scrollbar takes space,
// widens the page. position:fixed on the body becomes the containing block for
// the fixed sheet, the backdrop and the floating crossfader, so they jump by
// the scroll offset. Neither is used. The document is left where it is, and
// the gestures that would move it are cancelled. A short phone may pan
// .mixer.is-pane when the sheet is taller than the viewport. Faders, knobs
// and the crossfader
// are left alone: they already use touch-action: none, and a cancelled touch
// would freeze a native range. The lock stays up through the slide closed
// and comes off when the dialog actually closes, or when the layout becomes
// the inline mixer.
let sheetLocksPage = false
let pageLocked = false
let lockX = 0
let lockY = 0
let touchY = 0
let touchOriginX = 0
let touchOriginY = 0

const SCROLL_KEYS = new Set([" ", "Spacebar", "PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"])

const canTakeScroll = (el: HTMLElement, deltaY: number) => {
  if (deltaY === 0) return false
  const max = el.scrollHeight - el.clientHeight
  if (max <= 1) return false
  if (deltaY > 0) return el.scrollTop < max - 0.5
  return el.scrollTop > 0.5
}

// A touch on these is their own gesture (a fader, a knob, the pull-to-close
// handle, a pad hold, a waveform scrub). They already set touch-action: none,
// so the page does not scroll from them, and cancelling the touch would
// swallow the gesture.
const touchOwned = (target: EventTarget | null) =>
  target instanceof Element && !!target.closest("input, textarea, select, .dj-knob, .dj-slice-dial, .dj-key-dial, .mixer-grab, .dj-pad, .dj-pads, .dj-waves, .dj-wave-scrub, .dj-stem")

const wheelOwned = (target: EventTarget | null) =>
  target instanceof Element && !!target.closest("input, textarea, select, .dj-knob, .dj-slice-dial, .dj-key-dial")

const onLockTouchStart = (e: TouchEvent) => {
  touchOriginX = e.touches[0]?.clientX ?? 0
  touchOriginY = touchY = e.touches[0]?.clientY ?? 0
}

const onLockTouchMove = (e: TouchEvent) => {
  if (!pageLocked || e.touches.length !== 1) return
  const y = e.touches[0]?.clientY ?? touchY
  const deltaY = touchY - y
  touchY = y
  if (touchOwned(e.target)) return
  const wave = e.target instanceof Element ? e.target.closest(".dj-wave-scrub[aria-disabled='false']") : null
  const travelX = Math.abs((e.touches[0]?.clientX ?? touchOriginX) - touchOriginX)
  const travelY = Math.abs(y - touchOriginY)
  if (wave && (wave.classList.contains("is-scrubbing") || travelX > travelY)) return
  const scroller = e.target instanceof Element ? e.target.closest<HTMLElement>(".mixer") : null
  if (scroller && canTakeScroll(scroller, deltaY)) return
  if (e.cancelable) e.preventDefault()
}

const onLockWheel = (e: WheelEvent) => {
  if (!pageLocked || e.ctrlKey || e.metaKey) return
  if (wheelOwned(e.target)) return
  const scroller = e.target instanceof Element ? e.target.closest<HTMLElement>(".mixer") : null
  if (scroller && canTakeScroll(scroller, e.deltaY)) return
  e.preventDefault()
}

// How far a scrolling key should move the sheet. The page never takes it.
const keyStep = (key: string, el: HTMLElement) => {
  const page = Math.max(48, el.clientHeight - 24)
  if (key === "ArrowDown") return 48
  if (key === "ArrowUp") return -48
  if (key === "PageDown") return page
  if (key === "PageUp") return -page
  if (key === "End") return el.scrollHeight
  if (key === "Home") return -el.scrollHeight
  return 0
}

const onLockKey = (e: KeyboardEvent) => {
  if (!pageLocked || e.metaKey || e.ctrlKey || e.altKey || !SCROLL_KEYS.has(e.key)) return
  const t = e.target
  // Native fields use these keys themselves.
  if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return
  if (t instanceof HTMLElement && t.isContentEditable) return
  // Space plays or pauses, or activates a button. It should not scroll the sheet.
  if (e.key === " " || e.key === "Spacebar") {
    if (t instanceof Element && t.closest("button, a[href], summary, [role='button']")) return
    e.preventDefault()
    return
  }
  // Knobs handle their own arrows.
  if (t instanceof Element && t.closest(".dj-knob, .dj-slice-dial, .dj-key-dial")) return
  if (t instanceof Element && t.closest(".dj-wave-scrub[aria-disabled='false']") &&
      (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End")) return
  const scroller = t instanceof Element ? t.closest<HTMLElement>(".mixer") : null
  const step = scroller ? keyStep(e.key, scroller) : 0
  if (scroller && step && canTakeScroll(scroller, step)) scroller.scrollTop += step
  e.preventDefault()
}

// Anything that still moves the document (a fling, a focus scroll) goes back.
const onLockScroll = () => {
  if (!pageLocked) return
  if (window.scrollX !== lockX || window.scrollY !== lockY) window.scrollTo(lockX, lockY)
}

const engagePageLock = () => {
  if (pageLocked) return
  pageLocked = true
  lockX = window.scrollX
  lockY = window.scrollY
  document.documentElement.classList.add("is-scroll-locked")
  // touchstart is non-passive so the following touchmove stays cancelable on iOS.
  document.addEventListener("touchstart", onLockTouchStart, { passive: false, capture: true })
  document.addEventListener("touchmove", onLockTouchMove, { passive: false, capture: true })
  document.addEventListener("wheel", onLockWheel, { passive: false, capture: true })
  document.addEventListener("keydown", onLockKey)
  window.addEventListener("scroll", onLockScroll)
  window.scrollTo(lockX, lockY)
}

const releasePageLock = () => {
  if (!pageLocked) return
  pageLocked = false
  document.documentElement.classList.remove("is-scroll-locked")
  document.removeEventListener("touchstart", onLockTouchStart, true)
  document.removeEventListener("touchmove", onLockTouchMove, true)
  document.removeEventListener("wheel", onLockWheel, true)
  document.removeEventListener("keydown", onLockKey)
  window.removeEventListener("scroll", onLockScroll)
}

const syncPageLock = () => {
  const dlg = document.querySelector<HTMLDialogElement>(".mixer-dialog")
  if (sheetLocksPage && dlg?.open && !wideMixer.matches) engagePageLock()
  else releasePageLock()
}

// The mixer is a scroll pane only when a short phone sheet cannot show it all.
const syncMixerPane = () => {
  const dlg = document.querySelector<HTMLDialogElement>(".mixer-dialog")
  const mixer = dlg?.querySelector<HTMLElement>(":scope > .mixer")
  if (!dlg || !mixer) return
  if (wideMixer.matches || !dlg.open) {
    if (mixer.classList.contains("is-pane")) mixer.scrollTop = 0
    mixer.classList.remove("is-pane")
    return
  }
  const overflows = mixer.scrollHeight - mixer.clientHeight > 1 || mixer.scrollHeight - dlg.clientHeight > 1
  if (!overflows && mixer.classList.contains("is-pane")) mixer.scrollTop = 0
  mixer.classList.toggle("is-pane", overflows)
}

const watchMixerPane = () => {
  const dlg = document.querySelector<HTMLDialogElement>(".mixer-dialog")
  const mixer = dlg?.querySelector<HTMLElement>(":scope > .mixer")
  window.addEventListener("resize", syncMixerPane)
  if (!dlg || !mixer || typeof ResizeObserver === "undefined") return
  const ro = new ResizeObserver(() => syncMixerPane())
  ro.observe(dlg)
  ro.observe(mixer)
}

export const openMixer = (from?: HTMLElement | null) => {
  const dlg = document.querySelector<HTMLDialogElement>(".mixer-dialog")
  if (!dlg || wideMixer.matches) return
  if (dlg.open) {
    // Reopened while it was sliding shut: bring it back.
    if (closingTimer) {
      clearClosing(dlg)
      document.documentElement.classList.add("mixer-open")
      dlg.style.translate = ""
      dlg.classList.add("is-sheet-in")
      parkWaves("sheet")
      xfToSheet(dlg)
      sheetLocksPage = true
      syncPageLock()
      syncMixerPane()
    }
    return
  }
  mixerOpener = from ?? (document.activeElement as HTMLElement | null)
  sync(true)
  dlg.classList.remove("is-sheet-in")
  // show() focuses the dialog and can scroll it into view. Put the page back
  // before the lock remembers the position.
  const x = window.scrollX
  const y = window.scrollY
  dlg.show() // non-modal: the page isn't inert, so the lock below holds it still
  if (window.scrollX !== x || window.scrollY !== y) window.scrollTo(x, y)
  document.documentElement.classList.add("mixer-open")
  parkWaves("sheet")
  sheetLocksPage = true
  syncPageLock()
  syncMixerPane()
  slideSheetIn(dlg)
  dlg.querySelector<HTMLElement>(".mixer")?.focus({ preventScroll: true })
}
const closeMixer = () => {
  const dlg = document.querySelector<HTMLDialogElement>(".mixer-dialog")
  if (!dlg?.open || wideMixer.matches || closingTimer) return
  const finish = () => {
    clearClosing(dlg)
    dlg.style.translate = ""
    if (dlg.open && !wideMixer.matches) dlg.close()
  }
  document.documentElement.classList.remove("mixer-open") // backdrop fades with the sheet
  dlg.classList.remove("is-sheet-in")
  xfToPage() // the crossfader glides back to its spot on the page with the sheet
  sheetEnd = (e: TransitionEvent) => {
    if (e.target === dlg && (e.propertyName === "translate" || e.propertyName === "opacity")) finish()
  }
  dlg.addEventListener("transitionend", sheetEnd)
  closingTimer = window.setTimeout(finish, SHEET_MS + 120)
}
export const toggleMixer = (from?: HTMLElement | null) => {
  const dlg = document.querySelector<HTMLDialogElement>(".mixer-dialog")
  if (!dlg || wideMixer.matches) return
  if (dlg.open && !closingTimer) closeMixer()
  else openMixer(from)
}
// Wide screens: the mixer is inline and always open.
const applyWide = () => {
  const dlg = document.querySelector<HTMLDialogElement>(".mixer-dialog")
  if (!dlg) return
  if (wideMixer.matches) {
    if (!dlg.open) {
      mixerOpener = null
      // show() moves focus into the dialog, which would scroll the page down
      // to the inline mixer on load. Keep the scroll position.
      const x = window.scrollX
      const y = window.scrollY
      dlg.show()
      if (window.scrollX !== x || window.scrollY !== y) window.scrollTo(x, y)
    }
  } else if (dlg.open && !document.documentElement.classList.contains("mixer-open")) {
    dlg.close() // was the inline mixer on a wide screen
  }
  syncMixerButton()
  if (wideMixer.matches) {
    xfSnapHome()
    parkWaves("home")
  } else if (document.documentElement.classList.contains("mixer-open")) parkWaves("sheet")
  else parkWaves("home")
  syncPageLock()
  syncMixerPane()
}

// ---- FX on/off: tap latches, hold (> 250 ms) is momentary ------------------
const HOLD_MS = 250
let fxPress: { id: number; at: number; prev: boolean } | null = null
const setFxOn = (on: boolean) => {
  if (fxOn === on) return
  fxOn = on
  applyFx()
  sync()
}

// Keep the browser's text callout off gesture controls only. Leave normal
// text selection and editing alone and never intercept pointer or touch events.
const DJ_SELECT_SURFACE =
  ".dj, .dj-tempo, .dj-waves, .dj-tools, .dj-xfade-row, .dj-slip-row, .cd-controls, .cd-scene, .mixer-dialog, .mixer, .mixer-backdrop"

const isEditableControl = (target: Element) => {
  if (target.closest('input:not([type="range"]), textarea, select')) return true
  let htmlTarget: Element | null = target
  while (htmlTarget && !(htmlTarget instanceof HTMLElement)) htmlTarget = htmlTarget.parentElement
  return !!htmlTarget?.isContentEditable
}

const controlSurface = (node: Node | null) => {
  if (!node) return null
  const el = node instanceof Element ? node : node.parentElement
  if (!el || isEditableControl(el)) return null
  return el.closest(DJ_SELECT_SURFACE)
}

const blockControlSelection = (event: Event) => {
  const target = event.target
  if (!(target instanceof Element) || !controlSurface(target)) return
  event.preventDefault()
}

// iOS Safari can still paint a selection sheet after a hold even when CSS
// asks for no selection. Drop that range without touching page copy.
const clearControlSelection = () => {
  const sel = document.getSelection()
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return
  if (controlSurface(sel.anchorNode) || controlSurface(sel.focusNode)) sel.removeAllRanges()
}

export const installDj = () => {
  if (installed) return
  installed = true
  seenMode300 = getMode300()
  installScope()
  installPhosphor()
  setXyPadHandler(setXyPad)
  document.addEventListener("selectstart", blockControlSelection)
  document.addEventListener("contextmenu", blockControlSelection)
  document.addEventListener("selectionchange", clearControlSelection)
  void import("./waveform.ts").then((m) => {
    refreshWave = m.refreshWave
    m.installWaveform()
  }).catch(() => {})

  // Pitch fader keys move in 0.1% steps (1% with PageUp/PageDown), not in
  // fader-position steps.
  document.addEventListener("keydown", (e) => {
    const el = e.target as HTMLElement | null
    if (el instanceof HTMLInputElement && el.classList.contains("dj-pitch")) {
      const d: Deck = el.dataset.deck === "b" ? "b" : "a"
      const k = e.key
      const step = k === "PageUp" ? 1 : k === "PageDown" ? -1 : k === "ArrowUp" || k === "ArrowRight" ? 0.1 : k === "ArrowDown" || k === "ArrowLeft" ? -0.1 : 0
      if (!step && k !== "Home" && k !== "End") return
      e.preventDefault()
      cancelPitchGlide()
      const cur = getPitch(d) * 100
      setDeckPct(d, k === "Home" ? -range(d) : k === "End" ? range(d) : cur + step)
      setTarget(d)
      sync(true)
      return
    }
    if (el?.classList.contains("dj-key-dial")) {
      const d = keyDialDeck(el)
      const key = e.key
      const dir = key === "ArrowUp" || key === "ArrowRight" || key === "PageUp" ? 1 : key === "ArrowDown" || key === "ArrowLeft" || key === "PageDown" ? -1 : 0
      if (key === "Home") setKeyShiftDial(d, KEY_SHIFT_MIN)
      else if (key === "End") setKeyShiftDial(d, KEY_SHIFT_MAX)
      else if (key === "0") setKeyShiftDial(d, KEY_SHIFT_DEFAULT)
      else if (dir) setKeyShiftDial(d, getKeyShift(d) + dir)
      else return
      e.preventDefault()
      return
    }
    if (el?.classList.contains("dj-slice-dial")) {
      if (padMode !== "slice") return
      const key = e.key
      const dir = key === "ArrowUp" || key === "ArrowRight" || key === "PageUp" ? 1 : key === "ArrowDown" || key === "ArrowLeft" || key === "PageDown" ? -1 : 0
      if (key === "Home") setSliceDomain(2)
      else if (key === "End") setSliceDomain(16)
      else if (dir) setSliceDomain(stepSliceDomain(sliceDomain, dir))
      else return
      e.preventDefault()
      return
    }
    if (el?.classList.contains("dj-knob")) {
      const found = knobOf(el)
      const k = found?.k
      if (!k) return
      const key = e.key
      if (key === "Escape" && found.id.startsWith("trim-")) {
        knobSet(el, k.def)
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      const v = k.get()
      const dir = key === "ArrowUp" || key === "ArrowRight" || key === "PageUp" ? 1 : key === "ArrowDown" || key === "ArrowLeft" || key === "PageDown" ? -1 : 0
      if (key === "Home") knobSet(el, k.min)
      else if (key === "End") knobSet(el, k.max)
      else if (dir) {
        let n = v + dir * (key.startsWith("Page") ? k.big : k.step)
        // Keys step across the centre dead zone instead of sticking in it.
        if (k.dead && Math.abs(n) < DEAD) n = Math.abs(v) < DEAD ? dir * DEAD : 0
        knobSet(el, n)
      } else return
      e.preventDefault()
      return
    }
    // F switches the master FX on and off (not while typing or with a modifier).
    // Shift+F is Deck B pitch up (Serato); bare F stays this toggle.
    // Dialogs and typing still own the key, same as the other deck shortcuts.
    if ((e.key === "f" || e.key === "F") && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat && !e.isComposing) {
      if (el instanceof HTMLInputElement && el.type !== "range") return
      if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || el?.isContentEditable) return
      if (!document.querySelector(".dj") || document.querySelector<HTMLElement>(".dj")?.hidden) return
      if (modalDialogOpen()) return
      e.preventDefault()
      setFxOn(!fxOn)
    }
  })

  // Slicer domain dial: rotary drag, vertical drag, click-to-notch, wheel.
  let sliceDrag: { el: HTMLElement; id: number; y: number; start: SliceDomainBeats; moved: boolean } | null = null
  const sliceDialFromPointer = (el: HTMLElement, e: PointerEvent) => {
    const box = el.getBoundingClientRect()
    const dx = e.clientX - (box.left + box.width / 2)
    const dy = e.clientY - (box.top + box.height / 2)
    if (dx * dx + dy * dy < 16) return sliceDomain
    return sliceDomainFromAngle(pointerAngleDeg(dx, dy))
  }
  document.addEventListener("pointerdown", (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>(".dj-slice-dial")
    if (!el || padMode !== "slice" || (e.pointerType === "mouse" && e.button !== 0)) return
    e.preventDefault()
    el.focus({ preventScroll: true })
    try {
      el.setPointerCapture(e.pointerId)
    } catch {}
    sliceDrag = { el, id: e.pointerId, y: e.clientY, start: sliceDomain, moved: false }
  })
  document.addEventListener("pointermove", (e) => {
    if (!sliceDrag || e.pointerId !== sliceDrag.id) return
    const dy = sliceDrag.y - e.clientY
    if (Math.abs(dy) > 3 || Math.abs(e.movementX) > 0 || Math.abs(e.movementY) > 0) sliceDrag.moved = true
    if (Math.abs(dy) >= 11) {
      let next = sliceDrag.start
      const steps = Math.trunc(dy / 22)
      const dir = Math.sign(steps)
      for (let n = 0; n < Math.abs(steps); n++) next = stepSliceDomain(next, dir)
      setSliceDomain(next)
      return
    }
    setSliceDomain(sliceDialFromPointer(sliceDrag.el, e))
  })
  const endSliceDrag = (e: PointerEvent) => {
    if (!sliceDrag || e.pointerId !== sliceDrag.id) return
    if (!sliceDrag.moved) setSliceDomain(sliceDialFromPointer(sliceDrag.el, e))
    sliceDrag = null
  }
  document.addEventListener("pointerup", endSliceDrag)
  document.addEventListener("pointercancel", endSliceDrag)
  document.addEventListener("dblclick", (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>(".dj-slice-dial")
    if (el && padMode === "slice") setSliceDomain(SLICE_DOMAIN_DEFAULT)
  })
  let sliceWheelAcc = 0
  document.addEventListener(
    "wheel",
    (e) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(".dj-slice-dial")
      if (!el || padMode !== "slice") return
      e.preventDefault()
      sliceWheelAcc += e.deltaY
      while (Math.abs(sliceWheelAcc) >= 25) {
        setSliceDomain(stepSliceDomain(sliceDomain, sliceWheelAcc > 0 ? -1 : 1))
        sliceWheelAcc -= Math.sign(sliceWheelAcc) * 25
      }
    },
    { passive: false }
  )

  // Key shift dial: notched vertical drag, wheel, keys; 0 / double-tap resets.
  let keyDrag: { el: HTMLElement; id: number; y: number; start: number; moved: boolean } | null = null
  document.addEventListener("pointerdown", (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>(".dj-key-dial")
    if (!el || (e.pointerType === "mouse" && e.button !== 0)) return
    e.preventDefault()
    el.focus({ preventScroll: true })
    try {
      el.setPointerCapture(e.pointerId)
    } catch {}
    keyDrag = { el, id: e.pointerId, y: e.clientY, start: getKeyShift(keyDialDeck(el)), moved: false }
  })
  document.addEventListener("pointermove", (e) => {
    if (!keyDrag || e.pointerId !== keyDrag.id) return
    const dy = keyDrag.y - e.clientY
    if (Math.abs(dy) > 3) keyDrag.moved = true
    const steps = Math.trunc(dy / 11)
    setKeyShiftDial(keyDialDeck(keyDrag.el), keyDrag.start + steps)
  })
  const endKeyDrag = (e: PointerEvent) => {
    if (keyDrag && e.pointerId === keyDrag.id) keyDrag = null
  }
  document.addEventListener("pointerup", endKeyDrag)
  document.addEventListener("pointercancel", endKeyDrag)
  document.addEventListener("dblclick", (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>(".dj-key-dial")
    if (el) setKeyShiftDial(keyDialDeck(el), KEY_SHIFT_DEFAULT)
  })
  let keyTap = { t: 0, el: null as Element | null, x: 0, y: 0 }
  document.addEventListener("pointerup", (e) => {
    const el = (e.target as Element | null)?.closest?.(".dj-key-dial")
    if (!(el instanceof HTMLElement)) return
    const now = performance.now()
    if (keyTap.el === el && now - keyTap.t < 320 && Math.hypot(e.clientX - keyTap.x, e.clientY - keyTap.y) < 24) {
      setKeyShiftDial(keyDialDeck(el), KEY_SHIFT_DEFAULT)
      keyTap = { t: 0, el: null, x: 0, y: 0 }
    } else {
      keyTap = { t: now, el, x: e.clientX, y: e.clientY }
    }
  })
  let keyWheelAcc = 0
  document.addEventListener(
    "wheel",
    (e) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(".dj-key-dial")
      if (!el) return
      e.preventDefault()
      keyWheelAcc += e.deltaY
      while (Math.abs(keyWheelAcc) >= 25) {
        const d = keyDialDeck(el)
        setKeyShiftDial(d, getKeyShift(d) + (keyWheelAcc > 0 ? -1 : 1))
        keyWheelAcc -= Math.sign(keyWheelAcc) * 25
      }
    },
    { passive: false }
  )

  // Knobs: drag up/down, or the wheel; double-click resets.
  let drag: { el: HTMLElement; id: number; y: number; start: number } | null = null
  document.addEventListener("pointerdown", (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>(".dj-knob")
    if (el?.classList.contains("dj-slice-dial") || el?.classList.contains("dj-key-dial")) return
    const k = knobOf(el ?? null)?.k
    if (!el || !k) return
    e.preventDefault()
    el.focus({ preventScroll: true })
    try {
      el.setPointerCapture(e.pointerId)
    } catch {}
    drag = { el, id: e.pointerId, y: e.clientY, start: k.get() }
  })
  document.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return
    const k = knobOf(drag.el)?.k
    if (k) knobSet(drag.el, drag.start + (drag.y - e.clientY) * k.perPx)
  })
  const endDrag = (e: PointerEvent) => {
    if (drag && e.pointerId === drag.id) drag = null
  }
  document.addEventListener("pointerup", endDrag)
  document.addEventListener("pointercancel", endDrag)
  document.addEventListener("dblclick", (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>(".dj-knob")
    if (el?.classList.contains("dj-slice-dial") || el?.classList.contains("dj-key-dial")) return
    const k = knobOf(el ?? null)?.k
    if (el && k) knobSet(el, k.def)
  })
  let wheelAcc = 0
  document.addEventListener(
    "wheel",
    (e) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(".dj-knob")
      if (el?.classList.contains("dj-key-dial")) return
      const k = knobOf(el ?? null)?.k
      if (!el || !k) return
      e.preventDefault()
      wheelAcc += e.deltaY
      while (Math.abs(wheelAcc) >= 25) {
        knobSet(el, k.get() + (wheelAcc > 0 ? -1 : 1) * Math.max(k.step, k.big / 5))
        wheelAcc -= Math.sign(wheelAcc) * 25
      }
    },
    { passive: false }
  )

  document.addEventListener("pointerdown", (e) => {
    if ((e.target as Element | null)?.closest?.(".dj-pitch")) cancelPitchGlide()
  })

  document.addEventListener("input", (e) => {
    const el = e.target as HTMLElement | null
    if (el instanceof HTMLInputElement && el.classList.contains("dj-pitch")) onPitchInput(el)
    else if (el instanceof HTMLInputElement && el.classList.contains("dj-vol")) onVolInput(el)
    else if (el instanceof HTMLInputElement && el.classList.contains("dj-xfade")) {
      xf = Math.max(0, Math.min(1, Number(el.value) || 0))
      if (Math.abs(xf - 0.5) < 0.03) xf = 0.5 // detent at the centre
      getEngine()?.setXfade(xf)
      mixChanged()
      applyFxSoon()
      syncXfade()
    }
  })

  // Double tap (or double click) a fader to reset it (pitch to 0, volume to full).
  let lastTap = { t: 0, el: null as Element | null, x: 0, y: 0 }
  document.addEventListener("pointerup", (e) => {
    const el = (e.target as Element | null)?.closest?.(".dj-pitch,.dj-vol")
    if (!(el instanceof HTMLInputElement)) return
    const now = performance.now()
    if (lastTap.el === el && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 24) {
      resetFader(el)
      lastTap = { t: 0, el: null, x: 0, y: 0 }
    } else {
      lastTap = { t: now, el, x: e.clientX, y: e.clientY }
    }
  })
  document.addEventListener("dblclick", (e) => {
    const el = (e.target as Element | null)?.closest?.(".dj-pitch,.dj-vol")
    if (el instanceof HTMLInputElement) resetFader(el)
  })
  document.addEventListener("focusin", (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>(".dj-pitch")
    if (el) setTarget(el.dataset.deck === "b" ? "b" : "a")
  })

  // FX on/off button. Pointer: pressing switches it on at once (so a roll
  // captures its slice at the press); a quick release latches, a hold longer
  // than HOLD_MS is momentary and returns to the state it had. Keyboard
  // activation (Enter / Space) just toggles.
  document.addEventListener("pointerdown", (e) => {
    const btn = (e.target as Element | null)?.closest?.<HTMLElement>(".dj-fx-on")
    if (!btn || (e.pointerType === "mouse" && e.button !== 0)) return
    try {
      btn.setPointerCapture(e.pointerId)
    } catch {}
    fxPress = { id: e.pointerId, at: performance.now(), prev: fxOn }
    if (!fxOn) setFxOn(true)
  })
  // Pads. Roll: press and hold loops that many beats, slide a finger to
  // another pad to change the size. Slip off lets go on the audible playhead;
  // Slip on rejoins the hidden timeline. Slice: a tap queues the jump for the
  // next slice line.
  document.addEventListener("pointerdown", (e) => {
    const pad = (e.target as Element | null)?.closest?.<HTMLElement>(".dj-pad")
    if (!pad || (e.pointerType === "mouse" && e.button !== 0)) return
    const i = Number(pad.dataset.pad) || 0
    if (pad.dataset.layer === "slice") return sliceHit(getActive(), i, pad)
    if (pad.dataset.layer === "pitch") return pitchHit(getActive(), i, pad)
    if (!rollHold) rollStart(e.pointerId, getActive(), i)
  })
  document.addEventListener("pointermove", (e) => {
    if (!rollHold || e.pointerId !== rollHold.id) return
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest?.<HTMLElement>('.dj-pad[data-layer="roll"]')
    const i = under ? Number(under.dataset.pad) : -1
    if (i < 0 || i === rollHold.pad) return
    rollHold.pad = i
    getEngine()?.roll(rollHold.deck, true, ROLL_BEATS[i] * beatSeconds(rollHold.deck))
    markRollPad(i)
  })
  const padRelease = (e: PointerEvent) => {
    if (rollHold && e.pointerId === rollHold.id) rollEnd()
  }
  document.addEventListener("pointerup", padRelease)
  document.addEventListener("pointercancel", padRelease)
  window.addEventListener("blur", rollEnd)

  const fxRelease = (e: PointerEvent, cancelled: boolean) => {
    if (!fxPress || e.pointerId !== fxPress.id) return
    const { at, prev } = fxPress
    fxPress = null
    const held = performance.now() - at >= HOLD_MS
    if (cancelled) setFxOn(prev)
    else if (prev) setFxOn(held) // was on: a tap switches off, a hold stays on
    else setFxOn(!held) // was off: a tap latches on, a hold lets go
  }
  document.addEventListener("pointerup", (e) => fxRelease(e, false))
  document.addEventListener("pointercancel", (e) => fxRelease(e, true))

  document.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return
    const btn = (e.target as Element | null)?.closest?.<HTMLElement>(".dj-play")
    if (!btn) return
    playDeck(getActive())
  })
  document.addEventListener("click", (e) => {
    const el = e.target as Element | null
    const btn = el?.closest?.<HTMLElement>(
      ".dj-skip-back,.dj-skip-fwd,.dj-interval,.dj-resync,.dj-double,.dj-chip,.dj-play,.dj-prev,.dj-aim,.dj-sync-deck,.dj-range,.dj-fx-type,.dj-fx-on,.dj-fx-deck,.cd-mixer,.dj-slip,.dj-mode,.dj-pad,.dj-pitch-range-btn,.dj-pitch-rst,.dj-rec,.dj-rec-save"
    )
    if (!btn) return
    if (btn.classList.contains("dj-fx-deck")) {
      setFxDeck(nextFxDeck(fxDeck))
      return sync()
    }
    if (btn.classList.contains("dj-mode")) {
      padMode = MODES[(MODES.indexOf(padMode) + 1) % MODES.length]
      return sync()
    }
    if (btn.classList.contains("dj-pitch-range-btn")) {
      const next = btn.dataset.range
      if (isPitchRange(next)) setPitchPlayRange(next)
      return sync()
    }
    if (btn.classList.contains("dj-pitch-rst")) {
      resetPitchPlay()
      return sync()
    }
    if (btn.classList.contains("dj-pad")) {
      // Pointer presses are handled on pointerdown; this is the keyboard.
      if (e.detail !== 0) return
      const i = Number(btn.dataset.pad) || 0
      const deck = getActive()
      if (btn.dataset.layer === "slice") sliceHit(deck, i, btn)
      else if (btn.dataset.layer === "pitch") pitchHit(deck, i, btn)
      else if (!rollHold) {
        rollStart(-1, deck, i)
        window.setTimeout(rollEnd, Math.max(300, ROLL_BEATS[i] * beatSeconds(deck) * 3000))
      }
      return
    }
    if (btn.classList.contains("cd-mixer")) return // handled in player.ts (toggleMixer)
    if (btn.classList.contains("dj-play")) {
      if (e.detail === 0) playDeck(getActive())
      return
    }
    if (btn.classList.contains("dj-prev")) return stepDeck(getActive(), -1)
    if (btn.classList.contains("dj-rec-save")) {
      const format = btn.dataset.format === "wav" ? "wav" : "small"
      void import("./record.ts").then((m) => {
        m.saveRecording(format)
        sync()
      }).catch(() => {})
      return
    }
    if (btn.classList.contains("dj-rec")) {
      void import("./record.ts").then(async (m) => {
        // While a take waits for wav / small, rec starts a new one.
        if (m.recState().recording) await m.stopRecording({ defer: true })
        else await m.startRecording()
        sync()
      }).catch(() => {})
      return
    }
    if (btn.classList.contains("dj-keylock")) {
      const d: Deck = btn.dataset.deck === "b" ? "b" : "a"
      setKeyLock(d, !getKeyLock(d))
      sync()
      return
    }
    if (btn.classList.contains("dj-slip")) {
      const d: Deck = btn.dataset.deck === "b" ? "b" : "a"
      setSlip(d, !getSlip(d))
      sync()
      return
    }
    if (btn.classList.contains("dj-fx-on")) {
      if (e.detail === 0) setFxOn(!fxOn) // keyboard
      return
    }
    if (btn.classList.contains("dj-sync-deck")) {
      tapPitchSync(btn.dataset.deck === "b" ? "b" : "a")
      return
    }
    if (btn.classList.contains("dj-range")) {
      const d: Deck = btn.classList.contains("dj-range-deck")
        ? (btn.dataset.deck === "b" ? "b" : "a")
        : getActive()
      toggleRange(d)
      return sync(true)
    }
    if (btn.classList.contains("dj-fx-type")) {
      fxType = (btn.dataset.type as FxType) ?? "reverb"
      applyFx()
      setXyPad(padHold?.x ?? 0, padHold?.y ?? 0.5, !!padHold)
      return sync()
    }
    if (btn.classList.contains("dj-skip-back")) jump(-1)
    else if (btn.classList.contains("dj-skip-fwd")) jump(1)
    else if (btn.classList.contains("dj-interval")) {
      cycleBeatInterval()
      sync()
    } else if (btn.classList.contains("dj-resync")) resync()
    else if (btn.classList.contains("dj-double")) {
      const from: Deck = btn.dataset.from === "b" ? "b" : "a"
      doubleDeck(from)
      // The copy brings the source pitch; keep it inside the target's range.
      const to = other(from)
      const lim = range(to) / 100
      if (Math.abs(getPitch(to)) > lim) setPitch(to, Math.max(-lim, Math.min(lim, getPitch(to))))
      sync()
    } else if (btn.classList.contains("dj-aim")) setTarget(getActive() === "a" ? "b" : "a")
    else if (btn.classList.contains("dj-chip")) onChipTap(btn.dataset.deck === "b" ? "b" : "a")
  })

  // Touching anything in a channel (faders, knobs, slip), or a slip
  // button on the page, selects that deck; the mixer's play button acts on the selected deck.
  // Chip taps decide select vs mute on click, so they skip this early select.
  document.addEventListener(
    "pointerdown",
    (e) => {
      if ((e.target as Element | null)?.closest?.(".dj-chip")) return
      const chan = (e.target as Element | null)?.closest?.<HTMLElement>(".mixer-chan[data-deck],.dj-slip[data-deck],.dj-stem[data-deck]")
      if (chan) setTarget(chan.dataset.deck === "b" ? "b" : "a")
    },
    true
  )
  document.addEventListener("focusin", (e) => {
    if ((e.target as Element | null)?.closest?.(".dj-chip")) return
    const chan = (e.target as Element | null)?.closest?.<HTMLElement>(".mixer-chan[data-deck]")
    if (chan) setTarget(chan.dataset.deck === "b" ? "b" : "a")
  })

  const dlg = document.querySelector<HTMLDialogElement>(".mixer-dialog")
  dlg?.addEventListener("close", () => {
    document.documentElement.classList.remove("mixer-open")
    dlg.style.translate = ""
    dlg.style.transition = ""
    document.querySelector<HTMLElement>(".mixer-backdrop")?.style.removeProperty("opacity")
    xfSnapHome()
    parkWaves("home")
    syncMixerButton()
    if (mixerOpener?.isConnected && !wideMixer.matches) mixerOpener.focus({ preventScroll: true })
    mixerOpener = null
    // After focus, so a scroll-into-view on the opener is put back first.
    sheetLocksPage = false
    syncPageLock()
  })
  wideMixer.addEventListener("change", applyWide)
  watchMixerPane()
  applyWide()

  const sheetOpen = () => !!dlg?.open && !wideMixer.matches && document.documentElement.classList.contains("mixer-open")

  const trimEscapeTarget = () => {
    if (drag?.el.dataset.knob?.startsWith("trim-")) return drag.el
    const el = document.activeElement
    if (el instanceof HTMLElement && el.dataset.knob?.startsWith("trim-")) return el
    return null
  }

  // Esc closes the sheet (a non-modal dialog doesn't do it by itself).
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return
    const trimEl = trimEscapeTarget()
    if (trimEl) {
      const k = knobOf(trimEl)?.k
      if (k) knobSet(trimEl, k.def)
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (sheetOpen()) closeMixer()
  })
  // A tap anywhere outside the sheet closes it. While the sheet is open the
  // dimmed backdrop catches the tap (so it doesn't also flip a disc or press a
  // button behind it); the traveling crossfader sits above it and still works.
  const backdrop = document.querySelector<HTMLElement>(".mixer-backdrop")
  backdrop?.addEventListener("click", () => {
    if (sheetOpen()) closeMixer()
  })
  // Drag the sheet down by its grab handle strip (the top of the sheet) to close
  // it. The strip has touch-action: none, so the browser doesn't take the touch
  // over as a scroll (that used to cancel the pull after a few pixels), and
  // nothing inside the sheet (faders, knobs, pads) starts a pull. The sheet
  // follows the finger with `translate` (the open/closed slide uses it too, so
  // releasing hands over to the same transition). Past a threshold or with a
  // fast flick down it closes, otherwise it springs back.
  const grab = dlg?.querySelector<HTMLElement>(".mixer-grab")
  let pull: { id: number; y: number; dy: number; h: number; t: number; v: number } | null = null
  const setPull = (dy: number) => {
    if (!dlg || !pull) return
    pull.dy = dy
    dlg.style.translate = `0 ${dy}px`
    backdrop?.style.setProperty("opacity", String(Math.max(0, 1 - dy / pull.h)))
  }
  grab?.addEventListener("pointerdown", (e) => {
    if (!dlg || !sheetOpen() || closingTimer || pull || (e.pointerType === "mouse" && e.button !== 0)) return
    pull = { id: e.pointerId, y: e.clientY, dy: 0, h: dlg.getBoundingClientRect().height, t: e.timeStamp, v: 0 }
    dlg.style.transition = "none"
    backdrop?.style.setProperty("transition", "none")
    try {
      grab.setPointerCapture(e.pointerId)
    } catch {}
  })
  grab?.addEventListener("pointermove", (e) => {
    if (!pull || e.pointerId !== pull.id) return
    const dy = Math.max(0, e.clientY - pull.y)
    const dt = e.timeStamp - pull.t
    if (dt > 0) pull.v = (dy - pull.dy) / dt // px per ms, last move
    pull.t = e.timeStamp
    setPull(dy)
  })
  const endPull = (e: PointerEvent) => {
    if (!pull || e.pointerId !== pull.id || !dlg) return
    const { dy, h, v } = pull
    pull = null
    dlg.style.transition = "" // back to the sheet's own translate transition
    backdrop?.style.removeProperty("transition")
    backdrop?.style.removeProperty("opacity")
    const close = e.type !== "pointercancel" && (dy > Math.min(120, h * 0.3) || (v > 0.4 && dy > 16))
    if (close) closeMixer() // glides on from where the finger let go
    dlg.style.translate = ""
  }
  grab?.addEventListener("pointerup", endPull)
  grab?.addEventListener("pointercancel", endPull)

  onPlatterTouch(setTarget)
  onSoundChange(() => {
    applyMixer()
    sync()
    syncXfade()
  })
  onPlayerChange(() => {
    const mode300 = getMode300()
    if (mode300 !== seenMode300) {
      seenMode300 = mode300
      cancelPitchGlide()
    }
    applyFxSoon()
    sync()
  })
  installStems()
  installRec()
  applyMixer()
  sync(true)
  syncXfade()
  installMidi(midiHost())
}

const fmtRec = (s: number) => {
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return m + ":" + (sec < 10 ? "0" : "") + sec
}
let recWired = false
const syncRec = () => {
  void import("./record.ts").then((m) => {
    const st = m.recState()
    document.querySelectorAll<HTMLButtonElement>(".dj-rec").forEach((b) => {
      b.setAttribute("aria-pressed", st.recording ? "true" : "false")
      b.setAttribute("aria-label", st.recording ? "Stop recording" : "Record the mix")
      b.title = st.recording ? "stop rec" : "rec"
    })
    document.querySelectorAll<HTMLElement>(".dj-rec-meta").forEach((el) => {
      el.hidden = !st.recording && !st.pending
    })
    document.querySelectorAll<HTMLElement>(".dj-rec-time").forEach((el) => {
      el.hidden = !st.recording
      if (st.recording) el.textContent = fmtRec(st.elapsed)
    })
    document.querySelectorAll<HTMLElement>(".dj-rec-pick").forEach((el) => {
      el.hidden = st.recording || !st.pending
    })
  }).catch(() => {})
}
const installRec = () => {
  if (recWired) return
  recWired = true
  void import("./record.ts").then((m) => m.onRecChange(() => syncRec())).catch(() => {})
}

// ---- agent controls (src/webmcp.ts) --------------------------------------
// The same state the mixer UI drives, for WebMCP tools: every setter repaints
// the controls exactly like a touch would.

export const mixState = () => ({
  crossfader: xf,
  volume: { ...vol },
  filter: { a: chanFilter.a / 100, b: chanFilter.b / 100 },
  trim: { a: trimPosToDb(chanTrim.a), b: trimPosToDb(chanTrim.b) },
  pitchRange: { a: range("a"), b: range("b") },
  linked,
  syncLead,
  // pending = waiting for wind-up / next bar; running = the fader is moving
  crossfading: xfRun ? { to: xfRun.to, bars: xfRun.bars, phase: xfRun.phase } : null,
  lastCrossfade: xfLast
})

const stopXfade = () => {
  if (!xfRun) return
  window.clearInterval(xfRun.timer)
  const r = { ok: false as const, error: "interrupted" }
  xfLast = { ...r, to: xfRun.to, bars: xfRun.bars }
  xfRun.done(r)
  xfRun = null
}

export const setCrossfader = (x: number) => {
  stopXfade()
  moveXfade(x)
}
const moveXfade = (x: number) => {
  xf = Math.max(0, Math.min(1, x))
  getEngine()?.setXfade(xf)
  mixChanged()
  applyFxSoon()
  syncXfade()
}

export const setVolumeLevel = (d: Deck, v: number) => {
  vol[d] = Math.max(0, Math.min(1, v))
  getEngine()?.setVolume(d, vol[d])
  mixChanged()
  sync(true)
}

export const setFilterLevel = (d: Deck, k: number) => {
  KNOBS[`filter-${d}`].set(Math.max(-1, Math.min(1, k)) * 100)
  sync()
}

export const setTrimLevel = (d: Deck, db: number) => {
  const pos = db < 0 ? (db / TRIM_DB_MIN) * TRIM_POS_MIN : db > 0 ? (db / TRIM_DB_MAX) * TRIM_POS_MAX : 0
  KNOBS[`trim-${d}`].set(pos)
  sync()
}

export const setTrimMidi = (d: Deck, v: number) => {
  KNOBS[`trim-${d}`].set(trimMidiToPos(v))
  sync()
}

/** Pitch in percent. Widens the deck to the +/-66 range when the value needs it,
 * so a screw down to -44% is reachable without changing the default fine range. */
export const setPitchPercent = (d: Deck, pct: number) => {
  cancelPitchGlide()
  if (Math.abs(pct) > range(d) && range(d) < 66) rangeIx[d] = 1
  if (linked && Math.abs(pct) > range(other(d)) && range(other(d)) < 66) rangeIx[other(d)] = 1
  setDeckPct(d, clampPct(d, pct))
  sync(true)
  return getPitch(d) * 100
}

/** Set the pitch fader range for a deck to 33 or 66. */
export const setPitchRange = (d: Deck, pct: 33 | 66) => {
  cancelPitchGlide()
  rangeIx[d] = pct === 66 ? 1 : 0
  setPitch(d, clampPct(d, getPitch(d) * 100) / 100)
  sync(true)
  return range(d)
}

/** Jump a deck by N beats on its grid (negative = back). */
export const jumpBeats = (d: Deck, beats: number) => {
  const eng = getEngine()
  if (!eng || !trackReady(d) || !currentBpm(d)) return false
  const secs = beats * beatSeconds(d)
  eng.skip(d, secs)
  nudgePlatter(d, secs * DEG_PER_SEC_AT_1X)
  deckMoved({ kind: "jump", deck: d, beats })
  return true
}

/** Hold or release a roll on a deck (beats: 1/32 .. 4). Follows that deck's Slip toggle. */
export const setRoll = (d: Deck, on: boolean, beats = 1) => {
  if (!on) {
    getEngine()?.roll(d, false, 0)
    deckMoved({ kind: "loop", deck: d, beats: 0 })
    return { on: false }
  }
  const i = ROLL_BEATS.findIndex((b) => Math.abs(b - beats) < 1e-9)
  const pad = i >= 0 ? i : 5
  getEngine()?.roll(d, true, ROLL_BEATS[pad] * beatSeconds(d))
  deckMoved({ kind: "loop", deck: d, beats: ROLL_BEATS[pad] })
  return { on: true, beats: ROLL_BEATS[pad] }
}

/** Loop N bars of the current bar, heard times times, then continue forward. */
export const loopBars = (d: Deck, bars: number, times: number, on = true) => {
  const eng = getEngine()
  if (!eng || !trackReady(d) || !currentBpm(d)) return { ok: false as const, error: 'deck ' + d + ' is not loaded or has no BPM' }
  const beat = beatSeconds(d)
  eng.loopBars(d, on, bars * 4 * beat, 4 * beat, times)
  // A counted bar loop replaces the held roll, if any. The wordmark reads
  // its repeat state from the worklet rather than expiring the roll by timer.
  if (on) deckMoved({ kind: "loop", deck: d, beats: 0 })
  return { ok: true as const, bars, times, on }
}

/** Master reverb / flanger for agents. mix 0..1, seconds = flanger LFO period or reverb decay. */
export const setFxAgent = (opts: { type?: FxType | 'off'; mix?: number; seconds?: number; amount?: number; deck?: FxDeck }) => {
  if (opts.deck) fxDeck = opts.deck
  if (opts.type === 'off') {
    fxWet = 0
    fxSecOverride = null
    applyFx()
    sync()
    return fxState()
  }
  if (opts.type) fxType = opts.type
  if (typeof opts.mix === 'number') fxWet = Math.round(Math.max(0, Math.min(1, opts.mix)) * 100)
  if (typeof opts.seconds === 'number') fxSecOverride = opts.seconds
  if (typeof opts.amount === 'number') fxDepth = Math.max(0, Math.min(1, opts.amount))
  fxOn = true
  applyFx()
  sync()
  return fxState()
}

export const fxState = () => {
  const pad = padMap()
  const mix = xyPadLiveWet(fxOn, pad ? pad.wet : null, fxWet / 100)
  const seconds = pad && (fxType === "reverb" || fxType === "flanger") ? pad.seconds : (fxSecOverride ?? fxSeconds())
  return {
    type: mix > 0 ? fxType : 'off',
    mix,
    seconds: Math.round(seconds * 1000) / 1000,
    amount: pad ? pad.depth : fxDepth,
    deck: fxDeck
  }
}


const runDouble = (from: Deck) => {
  doubleDeck(from)
  const to = other(from)
  const lim = range(to) / 100
  if (Math.abs(getPitch(to)) > lim) setPitch(to, Math.max(-lim, Math.min(lim, getPitch(to))))
  sync()
}

const toggleRecord = () => {
  void import("./record.ts").then(async (m) => {
    if (m.recState().recording) await m.stopRecording({ defer: true })
    else await m.startRecording()
    sync()
  }).catch(() => {})
}

/** Keyboard mixer actions from the Serato map (pads, sync, pitch step, doubles, rec). */
export const handleMixerHotkey = (action: HotkeyAction, phase: "down" | "up") => {
  if (!installed) return
  if (action.type === "pad") {
    if (padMode === "fx") return
    if (!currentTrack(action.deck)) return
    setActive(action.deck)
    const el = document.querySelector<HTMLElement>(`.dj-pad[data-layer="${padMode}"][data-pad="${action.pad}"]`)
    if (action.phase === "up" || phase === "up") {
      if (padMode === "roll" && keyRoll && keyRoll.deck === action.deck && keyRoll.pad === action.pad) {
        keyRoll = null
        rollEnd()
      }
      return
    }
    if (padMode === "slice") sliceHit(action.deck, action.pad, el)
    else if (padMode === "pitch") pitchHit(action.deck, action.pad, el)
    else if (padMode === "roll") {
      if (rollHold) rollEnd()
      keyRoll = { deck: action.deck, pad: action.pad }
      rollStart(-2, action.deck, action.pad)
    }
    return
  }
  if (phase !== "down") return
  if (action.type === "sync") {
    if (!currentTrack(action.deck) || !currentTrack(other(action.deck))) return
    tapPitchSync(action.deck)
    return
  }
  if (action.type === "pitch") {
    if (!currentTrack(action.deck)) return
    cancelPitchGlide()
    setDeckPct(action.deck, getPitch(action.deck) * 100 + action.dir * PITCH_STEP_PCT)
    setTarget(action.deck)
    sync(true)
    return
  }
  if (action.type === "double") {
    if (!trackReady(action.from)) return
    runDouble(action.from)
    return
  }
  if (action.type === "record") toggleRecord()
}

/** Tempo match deck d to the other deck, like the sync button aimed at it. */
export const syncTo = (d: Deck) => {
  const ok = syncDeck(other(d), d, range(d) / 100)
  sync(true)
  return ok
}

/** Move a deck's playhead (track seconds), platter and audio together. */
export const seekDeck = (d: Deck, seconds: number) => seekPlayhead(d, seconds)

// Beat grid: like the slice and roll pads, beats are counted from the track's
// first downbeat in track time (60 / BPM), bars are 4 beats.
// Timeline time, so a slipping roll does not move the grid under a pending crossfade.
const gridBeats = (d: Deck) => (getEngine()!.timelineTime(d) - gridOffset(d)) / beatSeconds(d)
const beatPhase = (d: Deck) => {
  const t = gridBeats(d)
  return t - Math.floor(t)
}
/** Beats from the first downbeat, and the fraction within the current beat (0..1). */
export const beatInfo = (d: Deck) => {
  if (!getEngine() || !trackReady(d) || !currentBpm(d)) return null
  const beats = gridBeats(d)
  return { beats: Math.round(beats * 1000) / 1000, phase: Math.round((beats - Math.floor(beats)) * 1000) / 1000, bar: Math.round((((beats % 4) + 4) % 4) * 1000) / 1000 }
}
/** Wall-clock seconds until deck d reaches its next bar line whose bar count
 * is a multiple of every (1 = next bar, 4 = next 4-bar phrase). 0 when it is
 * not playing, null without a beat grid. */
export const secondsToBar = (d: Deck, every = 1) => {
  if (!getEngine() || !trackReady(d) || !currentBpm(d)) return null
  if (!isPlaying(d)) return 0
  const span = 4 * every
  const b = gridBeats(d)
  return ((Math.ceil(b / span + 0.005) * span - b) * beatSeconds(d)) / deckCruise(d)
}
/** Wall-clock seconds of one beat on deck d at its current pitch. */
export const beatWallSeconds = (d: Deck) => beatSeconds(d) / deckCruise(d)
/** Nudge deck d so its beat lines up with the other deck's, and its downbeat
 * with the other deck's when both have an analysed grid (bars line up too).
 * Returns the shift in beats. */
export const alignBeat = (d: Deck) => {
  const eng = getEngine()
  const o = other(d)
  if (!eng || !trackReady(d) || !trackReady(o) || !currentBpm(d) || !currentBpm(o)) return null
  const bars = !!currentTrack(d)?.grid && !!currentTrack(o)?.grid
  const m = bars ? 4 : 1
  const bo = gridBeats(o) % m
  const bd = gridBeats(d) % m
  let diff = bo - bd
  diff -= Math.round(diff / m) * m
  if (Math.abs(diff) > 0.005) seekDeck(d, eng.trackTime(d) + diff * beatSeconds(d))
  return diff
}

type XfadeResult = { ok: true; startedAt: number; seconds: number; beatOffset: number; released: boolean } | { ok: false; error: string }
let xfRun: { to: Deck; bars: number; phase: "pending" | "running"; timer: number; done: (r: XfadeResult) => void } | null = null
let xfLast: (XfadeResult & { to: Deck; bars: number }) | null = null

/** Crossfade to deck "to" over a whole number of bars of the outgoing deck,
 * starting on its next bar line. The incoming deck is started (if paused) and
 * beat aligned first. With release, the incoming deck's pitch then glides back
 * to 0 over the same time (its own tempo and key). end stops the fader short
 * (e.g. 0.5 to hold both decks up). every > 1 starts it on the next line of
 * that many bars instead (a stopped target is started just before, so it
 * comes in from its cue point). Resolves when done. */
export const autoCrossfade = (to: Deck, bars: number, release = false, end?: number, every = 1) =>
  new Promise<XfadeResult>((resolve) => {
    stopXfade()
    const from = other(to)
    const eng = getEngine()
    if (!eng || !trackReady(from) || !trackReady(to)) return resolve({ ok: false, error: "both decks need a loaded track" })
    if (!currentBpm(from) || !currentBpm(to)) return resolve({ ok: false, error: "both decks need a known BPM" })
    if (!isPlaying(from)) return resolve({ ok: false, error: `deck ${from} is not playing` })
    // Mark the fade pending right away so get_state shows it during wind-up
    // and the wait for the next bar line (not only once the fader moves).
    const finish = (r: XfadeResult) => {
      if (xfRun === run) xfRun = null
      xfLast = { ...r, to, bars }
      resolve(r)
    }
    const run = { to, bars, phase: "pending" as "pending" | "running", timer: 0, done: finish }
    xfRun = run
    let cue0: number | null = null
    const startIn = () => {
      if (isPlaying(to)) return 0
      if (every > 1) cue0 = eng.trackTime(to)
      playDeck(to)
      return brakeSeconds(getBrake(to)) / 2 + 0.15 // wind up, then align
    }
    const begin = () => {
      if (xfRun !== run) return
      alignBeat(to)
      const rate = deckCruise(from)
      const bar = 4 * beatSeconds(from)
      const t = eng.timelineTime(from) - gridOffset(from)
      const wait = ((Math.ceil(t / bar + 0.02) * bar - t) / rate) * 1000
      const seconds = (bars * bar) / rate
      const x0 = xf
      const x1 = end ?? (to === "b" ? 1 : 0)
      let t0 = 0
      window.setTimeout(() => {
        if (xfRun !== run) return
        if (cue0 !== null) seekDeck(to, cue0) // phrase start: in from the cue point
        alignBeat(to) // once more on the bar line: catches drift from the wind up
        run.phase = "running"
        t0 = performance.now()
        run.timer = window.setInterval(() => {
          const k = Math.min(1, (performance.now() - t0) / (seconds * 1000))
          moveXfade(x0 + (x1 - x0) * k)
          if (k < 1) return
          window.clearInterval(run.timer)
          // how far apart the beats were as the fade ended, in beats
          let off = beatPhase(from) - beatPhase(to)
          off = Math.round((off - Math.round(off)) * 1000) / 1000
          const p0 = getPitch(to) * 100
          if (!release || p0 === 0) return finish({ ok: true, startedAt: eng.trackTime(from), seconds, beatOffset: off, released: false })
          const t1 = performance.now()
          run.timer = window.setInterval(() => {
            const j = Math.min(1, (performance.now() - t1) / (seconds * 1000))
            setDeckPct(to, p0 * (1 - j))
            sync()
            if (j < 1) return
            window.clearInterval(run.timer)
            finish({ ok: true, startedAt: eng.trackTime(from), seconds, beatOffset: off, released: true })
          }, 60)
        }, 30)
      }, wait)
    }
    const go = () => window.setTimeout(begin, startIn() * 1000)
    if (every <= 1) return go()
    const lead = isPlaying(to) ? 0 : brakeSeconds(getBrake(to)) / 2 + 0.15
    const beat = beatWallSeconds(from)
    let pre = (secondsToBar(from, every) ?? 0) - lead - beat
    if (pre < 0) pre += every * 4 * beat
    window.setTimeout(() => xfRun === run && go(), pre * 1000)
  })

// MIDI host: every hardware action goes through the same setters the mixer
// mouse and touch paths already use, so faders, knobs and the playhead stay
// visually in sync.
const midiHost = (): MidiHost => ({
  play: (d) => {
    setActive(d)
    playDeck(d)
  },
  prev: (d) => {
    setActive(d)
    stepDeck(d, -1)
  },
  cueDown: (d) => cueHoldStart(d),
  cueUp: (d) => cueHoldEnd(d),
  sync: (d) => {
    setActive(d)
    syncTo(d)
  },
  setPitchPos: (d, pos01) => {
    const x = Math.max(0, Math.min(1, pos01)) * 2 - 1
    const input = document.querySelector<HTMLInputElement>(`.dj-pitch[data-deck="${d}"]`)
    if (input) {
      input.value = String(x)
      onPitchInput(input)
      return
    }
    setDeckPct(d, posToPct(d, x))
    sync(true)
  },
  setVolume: (d, v) => setVolumeLevel(d, v),
  setCrossfader: (v) => setCrossfader(v),
  setFilter: (d, bipolar) => setFilterLevel(d, bipolar),
  setBrake: (d, v) => {
    setBrake(d, Math.max(0, Math.min(1, v)))
    sync()
  },
  setKey: (d, semis) => {
    setKeyShift(d, clampKeyShift(semis))
    sync()
  },
  setTrim: (d, v) => setTrimMidi(d, v),
  jogTouch: (d, down) => {
    if (down) beginWaveformDrag(d)
    else {
      endWaveformDrag(d, (settle) => {
        const eng = getEngine()
        settleWaveformDrag(d, settle && eng ? eng.trackTime(d) : null)
      })
    }
  },
  jog: (d, ticks, scratch) => {
    const deg = ticks * 2.4
    if (scratch) {
      moveWaveformDrag(d, deg)
      return
    }
    const eng = getEngine()
    if (eng && trackReady(d)) seekPlayhead(d, eng.trackTime(d) + ticks * 0.004)
    else nudgePlatter(d, deg)
  },
  padDown: (d, pad) => {
    setActive(d)
    const el = document.querySelector<HTMLElement>(`.dj-pad[data-pad="${pad}"]`)
    if (padMode === "slice") return sliceHit(d, pad, el)
    if (padMode === "pitch") return pitchHit(d, pad, el)
    if (rollHold) rollEnd()
    rollStart(-2, d, pad)
  },
  padUp: () => {
    if (padMode === "roll" || rollHold) rollEnd()
  },
  stem: (d, kind) => {
    stemTap(d, kind)
    sync()
  },
  fxOn: () => setFxOn(!fxOn),
  setFxWet: (v) => {
    fxWet = Math.round(Math.max(0, Math.min(1, v)) * 100)
    applyFx()
    sync()
  },
  nudgeFxWet: (ticks) => {
    fxWet = Math.max(0, Math.min(100, fxWet + ticks))
    applyFx()
    sync()
  },
  nudgeFxBeat: (ticks) => {
    fxBeat = Math.max(0, Math.min(BEATS.length - 1, fxBeat + Math.sign(ticks)))
    fxSecOverride = null
    applyFx()
    sync()
  },
  nudgeFxPos: (ticks) => {
    fxPos = Math.round(snap0(Math.max(-100, Math.min(100, fxPos + ticks))))
    applyFx()
    sync()
  },
  setFxType: (type) => {
    fxType = (type as typeof fxType) || "reverb"
    applyFx()
    sync()
  },
  cycleFxDeck: () => {
    setFxDeck(nextFxDeck(fxDeck))
    sync()
  },
  rec: () => {
    void import("./record.ts").then(async (m) => {
      if (m.recState().recording) await m.stopRecording({ defer: true })
      else await m.startRecording()
      sync()
    }).catch(() => {})
  },
  keyLock: (d) => {
    setKeyLock(d, !getKeyLock(d))
    sync()
  },
  slip: (d) => {
    setSlip(d, !getSlip(d))
    sync()
  },
  active: () => getActive(),
  ledState: () => {
    const padsOn = () =>
      Array.from({ length: 8 }, (_, i) => {
        const el = document.querySelector<HTMLElement>(`.dj-pad[data-pad="${i}"]`)
        if (!el) return false
        return el.getAttribute("aria-pressed") === "true" || el.classList.contains("is-now") || el.classList.contains("is-hit")
      })
    const stemLit = (d: Deck, k: StemKind) => stemView(d)[k] !== "on"
    return {
      play: { a: isPlaying("a"), b: isPlaying("b") },
      cue: {
        a: !!currentTrack("a") && !isPlaying("a") && cueWasSet("a"),
        b: !!currentTrack("b") && !isPlaying("b") && cueWasSet("b")
      },
      sync: { a: linked && syncLead === "a", b: linked && syncLead === "b" },
      pads: { a: padsOn(), b: padsOn() },
      stems: {
        a: { v: stemLit("a", "v"), d: stemLit("a", "d") },
        b: { v: stemLit("b", "v"), d: stemLit("b", "d") }
      },
      fx: fxOn,
      rec: document.querySelector(".dj-rec")?.getAttribute("aria-pressed") === "true"
    }
  }
})

