import assert from "node:assert/strict"
import { test } from "node:test"
import {
  CHIP_MUTE_FADE_S,
  channelLevel,
  chipMuteLabel,
  chipTap,
  type DeckId
} from "../src/chip-mute.ts"

type Mix = {
  selected: DeckId
  muted: Record<DeckId, boolean>
  vol: Record<DeckId, number>
}

const tap = (mix: Mix, deck: DeckId) => {
  const next = chipTap({ deck, selected: mix.selected, muted: mix.muted[deck] })
  mix.muted[deck] = next.mute
  mix.selected = next.select
  return next
}

test("tapping an unselected live deck selects it and leaves mute off", () => {
  for (const deck of ["a", "b"] as const) {
    const other: DeckId = deck === "a" ? "b" : "a"
    const mix: Mix = { selected: other, muted: { a: false, b: false }, vol: { a: 0.4, b: 0.7 } }
    const next = tap(mix, deck)
    assert.equal(next.mute, false)
    assert.equal(next.select, deck)
    assert.equal(next.fade, 0)
    assert.equal(mix.selected, deck)
    assert.equal(mix.muted[deck], false)
    assert.equal(mix.vol[deck], deck === "a" ? 0.4 : 0.7)
  }
})

test("tapping the already-selected live deck mutes with a 66 ms fade", () => {
  assert.equal(CHIP_MUTE_FADE_S, 0.066)
  for (const deck of ["a", "b"] as const) {
    const mix: Mix = { selected: deck, muted: { a: false, b: false }, vol: { a: 0.35, b: 0.8 } }
    const next = tap(mix, deck)
    assert.equal(next.mute, true)
    assert.equal(next.select, deck)
    assert.equal(next.fade, 0.066)
    assert.equal(mix.muted[deck], true)
    assert.equal(mix.selected, deck)
  }
})

test("tapping a muted deck unmutes with a 66 ms fade and selects it", () => {
  for (const deck of ["a", "b"] as const) {
    const other: DeckId = deck === "a" ? "b" : "a"
    for (const selected of [deck, other] as const) {
      const mix: Mix = {
        selected,
        muted: { a: deck === "a", b: deck === "b" },
        vol: { a: 0.55, b: 0.25 }
      }
      const next = tap(mix, deck)
      assert.equal(next.mute, false)
      assert.equal(next.select, deck)
      assert.equal(next.fade, 0.066)
      assert.equal(mix.muted[deck], false)
      assert.equal(mix.selected, deck)
    }
  }
})

test("mute and unmute keep each channel fader position", () => {
  const mix: Mix = { selected: "a", muted: { a: false, b: false }, vol: { a: 0.42, b: 0.63 } }
  tap(mix, "a")
  assert.equal(mix.vol.a, 0.42)
  assert.equal(channelLevel(mix.vol.a, mix.muted.a), 0)
  mix.vol.a = 0.18
  assert.equal(channelLevel(mix.vol.a, mix.muted.a), 0)
  tap(mix, "a")
  assert.equal(mix.vol.a, 0.18)
  assert.equal(channelLevel(mix.vol.a, mix.muted.a), 0.18)

  mix.selected = "b"
  tap(mix, "b")
  assert.equal(mix.vol.b, 0.63)
  assert.equal(channelLevel(mix.vol.b, mix.muted.b), 0)
  mix.vol.b = 0.91
  tap(mix, "b")
  assert.equal(mix.vol.b, 0.91)
  assert.equal(channelLevel(mix.vol.b, mix.muted.b), 0.91)
  assert.equal(mix.vol.a, 0.18)
})

test("chip labels name mute, unmute, and select without changing deck identity", () => {
  assert.equal(chipMuteLabel("a", false, false), "Select deck A")
  assert.equal(chipMuteLabel("a", true, false), "Mute deck A")
  assert.equal(chipMuteLabel("a", true, true), "Unmute deck A")
  assert.equal(chipMuteLabel("b", false, true), "Unmute deck B")
  assert.equal(chipMuteLabel("b", false, false), "Select deck B")
  assert.equal(chipMuteLabel("b", true, false), "Mute deck B")
})
