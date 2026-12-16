// WebMCP (https://webmachinelearning.github.io/webmcp/): the decks as tools
// for browser agents, registered with document.modelContext.registerTool.
// Loaded by player.ts only when the browser has document.modelContext, so
// normal visitors never download it. Every tool goes through the same
// functions the controls use (player.ts, dj.ts), so the UI follows along.

import type { Deck } from "./cd-drag.ts"
import {
  allTracks,
  analyzeTrack,
  currentBpm,
  currentKey,
  currentTrack,
  deckInfo,
  getKeyLock,
  getPitch,
  gridOffset,
  isPlaying,
  loadTrackOnDeck,
  playDeck,
  playlistReady,
  setKeyLock,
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

const waitPlaylist = async () => {
  for (let i = 0; i < 100 && !playlistReady(); i++) await new Promise((r) => setTimeout(r, 100))
}

// Camelot code after a pitch change with key lock off: speed moves the key.
// One semitone up is 7 steps round the wheel.
const shiftKey = (key: string | null, pct: number) => {
  const m = key?.match(/^(\d+)([AB])$/)
  if (!m) return null
  const semis = Math.round(12 * Math.log2(1 + pct / 100))
  return ((((Number(m[1]) - 1 + 7 * semis) % 12) + 12) % 12) + 1 + m[2]!
}
const round = (v: number, n = 2) => Math.round(v * 10 ** n) / 10 ** n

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
    keyNow: getKeyLock(d) ? key : shiftKey(key, pitch),
    bpm: bpm === null ? null : round(bpm, 3),
    gridOffset: t?.grid ? t.grid.offset : null,
    tempo: bpm ? round(bpm * (1 + pitch / 100)) : null,
    pitch: round(pitch),
    pitchRange: mix.pitchRange[d],
    state: info.state,
    position: round(info.position),
    duration: info.duration === null ? null : round(info.duration),
    beat,
    volume: mix.volume[d],
    filter: mix.filter[d]
  }
}
const state = async () => {
  const m = await dj()
  const mix = m.mixState()
  const beat = { a: m.beatInfo("a"), b: m.beatInfo("b") }
  const view = { ...mix, beat }
  return { a: deckView("a", view), b: deckView("b", view), crossfader: round(mix.crossfader, 3), crossfading: mix.crossfading, lastCrossfade: mix.lastCrossfade, pitchLinked: mix.linked }
}

const tools: Tool[] = [
  {
    name: "list_tracks",
    description:
      "List every track in the session with its exact BPM, beat grid (first downbeat in seconds) and musical key (Camelot code, e.g. 8A = A minor, 8B = C major; compatible keys share the Camelot number (same key, or the relative major/minor A↔B), or differ by one with the same letter). Set analyze to true to measure BPMs and lengths that are not known yet (decodes those tracks, takes a few seconds).",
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
          return { id: t.id, title: t.title, bpm: bpm === null ? null : round(bpm, 3), gridOffset: t.grid ? t.grid.offset : null, key: t.key ?? null, duration: len === null ? null : round(len), deck: onDeck(t.id) }
        })
      }
    }
  },
  {
    name: "get_state",
    description:
      "Both decks (track, BPM, tempo after pitch, pitch %, key, key lock and the key heard now, transport, playhead and length in seconds, beat grid position, volume, filter), the crossfader (0 = deck a, 1 = deck b), and lastCrossfade (the beatOffset of the most recent crossfade).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    execute: state
  },
  {
    name: "load_track",
    description: "Load a track onto a deck by its id and wait until it is ready. A playing deck keeps playing the new track from its start; a stopped deck is cued at the start.",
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
    description: "Stop a deck (with the turntable wind down).",
    inputSchema: deckOnly,
    async execute(a) {
      const d = deckArg(a)
      if (isPlaying(d)) playDeck(d)
      return { ok: true }
    }
  },
  {
    name: "set_pitch",
    description: "Set a deck's pitch fader in percent (changes the tempo; the key moves with it only when the deck's key lock is off). Clamped to the deck's range.",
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
    name: "set_volume",
    description: "Set a deck's channel fader, 0 (silent) to 1 (full).",
    inputSchema: { type: "object", properties: { deck: DECK, level: { type: "number", minimum: 0, maximum: 1 } }, required: ["deck", "level"], additionalProperties: false },
    async execute(a) {
      const d = deckArg(a)
      ;(await dj()).setVolumeLevel(d, num(a, "level", 0, 1)!)
      return { ok: true }
    }
  },
  {
    name: "set_filter",
    description: "Set a deck's filter knob: -1 low-pass (cuts highs), 0 off, 1 high-pass (cuts lows). The decks have no 3-band EQ; use this to thin out a track in a blend.",
    inputSchema: { type: "object", properties: { deck: DECK, value: { type: "number", minimum: -1, maximum: 1 } }, required: ["deck", "value"], additionalProperties: false },
    async execute(a) {
      const d = deckArg(a)
      ;(await dj()).setFilterLevel(d, num(a, "value", -1, 1)!)
      return { ok: true }
    }
  },
  {
    name: "set_crossfader",
    description: "Move the crossfader at once: 0 is only deck a, 0.5 both, 1 only deck b.",
    inputSchema: { type: "object", properties: { position: { type: "number", minimum: 0, maximum: 1 } }, required: ["position"], additionalProperties: false },
    async execute(a) {
      ;(await dj()).setCrossfader(num(a, "position", 0, 1)!)
      return { ok: true }
    }
  },
  {
    name: "crossfade",
    description:
      "Blend to a deck over a number of bars (4 beats each) of the deck that is playing now. Starts the target deck if it is stopped, lines its beat up with the playing deck, and starts the fade on the next bar line. Sync the target first so the tempos match. With release, the target's pitch then glides back to 0 over the same time, so it ends at its own tempo and key. With wait false it returns as soon as the fade is scheduled.",
    inputSchema: {
      type: "object",
      properties: { to: DECK, bars: { type: "integer", minimum: 1, maximum: 64 }, release: { type: "boolean" }, wait: { type: "boolean" } },
      required: ["to", "bars"],
      additionalProperties: false
    },
    async execute(a) {
      const to = deckArg(a, "to")
      const bars = num(a, "bars", 1, 64)!
      if (!Number.isInteger(bars)) throw new Bad("bars must be a whole number")
      const m = await dj()
      const run = m.autoCrossfade(to, bars, a.release === true)
      if (a.wait === false) {
        const early = await Promise.race([run, new Promise((r) => setTimeout(() => r(null), 50))])
        return early ?? { ok: true, scheduled: true }
      }
      return run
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
