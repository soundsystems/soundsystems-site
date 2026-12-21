import assert from "node:assert/strict"
import { test } from "node:test"
import { buildWord, buildPalette, COLS, frameWord, paint, scaleWord, STEPS } from "../src/color-cycle-word.ts"

test("individual deck palettes span both words, with transparent gaps", () => {
  const word = buildWord()
  const { map, w } = scaleWord(word, 3, 2)
  const words = new Uint32Array(STEPS + 1)
  const output = new Uint32Array(map.length)
  const divider = Math.floor(COLS * 3 / 2)
  for (const palette of ["ice", "sunset"] as const) {
    frameWord(buildPalette(palette), 8.25, 1, [237, 237, 237], words)
    paint(map, words, output)
    const colors = [new Set<number>(), new Set<number>()]
    output.forEach((pixel, index) => {
      if (map[index] === 0) assert.equal(pixel, 0)
      else colors[index % w < divider ? 0 : 1]!.add(pixel)
    })
    for (const half of colors) assert.ok(half.size > 10)
  }
})
