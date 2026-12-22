import assert from "node:assert/strict"
import { test } from "node:test"
import { buildWord, buildPalette, COLS, dotGrid, EM, frameWord, paint, scaleWord, STEPS } from "../src/color-cycle-word.ts"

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

test("on a 1x screen every dot is 2 pixels with a 1 pixel gap", () => {
  const { cell, dot, k, whole } = dotGrid(3 / 0.038, 1)
  assert.deepEqual({ cell, dot, k, whole }, { cell: 3, dot: 2, k: 1, whole: true })
  const { map, w, h } = scaleWord(buildWord(), cell, dot)
  assert.equal(w, COLS * 3)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x % 3 === 2 || y % 3 === 2) assert.equal(map[y * w + x], 0)
})

test("every other screen and zoom keeps its dots exactly as they were", () => {
  // The geometry before 1x screens got their own.
  const before = (font: number, dpr: number) => {
    const c = EM.pitch * font * dpr
    const k = c < 5 ? Math.ceil(5 / c) : 1
    return { k, cell: c * k, dot: EM.dot * font * dpr * k, whole: false }
  }
  for (const dpr of [0.5, 0.67, 0.75, 0.8, 0.9, 1.1, 1.25, 1.5, 1.75, 2, 2.2, 2.5, 2.625, 3, 3.5, 4]) {
    for (let vw = 300; vw <= 1000; vw++) {
      for (const font of [Math.min(60, (vw - 48) / 6.9), 3 / 0.038]) assert.deepEqual(dotGrid(font, dpr), before(font, dpr))
    }
  }
})
