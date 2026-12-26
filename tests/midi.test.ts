import assert from "node:assert/strict"
import { test } from "node:test"
import {
  Cc14Bank,
  cc14Value,
  detectPreset,
  rel64,
  relTwos,
  routePreset
} from "../src/midi-presets.ts"
import {
  bindLearn,
  clearLearn,
  connectMidi,
  loadLearnMap,
  midiSupported,
  parseMidi,
  resetLearn,
  routeWithLearn,
  saveLearnMap,
  setMidiStorage
} from "../src/midi.ts"

const memoryStorage = (): Storage => {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear() {
      data.clear()
    },
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null
    },
    key(index: number) {
      return [...data.keys()][index] ?? null
    },
    removeItem(key: string) {
      data.delete(key)
    },
    setItem(key: string, value: string) {
      data.set(key, value)
    }
  }
}

test("parses note on, note off, and treats note on velocity 0 as note off", () => {
  assert.deepEqual(parseMidi([0x90, 0x0b, 0x7f]), { kind: "noteon", channel: 0, data1: 0x0b, data2: 0x7f })
  assert.deepEqual(parseMidi([0x80, 0x0b, 0x00]), { kind: "noteoff", channel: 0, data1: 0x0b, data2: 0x00 })
  assert.deepEqual(parseMidi([0x90, 0x0c, 0x00]), { kind: "noteoff", channel: 0, data1: 0x0c, data2: 0x00 })
  assert.equal(parseMidi([0xf8]), null)
})

test("parses 7-bit CC and rebuilds 14-bit pairs from MSB plus LSB", () => {
  assert.deepEqual(parseMidi([0xb0, 0x13, 0x40]), { kind: "cc", channel: 0, data1: 0x13, data2: 0x40 })
  assert.equal(cc14Value(0x7f, 0x7f), 0x3fff)
  assert.equal(cc14Value(0x40, 0x00), 0x2000)
  const bank = new Cc14Bank()
  const hi = bank.push(0, 0x00, 0x40)
  assert.equal(hi?.msb, 0x00)
  assert.equal(hi?.ready, false)
  const both = bank.push(0, 0x20, 0x10)
  assert.equal(both?.ready, true)
  assert.equal(both?.value14, cc14Value(0x40, 0x10))
})

test("cue hold-to-preview uses note press and release, including velocity 0", () => {
  const bank = new Cc14Bank()
  const down = parseMidi([0x90, 0x0c, 0x7f])!
  const upVel0 = parseMidi([0x90, 0x0c, 0x00])!
  const up = parseMidi([0x80, 0x0c, 0x40])!
  assert.deepEqual(routePreset("ddj-1000srt", down, bank), {
    control: "cue-a",
    mode: "hold",
    value: 1,
    phase: "down"
  })
  assert.equal(routePreset("ddj-1000srt", upVel0, bank)?.phase, "up")
  assert.equal(routePreset("ddj-1000srt", up, bank)?.control, "cue-a")
  const deckB = parseMidi([0x91, 0x0c, 0x7f])!
  assert.equal(routePreset("ddj-1000srt", deckB, bank)?.control, "cue-b")
})

test("relative jog delta is 64-centered", () => {
  assert.equal(rel64(0x40), 0)
  assert.equal(rel64(0x41), 1)
  assert.equal(rel64(0x3f), -1)
  assert.equal(rel64(0x45), 5)
  const bank = new Cc14Bank()
  const msg = parseMidi([0xb0, 0x21, 0x43])!
  assert.deepEqual(routePreset("ddj-1000srt", msg, bank), {
    control: "jog-a",
    mode: "rel64",
    value: 3,
    phase: "rel"
  })
  const vinyl = parseMidi([0xb1, 0x22, 0x3e])!
  assert.equal(routePreset("ddj-1000srt", vinyl, bank)?.value, -2)
})

test("DDJ-1000SRT auto-detects and routes deck, mixer, pad and FX messages", () => {
  assert.equal(detectPreset("Pioneer DDJ-1000SRT"), "ddj-1000srt")
  assert.equal(detectPreset("DDJ-1000"), "ddj-1000srt")
  assert.equal(detectPreset("USB MIDI"), null)
  const bank = new Cc14Bank()
  assert.equal(routePreset("ddj-1000srt", parseMidi([0x90, 0x0b, 0x7f])!, bank)?.control, "play-a")
  assert.equal(routePreset("ddj-1000srt", parseMidi([0x91, 0x58, 0x7f])!, bank)?.control, "sync-b")
  bank.push(0, 0x13, 0x7f)
  const vol = routePreset("ddj-1000srt", parseMidi([0xb0, 0x33, 0x7f])!, bank)
  assert.equal(vol?.control, "vol-a")
  assert.equal(vol?.mode, "cc14")
  assert.ok((vol?.value ?? 0) > 0.99)
  bank.push(6, 0x1f, 0x00)
  const xf = routePreset("ddj-1000srt", parseMidi([0xb6, 0x3f, 0x00])!, bank)
  assert.equal(xf?.control, "xfade")
  assert.equal(xf?.value, 0)
  const padA = routePreset("ddj-1000srt", parseMidi([0x97, 0x00, 0x7f])!, bank)
  assert.equal(padA?.control, "pad-a-0")
  const padBSrt = routePreset("ddj-1000srt", parseMidi([0x98, 0x03, 0x7f])!, bank)
  assert.equal(padBSrt?.control, "pad-b-3")
  const padBRbx = routePreset("ddj-1000srt", parseMidi([0x99, 0x01, 0x7f])!, bank)
  assert.equal(padBRbx?.control, "pad-b-1")
  bank.push(6, 0x17, 0x7f)
  const filt = routePreset("ddj-1000srt", parseMidi([0xb6, 0x37, 0x7f])!, bank)
  assert.equal(filt?.control, "filter-a")
  assert.equal(routePreset("ddj-1000srt", parseMidi([0x94, 0x47, 0x7f])!, bank)?.control, "fx-on")
})

test("49SL MkIII auto-detects and routes faders, encoders, transport, pads and stems", () => {
  assert.equal(detectPreset("Novation SL MkIII"), "sl-mk3")
  assert.equal(detectPreset("49SL MkIII InControl"), "sl-mk3")
  assert.equal(detectPreset("Novation"), "sl-mk3")
  const bank = new Cc14Bank()
  const fader = routePreset("sl-mk3", parseMidi([0xbf, 0x29, 0x7f])!, bank)
  assert.equal(fader?.control, "vol-a")
  assert.equal(fader?.value, 1)
  assert.equal(routePreset("sl-mk3", parseMidi([0xbf, 0x2d, 0x40])!, bank)?.control, "xfade")
  assert.equal(routePreset("sl-mk3", parseMidi([0xbf, 0x2a, 0x00])!, bank)?.control, "pitch-a")
  const enc = routePreset("sl-mk3", parseMidi([0xbf, 0x15, 0x01])!, bank)
  assert.equal(enc?.control, "filter-a")
  assert.equal(enc?.mode, "reltwos")
  assert.equal(enc?.value, 1)
  assert.equal(relTwos(0x7f), -1)
  assert.equal(routePreset("sl-mk3", parseMidi([0xbf, 0x73, 0x7f])!, bank)?.control, "play-active")
  assert.equal(routePreset("sl-mk3", parseMidi([0xbf, 0x72, 0x7f])!, bank)?.phase, "down")
  assert.equal(routePreset("sl-mk3", parseMidi([0xbf, 0x72, 0x00])!, bank)?.phase, "up")
  assert.equal(routePreset("sl-mk3", parseMidi([0xbf, 0x75, 0x7f])!, bank)?.control, "rec")
  assert.equal(routePreset("sl-mk3", parseMidi([0x9f, 0x60, 0x7f])!, bank)?.control, "pad-a-0")
  assert.equal(routePreset("sl-mk3", parseMidi([0x9f, 0x74, 0x7f])!, bank)?.control, "stem-a-v")
  assert.equal(routePreset("sl-mk3", parseMidi([0x9f, 0x77, 0x7f])!, bank)?.control, "stem-b-d")
})

test("MIDI Learn binds, overrides a preset, persists, and resets", () => {
  const storage = memoryStorage()
  setMidiStorage(storage)
  const device = "Pioneer DDJ-1000SRT"
  bindLearn(device, "play-a", { control: "play-a", kind: "note", channel: 0, id: 0x24, mode: "button" })
  const saved = loadLearnMap(device)
  assert.equal(saved["play-a"]?.id, 0x24)
  const bank = new Cc14Bank()
  const learned = routeWithLearn("ddj-1000srt", saved, parseMidi([0x90, 0x24, 0x7f])!, bank)
  assert.equal(learned?.control, "play-a")
  const overridden = routeWithLearn("ddj-1000srt", saved, parseMidi([0x90, 0x0b, 0x7f])!, bank)
  assert.equal(overridden, null)
  const raw = storage.getItem("ss.midi." + device)
  assert.ok(raw && raw.includes("play-a"))
  clearLearn(device, "play-a")
  assert.equal(loadLearnMap(device)["play-a"], undefined)
  bindLearn(device, "vol-a", { control: "vol-a", kind: "cc", channel: 1, id: 0x07, mode: "abs" })
  resetLearn(device)
  assert.deepEqual(loadLearnMap(device), {})
  saveLearnMap(device, {})
  setMidiStorage(null)
})

test("Web MIDI helpers no-op when the API is missing", async () => {
  assert.equal(midiSupported({}), false)
  assert.equal(midiSupported(undefined), false)
  const access = await connectMidi({})
  assert.equal(access, null)
  const denied = await connectMidi({
    requestMIDIAccess: async () => {
      throw new Error("denied")
    }
  })
  assert.equal(denied, null)
})
