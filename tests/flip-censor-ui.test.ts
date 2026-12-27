import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8")

test("tap to flip hint is a button that flips the services disc", () => {
  const app = read("../src/App.ts")
  assert.match(app, /h\.button[\s\S]*class\("cd-hint font-mono"\)[\s\S]*AppMessage\.Flipped\(\)/)
  assert.match(app, /Tap to Flip for Side A/)
  assert.match(app, /Tap to Flip for Side B/)
  assert.doesNotMatch(app, /h\.p\s*\n\s*\.class\("cd-hint font-mono"\)/)
})

test("disc and Tap to Flip hint clicks both start the Deck A censor", () => {
  const player = read("../src/player.ts")
  assert.match(player, /closest\?\.\("\.cd-scene, \.cd-hint"\)/)
  assert.match(player, /startDeckACensor\(\)/)
  const clickBlock = player.split('closest?.(".cd-scene, .cd-hint")')[1]?.slice(0, 280) ?? ""
  assert.match(clickBlock, /startDeckACensor\(\)/)
  assert.match(clickBlock, /data-cd-skip/)
})

test("a platter tap restores cruise so slip divert cannot stick through censor", () => {
  const drag = read("../src/cd-drag.ts")
  assert.match(drag, /A tap parked the platter at 0 on pointerdown/)
  assert.match(drag, /p\.velocity = idleVelocity\(p\)/)
  assert.match(drag, /p\.worked = false/)
})

test("waveform draws the slip ghost from timelineTime during censor", () => {
  const wave = read("../src/waveform.ts")
  assert.match(wave, /eng\.timelineTime\(d\) - eng\.trackTime\(d\)/)
  assert.match(wave, /ghost\[d\]/)
})
