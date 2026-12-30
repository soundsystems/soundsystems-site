// WebMCP (https://webmachinelearning.github.io/webmcp/): the decks as tools
// for browser agents, registered with document.modelContext.registerTool.
// Loaded by player.ts only when the browser has document.modelContext, so
// normal visitors never download it. Every tool goes through the same
// functions the controls use (player.ts, dj.ts), so the UI follows along.

import type { Deck } from "./cd-drag.ts"
import { getEngine, loadEngine } from "./sound.ts"
import { isColorModel, writeColorModel } from "./color-model.ts"
import { heardCamelot, KEY_SHIFT_MAX, KEY_SHIFT_MIN } from "./key-shift.ts"
import { TRIM_DB_MAX, TRIM_DB_MIN } from "./trim.ts"
import {
  deckGainDb,
  allTracks,
  analyzeTrack,
  currentBpm,
  currentKey,
  currentTrack,
  deckCruise,
  deckInfo,
  getKeyLock,
  getKeyShift,
  getPitch,
  heardKey,
  setKeyShift,
  getBrake,
  setBrake,
  gridOffset,
  isPlaying,
  loadTrackOnDeck,
  playDeck,
  playlistReady,
  setKeyLock,
  setStemLevels,
  stemView,
  trackBpm,
  trackLength
} from "./player.ts"

type Args = Record<string, unknown>
type Tool = {
  name: string
  description: string
  inputSchema: object
  execute: (args: Args) => Promise<unknown> | unknown
  annotations?: { readOnlyHint?: boolean }
}
type ModelContext = {
  registerTool(tool: Tool, opts?: { signal?: AbortSignal }): Promise<void> | void
  waitForToolsUntil?(p: Promise<unknown>): void
}

class Bad extends Error {}
const deckArg = (a: Args, key = "deck"): Deck => {
  const v = a[key]
  if (v !== "a" && v !== "b") throw new Bad(key + ' must be "a" or "b"')
  return v
}
const num = (a: Args, key: string, min: number, max: number, optional = false): number | undefined => {
  const v = a[key]
  if (v === undefined && optional) return undefined
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw new Bad(key + " must be a number from " + min + " to " + max)
  return v
}
const DECK = { type: "string", enum: ["a", "b"], description: "Deck a (top record) or deck b (bottom record)." }
const deckOnly = { type: "object", properties: { deck: DECK }, required: ["deck"], additionalProperties: false }

const dj = () => import("./dj.ts").then((m) => (m.installDj(), m))

// Timing shared by the mixer tools: onBar waits for a deck's next bar line
// (or N-bar phrase line), beats glides a value there over that many beats.
const ON_BAR = { description: "Wait for the deck's next bar line before acting: true, or 2, 4, 8 or 16 for the next line of that many bars." }
const BEATS = { type: "number", minimum: 0, maximum: 64, description: "Glide to the new value over this many beats instead of at once." }
const onBarArg = (a: Args) => {
  const v = a.onBar
  if (v === undefined || v === false) return 0
  if (v === true) return 1
  if (v === 2 || v === 4 || v === 8 || v === 16) return v
  throw new Bad("onBar must be true, 2, 4, 8 or 16")
}
const waitBar = async (d: Deck, every: number) => {
  if (!every) return
  const m = await dj()
  const sleep = (sec: number) => new Promise((r) => setTimeout(r, sec * 1000))
  const s = m.secondsToBar(d, every)
  if (s) await sleep(s)
  // the timer can fire a little early against the audio clock: top up
  const left = m.secondsToBar(d, 1)
  if (left !== null && left < 0.12) await sleep(left + 0.005)
}
const echo: Record<Deck, { mix: number; beats: number; feedback: number }> = { a: { mix: 0, beats: 0.75, feedback: 0.5 }, b: { mix: 0, beats: 0.75, feedback: 0.5 } }
const ramps = new Map<string, number>()
/** Glide from..to over ms (30 ms steps), replacing any glide on the same key. */
const glide = (key: string, from: number, to: number, ms: number, set: (v: number) => void) => {
  window.clearInterval(ramps.get(key))
  ramps.delete(key)
  if (ms <= 0 || from === to) return set(to)
  const t0 = performance.now()
  const id = window.setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / ms)
    set(from + (to - from) * k)
    if (k < 1) return
    window.clearInterval(id)
    ramps.delete(key)
  }, 30)
  ramps.set(key, id)
}
const glideMs = async (d: Deck, a: Args) => {
  const beats = num(a, "beats", 0, 64, true)
  return beats ? beats * (await dj()).beatWallSeconds(d) * 1000 : 0
}
const level = (a: Args, key: string) => {
  const v = a[key]
  if (v === undefined) return undefined
  if (v === true || v === "on") return 1
  if (v === false || v === "off") return 0
  return num(a, key, 0, 1)
}
const stemsOut = (d: Deck) => {
  const v = stemView(d)
  return { available: v.has, ready: v.ready, loading: v.loading, vocals: round(v.levels.v), drums: round(v.levels.d), other: round(v.levels.o) }
}

const waitPlaylist = async () => {
  for (let i = 0; i < 100 && !playlistReady(); i++) await new Promise((r) => setTimeout(r, 100))
}

const round = (v: number, n = 2) => Math.round(v * 10 ** n) / 10 ** n

type Section = NonNullable<NonNullable<ReturnType<typeof currentTrack>>["sections"]>[number]
const sectionsOf = (t: ReturnType<typeof currentTrack>) => (Array.isArray(t?.sections) && t.sections.length ? t.sections : null)
// Compact for list_tracks: [startBar, endBar, label, energy, flags] with flags
// d/D drums in/out and v/V vocals in/out (left out when unknown).
const compactSections = (list: Section[]) =>
  list.map((s) => [s.start, s.end, s.label, s.energy, (s.drums === undefined ? "" : s.drums ? "d" : "D") + (s.vocals === undefined ? "" : s.vocals ? "v" : "V")])
const sectionView = (d: Deck, beat: { beats: number } | null) => {
  const list = sectionsOf(currentTrack(d))
  if (!list) return null
  const bar = beat ? beat.beats / 4 : 0
  let i = list.findIndex((s) => bar < s.end)
  if (i < 0) i = list.length - 1
  const cur = list[i]
  const next = list[i + 1] ?? null
  return {
    bar: round(Math.max(0, bar), 2),
    section: { ...cur },
    next: next ? { ...next, inBars: round(Math.max(0, next.start - bar), 2) } : null
  }
}

type Mix = ReturnType<typeof import("./dj.ts")["mixState"]> & { beat?: { a: ReturnType<typeof import("./dj.ts")["beatInfo"]>; b: ReturnType<typeof import("./dj.ts")["beatInfo"]> } }
const deckView = (d: Deck, mix: Mix) => {
  const t = currentTrack(d)
  const bpm = currentBpm(d)
  const pitch = getPitch(d) * 100
  const info = deckInfo(d)
  const key = currentKey(d)
  const beat = mix.beat?.[d] ?? null
  return {
    trackId: t?.id ?? null,
    title: t?.title ?? null,
    key,
    keyLock: getKeyLock(d),
    keyShift: getKeyShift(d),
    keyNow: heardKey(d) ?? heardCamelot(key, getKeyShift(d), getKeyLock(d), deckCruise(d)),
    bpm: bpm === null ? null : round(bpm, 3),
    gridOffset: t?.grid ? t.grid.offset : null,
    tempo: bpm ? round(bpm * deckCruise(d)) : null,
    pitch: round(pitch),
    pitchRange: mix.pitchRange[d],
    state: info.state,
    position: round(info.position),
    duration: info.duration === null ? null : round(info.duration),
    beat,
    volume: mix.volume[d],
    filter: mix.filter[d],
    trimDb: mix.trim[d],
    gainDb: deckGainDb(d),
    stems: stemsOut(d),
    echo: { ...echo[d] },
    sections: sectionView(d, beat)
  }
}
const state = async () => {
  const m = await dj()
  const mix = m.mixState()
  const beat = { a: m.beatInfo("a"), b: m.beatInfo("b") }
  const view = { ...mix, beat }
  const rec = await import("./record.ts")
  const rs = rec.recState()
  const beatOffset = view.beat.a && view.beat.b ? round(view.beat.b.beats - view.beat.a.beats, 3) : null
  return { a: deckView("a", view), b: deckView("b", view), crossfader: round(mix.crossfader, 3), crossfading: mix.crossfading, lastCrossfade: mix.lastCrossfade, pitchLinked: mix.linked, beatOffset, fx: m.fxState(), recording: rs.recording, recordingElapsed: rs.recording ? Math.round(rs.elapsed * 10) / 10 : 0 }
}

const tools: Tool[] = [
  {
    name: "list_tracks",
    description:
      "List every track in the session with its exact BPM, beat grid (first downbeat in seconds) and musical key (Camelot code, e.g. 8A = A minor, 8B = C major; compatible keys share the Camelot number (same key, or the relative major/minor A↔B), or differ by one with the same letter). Also sections: [startBar, endBar, label, energy 0-1, flags] on the beat grid; labels intro, main, hook, break (quiet or drumless), drop (back after a break), outro; flags d/D = drums in/out, v/V = vocals in/out. Set analyze to true to measure BPMs and lengths that are not known yet (decodes those tracks, takes a few seconds).",
    inputSchema: { type: "object", properties: { analyze: { type: "boolean" } }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    async execute(a) {
      await waitPlaylist()
      const list = allTracks()
      if (a.analyze === true) await Promise.all(list.map((t) => analyzeTrack(t).catch(() => {})))
      const onDeck = (id: string) => (currentTrack("a")?.id === id ? "a" : currentTrack("b")?.id === id ? "b" : null)
      return {
        tracks: list.map((t) => {
          const len = trackLength(t)
          const bpm = trackBpm(t)
          return { id: t.id, title: t.title, bpm: bpm === null ? null : round(bpm, 3), gridOffset: t.grid ? t.grid.offset : null, key: t.key ?? null, duration: len === null ? null : round(len), deck: onDeck(t.id), sections: sectionsOf(t) ? compactSections(sectionsOf(t)!) : null }
        })
      }
    }
  },
  {
    name: "get_state",
    description:
      "Both decks (track, BPM, tempo after pitch, pitch %, key, key shift in semitones, key lock and the key heard now, transport, playhead and length in seconds, beat grid position, volume, filter, trim in dB, stems, sections: the current bar, the section it is in and the next section with bars until it), the crossfader (0 = deck a, 1 = deck b), and lastCrossfade (the beatOffset of the most recent crossfade).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    execute: state
  },
  {
    name: "load_track",
    description: "Load a track onto a deck by its id and wait until it is ready. A playing deck keeps playing the new track from its start; a stopped deck is cued at the start. If the other deck already has that track, this deck becomes an instant double of it (same track, playhead, pitch and transport), so both decks can play the same track for offset chops.",
    inputSchema: { type: "object", properties: { deck: DECK, trackId: { type: "string" } }, required: ["deck", "trackId"], additionalProperties: false },
    async execute(a) {
      const d = deckArg(a)
      if (typeof a.trackId !== "string") throw new Bad("trackId must be a track id from list_tracks")
      await waitPlaylist()
      const err = await loadTrackOnDeck(a.trackId, d)
      if (err) return { error: err }
      return (await state())[d]
    }
  },
  {
    name: "play",
    description: "Start a deck (with the turntable wind up).",
    inputSchema: deckOnly,
    async execute(a) {
      const d = deckArg(a)
      await dj()
      if (!currentTrack(d)) return { error: "deck " + d + " has no track" }
      if (!isPlaying(d)) playDeck(d)
      return { ok: true }
    }
  },
  {
    name: "pause",
    description: "Stop a deck (with the turntable wind down; set_brake sets how long).",
    inputSchema: { type: "object", properties: { deck: DECK, onBar: ON_BAR }, required: ["deck"], additionalProperties: false },
    async execute(a) {
      const d = deckArg(a)
      await waitBar(d, onBarArg(a))
      if (isPlaying(d)) playDeck(d)
      return { ok: true }
    }
  },
  {
    name: "set_pitch",
    description: "Set a deck's pitch fader in percent (changes the tempo; the key moves with it only when the deck's key lock is off). The default range is +/-33. A value past that widens the deck to +/-66, so -44 is reachable. Returns the pitch that was set.",
    inputSchema: { type: "object", properties: { deck: DECK, percent: { type: "number", minimum: -66, maximum: 66 } }, required: ["deck", "percent"], additionalProperties: false },
    async execute(a) {
      const d = deckArg(a)
      const p = num(a, "percent", -66, 66)!
      const m = await dj()
      return { pitch: round(m.setPitchPercent(d, p)), tempo: (await state())[d].tempo }
    }
  },
  {
    name: "set_key_lock",
    description: "Turn a deck's key lock (master tempo) on or off. On (the default), tempo changes from pitch or sync keep the track's own key; off, the key moves with the speed like vinyl.",
    inputSchema: { type: "object", properties: { deck: DECK, on: { type: "boolean" } }, required: ["deck", "on"], additionalProperties: false },
    async execute(a) {
      const d = deckArg(a)
      if (typeof a.on !== "boolean") throw new Bad("on must be true or false")
      await dj()
      setKeyLock(d, a.on)
      const s = (await state())[d]
      return { keyLock: s.keyLock, keyNow: s.keyNow }
    }
  },
  {
    name: "set_key_shift",
    description: "Shift a deck's key by whole semitones from -12 to +12 (a full octave, 0.5x to 2x) without changing tempo. 0 is the track's own key. A new track on that deck resets the shift. Returns the shift and the Camelot key heard now.",
    inputSchema: { type: "object", properties: { deck: DECK, semitones: { type: "integer", minimum: KEY_SHIFT_MIN, maximum: KEY_SHIFT_MAX } }, required: ["deck", "semitones"], additionalProperties: false },
    async execute(a) {
      const d = deckArg(a)
      const n = num(a, "semitones", KEY_SHIFT_MIN, KEY_SHIFT_MAX)!
      await dj()
      setKeyShift(d, n)
      const s = (await state())[d]
      return { keyShift: s.keyShift, keyNow: s.keyNow }
    }
  },
  {
    name: "sync",
    description: "Tempo match a deck to the other deck by moving its pitch (picks half or double time when that is closer). Both decks need a track with a known BPM.",
    inputSchema: deckOnly,
    async execute(a) {
      const d = deckArg(a)
      const m = await dj()
      if (!m.syncTo(d)) return { error: "both decks need a track with a known BPM (load them first)" }
      const s = await state()
      return { pitch: s[d].pitch, tempo: s[d].tempo, otherTempo: s[d === "a" ? "b" : "a"].tempo, keyNow: s[d].keyNow }
    }
  },
  {
    name: "cue",
    description: "Move a deck's playhead to a time in seconds or to a beat number (beats counted from the track's first downbeat at its BPM, so multiples of 4 are bar starts).",
    inputSchema: {
      type: "object",
      properties: { deck: DECK, seconds: { type: "number", minimum: 0 }, beat: { type: "number", minimum: 0 } },
      required: ["deck"],
      additionalProperties: false
    },
    async execute(a) {
      const d = deckArg(a)
      const secs = num(a, "seconds", 0, 36000, true)
      const beat = num(a, "beat", 0, 100000, true)
      if ((secs === undefined) === (beat === undefined)) throw new Bad("pass seconds or beat")
      const m = await dj()
      const bpm = currentBpm(d)
      if (beat !== undefined && !bpm) return { error: "deck " + d + " has no known BPM" }
      const to = secs ?? gridOffset(d) + (beat! * 60) / bpm!
      if (!m.seekDeck(d, to)) return { error: "deck " + d + " is not loaded" }
      return { position: round(deckInfo(d).position) }
    }
  },
  {
    name: "set_stems",
    description:
      "Set a deck's stem levels, each 0 to 1 (or on/off): vocals, drums, and other (everything else: bass, keys, melody). Omitted ones stay. Changes are click free. The first call loads the stems (a second or two); get_state shows deck.stems.available and the levels. Drums only: vocals 0, other 0. Instrumental: vocals 0.",
    inputSchema: {
      type: "object",
      properties: {
        deck: DECK,
        vocals: { type: ["number", "boolean"], minimum: 0, maximum: 1 },
        drums: { type: ["number", "boolean"], minimum: 0, maximum: 1 },
        other: { type: ["number", "boolean"], minimum: 0, maximum: 1 },
        beats: BEATS,
        onBar: ON_BAR
      },
      required: ["deck"],
      additionalProperties: false
    },
    async execute(a) {
      const d = deckArg(a)
      const want = { v: level(a, "vocals"), d: level(a, "drums"), o: level(a, "other") }
      if (!currentTrack(d)) return { error: "deck " + d + " has no track" }
      if (!stemView(d).has) return { error: "this track has no stems" }
      const every = onBarArg(a)
      const ms = await glideMs(d, a)
      const from = stemView(d).levels
      setStemLevels(d, {})
      for (let i = 0; i < 150 && !stemView(d).ready; i++) await new Promise((r) => setTimeout(r, 100))
      if (!stemView(d).ready) return { error: "stems failed to load", stems: stemsOut(d) }
      await waitBar(d, every)
      const to = { v: want.v ?? from.v, d: want.d ?? from.d, o: want.o ?? from.o }
      glide("stem-" + d, 0, 1, ms, (k) => setStemLevels(d, { v: from.v + (to.v - from.v) * k, d: from.d + (to.d - from.d) * k, o: from.o + (to.o - from.o) * k }))
      return { ok: true, seconds: round(ms / 1000), stems: stemsOut(d) }
    }
  },
  {
    name: "set_volume",
    description: "Set a deck's channel fader, 0 (silent) to 1 (full).",
    inputSchema: { type: "object", properties: { deck: DECK, level: { type: "number", minimum: 0, maximum: 1 }, beats: BEATS, onBar: ON_BAR }, required: ["deck", "level"], additionalProperties: false },
    async execute(a) {
      const d = deckArg(a)
      const to = num(a, "level", 0, 1)!
      const every = onBarArg(a)
      const m = await dj()
      const ms = await glideMs(d, a)
      await waitBar(d, every)
      glide("vol-" + d, m.mixState().volume[d], to, ms, (v) => m.setVolumeLevel(d, v))
      return { ok: true, seconds: round(ms / 1000) }
    }
  },
  {
    name: "set_trim",
    description: `Set a deck's channel trim in dB, from ${TRIM_DB_MIN} to ${TRIM_DB_MAX}, with 0 at the centre. This sits on top of auto gain and before the fader.`,
    inputSchema: { type: "object", properties: { deck: DECK, db: { type: "number", minimum: TRIM_DB_MIN, maximum: TRIM_DB_MAX }, beats: BEATS, onBar: ON_BAR }, required: ["deck", "db"], additionalProperties: false },
    async execute(a) {
      const d = deckArg(a)
      const to = num(a, "db", TRIM_DB_MIN, TRIM_DB_MAX)!
      const every = onBarArg(a)
      const m = await dj()
      const ms = await glideMs(d, a)
      await waitBar(d, every)
      glide("trm-" + d, m.mixState().trim[d], to, ms, (v) => m.setTrimLevel(d, v))
      return { ok: true, seconds: round(ms / 1000) }
    }
  },
  {
    name: "set_filter",
    description: "Set a deck's filter knob: -1 low-pass (cuts highs), 0 off, 1 high-pass (cuts lows). The decks have no 3-band EQ; a high-pass around 0.5 to 0.7 takes the bass out for a bass swap. Use beats for a sweep.",
    inputSchema: { type: "object", properties: { deck: DECK, value: { type: "number", minimum: -1, maximum: 1 }, beats: BEATS, onBar: ON_BAR }, required: ["deck", "value"], additionalProperties: false },
    async execute(a) {
      const d = deckArg(a)
      const to = num(a, "value", -1, 1)!
      const every = onBarArg(a)
      const m = await dj()
      const ms = await glideMs(d, a)
      await waitBar(d, every)
      glide("flt-" + d, m.mixState().filter[d], to, ms, (v) => m.setFilterLevel(d, v))
      return { ok: true, seconds: round(ms / 1000) }
    }
  },
  {
    name: "set_crossfader",
    description: "Move the crossfader at once: 0 is only deck a, 0.5 both, 1 only deck b. onBar times the cut to the bar line of the deck heard most now.",
    inputSchema: { type: "object", properties: { position: { type: "number", minimum: 0, maximum: 1 }, onBar: ON_BAR }, required: ["position"], additionalProperties: false },
    async execute(a) {
      const x = num(a, "position", 0, 1)!
      const every = onBarArg(a)
      const m = await dj()
      await waitBar(m.mixState().crossfader <= 0.5 ? "a" : "b", every)
      m.setCrossfader(x)
      return { ok: true }
    }
  },
  {
    name: "crossfade",
    description:
      "Blend to a deck over a number of bars (4 beats each) of the deck that is playing now. Starts the target deck if it is stopped, lines its beat up with the playing deck, and starts the fade on the next bar line. Sync the target first so the tempos match. With release, the target's pitch then glides back to 0 over the same time, so it ends at its own tempo and key. With wait false it returns as soon as the fade is scheduled.",
    inputSchema: {
      type: "object",
      properties: {
        to: DECK,
        bars: { type: "integer", minimum: 0, maximum: 64, description: "0 cuts on the line." },
        release: { type: "boolean" },
        wait: { type: "boolean" },
        position: { type: "number", minimum: 0, maximum: 1, description: "Where the fader stops (default all the way to the target). 0.5 brings the target in under the playing deck and holds both." },
        onBar: { description: "Start on the next line of 2, 4, 8 or 16 bars (a phrase) instead of the next bar. A stopped target then comes in from its cue point on that line." }
      },
      required: ["to", "bars"],
      additionalProperties: false
    },
    async execute(a) {
      const to = deckArg(a, "to")
      const bars = num(a, "bars", 0, 64)!
      if (!Number.isInteger(bars)) throw new Bad("bars must be a whole number")
      const m = await dj()
      const every = onBarArg(a)
      const run = m.autoCrossfade(to, bars, a.release === true, num(a, "position", 0, 1, true), every)
      if (a.wait === false) {
        const early = await Promise.race([run, new Promise((r) => setTimeout(() => r(null), 50))])
        return early ?? { ok: true, scheduled: true }
      }
      return run
    }
  },
  {
    name: "set_pitch_range",
    description: "Set a deck's pitch fader range to +/-33 (fine, the default) or +/-66 (wide, reaches a screw of -33 to -44). The range button shows the same choice. No layout change.",
    inputSchema: { type: "object", properties: { deck: DECK, range: { type: "number", enum: [33, 66] } }, required: ["deck", "range"], additionalProperties: false },
    async execute(a) {
      const d = deckArg(a)
      if (a.range !== 33 && a.range !== 66) throw new Bad("range must be 33 or 66")
      const m = await dj()
      return { pitchRange: m.setPitchRange(d, a.range) }
    }
  },
  {
    name: "nudge",
    description: "Shift a deck by a number of beats on its beat grid, fractions allowed (negative goes back). Use 0.25 or 0.5 to put one deck ahead of its double for chopped cuts, while both keep the same tempo. get_state.beatOffset is deck b's beat position minus deck a's, in beats.",
    inputSchema: { type: "object", properties: { deck: DECK, beats: { type: "number", minimum: -64, maximum: 64 } }, required: ["deck", "beats"], additionalProperties: false },
    async execute(a) {
      const d = deckArg(a)
      const beats = num(a, "beats", -64, 64)!
      const m = await dj()
      if (!m.jumpBeats(d, beats)) return { error: "deck " + d + " is not loaded or has no BPM" }
      const s = await state()
      return { position: s[d].position, beat: s[d].beat, beatOffset: s.beatOffset }
    }
  },
  {
    name: "jump_beats",
    description: "Jump a deck by a number of beats on its beat grid (negative jumps back). Use 0.25 or 0.5 to offset one deck from its double for chopped cuts.",
    inputSchema: { type: "object", properties: { deck: DECK, beats: { type: "number", minimum: -64, maximum: 64 } }, required: ["deck", "beats"], additionalProperties: false },
    async execute(a) {
      const d = deckArg(a)
      const beats = num(a, "beats", -64, 64)!
      const m = await dj()
      if (!m.jumpBeats(d, beats)) return { error: "deck " + d + " is not loaded or has no BPM" }
      return { position: (await state())[d].position, beat: (await state())[d].beat }
    }
  },
  {
    name: "set_roll",
    description: "Hold or release a roll on a deck. beats is the loop size: 0.03125, 0.0625, 0.125, 0.25, 0.5, 1, 2 or 4. Slip off continues from the audible playhead on release; Slip on rejoins the hidden timeline. Use rarely, as an accent.",
    inputSchema: { type: "object", properties: { deck: DECK, on: { type: "boolean" }, beats: { type: "number" }, onBar: ON_BAR }, required: ["deck", "on"], additionalProperties: false },
    async execute(a) {
      const d = deckArg(a)
      if (typeof a.on !== "boolean") throw new Bad("on must be true or false")
      const beats = a.beats === undefined ? 1 : num(a, "beats", 0.03125, 4)!
      const every = onBarArg(a)
      await waitBar(d, every)
      return (await dj()).setRoll(d, a.on, beats)
    }
  },
  {
    name: "loop_bars",
    description: "Clean bar loop on a deck: from the current bar, repeat bars bars (1 to 8) so that region is heard times times (2 to 8, default 2), then continue forward into what follows. Not a slip roll: the song does not skip ahead on exit. Pass on false to leave a loop early.",
    inputSchema: { type: "object", properties: { deck: DECK, bars: { type: "integer", minimum: 1, maximum: 8 }, times: { type: "integer", minimum: 2, maximum: 8 }, on: { type: "boolean" }, onBar: ON_BAR }, required: ["deck"], additionalProperties: false },
    async execute(a) {
      const d = deckArg(a)
      const on = a.on !== false
      const bars = a.bars === undefined ? 1 : num(a, "bars", 1, 8)!
      const times = a.times === undefined ? 2 : num(a, "times", 2, 8)!
      if (!Number.isInteger(bars) || !Number.isInteger(times)) throw new Bad("bars and times must be whole numbers")
      await waitBar(d, onBarArg(a))
      return (await dj()).loopBars(d, bars, times, on)
    }
  },
  {
    name: "set_fx",
    description: "Effect after the crossfader, on both decks or one (deck). type reverb or flanger, or off. mix is dry/wet 0 to 1. seconds is the flanger LFO period (rate = 1/seconds) or the reverb decay. amount is the flanger modulation depth 0 to 1 (0.5 is the default). Omit a field to leave it.",
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["reverb", "flanger", "off"] },
        mix: { type: "number", minimum: 0, maximum: 1 },
        seconds: { type: "number", minimum: 0.0625, maximum: 64 },
        amount: { type: "number", minimum: 0, maximum: 1 },
        deck: { type: "string", enum: ["a", "b", "both"], description: "Which decks the effect is on (default both). Stays until changed." },
        onBar: ON_BAR
      },
      additionalProperties: false
    },
    async execute(a) {
      const m = await dj()
      const every = onBarArg(a)
      const opts: { type?: "reverb" | "flanger" | "off"; mix?: number; seconds?: number; amount?: number; deck?: "a" | "b" | "both" } = {}
      if (a.deck !== undefined) {
        if (a.deck !== "a" && a.deck !== "b" && a.deck !== "both") throw new Bad('deck must be "a", "b" or "both"')
        opts.deck = a.deck
      }
      if (a.type !== undefined) {
        if (a.type !== "reverb" && a.type !== "flanger" && a.type !== "off") throw new Bad("type must be reverb, flanger or off")
        opts.type = a.type
      }
      if (a.mix !== undefined) opts.mix = num(a, "mix", 0, 1)!
      if (a.seconds !== undefined) opts.seconds = num(a, "seconds", 0.0625, 64)!
      if (a.amount !== undefined) opts.amount = num(a, "amount", 0, 1)!
      await waitBar(m.mixState().crossfader <= 0.5 ? "a" : "b", every)
      return m.setFxAgent(opts)
    }
  },
  {
    name: "set_echo",
    description:
      "Echo on one deck, sent after its channel fader and heard after the crossfader, so the repeats ring on when you cut that deck (echo out). mix 0 (off) to 1, beats is the delay time (0.5 or 0.75 suit most tracks), feedback 0 to 0.9 is how long it repeats. The repeats carry no bass.",
    inputSchema: {
      type: "object",
      properties: { deck: DECK, mix: { type: "number", minimum: 0, maximum: 1 }, beats: { type: "number", minimum: 0.125, maximum: 4 }, feedback: { type: "number", minimum: 0, maximum: 0.9 }, onBar: ON_BAR },
      required: ["deck", "mix"],
      additionalProperties: false
    },
    async execute(a) {
      const d = deckArg(a)
      const e = echo[d]
      e.mix = num(a, "mix", 0, 1)!
      if (a.beats !== undefined) e.beats = num(a, "beats", 0.125, 4)!
      if (a.feedback !== undefined) e.feedback = num(a, "feedback", 0, 0.9)!
      const every = onBarArg(a)
      const m = await dj()
      await waitBar(d, every)
      const eng = getEngine()
      if (!eng) return { error: "sound is off" }
      eng.setEcho(d, { send: e.mix, seconds: e.beats * m.beatWallSeconds(d), feedback: e.feedback })
      return { echo: { ...e } }
    }
  },
  {
    name: "set_brake",
    description: "Set how long a deck takes to wind down when paused, from 0 (instant) to 1 (about 3.5 s). This is the brake, not a backspin.",
    inputSchema: { type: "object", properties: { deck: DECK, value: { type: "number", minimum: 0, maximum: 1 } }, required: ["deck", "value"], additionalProperties: false },
    async execute(a) {
      const d = deckArg(a)
      setBrake(d, num(a, "value", 0, 1)!)
      return { brake: getBrake(d) }
    }
  },
  {
    name: "start_recording",
    description: "Start recording the master mix (what you hear: both decks, crossfader, filters and FX). Returns the mime type. Call stop_recording to finish and download the file.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async execute() {
      const rec = await import("./record.ts")
      return rec.startRecording()
    }
  },
  {
    name: "stop_recording",
    description: "Stop the mix recording, download it, and return its mime type, byte size, duration in seconds, file name, format and an object URL. format: \"wav\" is full quality (16-bit PCM at the output sample rate), \"small\" is the compressed file (default).",
    inputSchema: { type: "object", properties: { format: { type: "string", enum: ["wav", "small"], description: "wav = full quality, small = compressed (default)." } }, additionalProperties: false },
    async execute(a) {
      const rec = await import("./record.ts")
      const f = a.format
      if (f !== undefined && f !== "wav" && f !== "small") return { ok: false, error: "format must be wav or small" }
      return rec.stopRecording({ format: f === "wav" ? "wav" : "small" })
    }
  },
  {
    name: "get_master_color",
    description: "Whether the master color stage is on, and which hidden model is selected. Default is on and lem.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    async execute() {
      const engine = getEngine() ?? (await loadEngine())
      if (!engine) return { error: "sound is not running" }
      return { on: engine.masterColor(), model: engine.masterColorModel() }
    }
  },
  {
    name: "set_master_color",
    description: "Turn the master color stage on or off, and optionally set the hidden model to lem, urei or boz. Default is on and lem.",
    inputSchema: {
      type: "object",
      properties: {
        on: { type: "boolean" },
        model: { type: "string", enum: ["lem", "urei", "boz"] }
      },
      additionalProperties: false
    },
    async execute(a) {
      if (a.on !== undefined && typeof a.on !== "boolean") throw new Bad("on must be true or false")
      if (a.model !== undefined && !isColorModel(a.model)) throw new Bad("model must be lem, urei or boz")
      if (a.on === undefined && a.model === undefined) throw new Bad("pass on or model")
      const engine = getEngine() ?? (await loadEngine())
      if (!engine) return { error: "sound is not running" }
      if (typeof a.on === "boolean") engine.setMasterColor(a.on)
      if (isColorModel(a.model)) {
        writeColorModel(a.model)
        engine.setMasterColorModel(a.model)
      }
      return { on: engine.masterColor(), model: engine.masterColorModel() }
    }
  }
]

export const installWebMcp = () => {
  const mc = (document as Document & { modelContext?: ModelContext }).modelContext
  if (!mc || typeof mc.registerTool !== "function") return
  const all = Promise.all(
    tools.map((t) =>
      mc.registerTool({
        ...t,
        async execute(args: Args) {
          try {
            return await t.execute(args && typeof args === "object" ? args : {})
          } catch (e) {
            if (e instanceof Bad) return { error: e.message }
            return { error: e instanceof Error ? e.message : String(e) }
          }
        }
      })
    )
  )
  mc.waitForToolsUntil?.(all)
}
