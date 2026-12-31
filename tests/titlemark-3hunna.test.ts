import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { DBLCUP_PALETTE } from "../src/color-cycle-dblcup.ts"
import { buildPalette, frameWord, STEPS } from "../src/color-cycle-word.ts"

const cycle = readFileSync(new URL("../src/color-cycle.ts", import.meta.url), "utf8")

test("titlemark paint stays on the 300-mode dblcup ramp at the live deck intensity", () => {
  assert.match(cycle, /const TITLEMARK_RAMP = buildPalette\(DBLCUP_PALETTE\)/)
  assert.match(cycle, /frameWord\(TITLEMARK_RAMP, w\.shown, w\.color, neutral, words\)/)
  assert.doesNotMatch(cycle, /frameWord\(w\.ramp, w\.shown, w\.color, neutral, words\)/)
})

test("dblcup playing frame is purple, not the plain h1 gray", () => {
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
  assert.ok(purple > STEPS / 2, `expected a purple dblcup playing frame, got ${purple} purple steps`)
})
