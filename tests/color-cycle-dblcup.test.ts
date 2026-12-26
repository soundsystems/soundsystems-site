import assert from "node:assert/strict"
import { test } from "node:test"
import { cyclePaletteNames, dblcupUnlocks, displayedPitchPct, DBLCUP_PALETTE, type DblcupDeck } from "../src/color-cycle-dblcup.ts"
import { buildPalette, PALETTES, STEPS } from "../src/color-cycle-word.ts"

const deck = (over: Partial<DblcupDeck> = {}): DblcupDeck => ({
  playing: true,
  pitch: -0.08,
  trackId: "sip",
  trackUrl: "/sip.mp3",
  ...over
})

test("dblcup stays out of the cycle until it is unlocked", () => {
  assert.equal(cyclePaletteNames(false).includes(DBLCUP_PALETTE), false)
  assert.equal(cyclePaletteNames(true).includes(DBLCUP_PALETTE), true)
  assert.deepEqual(
    cyclePaletteNames(false),
    (Object.keys(PALETTES) as (keyof typeof PALETTES)[]).filter((name) => name !== DBLCUP_PALETTE)
  )
})

test("dblcup does not unlock unless doubles share a slowed matching pitch", () => {
  assert.equal(dblcupUnlocks(deck(), deck({ trackId: "other", trackUrl: "/other.mp3" })), false)
  assert.equal(dblcupUnlocks(deck({ playing: false }), deck()), false)
  assert.equal(dblcupUnlocks(deck(), deck({ playing: false })), false)
  assert.equal(dblcupUnlocks(deck({ pitch: 0 }), deck({ pitch: 0 })), false)
  assert.equal(dblcupUnlocks(deck({ pitch: 0.08 }), deck({ pitch: 0.08 })), false)
  assert.equal(dblcupUnlocks(deck({ pitch: -0.08 }), deck({ pitch: -0.06 })), false)
  assert.equal(dblcupUnlocks(deck({ pitch: -0.08 }), deck({ pitch: 0 })), false)
})

test("dblcup unlocks when both decks play the same track at the same negative pitch", () => {
  assert.equal(dblcupUnlocks(deck(), deck()), true)
  assert.equal(dblcupUnlocks(deck({ pitch: -0.085 }), deck({ pitch: -0.085 })), true)
  assert.equal(dblcupUnlocks(deck({ trackId: null, trackUrl: "/sip.mp3" }), deck({ trackId: null, trackUrl: "/sip.mp3" })), true)
  // Displayed 0.1% pitch: values that print as -8.0% count as a match.
  assert.equal(displayedPitchPct(-0.0804), -8)
  assert.equal(displayedPitchPct(-0.0796), -8)
  assert.equal(dblcupUnlocks(deck({ pitch: -0.0804 }), deck({ pitch: -0.0796 })), true)
  assert.equal(dblcupUnlocks(deck({ pitch: -0.08 }), deck({ pitch: -0.081 })), false)
})

test("dblcup ramp builds a full set of in-range colors", () => {
  const ramp = buildPalette(DBLCUP_PALETTE)
  assert.equal(ramp.length, STEPS * 3)
  for (let i = 0; i < ramp.length; i++) {
    const v = ramp[i]!
    assert.equal(Number.isFinite(v), true)
    assert.ok(v >= 0 && v <= 255)
  }
  assert.deepEqual(PALETTES.dblcup, ["#6d28d9", "#9333ea", "#c084fc", "#e9d5ff", "#f472b6"])
})
