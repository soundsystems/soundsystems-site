import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { DBLCUP_PALETTE } from "../src/color-cycle-dblcup.ts"
import {
  buildPalette,
  buildWord,
  frameWord,
  readTitlemarkLook,
  scaleWord,
  STEPS,
  TITLEMARK_DASH,
  titlemarkKeepsStretch,
  titlemarkUsesDash,
  titlemarkUsesDblcup
} from "../src/color-cycle-word.ts"

const cycle = readFileSync(new URL("../src/color-cycle.ts", import.meta.url), "utf8")
const player = readFileSync(new URL("../src/player.ts", import.meta.url), "utf8")

test("rest titlemark stays on the motor envelope and the plain h1 color", () => {
  assert.match(cycle, /frameWord\(ramp, w\.shown, w\.color, neutral, words\)/)
  assert.doesNotMatch(cycle, /frameWord\(TITLEMARK_RAMP, w\.shown, 1, neutral, words\)/)
  assert.match(cycle, /w\.color > 0\.01 \? dashMap : map/)
})

test("preview looks stay behind tm=a|b|c and never arm 300-mode audio", () => {
  assert.equal(readTitlemarkLook(""), "")
  assert.equal(readTitlemarkLook("?tm=a"), "a")
  assert.equal(readTitlemarkLook("tm=b"), "b")
  assert.equal(readTitlemarkLook("?foo=1&tm=c"), "c")
  assert.equal(readTitlemarkLook("?tm=d"), "")
  assert.equal(titlemarkUsesDblcup("a"), true)
  assert.equal(titlemarkUsesDash("a"), false)
  assert.equal(titlemarkUsesDash("b"), true)
  assert.equal(titlemarkUsesDash("c"), true)
  assert.equal(titlemarkKeepsStretch("a"), true)
  assert.equal(titlemarkKeepsStretch("b"), false)
  assert.equal(titlemarkKeepsStretch("c"), true)
  assert.doesNotMatch(cycle, /setMode300/)
  assert.match(player, /export const setMode300/)
})

test("inactive dblcup frame with color 0 is the plain h1 gray", () => {
  const words = new Uint32Array(STEPS + 1)
  frameWord(buildPalette(DBLCUP_PALETTE), 0, 0, [237, 237, 237], words)
  for (let i = 1; i <= STEPS; i++) {
    const pixel = words[i]!
    const r = pixel & 255
    const g = (pixel >> 8) & 255
    const b = (pixel >> 16) & 255
    assert.equal(`${r},${g},${b}`, "237,237,237")
  }
})

test("active dblcup frame is purple, not the plain h1 gray", () => {
  const words = new Uint32Array(STEPS + 1)
  frameWord(buildPalette(DBLCUP_PALETTE), 0, 1, [237, 237, 237], words)
  let purple = 0
  for (let i = 1; i <= STEPS; i++) {
    const pixel = words[i]!
    const r = pixel & 255
    const g = (pixel >> 8) & 255
    const b = (pixel >> 16) & 255
    if (b > g && r > g) purple++
    assert.notEqual(`${r},${g},${b}`, "237,237,237")
  }
  assert.ok(purple > STEPS / 2, `expected a purple dblcup play frame, got ${purple} purple steps`)
})

test("dash-row dots keep the square grid and flatten each mark", () => {
  const word = buildWord()
  const square = scaleWord(word, 6, 5)
  const dash = scaleWord(word, 6, 5, true)
  assert.equal(dash.w, square.w)
  assert.equal(dash.h, square.h)
  assert.equal(TITLEMARK_DASH, 0.66)
  let squareInk = 0
  let dashInk = 0
  for (let i = 0; i < square.map.length; i++) {
    if (square.map[i]) squareInk++
    if (dash.map[i]) dashInk++
    if (dash.map[i]) assert.equal(dash.map[i], square.map[i])
  }
  assert.ok(dashInk > 0)
  assert.ok(dashInk < squareInk)
})
