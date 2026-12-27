import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const app = readFileSync(new URL("../src/App.ts", import.meta.url), "utf8")
const dj = readFileSync(new URL("../src/dj.ts", import.meta.url), "utf8")
const player = readFileSync(new URL("../src/player.ts", import.meta.url), "utf8")
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")
const midi = readFileSync(new URL("../src/midi.ts", import.meta.url), "utf8")

test("mixer tools replace the old pitch link with a previous-track button", () => {
  const play = app.indexOf('class: "dj-tool dj-play"')
  const prev = app.indexOf('class: "dj-tool dj-prev"')
  const range = app.indexOf('class: "dj-tool dj-range font-mono"')
  assert.ok(play >= 0 && prev > play && range > prev)
  assert.match(app, /"aria-label": "Previous track on deck A"/)
  assert.match(app, /disabled: ""/)
  assert.equal(app.includes("dj-link"), false)
  assert.equal(dj.includes("dj-link"), false)
  assert.equal(css.includes(".dj-link"), false)
})

test("mixer previous follows the selected deck and disables with no track", () => {
  assert.match(dj, /querySelectorAll<HTMLButtonElement>\("\.dj-prev"\)/)
  assert.match(dj, /b\.disabled = !currentTrack\(target\)/)
  assert.match(dj, /Previous track on deck \$\{deckName\}/)
  assert.match(dj, /btn\.classList\.contains\("dj-prev"\)/)
  assert.match(dj, /stepDeck\(getActive\(\), -1\)/)
  assert.match(player, /export const stepDeck/)
  assert.match(player, /onStep\(d, dir\)/)
})

test("MIDI learn can bind the mixer previous button to the active deck", () => {
  assert.match(midi, /\.dj-prev/)
  assert.match(midi, /return "prev-active"/)
  assert.match(midi, /host\.prev\(active\)/)
  assert.match(dj, /prev: \(d\) => \{/)
  assert.match(dj, /stepDeck\(d, -1\)/)
})
