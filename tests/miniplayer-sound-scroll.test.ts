import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const cycle = readFileSync(new URL("../src/color-cycle.ts", import.meta.url), "utf8")
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")
const player = readFileSync(new URL("../src/player.ts", import.meta.url), "utf8")

test("play zoom stays composite-only and never grows hero padding", () => {
  assert.match(cycle, /Zoom the resting mark in place/)
  assert.doesNotMatch(cycle, /setPlayPads/)
  assert.doesNotMatch(cycle, /playScaleClearancePads/)
  assert.doesNotMatch(cycle, /setProperty\("--cc-play-pad/)
  assert.match(cycle, /clampPlayScaleY/)
  assert.match(cycle, /h1\.style\.removeProperty\("--cc-play-pad-top"\)/)
  assert.match(cycle, /h1\.style\.removeProperty\("--cc-play-pad-bottom"\)/)
})

test("hero rest padding does not depend on play-scale CSS variables", () => {
  const hero = css.slice(css.indexOf(".wordmark-hero {"), css.indexOf("/* Color-cycling wordmark"))
  assert.match(hero, /padding-top:\s*calc\(2\.5rem \+ 3\.75rem - 0\.137em\)/)
  assert.match(hero, /padding-bottom:\s*2\.5rem/)
  assert.doesNotMatch(hero, /--cc-play-pad-top/)
  assert.doesNotMatch(hero, /--cc-play-pad-bottom/)
})

test("miniplayer play does not scroll the page to the decks", () => {
  const home = player.slice(player.indexOf("const miniHome"), player.indexOf("const SPACE_OWN_MEANING"))
  assert.match(home, /closest\?\.\(".mini-home"\)/)
  assert.match(home, /scrollIntoView/)
  assert.match(home, /miniHomeScrollsOnClick/)
  assert.match(home, /gestureStartedOnSound: startedOnSound/)
  assert.match(player, /miniGestureSound = !!\(e\.target as Element \| null\)\?\.closest\?\.\(".mini-sound"\)/)
  const toggle = player.slice(player.indexOf("const miniToggle"), player.indexOf("export const toggleMiniSound"))
  assert.doesNotMatch(toggle, /scrollIntoView/)
  assert.doesNotMatch(toggle, /scrollTo/)
  assert.doesNotMatch(toggle, /\.focus\(/)
})
