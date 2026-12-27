import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const app = readFileSync(new URL("../src/App.ts", import.meta.url), "utf8")
const dj = readFileSync(new URL("../src/dj.ts", import.meta.url), "utf8")
const midi = readFileSync(new URL("../src/midi.ts", import.meta.url), "utf8")
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")

const sliceBetween = (source: string, start: string, end: string) => {
  const from = source.indexOf(start)
  const to = source.indexOf(end, from + start.length)
  assert.ok(from >= 0 && to > from, `missing ${start}`)
  return source.slice(from, to)
}

test("Deck A stem buttons reverse relative to Deck B inside and outside the mixer", () => {
  const stems = sliceBetween(app, "const StemButtons", "const MixerChannel")
  const mixer = sliceBetween(app, "const MixerChannel", "const SlipButton")
  const slipRow = sliceBetween(app, 'h.div.class("dj-slip-row")', 'h.div.attrs({ class: "mixer-backdrop"')

  assert.match(stems, /main \? "dj-stems dj-stems-main" : "dj-stems"/)
  assert.match(stems, /deck === "a" \? \(\["d", "v"\] as const\) : \(\["v", "d"\] as const\)/)
  assert.match(stems, /"data-stem": k/)
  assert.match(stems, /"data-deck": deck/)
  assert.match(mixer, /StemButtons\(h, deck\)/)
  assert.match(slipRow, /StemButtons\(h, "a", true\)/)
  assert.match(slipRow, /StemButtons\(h, "b", true\)/)
  assert.ok(slipRow.indexOf('StemButtons(h, "a", true)') < slipRow.indexOf('StemButtons(h, "b", true)'))
  assert.doesNotMatch(css, /\.dj-stems[^{]*\{[^}]*flex-direction:\s*row-reverse/)
})

test("stem mute, solo, loading, ARIA, and MIDI still bind by data-stem and data-deck", () => {
  assert.match(dj, /document\.querySelectorAll<HTMLButtonElement>\("\.dj-stem"\)/)
  assert.match(dj, /b\.dataset\.deck === "b" \? "b" : "a"/)
  assert.match(dj, /b\.dataset\.stem === "d" \? "d" : "v"/)
  assert.match(dj, /b\.dataset\.stem === "d" \? "d" : "v"\) as StemKind/)
  assert.match(midi, /if \(node\.classList\.contains\("dj-stem"\)\) return `stem-\$\{deck\}-\$\{node\.dataset\.stem === "d" \? "d" : "v"\}`/)
})
