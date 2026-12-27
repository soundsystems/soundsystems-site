import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { KEY_SHIFT_MAX, KEY_SHIFT_MIN } from "../src/key-shift.ts"
import {
  clampPitchSemitone,
  clearPitchAnchor,
  emptyHotCues,
  firstSetCueSlot,
  HOT_CUE_COUNT,
  lockPitchCue,
  nextPitchRange,
  PITCH_PAD_COUNT,
  PITCH_PADS,
  PITCH_RANGE_DEFAULT,
  PITCH_RANGES,
  pickHotCueSlot,
  pitchPadLabel,
  pitchPadSemitone,
  pitchRootPad,
  pitchShiftInRange,
  rememberPitchCue,
  selectPitchCueSlot,
  selectPitchCueTime,
  setHotCue
} from "../src/pitch-play.ts"

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8")

const row = (range: (typeof PITCH_RANGES)[number], start: number) =>
  [0, 1, 2, 3].map((i) => pitchPadSemitone(range, start + i))

test("pitch play ranges map 8 pads and default to the middle bank", () => {
  assert.equal(PITCH_PAD_COUNT, 8)
  assert.equal(HOT_CUE_COUNT, 8)
  assert.deepEqual([...PITCH_RANGES], ["down", "mid", "up"])
  assert.equal(PITCH_RANGE_DEFAULT, "mid")
  assert.deepEqual([...PITCH_PADS.up], [4, 5, 6, 7, 0, 1, 2, 3])
  assert.deepEqual([...PITCH_PADS.mid], [0, 1, 2, 3, -4, -3, -2, -1])
  assert.deepEqual([...PITCH_PADS.down], [-3, -2, -1, 0, -7, -6, -5, -4])
  assert.equal(pitchRootPad("up"), 4)
  assert.equal(pitchRootPad("mid"), 0)
  assert.equal(pitchRootPad("down"), 3)
})

test("Serato 2x4 layout puts higher pitches on the top row", () => {
  assert.deepEqual(row("up", 0), [4, 5, 6, 7])
  assert.deepEqual(row("up", 4), [0, 1, 2, 3])
  assert.deepEqual(row("mid", 0), [0, 1, 2, 3])
  assert.deepEqual(row("mid", 4), [-4, -3, -2, -1])
  assert.deepEqual(row("down", 0), [-3, -2, -1, 0])
  assert.deepEqual(row("down", 4), [-7, -6, -5, -4])
})

test("range switching walks down, mid, up and wraps", () => {
  assert.equal(nextPitchRange("down"), "mid")
  assert.equal(nextPitchRange("mid"), "up")
  assert.equal(nextPitchRange("up"), "down")
})

test("pad semitones stay inside the key-shift dial and never land on an octave", () => {
  for (const range of PITCH_RANGES) {
    for (let pad = 0; pad < PITCH_PAD_COUNT; pad++) {
      const n = pitchPadSemitone(range, pad)
      assert.equal(n, PITCH_PADS[range][pad])
      assert.ok(pitchShiftInRange(n), `${range} pad ${pad} = ${n}`)
      assert.ok(n >= KEY_SHIFT_MIN && n <= KEY_SHIFT_MAX)
      assert.notEqual(Math.abs(n), KEY_SHIFT_MAX)
    }
  }
  assert.equal(pitchPadSemitone("mid", 0), 0)
  assert.equal(pitchPadSemitone("up", 3), 7)
  assert.equal(pitchPadSemitone("down", 4), -7)
  assert.equal(clampPitchSemitone(KEY_SHIFT_MAX + 1), KEY_SHIFT_MAX)
  assert.equal(clampPitchSemitone(KEY_SHIFT_MIN - 1), KEY_SHIFT_MIN)
  assert.equal(clampPitchSemitone(99), KEY_SHIFT_MAX)
  assert.equal(clampPitchSemitone(-99), KEY_SHIFT_MIN)
  assert.equal(pitchPadLabel("mid", 0), "0")
  assert.equal(pitchPadLabel("up", 5), "+1")
  assert.equal(pitchPadLabel("down", 4), "\u22127")
})

test("cue selection prefers the selected slot, then last used, then first set", () => {
  let bank = emptyHotCues()
  assert.equal(selectPitchCueSlot(bank), null)
  bank = setHotCue(bank, 4, 18.5)
  bank = setHotCue(bank, 1, 6.25)
  assert.equal(selectPitchCueSlot(bank), 1)
  bank = pickHotCueSlot(bank, 4)
  assert.equal(selectPitchCueSlot(bank), 4)
  bank = { ...bank, selected: 7 }
  assert.equal(selectPitchCueSlot(bank), 4)
  bank = { ...bank, selected: null, lastUsed: null }
  assert.equal(firstSetCueSlot(bank), 1)
  assert.equal(selectPitchCueSlot(bank), 1)
})

test("cue fallback uses the deck cue, then the playhead, then 0:00", () => {
  const empty = emptyHotCues()
  assert.deepEqual(
    selectPitchCueTime({ bank: empty, cuePoint: 9.5, cueSet: true, playhead: 3 }),
    { seconds: 9.5, slot: null, source: "cue" }
  )
  assert.deepEqual(
    selectPitchCueTime({ bank: empty, cuePoint: 0, cueSet: true, playhead: 3 }),
    { seconds: 0, slot: null, source: "cue" }
  )
  assert.deepEqual(
    selectPitchCueTime({ bank: empty, cuePoint: 0, cueSet: false, playhead: 4.2 }),
    { seconds: 4.2, slot: null, source: "playhead" }
  )
  assert.deepEqual(
    selectPitchCueTime({ bank: empty, cuePoint: 0, cueSet: false, playhead: 0 }),
    { seconds: 0, slot: null, source: "start" }
  )
  const bank = setHotCue(emptyHotCues(), 2, 11.1)
  assert.deepEqual(
    selectPitchCueTime({ bank, cuePoint: 9.5, cueSet: true, playhead: 3 }),
    { seconds: 11.1, slot: 2, source: "selected" }
  )
})

test("a fallback hit remembers the origin for later pads", () => {
  const pick = selectPitchCueTime({
    bank: emptyHotCues(),
    cuePoint: 0,
    cueSet: false,
    playhead: 7.75
  })
  const bank = rememberPitchCue(emptyHotCues(), pick)
  assert.equal(bank.slots[0], 7.75)
  assert.equal(selectPitchCueSlot(bank), 0)
  assert.equal(
    selectPitchCueTime({ bank, cuePoint: 0, cueSet: false, playhead: 20 }).seconds,
    7.75
  )
})

test("reset clears the locked cue so the next hit re-anchors", () => {
  const locked = rememberPitchCue(
    emptyHotCues(),
    selectPitchCueTime({
      bank: emptyHotCues(),
      cuePoint: 0,
      cueSet: false,
      playhead: 7.75
    })
  )
  assert.equal(selectPitchCueSlot(locked), 0)
  const cleared = clearPitchAnchor()
  assert.equal(selectPitchCueSlot(cleared), null)
  assert.deepEqual(
    selectPitchCueTime({ bank: cleared, cuePoint: 9.5, cueSet: true, playhead: 3 }),
    { seconds: 9.5, slot: null, source: "cue" }
  )
  assert.deepEqual(
    selectPitchCueTime({ bank: cleared, cuePoint: 0, cueSet: false, playhead: 4.2 }),
    { seconds: 4.2, slot: null, source: "playhead" }
  )
})

test("a new deck cue replaces the locked Pitch Play anchor", () => {
  const locked = rememberPitchCue(
    emptyHotCues(),
    selectPitchCueTime({
      bank: emptyHotCues(),
      cuePoint: 0,
      cueSet: false,
      playhead: 7.75
    })
  )
  const next = lockPitchCue(14.2)
  assert.equal(selectPitchCueSlot(locked), 0)
  assert.equal(next.slots[0], 14.2)
  assert.equal(
    selectPitchCueTime({ bank: next, cuePoint: 14.2, cueSet: true, playhead: 20 }).seconds,
    14.2
  )
})

test("pads, range reset, and cue re-anchor stay wired in the mixer", () => {
  const app = read("../src/App.ts")
  const css = read("../src/styles.css")
  const dj = read("../src/dj.ts")
  assert.match(app, /class: "mixer-layer dj-pads is-pitch"/)
  assert.match(app, /PITCH_PAD_IX = \[0, 1, 2, 3, 4, 5, 6, 7\]/)
  assert.match(app, /class: "dj-pitch-rst font-mono"/)
  assert.match(app, /\.children\("rst"\)/)
  assert.match(css, /\.dj-pads\.is-pitch \{\n  grid-template-columns: repeat\(4, 1fr\);\n  grid-template-rows: repeat\(2, 1fr\);/)
  assert.match(css, /\.dj-pitch-range \{\n  display: grid;\n  grid-template-columns: repeat\(3, 1fr\);\n  grid-template-rows: 22px 22px;/)
  assert.match(css, /\.dj-pad\[data-layer="pitch"\]\.is-root \{\n  background: #fff;/)
  assert.match(dj, /hotCues\[deck\] = clearPitchAnchor\(\)/)
  assert.match(dj, /setKeyShift\(deck, KEY_SHIFT_DEFAULT\)/)
  assert.match(dj, /setPitchPlayRange\(PITCH_RANGE_DEFAULT\)/)
  assert.match(dj, /hotCues\[d\] = lockPitchCue\(getCuePoint\(d\)\)/)
  const hit = dj.slice(dj.indexOf("const pitchHit"), dj.indexOf("const setSliceDomain"))
  assert.match(hit, /setKeyShift\(deck, semis\)/)
  assert.equal(hit.includes("setKeyLock"), false)
})
