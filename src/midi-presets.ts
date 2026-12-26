// Built-in MIDI maps for the Pioneer DDJ-1000SRT and the Novation 49SL MkIII.
// Detection is by port name. Routing turns a parsed message into a mixer
// control id plus a value the host can apply. Custom MIDI Learn bindings
// sit on top of these maps (src/midi.ts).

export type DeckId = "a" | "b"
export type PresetId = "ddj-1000srt" | "sl-mk3"
export type BindMode = "button" | "hold" | "abs" | "cc14" | "rel64" | "reltwos"
export type MsgKind = "note" | "cc"

export type ParsedMidi = {
  kind: "noteon" | "noteoff" | "cc"
  channel: number
  data1: number
  data2: number
}

export type Binding = {
  control: string
  kind: MsgKind
  channel: number
  id: number
  lsb?: number
  mode: BindMode
}

export type Routed = {
  control: string
  mode: BindMode
  /** Button / hold: 1 = down, 0 = up. Absolute: 0..1. Relative: signed ticks. */
  value: number
  phase: "down" | "up" | "abs" | "rel"
}

const DDJ = "ddj-1000srt" as const
const SL = "sl-mk3" as const

export const detectPreset = (name: string | null | undefined): PresetId | null => {
  const n = (name ?? "").toLowerCase()
  if (!n) return null
  if (n.includes("ddj-1000")) return DDJ
  if (n.includes("sl mkiii") || n.includes("49sl") || n.includes("novation")) return SL
  return null
}

const deckOf = (channel: number): DeckId | null => (channel === 0 ? "a" : channel === 1 ? "b" : null)

const padDeck = (channel: number): DeckId | null => {
  // Deck A pads: MIDI ch 8 (0x97). Deck B: SRT uses ch 9 (0x98); the
  // rekordbox DDJ-1000 uses ch 10 (0x99). Accept both for deck B.
  if (channel === 0x07) return "a"
  if (channel === 0x08 || channel === 0x09) return "b"
  return null
}

const abs7 = (v: number) => (v & 0x7f) / 0x7f
const abs14 = (v: number) => (v & 0x3fff) / 0x3fff

export const cc14Value = (msb: number, lsb: number) => ((msb & 0x7f) << 7) | (lsb & 0x7f)

export const rel64 = (value: number) => (value & 0x7f) - 0x40

export const relTwos = (value: number) => {
  const v = value & 0x7f
  return v > 0x3f ? v - 0x80 : v
}

/** Pair key for a 14-bit CC: channel + MSB number. LSB is MSB + 0x20. */
export const cc14Key = (channel: number, msb: number) => `${channel}:${msb & 0x1f}`

export class Cc14Bank {
  private msb = new Map<string, number>()
  private lsb = new Map<string, number>()

  /** Ingest a 7-bit CC. Returns a 14-bit value when this CC is part of a pair. */
  push(channel: number, cc: number, value: number): { msb: number; value14: number; ready: boolean } | null {
    const n = cc & 0x7f
    const isLsb = n >= 0x20 && n <= 0x3f
    const msb = isLsb ? n - 0x20 : n
    if (!isLsb && n > 0x1f) return null
    const key = cc14Key(channel, msb)
    if (isLsb) this.lsb.set(key, value & 0x7f)
    else this.msb.set(key, value & 0x7f)
    const hi = this.msb.get(key)
    const lo = this.lsb.get(key)
    if (hi === undefined) return { msb, value14: (lo ?? 0) & 0x7f, ready: false }
    if (lo === undefined) return { msb, value14: hi << 7, ready: false }
    return { msb, value14: cc14Value(hi, lo), ready: true }
  }
}

const button = (control: string, down: boolean): Routed => ({
  control,
  mode: down ? "button" : "button",
  value: down ? 1 : 0,
  phase: down ? "down" : "up"
})

const hold = (control: string, down: boolean): Routed => ({
  control,
  mode: "hold",
  value: down ? 1 : 0,
  phase: down ? "down" : "up"
})

const abs = (control: string, value: number, mode: BindMode = "abs"): Routed => ({
  control,
  mode,
  value,
  phase: "abs"
})

const rel = (control: string, ticks: number, mode: BindMode): Routed => ({
  control,
  mode,
  value: ticks,
  phase: "rel"
})

const routeDdj = (msg: ParsedMidi, bank: Cc14Bank): Routed | null => {
  const down = msg.kind === "noteon"
  const up = msg.kind === "noteoff"
  const deck = deckOf(msg.channel)

  if ((down || up) && deck) {
    if (msg.data1 === 0x0b) return button(`play-${deck}`, down)
    if (msg.data1 === 0x0c) return hold(`cue-${deck}`, down)
    if (msg.data1 === 0x58) return button(`sync-${deck}`, down)
    if (msg.data1 === 0x36) return hold(`jogtouch-${deck}`, down)
    if (msg.data1 === 0x1a) return button(`keylock-${deck}`, down)
    if (msg.data1 === 0x3d) return button(`slip-${deck}`, down)
  }

  const pads = padDeck(msg.channel)
  if ((down || up) && pads && msg.data1 <= 0x07) {
    return hold(`pad-${pads}-${msg.data1}`, down)
  }

  // Mixer / FX live on channel 7 (status 0xB6 / 0x96) and FX unit ch 5 (0x94).
  if ((down || up) && msg.channel === 0x06) {
    if (msg.data1 === 0x00) return button("fx-type-reverb", down) // colour / echo family
    if (msg.data1 === 0x01) return button("fx-type-flanger", down)
    if (msg.data1 === 0x02) return button("fx-type-trans", down)
    if (msg.data1 === 0x03) return button("fx-type-filter", down)
  }
  if ((down || up) && msg.channel === 0x04 && msg.data1 === 0x47) {
    return button("fx-on", down)
  }

  if (msg.kind !== "cc") return null

  if (deck) {
    if (msg.data1 === 0x21 || msg.data1 === 0x22 || msg.data1 === 0x23) {
      return rel(`jog-${deck}`, rel64(msg.data2), "rel64")
    }
    const pair = bank.push(msg.channel, msg.data1, msg.data2)
    if (pair) {
      const v = pair.ready ? abs14(pair.value14) : abs7(msg.data1 >= 0x20 ? pair.value14 : msg.data2)
      if (pair.msb === 0x00) return abs(`pitch-${deck}`, v, "cc14")
      if (pair.msb === 0x13) return abs(`vol-${deck}`, v, "cc14")
      if (pair.msb === 0x04) return abs(`trim-${deck}`, v, "cc14")
      if (pair.msb === 0x07) return abs(`eqhi-${deck}`, v, "cc14")
      if (pair.msb === 0x0b) return abs(`eqmid-${deck}`, v, "cc14")
      if (pair.msb === 0x0f) return abs(`eqlow-${deck}`, v, "cc14")
    }
  }

  if (msg.channel === 0x06) {
    const pair = bank.push(msg.channel, msg.data1, msg.data2)
    if (pair) {
      const v = pair.ready ? abs14(pair.value14) : abs7(msg.data1 >= 0x20 ? pair.value14 : msg.data2)
      if (pair.msb === 0x1f) return abs("xfade", v, "cc14")
      if (pair.msb === 0x17) return abs("filter-a", v, "cc14")
      if (pair.msb === 0x18) return abs("filter-b", v, "cc14")
    }
  }

  if (msg.channel === 0x04) {
    const pair = bank.push(msg.channel, msg.data1, msg.data2)
    if (pair && pair.msb === 0x02) {
      const v = pair.ready ? abs14(pair.value14) : abs7(msg.data2)
      return abs("fx-wet", v, "cc14")
    }
  }

  return null
}

const SL_FADER: Record<number, string> = {
  0x29: "vol-a",
  0x2a: "pitch-a",
  0x2b: "vol-b",
  0x2c: "pitch-b",
  0x2d: "xfade",
  0x2e: "fx-wet",
  0x2f: "filter-a",
  0x30: "filter-b"
}

const SL_ENC: Record<number, string> = {
  0x15: "filter-a",
  0x16: "filter-b",
  0x17: "fx-wet",
  0x18: "fx-beat",
  0x19: "fx-pos",
  0x1a: "brake-a",
  0x1b: "brake-b",
  0x1c: "key-a"
}

const routeSl = (msg: ParsedMidi): Routed | null => {
  const down = msg.kind === "noteon"
  const up = msg.kind === "noteoff"

  if (msg.kind === "cc") {
    if (msg.data1 === 0x73) return button("play-active", msg.data2 > 0)
    if (msg.data1 === 0x72) return hold("cue-active", msg.data2 > 0)
    if (msg.data1 === 0x75) return button("rec", msg.data2 > 0)
    if (msg.data1 === 0x74) return button("sync-active", msg.data2 > 0)
    const fader = SL_FADER[msg.data1]
    if (fader) return abs(fader, abs7(msg.data2), "abs")
    const enc = SL_ENC[msg.data1]
    if (enc) return rel(enc, relTwos(msg.data2), "reltwos")
  }

  if (down || up) {
    // Pads 1-8: deck A performance pads. Pads 9-10: deck B pads 1-2.
    // Pads 11-14: stems. Pads 15-16: deck B pads 3-4.
    if (msg.data1 >= 0x60 && msg.data1 <= 0x67) return hold(`pad-a-${msg.data1 - 0x60}`, down)
    if (msg.data1 === 0x70) return hold("pad-b-0", down)
    if (msg.data1 === 0x71) return hold("pad-b-1", down)
    if (msg.data1 === 0x72) return hold("pad-b-2", down)
    if (msg.data1 === 0x73) return hold("pad-b-3", down)
    if (msg.data1 === 0x74) return button("stem-a-v", down)
    if (msg.data1 === 0x75) return button("stem-a-d", down)
    if (msg.data1 === 0x76) return button("stem-b-v", down)
    if (msg.data1 === 0x77) return button("stem-b-d", down)
  }

  return null
}

export const routePreset = (preset: PresetId, msg: ParsedMidi, bank: Cc14Bank): Routed | null =>
  preset === DDJ ? routeDdj(msg, bank) : routeSl(msg)

/** LED note to send back for a control, when the preset supports it. */
export const ledFor = (
  preset: PresetId,
  control: string
): { channel: number; note: number; kind: MsgKind } | null => {
  if (preset === DDJ) {
    const play = /^play-([ab])$/.exec(control)
    if (play) return { channel: play[1] === "b" ? 1 : 0, note: 0x0b, kind: "note" }
    const cue = /^cue-([ab])$/.exec(control)
    if (cue) return { channel: cue[1] === "b" ? 1 : 0, note: 0x0c, kind: "note" }
    const sync = /^sync-([ab])$/.exec(control)
    if (sync) return { channel: sync[1] === "b" ? 1 : 0, note: 0x58, kind: "note" }
    const pad = /^pad-([ab])-(\d+)$/.exec(control)
    if (pad) return { channel: pad[1] === "b" ? 0x08 : 0x07, note: Number(pad[2]), kind: "note" }
    if (control === "fx-on") return { channel: 0x04, note: 0x47, kind: "note" }
  }
  if (preset === SL) {
    if (control === "play-active" || control === "play-a" || control === "play-b") {
      return { channel: 0x0f, note: 0x73, kind: "cc" }
    }
    if (control === "rec") return { channel: 0x0f, note: 0x75, kind: "cc" }
    const padA = /^pad-a-(\d+)$/.exec(control)
    if (padA) return { channel: 0x0f, note: 0x60 + Number(padA[1]), kind: "note" }
    const stem = /^stem-([ab])-([vd])$/.exec(control)
    if (stem) {
      const ix = (stem[1] === "b" ? 2 : 0) + (stem[2] === "d" ? 1 : 0)
      return { channel: 0x0f, note: 0x74 + ix, kind: "note" }
    }
  }
  return null
}

export const bindingKey = (kind: MsgKind, channel: number, id: number) => `${kind}:${channel}:${id}`
