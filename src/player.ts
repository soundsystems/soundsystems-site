// Serato-style playlist with two independent decks. Deck A is the top record
// (the disc), deck B the bottom (the vinyl). Each has its own track, play /
// pause, pitch and platter: scratch one while the other plays. The platter
// drives the playhead: one revolution is 1.8s of audio (33 1/3 rpm), forward
// and backward. The playlist comes from /api/playlist (managed at /admin);
// when it is empty the player UI stays hidden and only the scratch sound is
// available.
//
// Queue: the shuffled session order is deck A, deck B, then "up next". When a
// deck's track ends it plays the next track in up next (the one it finished
// goes to the back, so the list keeps cycling). The playlist dialog
// (queue.ts) reorders up next and loads tracks onto either deck.

import { isHeld, isSpinningUp, isWorked, matchPlatter, nudgePlatter, onPlatterWork, setPairedTransport, setPlatterAudioClock, snapPlatter, type Deck, type Transport } from "./cd-drag.ts"
import { brakeCurve } from "./logo-brake.ts"
import { selectedBeatInterval } from "./beat-interval.ts"
import { censorWallSeconds } from "./censor.ts"
import { syncCoverTint, syncPlatterTint } from "./color-cycle-art.ts"
import { deckMoved } from "./deck-moves.ts"
import { persistDblcupUnlock } from "./color-cycle-dblcup.ts"
import { SCREW_RATE } from "./logo-eggs-gesture.ts"
import {
  installMiniSwipe,
  miniSwipeBlocksClick,
  miniSwipePlayCommitSlide,
  miniSwipeTakeSlide,
  type MiniSwipeSkip
} from "./mini-swipe.ts"
import { miniHomeScrollsOnClick, miniPlayerMode } from "./mini-state.ts"
import { createPrevTapMemory, prevTap } from "./prev-step.ts"
import { clampKeyShift, heardCamelot, KEY_SHIFT_DEFAULT } from "./key-shift.ts"
import { DEG_PER_SEC_AT_1X } from "./sound-engine-consts.ts"
import { loadRoll, readText, setTitle } from "./roll.ts"
import { currentDecodeProfile } from "./decode-profile.ts"
import { convertDecodedPlanes } from "./pcm-convert.ts"
import { fitStem, stemLag, takeProbe, type StemProbe } from "./stem-align.ts"
import { mediaSessionMeta } from "./media-session-meta.ts"
import { overlapEngineAndTrackFetch } from "./deck-fetch.ts"
import { hotkeysBlocked, PITCH_BEND, resolveHotkey, type HotkeyAction } from "./serato-hotkeys.ts"
import { scheduleIdle } from "./idle.ts"
import { prefetchUrl } from "./prefetch.ts"
import type { PackedOverview } from "./wave-overview.ts"
import {
  getEngine,
  isSoundOn,
  loadEngine,
  onSoundChange,
  preloadEngineChunk,
  setKeepRunning,
  setSound,
  unlockAudio
} from "./sound.ts"

// The stacked waveform is its own chunk (with the mixer). Loaded during the
// decode, so measuring the track does not wait on it and the entry stays small.
type WaveApi = typeof import("./waveform.ts")
let waveApi: WaveApi | null = null
let wavePending: Promise<void> | null = null
const warmWave = () => {
  if (waveApi || wavePending) return
  wavePending = import("./waveform.ts").then((m) => {
    waveApi = m
  }).catch(() => {
    // A stale or unavailable visual chunk must never prevent audio loading.
  }).finally(() => {
    wavePending = null
  })
}
const withWave = (fn: (wave: WaveApi) => void) => {
  if (!waveApi) return
  try {
    fn(waveApi)
  } catch {
    // A visual-only failure must not block the audio buffer transfer.
  }
}

export type Track = {
  id: string
  title: string
  url: string
  /** Track artist for lock-screen / Media Session. Missing on older playlist rows. */
  artist?: string | null
  art?: string | null
  /** SoundCloud page for this track, when the playlist snapshot has one. */
  link?: string | null
  bpm?: number | null
  /** Camelot key (scripts/stems/make-keys.mjs), e.g. 8A. */
  key?: string | null
  /** Beat grid (scripts/stems/make-keys.mjs): exact BPM and the first downbeat in seconds. */
  grid?: { bpm: number; offset: number; conf?: number } | null
  /** Integrated loudness (LUFS) and true peak (dBTP) of what the deck plays (scripts/stems/make-keys.mjs). */
  loudness?: { lufs: number; peak: number } | null
  /** Sections on the beat grid (scripts/stems/sections.py): bars [start, end), label, dB from the track's loud level, energy 0..1, drums/vocals present. */
  sections?: Section[] | null
  /** Pre-separated vocals and drums (scripts/stems), same timeline as url. */
  stems?: { vocals: string; drums: string } | null
}
export type Section = { start: number; end: number; label: string; db: number; energy: number; drums?: boolean; vocals?: boolean }
type Mode = "idle" | "playing" | "paused"
type DeckState = {
  track: Track | null
  loadedId: string | null
  mode: Mode
  loading: boolean
  failed: boolean
  seq: number
  /** Played since this track was loaded (else it is cued at the start). */
  started: boolean
  /** Decoded length and rate of the loaded track (stems are fitted to it). */
  len: number
  sr: number
  /** A few windows of the track, to line the stems up with it. */
  probe: StemProbe | null
}

// Decode profile is picked once per session: desktop native stereo 44.1 kHz,
// or the mobile streamed WASM path that keeps the same rate without a
// full-track Float32 AudioBuffer.

const DECKS = ["a", "b"] as const
const other = (d: Deck): Deck => (d === "a" ? "b" : "a")
const mk = (): DeckState => ({ track: null, loadedId: null, mode: "idle", loading: false, failed: false, seq: 0, started: false, len: 0, sr: 0, probe: null })
const decks: Record<Deck, DeckState> = { a: mk(), b: mk() }
let upNext: Track[] = []
let active: Deck = "a" // last touched deck: Space, the skip buttons, cue and the media keys go here
let fetched = false
// CDJ cue point per deck, in track seconds. A load starts at 0 (the engine
// has no separate start cue; loadTrack always begins there).
const cuePoint: Record<Deck, number> = { a: 0, b: 0 }
const cueSet: Record<Deck, boolean> = { a: false, b: false }
// Holds in progress (pointer and the C key). A preview plays only while this
// is non-zero. cueLatch: play was pressed during the hold, so release keeps
// playing instead of parking back on the cue.
const cueHolds: Record<Deck, number> = { a: 0, b: 0 }
const cueLatch: Record<Deck, boolean> = { a: false, b: false }
const cuePointers = new Map<number, Deck>()
let cueKey: Deck | null = null
const cueHotkeys = new Map<string, Deck>()
const bendHotkeys = new Map<string, Deck>()
const bend: Record<Deck, number> = { a: 0, b: 0 }
const CUE_EPS = 0.08 // seconds: still "on the cue" after a frame of rate slew
// True once the playlist request finished (with or without tracks).
let playlistSettled = false

// Turntable wind up and down. The brake knob (one per deck, in the mixer)
// sets the stop time: 0 is an instant cut, the default (about 1 s, the
// original feel) is the middle of the knob, the far end is a long screwed-down
// stop of 3.5 s. Starting up takes half as long as stopping. Persisted in
// localStorage, per deck.
const BRAKE_KEY = "ss.brake"
// Exactly the knob position where 3.5 * b^2 = 1 s, so the default wind-up
// (rate 5.5) and wind-down (rate 2.2, decel 170) are the main 81252dd values.
export const BRAKE_DEFAULT = Math.sqrt(1 / 3.5)
export const BRAKE_MAX_SECONDS = 3.5
/** Stop time in seconds for a knob position 0..1 (0 = instant). */
export const brakeSeconds = (b: number) => (b < 0.02 ? 0 : BRAKE_MAX_SECONDS * b * b)
const brake: Record<Deck, number> = { a: BRAKE_DEFAULT, b: BRAKE_DEFAULT }
try {
  const saved = JSON.parse(localStorage.getItem(BRAKE_KEY) ?? "null") as Partial<Record<Deck, number>> | null
  for (const d of ["a", "b"] as const) {
    const v = saved?.[d]
    // 0.53 was the earlier default (a 0.983 s stop); treat it as the default.
    if (typeof v === "number" && Number.isFinite(v)) brake[d] = v === 0.53 ? BRAKE_DEFAULT : Math.max(0, Math.min(1, v))
  }
} catch {}
const windUp = (d: Deck) => {
  const t = brakeSeconds(brake[d])
  return t === 0 ? 400 : 5.5 / t // 0 -> 1x in about half a second at the default
}
const windDown = (d: Deck) => {
  const t = brakeSeconds(brake[d])
  return t === 0 ? { velocity: 0, rate: 400, decel: 1e5 } : { velocity: 0, rate: 2.2 / t, decel: 170 / t }
}
export const getBrake = (d: Deck) => brake[d]
export const setBrake = (d: Deck, v: number) => {
  brake[d] = Math.max(0, Math.min(1, v))
  try {
    localStorage.setItem(BRAKE_KEY, JSON.stringify(brake))
  } catch {}
  applyTransport()
}

// Stems: per deck, vocals and drums can be muted (tap) or soloed (hold or
// double tap). The stem files load on first use; the engine plays
// mix * m + vocals * v + drums * d, so "other" is whatever is left.
// Key lock (master tempo), per deck, on by default: pitch fader and sync
// change the tempo, not the key (the engine time-stretches; at 0% it is the
// plain signal). Persisted in localStorage.
const KEYLOCK_KEY = "ss.keylock"
const keyLock: Record<Deck, boolean> = { a: true, b: true }
try {
  const saved = JSON.parse(localStorage.getItem(KEYLOCK_KEY) ?? "null") as Partial<Record<Deck, boolean>> | null
  for (const d of ["a", "b"] as const) if (typeof saved?.[d] === "boolean") keyLock[d] = saved[d]
} catch {}
const pushKeyLock = () => {
  const eng = getEngine()
  for (const d of ["a", "b"] as const) eng?.setKeyLock(d, keyLock[d])
}
export const getKeyLock = (d: Deck) => keyLock[d]
export const setKeyLock = (d: Deck, on: boolean) => {
  keyLock[d] = on
  try {
    localStorage.setItem(KEYLOCK_KEY, JSON.stringify(keyLock))
  } catch {}
  pushKeyLock()
  syncUi()
}

// Key shift per deck, integer semitones, a full octave (-12..+12). Resets
// when a new track loads (Serato). Instant doubles copy the source deck.
// Not persisted.
const keyShift: Record<Deck, number> = { a: KEY_SHIFT_DEFAULT, b: KEY_SHIFT_DEFAULT }
const pushKeyShift = () => {
  const eng = getEngine()
  for (const d of ["a", "b"] as const) eng?.setKeyShift(d, keyShift[d])
}
export const getKeyShift = (d: Deck) => keyShift[d]
export const setKeyShift = (d: Deck, n: number) => {
  keyShift[d] = clampKeyShift(n)
  pushKeyShift()
  syncUi()
}
const resetKeyShift = (d: Deck) => {
  if (keyShift[d] === KEY_SHIFT_DEFAULT) return
  keyShift[d] = KEY_SHIFT_DEFAULT
  getEngine()?.setKeyShift(d, KEY_SHIFT_DEFAULT)
}

export type StemKind = "v" | "d"
export type StemMode = "on" | "mute" | "solo"
// lvl: levels set by an agent (set_stems), 0..1 each for vocals, drums and
// "other"; null means the tap/solo modes decide.
export type StemLevels = { v: number; d: number; o: number }
type StemState = {
  id: string | null
  v: StemMode
  d: StemMode
  ready: boolean
  loading: boolean
  failed: boolean
  lvl: StemLevels | null
  abort: AbortController | null
}
const freshStem = (id: string | null = null): StemState => ({
  id,
  v: "on",
  d: "on",
  ready: false,
  loading: false,
  failed: false,
  lvl: null,
  abort: null
})
const cloneStem = (s: StemState): StemState => ({
  id: s.id,
  v: s.v,
  d: s.d,
  ready: s.ready,
  loading: false,
  failed: s.failed,
  lvl: s.lvl ? { ...s.lvl } : null,
  abort: null
})
const stem: Record<Deck, StemState> = { a: freshStem(), b: freshStem() }
const stemFor = (d: Deck) => {
  const id = decks[d].track?.id ?? null
  if (stem[d].id !== id) {
    stem[d].abort?.abort()
    stem[d] = freshStem(id)
  }
  return stem[d]
}
const stemsWanted = (s: StemState) => s.v !== "on" || s.d !== "on" || !!s.lvl
const levelsOf = (s: StemState): StemLevels => {
  if (s.lvl) return s.lvl
  const solo = s.v === "solo" || s.d === "solo"
  return { o: solo ? 0 : 1, v: s.v === "solo" ? 1 : solo || s.v === "mute" ? 0 : 1, d: s.d === "solo" ? 1 : solo || s.d === "mute" ? 0 : 1 }
}
export const stemView = (d: Deck) => {
  const s = stemFor(d)
  return { has: !!decks[d].track?.stems, v: s.v, d: s.d, ready: s.ready, loading: s.loading || (stemsWanted(s) && !s.ready && !s.failed), levels: levelsOf(s) }
}
const applyStems = (d: Deck) => {
  const s = stem[d]
  const eng = getEngine()
  if (!eng || !s.ready) return
  const l = levelsOf(s)
  const g = { m: l.o, v: l.v - l.o, d: l.d - l.o }
  eng.setStemGains(d, g)
  waveApi?.setWaveStemGains(d, g)
}
const yieldMain = () => new Promise<void>((resolve) => window.setTimeout(resolve, 0))
const resample = async (a: Int16Array, from: number, to: number) => {
  if (from === to) return a
  const n = Math.round((a.length * to) / from)
  const out = new Int16Array(n)
  const k = from / to
  const last = a.length - 1
  for (let i = 0; i < n; i++) {
    const x = i * k
    const j = Math.floor(x)
    const f = x - j
    const y0 = a[Math.min(j, last)]!
    out[i] = y0 + (a[Math.min(j + 1, last)]! - y0) * f
    if (i > 0 && (i & 65535) === 0) await yieldMain()
  }
  return out
}
// iOS WebKit can Jetsam if the next decodeAudioData starts before the previous
// AudioBuffer has been released. A short gap lets native decode memory drop.
const DECODE_GAP_MS = 100
const decodeGap = () => new Promise<void>((resolve) => window.setTimeout(resolve, DECODE_GAP_MS))
const staleStem = (d: Deck, s: StemState, seq: number, ac: AbortController) =>
  ac.signal.aborted || seq !== decks[d].seq || stem[d] !== s

const fetchStem = async (url: string, signal: AbortSignal) => {
  const r = await fetch(url, { signal })
  if (!r.ok) throw new Error(String(r.status))
  return r.arrayBuffer()
}

// One stem at a time: fetch, decode to Int16 at the track rate, drop the
// compressed bytes, then the next stem. Holding both MP3s plus two decoded
// AudioBuffers is what OOMs iOS Chrome / Safari.
const decodeStemFile = async (
  d: Deck,
  s: StemState,
  seq: number,
  ac: AbortController,
  url: string,
  ctx: BaseAudioContext,
  sr: number
) => {
  for (let tries = 0; ; tries++) {
    try {
      if (staleStem(d, s, seq, ac)) return null
      const data = await fetchStem(url, ac.signal)
      if (staleStem(d, s, seq, ac)) return null
      const out = await decode(data, ctx, sr, "stem")
      return out
    } catch (e) {
      if (staleStem(d, s, seq, ac)) return null
      if (tries > 0) throw e
    }
  }
}

// One stem decode pipeline at a time, including across decks. Two overlapping
// decodeAudioData calls is where phones (especially Low Power Mode) fall over.
let stemGate: Promise<void> = Promise.resolve()
const syncStemWave = (from: Deck, to: Deck) => {
  if (!waveApi) return
  if (!decks[to].loadedId || decks[to].loadedId !== decks[from].loadedId) return
  try {
    waveApi.copyDeckWave(from, to)
    if (stem[to].ready) applyStems(to)
  } catch {
    // A visual-only failure must not block stem playback.
  }
}
const loadStemsNow = async (d: Deck) => {
  const st = decks[d]
  const t = st.track
  const s = stemFor(d)
  const eng = getEngine()
  if (!eng || !t?.stems || s.ready || s.loading) return
  if (st.loadedId !== t.id || !eng.hasTrack(d)) {
    if (!st.loading && stemsWanted(s)) {
      s.failed = true
      syncUi()
    }
    return
  }
  const seq = st.seq
  const ac = new AbortController()
  s.abort = ac
  s.loading = true
  s.failed = false
  syncUi()
  try {
    let v = await decodeStemFile(d, s, seq, ac, t.stems.vocals, eng.ctx, st.sr)
    if (!v || staleStem(d, s, seq, ac)) return
    let dr = await decodeStemFile(d, s, seq, ac, t.stems.drums, eng.ctx, st.sr)
    if (!dr || staleStem(d, s, seq, ac)) return
    const lag = await stemLag(st.probe, v.pcm, dr.pcm, st.sr, yieldMain, v.pcmR, dr.pcmR)
    if (staleStem(d, s, seq, ac)) return
    const fv = fitStem(v.pcm, st.len, lag)
    const fd = fitStem(dr.pcm, st.len, lag)
    const fvR = v.pcmR ? fitStem(v.pcmR, st.len, lag) : null
    const fdR = dr.pcmR ? fitStem(dr.pcmR, st.len, lag) : null
    v = null
    dr = null
    // Measure the visual first, while the buffers are still on this thread.
    // loadStems transfers them to the worklet and detaches the arrays.
    if (waveApi) {
      try {
        await waveApi.setDeckWaveStems(d, fv, fd, fvR, fdR)
      } catch {
        // A visual-only failure must not block the audio buffer transfer.
      }
    }
    if (staleStem(d, s, seq, ac)) return
    if (!getEngine()?.hasTrack(d) || fv.length !== st.len || fd.length !== st.len) {
      s.failed = true
      return
    }
    const accepted = await Promise.resolve(eng.loadStems(d, fv, fd, fvR, fdR))
    if (staleStem(d, s, seq, ac)) return
    if (accepted === false) {
      s.ready = false
      s.failed = true
      return
    }
    s.ready = true
    s.failed = false
    applyStems(d)
    syncStemWave(d, other(d))
  } catch {
    // Keep mute / solo so the next tap can retry instead of looking like the
    // button undid itself after a decoder or memory hiccup.
    if (!staleStem(d, s, seq, ac)) s.failed = true
  } finally {
    if (s.abort === ac) s.abort = null
    s.loading = false
    syncUi()
  }
}
const loadStems = (d: Deck) => {
  const run = stemGate.then(() => loadStemsNow(d), () => loadStemsNow(d))
  stemGate = run.then(
    () => {},
    () => {}
  )
  return run
}
// The engine drops a deck's stems when a track is (re)loaded onto it.
const stemsReloaded = (d: Deck) => {
  const s = stemFor(d)
  s.ready = false
  s.failed = false
  if (stemsWanted(s)) void loadStems(d)
}
const setStem = (d: Deck, k: StemKind, mode: StemMode) => {
  const s = stemFor(d)
  if (!decks[d].track?.stems) return
  s[k] = mode
  s.lvl = null
  s.failed = false
  const o: StemKind = k === "v" ? "d" : "v"
  if (mode === "solo" && s[o] === "solo") s[o] = "on"
  if (s.ready) applyStems(d)
  else if (stemsWanted(s)) void loadStems(d)
  syncUi()
}
/** Agent stem levels (0..1; omitted ones keep their level). Loads the stems
 * if needed; the buttons show mute or solo to match. False without stems. */
export const setStemLevels = (d: Deck, l: Partial<StemLevels>) => {
  const s = stemFor(d)
  if (!decks[d].track?.stems) return false
  const c = (x: number | undefined, f: number) => (x === undefined ? f : Math.max(0, Math.min(1, x)))
  const cur = levelsOf(s)
  const n = { v: c(l.v, cur.v), d: c(l.d, cur.d), o: c(l.o, cur.o) }
  s.lvl = n
  s.v = n.o === 0 && n.v > 0 && n.d === 0 ? "solo" : n.v === 0 ? "mute" : "on"
  s.d = n.o === 0 && n.d > 0 && n.v === 0 ? "solo" : n.d === 0 ? "mute" : "on"
  s.failed = false
  if (s.ready) applyStems(d)
  else void loadStems(d)
  syncUi()
  return true
}
/** Tap: mute or unmute (a soloed stem goes back to normal). */
export const stemTap = (d: Deck, k: StemKind) => {
  const cur = stemFor(d)[k]
  setStem(d, k, cur === "on" ? "mute" : "on")
}
/** Hold or double tap: solo. */
export const stemSolo = (d: Deck, k: StemKind) => setStem(d, k, "solo")

// Pitch per deck as a fraction (+0.08 = +8%). Like a turntable's pitch fader
// it changes the platter speed, so tempo and pitch move together.
const pitch: Record<Deck, number> = { a: 0, b: 0 }

// Logo easter eggs. 300 mode writes the 0.78x screw onto both pitch faders
// (-22%) with key lock off so pitch drops with the platter. Hold-to-brake
// uses the same wind-down / wind-up ramps as pause and play, without
// changing deck transport mode.
export { SCREW_RATE }
const MODE300_PITCH = Math.round((SCREW_RATE - 1) * 100) / 100
let mode300 = false
let logoBrake = false
let savedPitch: Record<Deck, number> | null = null
let savedKeyLock: Record<Deck, boolean> | null = null
// Cold-start 300 mode: play A from the triple-click gesture, then double A
// onto B once A is decoded. Turning 300 off cancels both.
let mode300PlayPending = false
let mode300DoublePending = false
let miniTap = false
export const getMode300 = () => mode300
export const getLogoBrake = () => logoBrake
export const deckCruise = (d: Deck) => 1 + pitch[d] + bend[d]
export const setLogoBrake = (on: boolean) => {
  if (logoBrake === on) return
  logoBrake = on
  if (on) logoBrakeClock = true
  applyTransport()
}
const cancelMode300Pending = () => {
  mode300PlayPending = false
  mode300DoublePending = false
}
const doubleMode300 = () => {
  try {
    doubleDeck("a", "b")
  } catch {}
}
/** After a cold 300-mode start, play A if needed and double once A is ready. */
const finishMode300Pending = () => {
  if (!mode300) {
    cancelMode300Pending()
    return
  }
  if (mode300PlayPending && decks.a.track && !decks.a.loading) {
    mode300PlayPending = false
    if (!isPlaying("a")) playDeck("a")
  }
  if (!mode300DoublePending) return
  if (!trackReady("a") || !isPlaying("a")) return
  mode300DoublePending = false
  doubleMode300()
}
/** Unlock audio in the triple-click, start deck A, and double when A is ready. */
const startMode300ColdPlay = () => {
  gesture()
  mode300DoublePending = true
  if (!decks.a.track || decks.a.loading) mode300PlayPending = true
  else playDeck("a")
  finishMode300Pending()
}
export const setMode300 = (on: boolean) => {
  if (on === getMode300()) return
  if (on) {
    savedPitch = { a: pitch.a, b: pitch.b }
    savedKeyLock = { a: keyLock.a, b: keyLock.b }
    keyLock.a = false
    keyLock.b = false
    pushKeyLock()
    pitch.a = MODE300_PITCH
    pitch.b = MODE300_PITCH
    mode300 = true
    persistDblcupUnlock()
    if (!isPlaying()) startMode300ColdPlay()
    else doubleMode300()
  } else {
    cancelMode300Pending()
    miniTap = false
    mode300 = false
    // Cancel in-flight play requests too, so a late decode cannot restart either deck.
    for (const d of DECKS) pauseDeckNow(d)
    if (savedPitch) {
      pitch.a = savedPitch.a
      pitch.b = savedPitch.b
      savedPitch = null
    }
    if (savedKeyLock) {
      keyLock.a = savedKeyLock.a
      keyLock.b = savedKeyLock.b
      savedKeyLock = null
      pushKeyLock()
    }
  }
  applyTransport()
  syncUi()
}

// Slip mode per deck (Pioneer CDJ style): while on, a hidden playhead keeps
// running at the deck's tempo through scratching, holds, brakes and pauses,
// and playback picks up from it when the hand lets go or play resumes.
const slip: Record<Deck, boolean> = { a: false, b: false }
const slipSent: Record<Deck, string> = { a: "", b: "" }
export const getSlip = (d: Deck) => slip[d]
export const setSlip = (d: Deck, on: boolean) => {
  slip[d] = on
  updateSlip()
  listeners.forEach((fn) => fn())
}
const updateSlip = () => {
  const eng = getEngine()
  if (!eng) return
  for (const d of DECKS) {
    const st = decks[d]
    const live = st.started && st.mode !== "idle"
    const divert = live && (st.mode !== "playing" || isWorked(d))
    const cruise = live ? deckCruise(d) : 0
    // Vinyl needle for the whole spin-up, so key lock cannot clip the pitch rise.
    const vinyl = live && st.mode === "playing" && isSpinningUp(d) && !logoBrake
    const key = `${slip[d]}|${divert}|${cruise.toFixed(4)}|${vinyl}`
    if (key === slipSent[d]) continue
    slipSent[d] = key
    eng.setSlip(d, { on: slip[d], divert, cruise, vinyl })
  }
}

// Deck A flip censor: reverse immediately while a hidden slip head cruises,
// then rejoin on the beat grid. Does not touch the user's slip a toggle.
let censoringA = false
const endDeckACensor = (restore: boolean) => {
  if (!censoringA) return
  censoringA = false
  const eng = getEngine()
  eng?.censor("a", { on: false })
  if (restore && decks.a.mode === "playing" && !isHeld("a")) {
    snapPlatter("a", DEG_PER_SEC_AT_1X * deckCruise("a"))
  }
  applyTransport()
}
const startDeckACensor = () => {
  if (decks.a.mode !== "playing" || !trackReady("a") || logoBrake) return
  const eng = getEngine()
  if (!eng) return
  const cruise = deckCruise("a")
  if (!(cruise > 0)) return
  // currentBpm is the track's base tempo. Cruise scales wall-clock length only.
  const bpm = currentBpm("a")
  const grid = gridOffset("a")
  // Retrigger keeps the running slip head; quantize from that timeline.
  // A tap can leave slip diverted for a frame, so read the hidden head.
  const pos = eng.timelineTime("a")
  const beats = selectedBeatInterval()
  const dur = censorWallSeconds(bpm, cruise, pos, grid, beats)
  censoringA = true
  eng.onCensorDone((d) => {
    if (d === "a") endDeckACensor(true)
  })
  eng.censor("a", bpm == null ? { on: true, dur, cruise, grid, beats } : { on: true, dur, cruise, bpm, grid, beats })
  if (!isHeld("a")) snapPlatter("a", -DEG_PER_SEC_AT_1X * cruise)
  applyTransport()
}

const anyPlaying = () => decks.a.mode === "playing" || decks.b.mode === "playing"

// While the page is hidden there are no animation frames, so the platter
// model doesn't run. The audio keeps going on its own clock: hold or ramp the
// deck rates there (the playhead lives in the audio thread either way).
const driveHidden = () => {
  const eng = getEngine()
  if (!eng || !document.hidden) return
  const rate = (d: Deck) =>
    decks[d].mode === "playing" && !logoBrake ? (d === "a" && censoringA ? -deckCruise(d) : deckCruise(d)) : 0
  const stop = Math.max(brakeSeconds(brake.a), brakeSeconds(brake.b))
  eng.driveRates(rate("a"), rate("b"), anyPlaying() ? 0.12 : Math.max(0.005, 0.3 * stop))
}

// Logo hold brakes every playing deck on one shared stop time, so a pair of
// doubled or synced decks cannot walk apart because the knobs differ.
const playingBrakeSeconds = () => {
  let t = 0
  if (decks.a.mode === "playing") t = Math.max(t, brakeSeconds(brake.a))
  if (decks.b.mode === "playing") t = Math.max(t, brakeSeconds(brake.b))
  return t
}
let logoBrakeClock = false
let logoAudioClockOn = false
const sharedLogoCurve = (spinningUp: boolean) => brakeCurve(playingBrakeSeconds(), spinningUp)
const transportOf = (d: Deck): Transport | null => {
  const m = decks[d].mode
  if (logoBrake && m === "playing") {
    const curve = sharedLogoCurve(false)
    return { velocity: 0, rate: curve.rate, decel: curve.decel }
  }
  if (d === "a" && censoringA && m === "playing") {
    return { velocity: -DEG_PER_SEC_AT_1X * deckCruise(d), rate: windUp(d) }
  }
  if (m === "playing") {
    const rate = logoBrakeClock && !logoBrake ? sharedLogoCurve(true).rate : windUp(d)
    return { velocity: DEG_PER_SEC_AT_1X * deckCruise(d), rate }
  }
  return m === "paused" ? windDown(d) : null
}
const syncLogoBrakeClock = (allowDisarm = true) => {
  const spinning = isSpinningUp("a") || isSpinningUp("b")
  if (logoBrake || (logoBrakeClock && (!allowDisarm || spinning))) {
    logoBrakeClock = true
    const eng = getEngine()
    if (eng && !logoAudioClockOn) {
      logoAudioClockOn = true
      setPlatterAudioClock(() => eng.ctx.currentTime * 1000)
    }
    return
  }
  if (!logoBrakeClock && !logoAudioClockOn) return
  logoBrakeClock = false
  logoAudioClockOn = false
  setPlatterAudioClock(null)
}
const applyTransport = () => {
  driveHidden()
  for (const d of DECKS) {
    if (decks[d].mode === "playing") decks[d].started = true
  }
  // Arm the shared audio clock before the kick so the first brake step
  // already integrates on AudioContext time. Disarm only after the kick,
  // once a release has finished winding back up.
  syncLogoBrakeClock(false)
  setPairedTransport(transportOf("a"), transportOf("b"))
  // Transport (and the immediate platter kick) must land before slip/vinyl.
  updateSlip()
  syncLogoBrakeClock()
}

// Auto gain: every track plays at about the same loudness. A static gain per
// deck toward LOUDNESS_TARGET from the track's measured loudness (stems ride
// along, they are inside the deck), cut up to 12 dB and boosted up to 3 dB
// as long as the true peak stays under +1 dBTP (the master limiter catches the
// rest). No data: 0 dB.
const LOUDNESS_TARGET = -13 // LUFS
export const trackGainDb = (t: Track | null | undefined) => {
  const l = t?.loudness
  if (!l || !Number.isFinite(l.lufs)) return 0
  let g = Math.max(-12, Math.min(3, LOUDNESS_TARGET - l.lufs))
  if (g > 0 && Number.isFinite(l.peak)) g = Math.max(0, Math.min(g, 1 - l.peak))
  return Math.round(g * 10) / 10
}
export const deckGainDb = (d: Deck) => (decks[d].loadedId ? trackGainDb(decks[d].track) : 0)

export const getPitch = (d: Deck) => pitch[d]
export const setPitch = (d: Deck, v: number) => {
  pitch[d] = Math.max(-0.7, Math.min(0.7, v))
  applyTransport()
}

const setPitchBend = (d: Deck, dir: -1 | 0 | 1) => {
  const next = dir * PITCH_BEND
  if (bend[d] === next) return
  bend[d] = next
  applyTransport()
}

const clearPitchBends = () => {
  bendHotkeys.clear()
  if (bend.a === 0 && bend.b === 0) return
  bend.a = 0
  bend.b = 0
  applyTransport()
}

// Tempo of a deck's track: the exact BPM of its analysed beat grid (at the
// manual BPM's half or double time when /admin has one), else the manual BPM
// from /admin, else the detected one (cached per track URL in localStorage).
const detected = new Map<string, number>()
export const trackBpm = (t: Track): number | null => {
  const g = t.grid?.bpm
  const manual = typeof t.bpm === "number" && t.bpm > 0 ? t.bpm : null
  if (g && g > 0) return manual ? g * 2 ** Math.round(Math.log2(manual / g)) : g
  return manual ?? detected.get(t.url) ?? null
}
export const currentBpm = (d: Deck = active): number | null => {
  const t = decks[d].track
  return t ? trackBpm(t) : null
}
/** First downbeat of a deck's track in seconds (0 when it has no grid). */
export const gridOffset = (d: Deck = active) => decks[d].track?.grid?.offset ?? 0
export const currentKey = (d: Deck = active): string | null => decks[d].track?.key ?? null
/** Camelot key heard now: track key, key shift, then vinyl pitch if unlocked. */
export const heardKey = (d: Deck = active): string | null =>
  heardCamelot(currentKey(d), keyShift[d], keyLock[d], deckCruise(d))
export const bpmIsManual = (d: Deck = active) => typeof decks[d].track?.bpm === "number"
/** The deck's track is decoded and in the engine. */
export const trackReady = (d: Deck = active) =>
  !!getEngine()?.hasTrack(d) && decks[d].loadedId === decks[d].track?.id && !decks[d].loading
export const currentTrack = (d: Deck = active) => decks[d].track
export const isPlaying = (d?: Deck) => (d ? decks[d].mode === "playing" : anyPlaying())
/** Play was pressed and is waiting on decode, so the titlemark can start now. */
export const isPlayPending = (d?: Deck) =>
  d ? playArm[d] && decks[d].mode !== "playing" : (playArm.a && decks.a.mode !== "playing") || (playArm.b && decks.b.mode !== "playing")
export const isDeckLoading = (d: Deck) => decks[d].loading
export const getActive = () => active
export const setActive = (d: Deck) => {
  if (active === d) return
  active = d
  syncUi()
}

type Listener = () => void
const listeners = new Set<Listener>()
export const onPlayerChange = (fn: Listener) => {
  listeners.add(fn)
}

const analyse = async (t: Track, pcm: Int16Array, sr: number, pcmR: Int16Array | null = null) => {
  if (typeof t.bpm === "number" || t.grid || detected.has(t.url)) return
  try {
    const m = await import("./bpm.ts")
    const hit = m.cachedBpm(t.url)
    const bpm = hit ?? m.detectBpm(pcm, sr, pcmR)
    if (bpm) {
      detected.set(t.url, bpm)
      if (hit === null) m.saveBpm(t.url, bpm)
    }
  } catch {}
}

// Decode to 16-bit PCM at 44.1 kHz. Desktop uses native decodeAudioData.
// Mobile streams MP3 through a WASM worker into Int16 so iOS never holds a
// full-track Float32 buffer. Mono stem files stay one plane; a stereo stem
// keeps pcmR when the session profile is stereo.
const withTimeout = <T>(p: Promise<T>, ms: number) =>
  new Promise<T>((resolve, reject) => {
    const id = window.setTimeout(() => reject(new Error("timeout")), ms)
    p.then(
      (v) => {
        window.clearTimeout(id)
        resolve(v)
      },
      (e) => {
        window.clearTimeout(id)
        reject(e)
      }
    )
  })

// decodeAudioData is serialized: a track load and a stem tap must not decode
// together on a phone. Each decode uses a fresh OfflineAudioContext (WebKit
// cannot reuse one) and converts straight to Int16 at the target rate so
// the Float32 AudioBuffer can be dropped before the next file.
let decodeGate: Promise<void> = Promise.resolve()
const decodeAudioData = (audioCtx: BaseAudioContext, data: ArrayBuffer) =>
  withTimeout(
    new Promise<AudioBuffer>((resolve, reject) => {
      let settled = false
      const ok = (buf: AudioBuffer) => {
        if (settled) return
        settled = true
        resolve(buf)
      }
      const bad = (err?: unknown) => {
        if (settled) return
        settled = true
        reject(err ?? new Error("decode"))
      }
      try {
        const pending = audioCtx.decodeAudioData(data, ok, bad)
        if (pending && typeof pending.then === "function") pending.then(ok, bad)
      } catch (err) {
        bad(err)
      }
    }),
    45000
  )
const convertAudio = (audio: AudioBuffer, targetSr: number, stereo: boolean) => {
  const chans = audio.numberOfChannels
  const planes: Float32Array[] = []
  for (let c = 0; c < chans; c++) planes.push(audio.getChannelData(c))
  const out = convertDecodedPlanes(planes, audio.length, audio.sampleRate, targetSr, stereo)
  planes.length = 0
  return out
}
const resamplePlane = async (pcm: Int16Array, from: number, to: number) => resample(pcm, from, to)
const decodeNative = async (data: ArrayBuffer, ctx: BaseAudioContext, targetSr: number, stereo: boolean, stem = false) => {
  const profile = currentDecodeProfile()
  const rate = targetSr > 0 ? targetSr : profile.sampleRate
  let audio: AudioBuffer | undefined
  try {
    // Fresh context every time: a cached OfflineAudioContext is invalid after
    // the first decode and has crashed iOS WebKit while a live context plays.
    audio = await decodeAudioData(new OfflineAudioContext(stereo ? 2 : 1, 1, profile.sampleRate), data)
  } catch {
    // Safari may detach the buffer on a failed decode; the caller retries fetch.
    if (!data.byteLength) throw new Error("decode")
    try {
      audio = await decodeAudioData(new OfflineAudioContext(stereo ? 2 : 1, 1, profile.sampleRate), data)
    } catch {
      // Last resort. Decoding on the live context can glitch playback on iOS,
      // so this only runs after two offline attempts failed.
      if (!data.byteLength) throw new Error("decode")
      audio = await decodeAudioData(ctx, data)
    }
  }
  // Mono stem files stay one plane. A 2-channel stem keeps pcmR when stereo.
  const keepStereo = stem ? stereo && audio.numberOfChannels > 1 : stereo
  const converted = convertAudio(audio, rate, keepStereo)
  audio = undefined
  await decodeGap()
  return { pcm: converted.l, pcmR: converted.r, sr: rate }
}
type DecodedAudio = { pcm: Int16Array; pcmR: Int16Array | null; sr: number; overview?: PackedOverview }
const decodeWasm = async (data: ArrayBuffer, targetSr: number, stem: boolean): Promise<DecodedAudio> => {
  const wasm = await import("./mp3-wasm-client.ts")
  const foldMono = stem && !currentDecodeProfile().stereo
  const out = await wasm.decodeMp3OnWorker(data, foldMono, { stem })
  const rate = targetSr > 0 ? targetSr : out.sampleRate
  if (out.sampleRate === rate) {
    return out.overview && !stem
      ? { pcm: out.l, pcmR: out.r, sr: rate, overview: out.overview }
      : { pcm: out.l, pcmR: out.r, sr: rate }
  }
  const pcm = await resamplePlane(out.l, out.sampleRate, rate)
  const pcmR = out.r ? await resamplePlane(out.r, out.sampleRate, rate) : null
  return { pcm, pcmR, sr: rate }
}
const decodeNow = async (data: ArrayBuffer, ctx: BaseAudioContext, targetSr: number, kind: "track" | "stem"): Promise<DecodedAudio> => {
  const profile = currentDecodeProfile()
  const stem = kind === "stem"
  const stereo = profile.stereo
  if (profile.streamedWasm) {
    try {
      const header = await import("./mp3-header.ts")
      if (header.looksLikeMp3(data)) return await decodeWasm(data, targetSr, stem)
    } catch {
      // Happy path transferred the MP3 to the worker. Native fallback needs
      // the bytes, so a detached buffer is re-fetched by the caller.
      if (!data.byteLength) throw new Error("decode")
    }
  }
  return decodeNative(data, ctx, targetSr, stereo, stem)
}
const decode = (
  data: ArrayBuffer,
  ctx: BaseAudioContext,
  targetSr = currentDecodeProfile().sampleRate,
  kind: "track" | "stem" = "track"
) => {
  const run = decodeGate.then(() => decodeNow(data, ctx, targetSr, kind), () => decodeNow(data, ctx, targetSr, kind))
  decodeGate = run.then(
    () => {},
    () => {}
  )
  return run
}

const deckLoad: Record<Deck, Promise<boolean>> = {
  a: Promise.resolve(false),
  b: Promise.resolve(false)
}

const loadDeck = (d: Deck): Promise<boolean> => {
  if (decks[d].loading) return deckLoad[d]
  const run = loadDeckNow(d)
  deckLoad[d] = run
  return run
}

const loadDeckNow = async (d: Deck): Promise<boolean> => {
  const st = decks[d]
  const t = st.track
  if (!t) return false
  if (d === "a") endDeckACensor(false)
  const seq = ++st.seq
  stem[d].abort?.abort()
  st.loading = true
  st.failed = false
  withWave((wave) => wave.clearDeckWave(d))
  warmWave()
  syncUi()
  try {
    const warmDecode = currentDecodeProfile().streamedWasm
      ? Promise.all([
          import("./mp3-header.ts"),
          import("./mp3-wasm-client.ts").then((m) => m.warmMp3Worker().catch(() => {}))
        ]).catch(() => {})
      : Promise.resolve()
    const [{ engine: eng, response: res }] = await Promise.all([
      overlapEngineAndTrackFetch(() => loadEngine(), t.url),
      warmDecode
    ])
    if (!eng) throw new Error("no engine")
    if (!res.ok) throw new Error(String(res.status))
    let pcm: Int16Array
    let pcmR: Int16Array | null
    let sr: number
    let overview: PackedOverview | undefined
    try {
      ;({ pcm, pcmR, sr, overview } = await decode(await res.arrayBuffer(), eng.ctx))
    } catch {
      // A failed decode can detach the buffer on iOS; fetch again and retry once.
      const again = await fetch(t.url)
      if (!again.ok) throw new Error(String(again.status))
      ;({ pcm, pcmR, sr, overview } = await decode(await again.arrayBuffer(), eng.ctx))
    }
    if (seq !== st.seq) return false
    // Tempo first: loadTrack hands the samples over to the audio thread.
    await analyse(t, pcm, sr, pcmR)
    if (seq !== st.seq) return false
    st.len = pcm.length
    st.sr = sr
    st.probe = takeProbe(pcm, sr, pcmR)
    eng.setTrackGain(d, trackGainDb(t))
    const waveMeta = {
      bpm: t.grid?.bpm ?? null,
      grid: t.grid?.offset ?? 0,
      confidence: t.grid?.conf
    }
    // Worker-built overview is instant. Native decode still measures here,
    // before transferring the samples.
    if (overview) {
      const packed = overview
      withWave((wave) => wave.applyDeckWaveOverview(d, packed, waveMeta))
    } else withWave((wave) => wave.setDeckWave(d, pcm, sr, waveMeta, pcmR))
    eng.loadTrack(d, pcm, sr, t.grid?.offset ?? 0, pcmR)
    // The engine cues the playhead at 0. That is the cue point until it is moved.
    cuePoint[d] = 0
    cueSet[d] = false
    cueHolds[d] = 0
    cueLatch[d] = false
    pushKeyLock()
    pushKeyShift()
    // Loaded before the stems check: a stem tapped while the track was still
    // decoding (or before the first play) loads now instead of never.
    st.loadedId = t.id
    stemsReloaded(d)
    eng.onTrackEnded(onEnded)
    // Cued: a loaded deck that isn't playing stands still (an unloaded one
    // keeps the slow idle spin, which would otherwise creep the playhead).
    if (st.mode === "idle") {
      st.mode = "paused"
      applyTransport()
    }
    return true
  } catch {
    if (seq === st.seq) {
      st.failed = true
      withWave((wave) => wave.clearDeckWave(d))
    }
    return false
  } finally {
    if (seq === st.seq) st.loading = false
    syncUi()
    if (d === "a") finishMode300Pending()
  }
}

/** Decode whatever deck is missing its track (the requested one first). */
const ensureLoaded = async (d: Deck): Promise<boolean> => {
  if (trackReady(d)) {
    backgroundLoadOther(d)
    return true
  }
  if (decks[d].loading) {
    const waited = await deckLoad[d]
    if (trackReady(d)) {
      backgroundLoadOther(d)
      return true
    }
    if (!waited && decks[d].failed) return false
  }
  const ok = trackReady(d) ? true : await loadDeck(d)
  if (ok) backgroundLoadOther(d)
  return ok
}

// Warm the HTTP cache with the next track; nothing is kept in memory.
let warmed = ""
const prefetchNext = () => {
  const next = upNext[0]
  if (!next || warmed === next.id) return
  warmed = next.id
  prefetchUrl(next.url)
}

/** Inactive deck decode waits until the playing deck has started. Explicit
 * play / load / doubles still call loadDeck immediately. */
const backgroundLoadOther = (d: Deck) => {
  const o = other(d)
  if (!decks[o].track || decks[o].loading || decks[o].loadedId === decks[o].track.id) return
  scheduleIdle(() => {
    if (!decks[o].track || decks[o].loading || decks[o].loadedId === decks[o].track.id) return
    void loadDeck(o)
  })
}

// ---- queue -----------------------------------------------------------------

/** Put track t on deck d. The track it replaces goes back into up next at
 * `back` ("front" | "end" | the index t came from), unless it is still on the
 * other deck. */
const assign = (d: Deck, t: Track, back: "front" | "end" | "swap") => {
  const idx = upNext.findIndex((x) => x.id === t.id)
  if (idx >= 0) upNext.splice(idx, 1)
  const old = decks[d].track
  decks[d].track = t
  decks[d].failed = false
  if (!old || old.id !== t.id) {
    decks[d].started = false
    cuePoint[d] = 0
    cueSet[d] = false
    cueHolds[d] = 0
    cueLatch[d] = false
    resetKeyShift(d)
  }
  if (old && old.id !== t.id && old.id !== decks[other(d)].track?.id && !upNext.some((x) => x.id === old.id)) {
    const at = back === "front" ? 0 : back === "end" ? upNext.length : Math.max(0, idx)
    upNext.splice(at, 0, old)
  }
}

const afterAssign = (d: Deck) => {
  const eng = getEngine()
  if (!eng) {
    syncUi()
    return
  }
  // Engine is up (a gesture already happened): decode now, cued.
  void loadDeck(d).then(() => prefetchNext())
  applyTransport()
  syncUi()
}

/** Next track in the queue onto deck d (the one it had goes to the back). */
const advance = (d: Deck, dir: 1 | -1, play: boolean) => {
  if (!upNext.length) {
    // Nothing else to play: start this one over.
    getEngine()?.seekTrack(0, d)
    cuePoint[d] = 0
    cueSet[d] = false
    if (play) decks[d].mode = "playing"
    applyTransport()
    syncUi()
    return
  }
  const t = dir === 1 ? upNext[0]! : upNext[upNext.length - 1]!
  assign(d, t, dir === 1 ? "end" : "front")
  if (play) decks[d].mode = "playing"
  void (async () => {
    const ok = await loadDeck(d)
    if (!ok && decks[d].mode === "playing" && decks[d].track?.id !== decks[d].loadedId) {
      decks[d].mode = "paused"
      applyTransport()
      syncUi()
    }
    if (ok) prefetchNext()
  })()
  applyTransport()
  syncUi()
}

const onEnded = (d: Deck) => {
  if (d === "a") endDeckACensor(false)
  if (decks[d].mode !== "playing") return
  advance(d, 1, true)
}

export type QueueView = {
  a: Track | null
  b: Track | null
  /** What each deck is doing: "playing", "paused" or "cued" (loaded, not started). */
  state: Record<Deck, "playing" | "paused" | "cued">
  next: Track[]
}
export const getQueue = (): QueueView => ({
  a: decks.a.track,
  b: decks.b.track,
  state: {
    a: decks.a.mode === "playing" ? "playing" : decks.a.started ? "paused" : "cued",
    b: decks.b.mode === "playing" ? "playing" : decks.b.started ? "paused" : "cued"
  },
  next: upNext.slice()
})

/** Move an up-next row (queue.ts drag and keyboard reorder). */
export const moveNext = (from: number, to: number) => {
  if (from === to || from < 0 || to < 0 || from >= upNext.length || to >= upNext.length) return
  const [t] = upNext.splice(from, 1)
  upNext.splice(to, 0, t!)
  warmed = ""
  prefetchNext()
  syncUi()
}

/** Load an up-next track onto a deck. A deck that was playing keeps playing
 * the new track; otherwise it is cued at the start. */
export const loadToDeck = (id: string, d: Deck) => {
  const t = upNext.find((x) => x.id === id)
  if (!t) return
  assign(d, t, "swap")
  active = d
  afterAssign(d)
}

// ---- agent access (src/webmcp.ts) -----------------------------------------

/** Every track in the session: deck A, deck B, then up next. */
export const allTracks = (): Track[] => {
  const out: Track[] = []
  for (const t of [decks.a.track, decks.b.track, ...upNext]) if (t && !out.some((x) => x.id === t.id)) out.push(t)
  return out
}
export const playlistReady = () => playlistSettled
const lengths = new Map<string, number>()
export const trackLength = (t: Track): number | null => lengths.get(t.url) ?? null

/** Decode a track off the decks to learn its BPM (when not set) and length. */
export const analyzeTrack = async (t: Track) => {
  if (trackBpm(t) && lengths.has(t.url)) return
  const res = await fetch(t.url)
  if (!res.ok) throw new Error(String(res.status))
  const profile = currentDecodeProfile()
  const { pcm, pcmR, sr } = await decode(
    await res.arrayBuffer(),
    new OfflineAudioContext(profile.channels, 1, profile.sampleRate)
  )
  lengths.set(t.url, pcm.length / sr)
  await analyse(t, pcm, sr, pcmR)
}

/** Put a track on a deck and wait until it is decoded. A playing deck keeps
 * playing the new track; otherwise it is cued at the start. */
export const loadTrackOnDeck = async (id: string, d: Deck): Promise<string | null> => {
  if (decks[other(d)].track?.id === id) {
    // Same track on both decks (instant doubles) for offset chops.
    if (!trackReady(other(d))) {
      gesture()
      await ensureLoaded(other(d))
    }
    if (!trackReady(other(d))) return "the track could not be loaded"
    doubleDeck(other(d), d)
    return null
  }
  if (decks[d].track?.id !== id) {
    if (!upNext.some((x) => x.id === id)) return "no such track"
    loadToDeck(id, d)
  }
  gesture() // the engine needs an audio context, like a tap on play
  const ok = await ensureLoaded(d)
  return ok && decks[d].track?.id === id ? null : "the track could not be loaded"
}

/** Where a deck is: transport, playhead and length in track seconds. */
export const deckInfo = (d: Deck) => {
  const st = decks[d]
  const eng = getEngine()
  const ready = trackReady(d)
  if (st.track && ready && eng) lengths.set(st.track.url, eng.trackDuration(d))
  return {
    state: st.loading ? "loading" : st.mode === "playing" ? "playing" : st.started ? "paused" : "cued",
    ready,
    position: ready && eng ? eng.trackTime(d) : 0,
    duration: ready && eng ? eng.trackDuration(d) : null
  }
}

/** Instant doubles: copy deck `from` (track, position, speed, pitch and
 * transport) onto deck `to`, locked together from this moment. */
export const doubleDeck = (from: Deck, to: Deck = other(from)) => {
  const eng = getEngine()
  const src = decks[from]
  if (!eng || !src.track || !trackReady(from)) return
  // Release the replaced deck before copying audio. Its Slip return must not
  // run after (and overwrite) the new deck position.
  waveApi?.cancelDeckWaveformDrag(to)
  assign(to, src.track, "front")
  decks[to].loadedId = src.loadedId
  decks[to].mode = src.mode === "idle" ? "paused" : src.mode
  decks[to].started = src.started
  decks[to].failed = false
  decks[to].seq++
  decks[to].loading = false
  pitch[to] = pitch[from]
  keyShift[to] = keyShift[from]
  decks[to].len = src.len
  decks[to].sr = src.sr
  decks[to].probe = src.probe
  eng.double(from, to)
  cuePoint[to] = cuePoint[from]
  cueSet[to] = cueSet[from]
  cueHolds[to] = 0
  cueLatch[to] = false
  waveApi?.copyDeckWave(from, to)
  pushKeyLock()
  pushKeyShift()
  // The engine copies the stems it has; ones still loading load again here.
  // abort stays null so a later load on `to` cannot cancel `from`.
  stem[to].abort?.abort()
  stem[to] = cloneStem(stem[from])
  if (!stem[to].ready && stemsWanted(stem[to])) void loadStems(to)
  matchPlatter(from, to)
  applyTransport()
  syncUi()
  deckMoved({ kind: "double", deck: to, from })
}

/** Sync deck `to` to deck `from`: the same track snaps onto the playhead and
 * speed; a different one is tempo matched by pitch (within `limit`, the
 * fader range) when both BPMs are known. */
export const syncDeck = (from: Deck, to: Deck = other(from), limit = 0.33) => {
  const src = decks[from]
  const dst = decks[to]
  if (!src.track || !dst.track) return false
  if (src.track.id === dst.track.id) {
    if (!trackReady(from) || !trackReady(to)) return false
    waveApi?.cancelDeckWaveformDrag(to)
    getEngine()?.double(from, to)
    matchPlatter(from, to)
    cuePoint[to] = cuePoint[from]
    cueSet[to] = cueSet[from]
    pitch[to] = Math.max(-limit, Math.min(limit, pitch[from]))
    keyShift[to] = keyShift[from]
    pushKeyShift()
    dst.mode = src.mode === "idle" ? "paused" : src.mode
    stem[to].abort?.abort()
    stem[to] = cloneStem(stem[from])
    waveApi?.copyDeckWave(from, to)
    if (stem[to].ready) applyStems(to)
    else if (stemsWanted(stem[to]) && !stem[to].ready) void loadStems(to)
    applyTransport()
    syncUi()
    return true
  }
  const bf = currentBpm(from)
  const bt = currentBpm(to)
  if (!bf || !bt) return false
  // Match tempo, or half / double time when that fits the fader range better.
  const ratio = (bf * (1 + pitch[from])) / bt
  const want = [ratio, ratio * 2, ratio / 2]
    .map((r) => r - 1)
    .sort((x, y) => Math.abs(x) - Math.abs(y))
    .find((x) => Math.abs(x) <= limit)
  setPitch(to, want ?? Math.max(-limit, Math.min(limit, ratio - 1)))
  syncUi()
  return true
}

const gesture = () => {
  // Inside the tap: creates and unlocks the context (iOS), and turns sound on
  // since pressing play means you want to hear it.
  unlockAudio()
  if (!isSoundOn()) setSound(true, { quiet: true })
  void getEngine()?.ctx.resume().catch(() => {})
}

// Move the playhead and the platter together. dj.seekDeck calls this too.
export const getCuePoint = (d: Deck) => cuePoint[d]
export const cueWasSet = (d: Deck) => cueSet[d]

export const seekPlayhead = (d: Deck, seconds: number) => {
  const eng = getEngine()
  if (!eng || !trackReady(d)) return false
  const to = Math.max(0, Math.min(eng.trackDuration(d), seconds))
  const delta = to - eng.trackTime(d)
  if (Math.abs(delta) > 1e-4) {
    if (d === "a") endDeckACensor(false)
    eng.skip(d, delta)
    nudgePlatter(d, delta * DEG_PER_SEC_AT_1X)
  }
  return true
}

/** Release the audible scratch without carrying its velocity past the
 * landing. Slip (or cancellation) does not issue an absolute seek. */
export const settleWaveformDrag = (d: Deck, seconds: number | null) => {
  const eng = getEngine()
  if (!eng) return
  const to = seconds !== null && trackReady(d) && !slip[d]
    ? Math.max(0, Math.min(eng.trackDuration(d), seconds))
    : null
  eng.releaseWaveformHold(d, to, isPlaying(d) ? deckCruise(d) : 0)
}

const nearCue = (d: Deck) => {
  const eng = getEngine()
  const pos = eng && trackReady(d) ? eng.trackTime(d) : 0
  return Math.abs(pos - cuePoint[d]) <= CUE_EPS
}

// Playing, but only because cue is being held. The play icon stays play so a
// press during the hold latches playback instead of pausing.
const auditioning = (d: Deck) => cueHolds[d] > 0 && !cueLatch[d]

// Land on the cue point and stop. The platter speed is cut immediately (no
// brake coast), then the playhead is put back for a few frames while the
// audio rate slews down to zero.
const parkAtCue = (d: Deck) => {
  const st = decks[d]
  deckMoved({ kind: "cue", deck: d })
  st.mode = "paused"
  snapPlatter(d, 0)
  applyTransport()
  const fix = () => {
    if (decks[d].mode === "playing" || cueHolds[d] > 0) return
    snapPlatter(d, 0)
    seekPlayhead(d, cuePoint[d])
  }
  fix()
  let n = 0
  const again = () => {
    if (n++ >= 4) return
    requestAnimationFrame(() => {
      fix()
      again()
    })
  }
  again()
  syncUi()
}

const setCueHere = (d: Deck) => {
  const eng = getEngine()
  const pos = eng && trackReady(d) ? eng.trackTime(d) : 0
  const dur = eng && trackReady(d) ? eng.trackDuration(d) : 0
  cuePoint[d] = dur > 0 ? Math.max(0, Math.min(dur - 0.001, pos)) : Math.max(0, pos)
  cueSet[d] = true
  // The brake may still be coasting. Stop it and stay on the point just stored,
  // so the cue light comes on and a following hold previews from here.
  if (decks[d].mode !== "playing") {
    const point = cuePoint[d]
    const fix = () => {
      if (decks[d].mode === "playing" || cueHolds[d] > 0) return
      snapPlatter(d, 0)
      seekPlayhead(d, point)
    }
    fix()
    let n = 0
    const again = () => {
      if (n++ >= 4) return
      requestAnimationFrame(() => {
        fix()
        again()
      })
    }
    again()
  }
  syncUi()
}

const startPreview = (d: Deck) => {
  const st = decks[d]
  deckMoved({ kind: "cue", deck: d })
  cueLatch[d] = false
  st.mode = "playing"
  applyTransport()
  // Full speed at once. The brake wind-up would eat the whole preview.
  const kick = () => snapPlatter(d, 200 * (1 + getPitch(d)))
  kick()
  if (!seekPlayhead(d, cuePoint[d])) {
    void ensureLoaded(d).then((ok) => {
      if (!ok || cueHolds[d] === 0) return
      kick()
      seekPlayhead(d, cuePoint[d])
    })
  }
  syncUi()
}

const endPreview = (d: Deck) => {
  const latched = cueLatch[d]
  cueLatch[d] = false
  if (latched) {
    decks[d].mode = "playing"
    applyTransport()
    syncUi()
    return
  }
  parkAtCue(d)
}

const releaseHold = (d: Deck) => {
  if (cueHolds[d] <= 0) return
  cueHolds[d]--
  if (cueHolds[d] > 0) return
  endPreview(d)
}

// Pointer or C key went down. Returns true when a preview hold started
// (the matching up must call releaseHold). A press while playing parks on
// the cue. A press while paused somewhere else stores the cue there. Neither
// of those is a hold.
const onCueDown = (d: Deck): boolean => {
  const st = decks[d]
  if (!st.track || st.loading) return false
  active = d
  gesture()
  if (st.mode === "playing" && cueHolds[d] === 0) {
    parkAtCue(d)
    return false
  }
  if (cueHolds[d] === 0 && !nearCue(d)) {
    setCueHere(d)
    return false
  }
  // Count the hold before the preview paints, so the play icon stays play.
  const starting = cueHolds[d] === 0
  cueHolds[d]++
  if (starting) startPreview(d)
  else syncUi()
  return true
}

/** MIDI / hardware cue press. Same hold-to-preview path as the cue button. */
export const cueHoldStart = (d: Deck) => onCueDown(d)
/** Matching release for cueHoldStart. */
export const cueHoldEnd = (d: Deck) => releaseHold(d)

// Keyboard activation of the button (Enter or Space): the tap actions, not a
// hold. The C key is what previews from a keyboard.
const onCueTap = (d: Deck) => {
  if (cueHolds[d] > 0) return
  const st = decks[d]
  if (!st.track || st.loading) return
  active = d
  gesture()
  if (st.mode === "playing") parkAtCue(d)
  else if (!nearCue(d)) setCueHere(d)
  else parkAtCue(d)
}

const paintCues = () => {
  document.querySelectorAll<HTMLButtonElement>(".cd-cue").forEach((b) => {
    const d: Deck = b.dataset.deck === "b" ? "b" : "a"
    const st = decks[d]
    const lit = !!st.track && st.mode !== "playing" && !auditioning(d) && nearCue(d)
    const v = lit ? "true" : "false"
    if (b.getAttribute("aria-pressed") !== v) b.setAttribute("aria-pressed", v)
    const off = !st.track
    if (b.disabled !== off) b.disabled = off
  })
}

const typingTarget = (t: EventTarget | null) => {
  if (t instanceof HTMLInputElement && t.type !== "range") return true
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true
  return t instanceof HTMLElement && t.isContentEditable
}

// Generation token so a pause during decode cannot be overwritten when the
// in-flight play later finishes loading.
const playWanted: Record<Deck, number> = { a: 0, b: 0 }
const playArm: Record<Deck, boolean> = { a: false, b: false }

const pauseDeckNow = (d: Deck) => {
  playWanted[d]++
  playArm[d] = false
  const st = decks[d]
  if (st.mode !== "playing") return
  if (d === "a") endDeckACensor(false)
  st.mode = "paused"
  applyTransport()
}

export const playDeck = (d: Deck) => {
  // Play during a cue hold keeps the deck running after the hold ends.
  if (cueHolds[d] > 0) {
    cueLatch[d] = true
    active = d
    const st = decks[d]
    if (st.mode !== "playing") {
      st.mode = "playing"
      applyTransport()
    }
    syncUi()
    return
  }
  const st = decks[d]
  if (!st.track) return
  active = d
  if (st.mode === "playing" || playArm[d]) {
    pauseDeckNow(d)
    syncUi()
    return
  }
  gesture()
  const gen = ++playWanted[d]
  const go = async () => {
    const ok = await ensureLoaded(d)
    if (gen !== playWanted[d]) {
      playArm[d] = false
      syncUi()
      return
    }
    if (!ok) {
      playArm[d] = false
      syncUi()
      return
    }
    playArm[d] = false
    st.mode = "playing"
    applyTransport()
    syncUi()
    prefetchNext()
    if (d === "a") finishMode300Pending()
  }
  if (getEngine()?.hasTrack(d) && st.loadedId === st.track.id && !st.loading) {
    playWanted[d]++
    playArm[d] = false
    st.mode = "playing"
    applyTransport()
    syncUi()
    if (d === "a") finishMode300Pending()
    backgroundLoadOther(d)
    return
  }
  playArm[d] = true
  syncUi()
  void go()
}

const onPlay = () => playDeck(active)

const prevTaps = createPrevTapMemory()

const onStep = (d: Deck, dir: 1 | -1) => {
  const st = decks[d]
  if (st.loading || !st.track) return
  active = d
  gesture()
  // |< : first tap seeks this deck to 0:00 and keeps play/pause.
  // A second tap on the same deck inside the double-tap window loads previous.
  if (dir === -1 && prevTap(prevTaps, d, performance.now()) === "restart") {
    seekPlayhead(d, 0)
    cuePoint[d] = 0
    cueSet[d] = false
    applyTransport()
    syncUi()
    return
  }
  advance(d, dir, true)
}

/** Step a deck the same way the |< / >| transport buttons do. */
export const stepDeck = (d: Deck, dir: 1 | -1) => onStep(d, dir)

// Media Session: lock screen / notification / hardware keys. They follow the
// active deck, or whichever deck is playing.
type MS = MediaSession & { setPositionState?: unknown }
let msTrack = ""
const mediaDeck = (): Deck => (decks[active].mode === "playing" ? active : decks[other(active)].mode === "playing" ? other(active) : active)
const syncMediaSession = () => {
  const ms = (navigator as Navigator & { mediaSession?: MS }).mediaSession
  if (!ms) return
  const t = decks[mediaDeck()].track
  const msKey = t ? `${t.id}\0${t.art ?? ""}\0${t.artist ?? ""}\0${t.title}` : ""
  if (t && msTrack !== msKey) {
    msTrack = msKey
    const meta = mediaSessionMeta(t)
    try {
      ms.metadata = new MediaMetadata({
        title: meta.title,
        artist: meta.artist,
        album: meta.album,
        artwork: t.art ? [{ src: t.art, sizes: "512x512" }] : [{ src: "/logo-512.png", sizes: "512x512", type: "image/png" }]
      })
    } catch {}
  }
  ms.playbackState = anyPlaying() ? "playing" : decks.a.mode === "paused" || decks.b.mode === "paused" ? "paused" : "none"
}
const installMediaSession = () => {
  const ms = (navigator as Navigator & { mediaSession?: MS }).mediaSession
  if (!ms) return
  const on = (a: MediaSessionAction, fn: () => void) => {
    try {
      ms.setActionHandler(a, fn)
    } catch {}
  }
  on("play", () => {
    if (!anyPlaying()) onPlay()
  })
  on("pause", () => {
    for (const d of DECKS) if (decks[d].mode === "playing") playDeck(d)
  })
  on("previoustrack", () => onStep(mediaDeck(), -1))
  on("nexttrack", () => onStep(mediaDeck(), 1))
}

const trackLabel = (d: Deck) => {
  const st = decks[d]
  const t = st.track
  if (!t) return ""
  // No "loading <title>" prefix: while the audio loads the title stays plain
  // (the play buttons show their own loading state).
  return st.failed ? "couldn't load that one, try again" : t.title
}

let djLoaded = false
const setLabel = (el: Element | null, label: string) => {
  if (el && el.getAttribute("aria-label") !== label) el.setAttribute("aria-label", label)
}
// Track change crossfade for the deck A (.cd-track) and deck B (.dj-track)
// now-playing rows. When a deck's track changes, a snapshot of what the row
// shows right now (a .track-ghost, holding clones of the art and title plus any
// older ghosts still fading) is laid over the row, centred like it; the row's
// own art and title switch to the new track underneath and the ghost fades out
// (opacity, plus a small blur) over XFADE_MS. The new art is only revealed once
// it has loaded and decoded, so it never pops in blank. Only opacity and
// filter are animated: if the new title is a different length the row takes
// its new width at once, as it did before. Reduced motion and the first paint
// of a row (page load, or home remounting after navigation) swap instantly.
const XFADE_MS = 280
const XFADE_BLUR = "2.5px"
const XFADE_EASE = "cubic-bezier(0.4, 0, 0.2, 1)"
const XFADE_MAX_WAIT = 1500 // never hold the old track longer than this waiting for art

type RowFade = {
  shownId: string | null // the track the row's own art and title show
  targetId: string | null
  waiting: boolean // holding the old track while the new art loads
  skelWaiting: boolean // skeleton showing while the first art loads
  gen: number // bumps on every track change; stale async steps bail out
  ghosts: { el: HTMLElement; anim: Animation }[]
  artAnim: Animation | null
}
const rowFades = new WeakMap<HTMLElement, RowFade>()

const reduceMotionNow = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

// Resolves true once the image is loaded and decoded, false if it fails.
const artLoads = new Map<string, Promise<boolean>>()
const artOk = new Map<string, boolean>()
const preloadArt = (src: string): Promise<boolean> => {
  if (!src) return Promise.resolve(true)
  let p = artLoads.get(src)
  if (!p) {
    p = new Promise<boolean>((resolve) => {
      const img = new Image()
      img.decoding = "async"
      img.onload = () => {
        if (typeof img.decode === "function") img.decode().then(() => resolve(true), () => resolve(true))
        else resolve(true)
      }
      img.onerror = () => resolve(false)
      img.src = src
    }).then((ok) => {
      artOk.set(src, ok)
      return ok
    })
    artLoads.set(src, p)
  }
  return p
}

const rowArt = (row: HTMLElement) => row.querySelector<HTMLImageElement>(":scope > .cd-track-art")
const rowTitle = (row: HTMLElement) => row.querySelector<HTMLElement>(":scope > .cd-track-title, :scope > .dj-track-title")

// Writes title + art into a row (or a ghost's content). artOkNow: the art is
// decoded, so it can be shown.
const writeRow = (row: HTMLElement, text: string, src: string, showArt: boolean) => {
  syncCoverTint(row, showArt && !row.hidden && !row.classList.contains("is-skel") ? src : "")
  const label = rowTitle(row)
  if (label && readText(label) !== text) setTitle(label, text)
  const art = rowArt(row)
  if (art) {
    if ((art.getAttribute("src") ?? "") !== src) {
      if (src) art.setAttribute("src", src)
      else art.removeAttribute("src")
    }
    art.hidden = !src || !showArt
  }
}

const dropGhost = (st: RowFade, g: { el: HTMLElement; anim: Animation }) => {
  g.anim.cancel()
  g.el.remove()
  st.ghosts = st.ghosts.filter((x) => x !== g)
}

// Lays a fading snapshot of the row's current look over it.
const addGhost = (row: HTMLElement, st: RowFade) => {
  const ghost = document.createElement("span")
  ghost.className = "track-ghost"
  ghost.setAttribute("aria-hidden", "true")
  // Snapshot of the skeleton: keep the skeleton visible inside the ghost
  // (see .track-ghost.is-skel-ghost in styles.css).
  if (row.classList.contains("is-skel")) ghost.classList.add("is-skel-ghost")
  const content = document.createElement("span")
  content.className = "track-ghost-content"
  for (const child of [...row.children]) {
    if (child.classList.contains("track-ghost")) continue
    const c = child.cloneNode(true) as HTMLElement
    c.removeAttribute("id")
    content.appendChild(c)
  }
  // The live title rolls on its own; the snapshot keeps the room it takes.
  content.querySelectorAll<HTMLElement>(".cd-track-title,.dj-track-title,.mini-title").forEach((t) => {
    t.style.visibility = "hidden"
  })
  ghost.appendChild(content)
  // Older ghosts still fading move inside the new one, so the snapshot is the
  // composite on screen and they all fade out together with it.
  for (const g of st.ghosts) {
    // Freeze its current look first: cancelling would snap it back to full.
    const cs = getComputedStyle(g.el)
    g.el.style.opacity = cs.opacity
    g.el.style.filter = cs.filter === "none" ? "" : cs.filter
    g.anim.cancel()
    ghost.appendChild(g.el)
  }
  st.ghosts = []
  row.appendChild(ghost)
  const anim = ghost.animate(
    [
      { opacity: 1, filter: "blur(0px)" },
      { opacity: 0, filter: `blur(${XFADE_BLUR})` }
    ],
    { duration: XFADE_MS, easing: XFADE_EASE, fill: "forwards" }
  )
  const entry = { el: ghost, anim }
  st.ghosts.push(entry)
  anim.onfinish = () => dropGhost(st, entry)
}

const clearGhosts = (st: RowFade) => {
  for (const g of [...st.ghosts]) dropGhost(st, g)
}

const paintTrackRow = (row: HTMLElement, d: Deck, wasHidden: boolean) => {
  const t = decks[d].track!
  const text = trackLabel(d)
  const src = t.art ?? ""
  let st = rowFades.get(row)
  if (!st) {
    st = { shownId: null, targetId: null, gen: 0, ghosts: [], artAnim: null, waiting: false, skelWaiting: false }
    rowFades.set(row, st)
  }
  // shownId: the track the row's own art and title currently show.
  // targetId: the track the row is heading to (differs while waiting for art).
  if (st.waiting && st.targetId === t.id) return
  if (st.shownId === t.id) {
    // Back on the track the row already shows: drop any pending change.
    if (st.waiting) {
      st.gen++
      st.waiting = false
    }
    st.targetId = t.id
    // Same track: only the label can change ("loading x" -> "x", or a failure
    // note). Instant, as before.
    const label = rowTitle(row)
    if (label && readText(label) !== text) setTitle(label, text)
    const art = rowArt(row)
    if (art && !st.waiting && artOk.get(src) !== false && (art.getAttribute("src") ?? "") === src) art.hidden = !src
    syncCoverTint(row, art && !art.hidden && !row.hidden && !row.classList.contains("is-skel") ? src : "")
    return
  }
  const skel = row.classList.contains("is-skel")
  // Skeleton still waiting for this same track's art: keep that wait (and its
  // generation) instead of restarting it on every syncUi().
  if (skel && st.skelWaiting && st.targetId === t.id) return
  const firstPaint = (st.shownId === null && !skel) || wasHidden
  const gen = ++st.gen
  st.targetId = t.id
  st.waiting = false
  if (firstPaint || reduceMotionNow() || typeof row.animate !== "function") {
    row.classList.remove("is-skel")
    st.shownId = t.id
    clearGhosts(st)
    st.artAnim?.cancel()
    st.artAnim = null
    writeRow(row, text, src, true)
    if (src) void preloadArt(src)
    return
  }
  const commit = (ok: boolean) => {
    if (gen !== st!.gen || !row.isConnected) return
    st!.waiting = false
    st!.skelWaiting = false
    st!.shownId = t.id
    if (reduceMotionNow()) {
      row.classList.remove("is-skel")
      clearGhosts(st!)
      writeRow(row, trackLabel(d), src, true)
      return
    }
    st!.artAnim?.cancel()
    st!.artAnim = null
    addGhost(row, st!)
    row.classList.remove("is-skel")
    const artReady = ok && !!src
    // Not decoded yet (slow network past XFADE_MAX_WAIT): keep the art hidden
    // and fade it in when it arrives, instead of a blank box or a pop.
    writeRow(row, trackLabel(d), src, artReady)
    const liveArt = rowArt(row)
    if (liveArt && artReady) {
      st!.artAnim = liveArt.animate([{ filter: `blur(${XFADE_BLUR})` }, { filter: "blur(0px)" }], {
        duration: XFADE_MS,
        easing: XFADE_EASE
      })
    } else if (liveArt && src && !ok) {
      void preloadArt(src).then((late) => {
        if (!late || gen !== st!.gen || !row.isConnected) return
        liveArt.hidden = false
        if (!row.hidden && !row.classList.contains("is-skel")) syncCoverTint(row, src)
        st!.artAnim = liveArt.animate(
          [
            { opacity: 0, filter: `blur(${XFADE_BLUR})` },
            { opacity: 1, filter: "blur(0px)" }
          ],
          { duration: XFADE_MS, easing: XFADE_EASE }
        )
      })
    }
  }
  const ready = !src || artOk.get(src) === true
  if (ready) {
    commit(true)
    return
  }
  if (skel) {
    // Still the skeleton: keep pulsing until the art is decoded (no cap), then
    // crossfade from the skeleton into the real content.
    st.skelWaiting = true
    void preloadArt(src).then((ok) => commit(ok))
    return
  }
  // Keep showing the old track until the new art is loaded and decoded.
  st.waiting = true
  let done = false
  const finish = (ok: boolean) => {
    if (done) return
    done = true
    commit(ok)
  }
  void preloadArt(src).then(finish)
  window.setTimeout(() => finish(artOk.get(src) === true), XFADE_MAX_WAIT)
}

const syncUi = () => {
  syncMediaSession()
  const has = !!(decks.a.track || decks.b.track)
  const pending = !has && !playlistSettled
  document.querySelectorAll<HTMLElement>(".dj").forEach((el) => {
    if (el.hidden !== (!has && playlistSettled)) el.hidden = !has && playlistSettled
    el.classList.toggle("is-waiting", pending)
  })
  // The BPM readout and deck B's title sit under deck A's title, outside .dj.
  // Before the playlist answers, the readout stack is shown with the BPM
  // invisible (visibility, so its space is kept) and deck B's row as a skeleton.
  document.querySelectorAll<HTMLElement>(".cd-readouts").forEach((el) => {
    if (el.hidden !== !(has || pending)) el.hidden = !(has || pending)
    el.classList.toggle("is-pending", pending)
  })
  if (has && !djLoaded && document.querySelector(".dj")) {
    // The decks (pitch, crossfader, beat jump) load only when there is music.
    djLoaded = true
    void import("./dj.ts").then((m) => m.installDj()).catch(() => {
      djLoaded = false
    })
  }
  // Before the playlist answers the controls keep their space but are
  // invisible (is-waiting); they fade in once there is music, and go away
  // only if the playlist came back empty.
  document.querySelectorAll<HTMLElement>(".cd-player").forEach((root) => {
    if (root.hidden !== (!has && playlistSettled)) root.hidden = !has && playlistSettled
    root.classList.toggle("is-waiting", pending)
  })
  document.querySelectorAll<HTMLElement>(".cd-section").forEach((el) => {
    if (el.querySelector(".cd-player")) el.dataset.activeDeck = active
  })
  document.querySelectorAll<HTMLButtonElement>(".cd-play,.deck-play").forEach((play) => {
    const d: Deck = play.dataset.deck === "b" ? "b" : "a"
    const st = decks[d]
    // During a cue preview the deck is audible, but the button stays play so
    // pressing it latches playback instead of pausing.
    const playing = st.mode === "playing" && !auditioning(d)
    play.classList.toggle("is-playing", playing)
    setLabel(play, `${playing ? "Pause" : "Play"} deck ${d.toUpperCase()}`)
    play.toggleAttribute("aria-busy", st.loading)
    play.classList.toggle("is-loading", st.loading)
  })
  // Each transport ring borrows that deck's own cover tint.
  document.querySelectorAll<HTMLButtonElement>(".cd-play,.deck-play,.cd-cue").forEach((btn) => {
    const d: Deck = btn.dataset.deck === "b" ? "b" : "a"
    syncCoverTint(btn, decks[d].track?.art ?? "", "data-cover-tint")
  })
  document.querySelectorAll<HTMLButtonElement>(".cd-prev,.cd-next,.deck-next").forEach((b) => {
    const d: Deck = b.dataset.deck === "b" ? "b" : "a"
    b.disabled = !upNext.length
    const prev = b.classList.contains("cd-prev")
    setLabel(b, `${prev ? "Previous" : "Next"} track on deck ${d.toUpperCase()}`)
  })
  // Album light belongs to the physical deck, never the crossfader winner.
  document.querySelectorAll<HTMLElement>(".cd-scene,.dj-disc").forEach((el) => {
    const d: Deck = el.classList.contains("dj-disc") ? "b" : "a"
    syncPlatterTint(el, decks[d].track?.art ?? "")
  })
  document.querySelectorAll<HTMLElement>(".cd-track,.dj-track").forEach((el) => {
    const d: Deck = el.dataset.deck === "b" ? "b" : "a"
    const t = decks[d].track
    const wasHidden = el.hasAttribute("hidden")
    el.hidden = !t && playlistSettled
    if (el instanceof HTMLButtonElement && el.classList.contains("dj-track-btn")) {
      el.disabled = !t
      setLabel(el, t ? `Choose a song for deck B: ${t.title}` : "Choose a song for deck B")
    }
    if (!t) {
      syncCoverTint(el, "")
      if (!playlistSettled) el.classList.add("is-skel")
      return
    }
    paintTrackRow(el, d, wasHidden)
  })
  paintCues()
  syncMini()
  listeners.forEach((fn) => fn())
}

// Fisher-Yates: every permutation equally likely. Returns a new array.
const shuffle = <T,>(list: readonly T[]): T[] => {
  const out = list.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

const loadPlaylist = async () => {
  if (fetched) return
  fetched = true
  try {
    const res = await fetch("/api/playlist", { cache: "no-cache", headers: { accept: "application/json" } })
    if (!res.ok) return
    const data = (await res.json()) as { tracks?: Track[] }
    // Public player only: shuffle once per page load (client side, after the
    // fetch), so a different song starts on deck A each visit. Deck A gets the
    // first track of the shuffle, deck B the second (cued, not playing), and
    // the rest is the up-next queue. /admin reads its own copy and keeps the
    // canonical order.
    const seen = new Set<string>()
    const list = shuffle(
      (data.tracks ?? []).filter((t) => {
        if (!t || typeof t.url !== "string" || typeof t.title !== "string" || seen.has(t.id)) return false
        seen.add(t.id)
        return true
      })
    )
    decks.a.track = list[0] ?? null
    decks.b.track = list[1] ?? list[0] ?? null
    upNext = list.slice(2)
    if (decks.a.track) prefetchUrl(decks.a.track.url)
  } catch {}
  playlistSettled = true
  syncUi()
  finishMode300Pending()
}

// ---- Mini player (the floating pill in the layout, see MiniPlayer in App.ts)
// Away from home it shows whenever there is music. On home it stays folded
// into a round speaker button while the transport row (the decks) is in
// view, and unfolds to the track pill once that row is out of view
// (an IntersectionObserver on it: no scroll listeners). Folded while nothing
// plays, unfolded (disc + song name) while it does. .mini-sound is always
// vinyl-brake play/pause. It sits in the layout, so route changes never
// remount it: one element, one observer, listeners on document installed once.
const isHome = () => location.pathname.replace(/\/+$/, "") === ""
// The main transport row on home (the original play button lives in it).
const MINI_WATCH = ".cd-controls"
let miniIo: IntersectionObserver | null = null
const miniWatched = new Set<Element>()
let miniRowOut = false

const miniRecalc = () => {
  const rects = [...miniWatched]
    .filter((el) => el.isConnected)
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.height > 0)
  const vh = window.innerHeight
  // Out of view: the row is fully above the top or fully below the bottom.
  const out = rects.length > 0 && rects.every((r) => r.bottom <= 0 || r.top >= vh)
  if (out === miniRowOut) return false
  miniRowOut = out
  return true
}

// Home remounts its content on every visit: keep the observer on whatever
// player area is in the DOM now.
const miniWatch = () => {
  if (typeof IntersectionObserver !== "function") return
  if (!miniIo) {
    miniIo = new IntersectionObserver(
      () => {
        if (miniRecalc()) syncMini()
      },
    )
  }
  for (const el of miniWatched) {
    if (el.isConnected) continue
    miniIo.unobserve(el)
    miniWatched.delete(el)
  }
  document.querySelectorAll(MINI_WATCH).forEach((el) => {
    if (miniWatched.has(el)) return
    miniWatched.add(el)
    miniIo!.observe(el)
  })
}

// The mini player follows the deck that is louder in the mix. With both decks
// playing it shows the one contributing more than half of the output (crossfader
// gain x channel level), holding its choice inside a small band around the
// middle so it never flickers; with one deck playing it shows that one.
const MINI_BAND = 0.02
let miniDeck: Deck = "a"
const miniPick = (): Deck => {
  const live = DECKS.filter((d) => decks[d].track && decks[d].mode === "playing")
  if (live.length === 1) return live[0]!
  if (live.length === 2) {
    const m = getEngine()?.mixLevels()
    const sum = m ? m.a + m.b : 0
    if (m && sum > 0) {
      const b = m.b / sum
      if (b > 0.5 + MINI_BAND) return "b"
      if (b < 0.5 - MINI_BAND) return "a"
    }
    return miniDeck
  }
  return decks[active].track ? active : "a"
}
let miniRaf = 0
const mixListeners = new Set<Listener>()
export const onMixChange = (fn: Listener) => {
  mixListeners.add(fn)
}
/** The crossfader or a channel level moved: re-pick the shown deck next frame. */
export const mixChanged = () => {
  if (miniRaf) return
  miniRaf = requestAnimationFrame(() => {
    miniRaf = 0
    syncMini()
    mixListeners.forEach((fn) => fn())
  })
}

// Mini player track swap (a new track on the shown deck, or the other deck
// taking over): the same snapshot crossfade as the now-playing rows, laid over
// the pill's disc and title. The pill is a fixed width, so nothing moves.
const miniFade: RowFade = { shownId: null, targetId: null, waiting: false, skelWaiting: false, gen: 0, ghosts: [], artAnim: null }
const miniWrite = (mini: HTMLElement, home: HTMLElement, text: string, src: string, showArt: boolean) => {
  syncCoverTint(mini, showArt && mini.dataset.mini === "full" ? src : "")
  const title = home.querySelector<HTMLElement>(":scope > .mini-title")
  if (title && readText(title) !== text) setTitle(title, text)
  const art = home.querySelector<HTMLImageElement>(".mini-art")
  if (art) {
    if ((art.getAttribute("src") ?? "") !== src) {
      if (src) art.setAttribute("src", src)
      else art.removeAttribute("src")
    }
    art.hidden = !src || !showArt
  }
}
// Pill width follows the shown title (styles: --mini-fit). The fit is the
// sound button, the disc, the gaps and paddings and the title at its natural
// width, capped by CSS (--mini-max); past the cap the title ends in an
// ellipsis. The title's own width is fixed to that, so while the pill is
// narrower mid-animation the text keeps its layout and is only clipped (and
// faded) at the pill's right edge. The width eases with the CSS transition on
// .mini (same 280 ms curve as the crossfade while full).
let miniFit = -1
let miniFitText = ""
let miniFitKey = ""
const miniMeasure = document.createElement("span")
let miniMaxCache = 0
const miniMaxPx = () => {
  if (miniMaxCache) return miniMaxCache
  const probe = document.createElement("div")
  probe.style.cssText = "position:absolute;visibility:hidden;width:var(--mini-max)"
  document.body.appendChild(probe)
  miniMaxCache = probe.getBoundingClientRect().width
  probe.remove()
  return miniMaxCache || Infinity
}
window.addEventListener("resize", () => {
  miniMaxCache = 0
  miniFitKey = ""
})
// Web fonts can arrive after the first fit: measure again once they are in.
document.fonts?.ready.then(() => {
  miniFit = -1
  syncMini()
})

// Fades the title's right end while the pill is narrower than the width it is
// heading to (see .mini.is-clipping). --mini-clip is how far the title's right
// edge sticks out past the pill's content edge.
let miniClipRaf = 0
const clipMini = (mini: HTMLElement) => {
  if (miniClipRaf) return
  const step = () => {
    miniClipRaf = 0
    const full = mini.dataset.mini === "full"
    const w = mini.getBoundingClientRect().width
    const target = miniFit > 0 ? Math.min(miniFit, miniMaxPx()) : w
    const over = full ? target - w : 0
    const on = over > 0.5
    mini.classList.toggle("is-clipping", on)
    if (on) {
      const v = `${Math.round(over * 100) / 100}px`
      if (mini.style.getPropertyValue("--mini-clip") !== v) mini.style.setProperty("--mini-clip", v)
      miniClipRaf = requestAnimationFrame(step)
    }
  }
  miniClipRaf = requestAnimationFrame(step)
}

const fitMini = (mini: HTMLElement) => {
  const home = mini.querySelector<HTMLElement>(".mini-home")
  const title = mini.querySelector<HTMLElement>(".mini-title")
  const sound = mini.querySelector<HTMLElement>(".mini-sound")
  if (!home || !title || !sound) return
  const text = readText(title)
  // (no innerWidth here: reading it flushes layout; resize clears the key)
  const key = text + "|" + mini.dataset.mini
  if (miniFit > 0 && key === miniFitKey) return
  miniFitKey = key
  if (!miniMeasure.isConnected) {
    miniMeasure.setAttribute("aria-hidden", "true")
    miniMeasure.style.cssText = "position:absolute;left:-9999px;top:0;visibility:hidden;white-space:pre;pointer-events:none"
    document.body.appendChild(miniMeasure)
  }
  const cs = getComputedStyle(title)
  miniMeasure.style.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} / ${cs.lineHeight} ${cs.fontFamily}`
  miniMeasure.style.letterSpacing = cs.letterSpacing
  miniMeasure.textContent = text
  const textW = Math.ceil(miniMeasure.getBoundingClientRect().width * 100) / 100
  const hs = getComputedStyle(home)
  const disc = home.querySelector<HTMLElement>(":scope > .mini-disc")
  const fixed =
    sound.offsetWidth +
    parseFloat(hs.paddingLeft) +
    parseFloat(hs.paddingRight) +
    (disc?.offsetWidth ?? 0) +
    (disc ? parseFloat(hs.columnGap) || 0 : 0) +
    mini.clientLeft * 2
  const fit = Math.ceil(fixed + textW + 1)
  // Past the cap the pill stops growing and the title ends in an ellipsis.
  const cap = miniMaxPx()
  const shownW = Math.max(0, textW + 1 - Math.max(0, fit - cap))
  const tw = `${Math.max(0, shownW)}px`
  if (title.style.width !== tw) title.style.width = tw
  if (fit === miniFit && text === miniFitText) return
  miniFit = fit
  miniFitText = text
  document.documentElement.style.setProperty("--mini-fit", `${fit}px`)
  clipMini(mini)
}

const paintMini = (mini: HTMLElement, d: Deck, animate: boolean) => {
  const home = mini.querySelector<HTMLElement>(".mini-home")
  if (!home) return
  const st = miniFade
  const t = decks[d].track
  const text = t ? trackLabel(d) : ""
  const src = t?.art ?? ""
  const id = t?.id ?? null
  if (id === st.shownId) {
    // Back to what is already shown: drop any swap that was waiting on art.
    if (st.waiting) st.gen++
    st.waiting = false
    st.targetId = id
    miniWrite(mini, home, text, src, true)
    return
  }
  if (id === st.targetId && st.waiting) {
    // The title still shows the previous cover. Restore that tint if the
    // pill just returned from offscreen while the incoming art was pending.
    const shown = home.querySelector<HTMLImageElement>(".mini-art")
    syncCoverTint(mini, mini.dataset.mini === "full" && shown && !shown.hidden ? shown.getAttribute("src") ?? "" : "")
    return
  }
  st.targetId = id
  const gen = ++st.gen
  if (!animate || !id || st.shownId === null || reduceMotionNow()) {
    st.waiting = false
    st.shownId = id
    clearGhosts(st)
    miniWrite(mini, home, text, src, true)
    const slide = miniSwipeTakeSlide()
    if (slide) miniSwipePlayCommitSlide(mini, slide, null)
    return
  }
  const commit = (ok: boolean) => {
    if (gen !== st.gen || !home.isConnected) return
    st.waiting = false
    st.shownId = id
    st.artAnim?.cancel()
    st.artAnim = null
    addGhost(home, st)
    // The snapshot's disc keeps turning from where the live one is.
    const spin = Number(home.querySelector(":scope > .mini-disc")?.getAnimations()[0]?.currentTime ?? 0)
    const ghost = st.ghosts[st.ghosts.length - 1]?.el.querySelector<HTMLElement>(".mini-disc")
    if (ghost && spin) ghost.style.animationDelay = `-${spin}ms`
    const artReady = ok && !!src
    miniWrite(mini, home, text, src, artReady)
    const slide = miniSwipeTakeSlide()
    if (slide) {
      const slideGhost = st.ghosts[st.ghosts.length - 1]?.el ?? null
      miniSwipePlayCommitSlide(mini, slide, slideGhost)
    }
    const art = home.querySelector<HTMLImageElement>(".mini-art")
    if (art && artReady) {
      st.artAnim = art.animate([{ filter: `blur(${XFADE_BLUR})` }, { filter: "blur(0px)" }], { duration: XFADE_MS, easing: XFADE_EASE })
    } else if (art && src && !ok) {
      void preloadArt(src).then((late) => {
        if (!late || gen !== st.gen || !home.isConnected) return
        art.hidden = false
        if (mini.dataset.mini === "full") syncCoverTint(mini, src)
        st.artAnim = art.animate(
          [
            { opacity: 0, filter: `blur(${XFADE_BLUR})` },
            { opacity: 1, filter: "blur(0px)" }
          ],
          { duration: XFADE_MS, easing: XFADE_EASE }
        )
      })
    }
  }
  if (!src || artOk.get(src) === true) {
    commit(true)
    return
  }
  // Keep showing the old track until the new art is loaded and decoded.
  st.waiting = true
  let done = false
  const finish = (ok: boolean) => {
    if (done) return
    done = true
    commit(ok)
  }
  void preloadArt(src).then(finish)
  window.setTimeout(() => finish(artOk.get(src) === true), XFADE_MAX_WAIT)
}

// Next-track peek: PEEK_AT seconds before the shown deck's track ends, a slim
// "next" row (art + title) slides up from behind the mini player, holds for
// PEEK_HOLD ms and tucks away. Once per track; skipped when nothing is up next;
// cancelled by a seek, a skip, a pause or the pill folding away. Polled every
// 250 ms, only while something plays.
const PEEK_AT = 11
const PEEK_HOLD = 3000
const PEEK_SLIDE = 450
let peekDone = "" // deck:track already peeked
let peekShown = "" // deck:track the visible peek belongs to
let peekGen = 0
let peekTimer = 0
let peekPoll = 0
let peekLast: { key: string; t: number; at: number } | null = null
const peekEl = () => document.querySelector<HTMLElement>(".mini-peek")
const peekHide = () => {
  peekGen++
  window.clearTimeout(peekTimer)
  peekShown = ""
  peekEl()?.classList.remove("is-on")
}
const peekShow = (key: string, next: Track) => {
  const el = peekEl()
  if (!el) return
  const gen = ++peekGen
  const src = next.art ?? ""
  const go = (ok: boolean) => {
    if (gen !== peekGen) return
    const title = el.querySelector<HTMLElement>(".mini-peek-title")
    if (title) title.textContent = next.title
    const art = el.querySelector<HTMLImageElement>(".mini-peek-art")
    if (art) {
      if (src) art.setAttribute("src", src)
      else art.removeAttribute("src")
      art.hidden = !src || !ok
    }
    peekShown = key
    el.classList.add("is-on")
    window.clearTimeout(peekTimer)
    peekTimer = window.setTimeout(peekHide, PEEK_SLIDE + PEEK_HOLD)
  }
  if (!src || artOk.get(src) === true) go(true)
  else {
    let done = false
    const once = (ok: boolean) => {
      if (done) return
      done = true
      go(ok)
    }
    void preloadArt(src).then(once)
    window.setTimeout(() => once(artOk.get(src) === true), 1000)
  }
}
const peekTick = () => {
  const d = miniDeck
  const st = decks[d]
  const eng = getEngine()
  const mini = document.querySelector<HTMLElement>(".mini")
  const dur = eng?.trackDuration(d) ?? 0
  if (!eng || !st.track || st.mode !== "playing" || mini?.dataset.mini !== "full" || document.hidden || !(dur > 0)) {
    peekHide()
    peekLast = null
    return
  }
  const key = `${d}:${st.track.id}`
  if (peekShown && peekShown !== key) peekHide()
  const t = eng.trackTime(d)
  const rate = Math.max(0.25, deckCruise(d))
  const now = performance.now()
  // A jump the playhead wasn't going to make by itself is a seek (scratching
  // and skips count): drop a visible peek, and re-arm it if we left the window.
  const seeked = !!peekLast && peekLast.key === key && Math.abs(t - peekLast.t - ((now - peekLast.at) / 1000) * rate) > 1.2
  peekLast = { key, t, at: now }
  const left = (dur - t) / rate
  if (seeked) {
    peekHide()
    peekDone = left <= PEEK_AT ? key : peekDone === key ? "" : peekDone
    return
  }
  if (left > PEEK_AT || left < 0.5 || peekDone === key) return
  peekDone = key
  const next = upNext[0]
  if (next) peekShow(key, next)
}
const peekSync = (on: boolean) => {
  if (on && !peekPoll) peekPoll = window.setInterval(peekTick, 250)
  else if (!on && peekPoll) {
    window.clearInterval(peekPoll)
    peekPoll = 0
    peekHide()
    peekLast = null
  }
}

const syncMini = () => {
  const mini = document.querySelector<HTMLElement>(".mini")
  if (!mini) return
  const home = isHome()
  if (home) {
    // The observer keeps miniRowOut current; measuring here on every sync
    // forced a layout per frame while a fader moved.
    miniWatch()
    if (!miniIo) miniRecalc()
  } else miniRowOut = false
  const has = !!(decks.a.track || decks.b.track)
  const playing = anyPlaying()
  const pending = isPlayPending()
  const d = miniPick()
  miniDeck = d
  if (playing || pending || !decks[d].loading) miniTap = false
  const loadingTap = (miniTap || pending) && decks[d].loading
  const state = miniPlayerMode({
    hasTrack: has,
    home,
    decksInView: home && !miniRowOut,
    playing: playing || pending,
    loadingTap
  })
  const wasFull = mini.dataset.mini === "full"
  if (mini.dataset.mini !== state) mini.dataset.mini = state
  if (state !== "full") syncCoverTint(mini, "")
  document.documentElement.classList.toggle("has-mini", state !== "off")
  const on = playing || pending || (miniTap && decks[d].loading)
  const btn = mini.querySelector<HTMLButtonElement>(".mini-sound")
  if (btn) {
    btn.classList.toggle("is-on", on)
    btn.classList.toggle("is-loading", decks[d].loading)
    setLabel(btn, on ? "Pause" : "Play")
  }
  paintMini(mini, d, wasFull && state === "full")
  fitMini(mini)
  peekSync(playing)
  if (peekShown && peekShown !== `${d}:${decks[d].track?.id}`) peekHide()
}

const miniColdPending = () =>
  mode300 && (mode300PlayPending || mode300DoublePending || decks.a.loading || decks.b.loading)

const pauseMiniPlayback = () => {
  cancelMode300Pending()
  miniTap = false
  for (const d of DECKS) pauseDeckNow(d)
  syncUi()
}

const resumeMiniPlayback = () => {
  const same =
    mode300 &&
    !!decks.a.track?.id &&
    decks.a.track.id === decks.b.track?.id
  miniTap = true
  if (same) {
    playDeck("a")
    if (decks.b.mode !== "playing") playDeck("b")
  } else {
    const d = miniPick()
    if (!decks[d].track) {
      miniTap = false
      return
    }
    playDeck(d)
  }
  syncMini()
}

const miniToggle = () => {
  if (anyPlaying() || isPlayPending() || miniTap || miniColdPending()) {
    pauseMiniPlayback()
    return
  }
  resumeMiniPlayback()
}

export const toggleMiniSound = miniToggle

let miniGestureSound = false

const miniHome = (e: MouseEvent) => {
  const link = (e.target as Element | null)?.closest?.(".mini-home")
  const startedOnSound = miniGestureSound
  miniGestureSound = false
  if (!link) return
  // Sound press: keep the page still even if the unfolded title is now under
  // the finger and would otherwise count as a home click.
  if (!miniHomeScrollsOnClick({ onHomePage: isHome(), clickOnHome: true, gestureStartedOnSound: startedOnSound })) {
    if (startedOnSound) {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    return
  }
  // Already home: take the user back up to the player instead of navigating.
  e.preventDefault()
  e.stopImmediatePropagation()
  const target = document.querySelector<HTMLElement>(".cd-controls-wrap")
  const calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
  target?.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" })
}

const SPACE_OWN_MEANING = [
  "input",
  "textarea",
  "select",
  "button",
  "a[href]",
  "summary",
  "video[controls]",
  "audio[controls]",
  "[contenteditable]:not([contenteditable='false'])",
  "[role='button']",
  "[role='link']",
  "[role='slider']",
  "[role='checkbox']",
  "[role='switch']",
  "[role='radio']",
  "[role='menuitem']",
  "[role='menuitemcheckbox']",
  "[role='menuitemradio']",
  "[role='tab']",
  "[role='option']",
  "[role='combobox']",
  "[role='textbox']",
  "[role='searchbox']",
  "[tabindex]:not([tabindex='-1'])"
].join(",")

const spaceHasOwnMeaning = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(SPACE_OWN_MEANING) !== null

const warmPlaybackIdle = () => {
  void preloadEngineChunk()
  if (!currentDecodeProfile().streamedWasm) return
  void import("./mp3-header.ts").catch(() => {})
  void import("./mp3-wasm-client.ts").then((m) => m.warmMp3Worker()).catch(() => {})
}

export const installPlayer = () => {
  // Text rolls load after first paint, so the first change already has them.
  window.setTimeout(() => void loadRoll(), 2000)
  // Preload the engine chunk and, on mobile, compile the WASM decoder. No
  // AudioContext is created until a user gesture.
  scheduleIdle(warmPlaybackIdle)
  // WebMCP: browser agents can drive the decks. Nothing loads without it.
  if ("modelContext" in document) void import("./webmcp.ts").then((m) => m.installWebMcp()).catch(() => {})
  setKeepRunning(anyPlaying)
  installMediaSession()
  document.addEventListener("visibilitychange", driveHidden)
  onSoundChange(() => {
    slipSent.a = slipSent.b = ""
    updateSlip()
    syncLogoBrakeClock()
    pushKeyLock()
    pushKeyShift()
    syncUi()
  })
  onPlatterWork(() => {
    updateSlip()
    syncLogoBrakeClock()
  })

  document.addEventListener("click", (e) => {
    const el = (e.target as Element | null)?.closest?.(".cd-scene, .cd-hint")
    if (!el) return
    if (el.classList.contains("cd-scene") && el.hasAttribute("data-cd-skip")) return
    startDeckACensor()
  })

  const onMiniSwipe = (skip: MiniSwipeSkip) => {
    const d = miniPick()
    miniDeck = d
    if (skip === "next") {
      onStep(d, 1)
      return
    }
    if (skip === "restart") {
      onStep(d, -1)
      return
    }
    const st = decks[d]
    if (st.loading || !st.track) return
    active = d
    gesture()
    prevTaps[d] = null
    advance(d, -1, true)
  }
  installMiniSwipe(onMiniSwipe)
  document.addEventListener(
    "pointerdown",
    (e) => {
      miniGestureSound = !!(e.target as Element | null)?.closest?.(".mini-sound")
    },
    true
  )
  document.addEventListener("click", miniHome, true)
  document.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return
    const btn = (e.target as Element | null)?.closest<HTMLElement>(".cd-play,.deck-play")
    if (!btn) return
    playDeck(btn.dataset.deck === "b" ? "b" : "a")
  })
  document.addEventListener("pointerup", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return
    const btn = (e.target as Element | null)?.closest<HTMLElement>(".mini-sound")
    if (!btn) return
    if (miniSwipeBlocksClick()) return
    toggleMiniSound()
  })
  document.addEventListener("click", (e) => {
    const el = e.target as Element | null
    const btn = el?.closest<HTMLElement>(".cd-play,.deck-play,.cd-next,.deck-next,.cd-prev,.cd-track-btn,.dj-track-btn,.cd-mixer,.cd-cue,.mini-sound")
    if (!btn) return
    if (btn.matches(".cd-cue")) {
      // Pointer presses are handled on pointerdown. This is the keyboard
      // (Enter or Space on the focused button), a tap with no hold.
      if (e.detail === 0) onCueTap(btn.dataset.deck === "b" ? "b" : "a")
      return
    }
    if (btn.matches(".cd-play,.deck-play")) {
      // Pointer presses already toggled on pointerdown. Keyboard activation
      // arrives as a click with detail 0.
      if (e.detail === 0) playDeck(btn.dataset.deck === "b" ? "b" : "a")
      return
    }
    if (btn.matches(".mini-sound")) {
      // Pointer presses already toggled on pointerup. Keyboard activation
      // arrives as a click with detail 0.
      if (e.detail === 0) toggleMiniSound()
      return
    }
    if (btn.matches(".cd-mixer")) {
      // The mixer drawer lives in dj.ts (lazy, installed once there is music).
      void import("./dj.ts").then((m) => {
        m.installDj()
        m.toggleMixer(btn)
      }).catch(() => {})
      return
    }
    if (btn.matches(".cd-track-btn,.dj-track-btn")) {
      // The playlist dialog loads on first use, like the decks.
      void import("./queue.ts").then((m) => m.openQueue(btn)).catch(() => {})
      return
    }
    const d: Deck = btn.dataset.deck === "b" ? "b" : "a"
    onStep(d, btn.matches(".cd-prev") ? -1 : 1)
  })

  // Space toggles play/pause on the last touched deck (deck A until one is
  // touched), with the same turntable wind up/down as the play buttons,
  // unless the focused element gives Space its own meaning: typing fields,
  // buttons (including the main record, which flips on Space, and the play
  // buttons themselves, so it never fires twice), links, sliders and so on.
  document.addEventListener("keydown", (e) => {
    if (e.code !== "Space" && e.key !== " ") return
    if (e.defaultPrevented || e.repeat || e.isComposing) return
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    if (spaceHasOwnMeaning(e.target) || spaceHasOwnMeaning(document.activeElement)) {
      // Cue is held and the button has focus: Space is still play.
      if (cueHolds[active] > 0) {
        e.preventDefault()
        playDeck(active)
      }
      return
    }
    const player = document.querySelector<HTMLElement>(".cd-player")
    if (player) {
      if (player.hidden || !decks[active].track) return
    } else {
      // No controls on this page: Space can still pause what is playing.
      if (!anyPlaying()) return
      e.preventDefault()
      for (const d of DECKS) if (decks[d].mode === "playing") playDeck(d)
      return
    }
    e.preventDefault()
    onPlay()
  })

  // C cues the last touched deck. Hold previews from the cue point, the same
  // as holding the button. Free: Space plays, F toggles the effect, W/S and
  // I/K play and cue each deck, arrows belong to the faders and knobs.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "c" && e.key !== "C") return
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.defaultPrevented) return
    if (typingTarget(e.target) || typingTarget(document.activeElement)) return
    const player = document.querySelector<HTMLElement>(".cd-player")
    if (!player || player.hidden || !decks[active].track) return
    if (!onCueDown(active)) return
    cueKey = active
    e.preventDefault()
  })
  document.addEventListener("keyup", (e) => {
    if ((e.key !== "c" && e.key !== "C") || cueKey === null) return
    const d = cueKey
    cueKey = null
    releaseHold(d)
  })

  // Serato deck keys: W/S play, I/K cue hold, E/R and D/H pitch bend.
  // Mixer keys (pads, sync, doubles, record) go through dj.ts once it loads.
  const cueHotkeyId = (e: KeyboardEvent) => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
    return k === "i" || k === "k" ? k : null
  }
  const bendHotkeyId = (e: KeyboardEvent) => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
    return k === "e" || k === "r" || k === "d" || k === "h" ? k : null
  }
  const runMixerHotkey = (action: HotkeyAction, phase: "down" | "up") => {
    void import("./dj.ts").then((m) => {
      m.installDj()
      m.handleMixerHotkey(action, phase)
    }).catch(() => {})
  }
  const deckHasTrack = (d: Deck) => !!decks[d].track
  document.addEventListener("keydown", (e) => {
    const action = resolveHotkey(e, "down")
    if (!action) return
    if (action.type === "cue") {
      const id = cueHotkeyId(e)
      if (!id || cueHotkeys.has(id)) return
    }
    if (action.type === "bend") {
      const id = bendHotkeyId(e)
      if (!id || bendHotkeys.has(id)) return
    }
    if (hotkeysBlocked({ target: e.target, active: document.activeElement, action })) return
    if (action.type === "play") {
      if (!deckHasTrack(action.deck)) return
      e.preventDefault()
      playDeck(action.deck)
      return
    }
    if (action.type === "cue") {
      if (!deckHasTrack(action.deck)) return
      e.preventDefault()
      if (!onCueDown(action.deck)) return
      const id = cueHotkeyId(e)
      if (id) cueHotkeys.set(id, action.deck)
      return
    }
    if (action.type === "bend") {
      if (!deckHasTrack(action.deck) || decks[action.deck].mode !== "playing") return
      const id = bendHotkeyId(e)
      if (id) bendHotkeys.set(id, action.deck)
      setPitchBend(action.deck, action.dir)
      e.preventDefault()
      return
    }
    if (action.type === "censor") {
      if (!deckHasTrack("a")) return
      e.preventDefault()
      startDeckACensor()
      return
    }
    if (action.type === "keylock") {
      if (!deckHasTrack(action.deck)) return
      e.preventDefault()
      setKeyLock(action.deck, !getKeyLock(action.deck))
      return
    }
    if (
      action.type === "pad" ||
      action.type === "sync" ||
      action.type === "pitch" ||
      action.type === "double" ||
      action.type === "record"
    ) {
      if (action.type !== "record" && action.type !== "sync" && action.type !== "double" && "deck" in action && !deckHasTrack(action.deck)) return
      if (action.type === "double" && !deckHasTrack(action.from)) return
      e.preventDefault()
      runMixerHotkey(action, "down")
    }
  })
  document.addEventListener("keyup", (e) => {
    const cueId = cueHotkeyId(e)
    if (cueId && cueHotkeys.has(cueId)) {
      const d = cueHotkeys.get(cueId)!
      cueHotkeys.delete(cueId)
      releaseHold(d)
    }
    const bendId = bendHotkeyId(e)
    if (bendId && bendHotkeys.has(bendId)) {
      const d = bendHotkeys.get(bendId)!
      bendHotkeys.delete(bendId)
      const still = [...bendHotkeys.values()].includes(d)
      if (!still) setPitchBend(d, 0)
    }
    const padKey = e.key
    const padDeck = padKey === "1" || padKey === "2" || padKey === "3" || padKey === "4" || padKey === "5" ? "a"
      : padKey === "6" || padKey === "7" || padKey === "8" || padKey === "9" || padKey === "0" ? "b"
      : null
    if (padDeck) {
      const pad = padDeck === "a" ? ["1", "2", "3", "4", "5"].indexOf(padKey) : ["6", "7", "8", "9", "0"].indexOf(padKey)
      runMixerHotkey({ type: "pad", deck: padDeck, pad, phase: "up" }, "up")
    }
  })

  document.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return
    const btn = (e.target as Element | null)?.closest?.<HTMLButtonElement>(".cd-cue")
    if (!btn || btn.disabled) return
    const d: Deck = btn.dataset.deck === "b" ? "b" : "a"
    try {
      btn.setPointerCapture(e.pointerId)
    } catch {}
    // Keep the button from taking focus, so Space during the hold still plays.
    e.preventDefault()
    if (!onCueDown(d)) return
    cuePointers.set(e.pointerId, d)
  })
  const endPointer = (e: PointerEvent) => {
    const d = cuePointers.get(e.pointerId)
    if (d === undefined) return
    cuePointers.delete(e.pointerId)
    releaseHold(d)
  }
  document.addEventListener("pointerup", endPointer)
  document.addEventListener("pointercancel", endPointer)
  window.addEventListener("blur", () => {
    cueKey = null
    cueHotkeys.clear()
    cuePointers.clear()
    clearPitchBends()
    for (const d of DECKS) {
      if (cueHolds[d] > 0) {
        cueHolds[d] = 0
        endPreview(d)
      }
    }
  })

  const cueFrame = () => {
    if (!document.hidden) paintCues()
    requestAnimationFrame(cueFrame)
  }
  requestAnimationFrame(cueFrame)

  // The controls come and go with the route (home has them, the changelog does
  // not), but the decks, the engine and the platters live at module level, so
  // playback carries on across in-site navigation. When the controls mount
  // again, syncUi() repaints them from that state.
  const check = () => {
    // The player area is on home; the mini player needs the playlist on the
    // other pages too (loadPlaylist fetches once).
    void loadPlaylist()
    if (document.querySelector(".cd-player") !== null) syncUi()
    else syncMini()
    // Route changes remount home: re-point the scopes at the new readouts.
    if (djLoaded) void import("./scope.ts").then((m) => m.refreshScope()).catch(() => {})
  }
  let queued = false
  const root = document.getElementById("app")
  if (root) {
    new MutationObserver(() => {
      if (queued) return
      queued = true
      requestAnimationFrame(() => {
        queued = false
        check()
      })
    }).observe(root, { childList: true, subtree: true })
  }
  window.setTimeout(check, 50)
}
