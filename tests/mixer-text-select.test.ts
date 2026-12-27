import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")
const dj = readFileSync(new URL("../src/dj.ts", import.meta.url), "utf8")

const block = (source: string, start: string) => {
  const from = source.indexOf(start)
  assert.ok(from >= 0, `missing ${start}`)
  const open = source.indexOf("{", from)
  let depth = 0
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++
    if (source[i] === "}") {
      depth--
      if (depth === 0) return source.slice(open, i + 1)
    }
  }
  throw new Error(`unclosed ${start}`)
}

const noneSelect = (source: string) => {
  assert.match(source, /user-select:\s*none/)
  assert.match(source, /-webkit-user-select:\s*none/)
  assert.match(source, /-webkit-touch-callout:\s*none/)
}

test("mixer sheet, inline mixer and child nodes cannot be selected or called out", () => {
  const start = css.indexOf("/* The long-press callout steals an active pointer on iOS.")
  assert.ok(start >= 0, "missing mixer selection comment")
  const rule = css.slice(start, css.indexOf(".dj-fader {", start))
  noneSelect(rule)
  assert.match(rule, /\.mixer-dialog/)
  assert.match(rule, /\.mixer\b/)
  assert.match(rule, /\.dj-tempo/)
  assert.match(rule, /\.dj-waves/)
  assert.match(rule, /\* \{/)
  noneSelect(block(css, "\n.mixer-dialog {\n  box-sizing:"))
  noneSelect(block(css, "\n.mixer {"))
})

test("beat pads, faders, knobs and mixer readouts disable iOS selection", () => {
  noneSelect(block(css, "\n.dj-pads {"))
  noneSelect(block(css, "\n.dj-pad {"))
  noneSelect(block(css, "\n.dj-fader {"))
  noneSelect(block(css, "\n.dj-fader-end {"))
  noneSelect(block(css, "\n.dj-pitch-val {"))
  noneSelect(block(css, "\n.dj-vol-val {"))
  noneSelect(block(css, "\n.dj-knob-val {"))
  noneSelect(block(css, "\n.dj-tempo {"))
  assert.match(block(css, "\n.dj-pad {"), /touch-action:\s*none/)
  assert.match(block(css, "\n.dj-pads {"), /touch-action:\s*none/)
})

test("deck booth, platters, transport and waveforms disable iOS selection", () => {
  noneSelect(block(css, "\n.dj {"))
  noneSelect(block(css, "\n.cd-controls {"))
  noneSelect(block(css, "\n.cd-btn {"))
  noneSelect(block(css, "\n.cd-cue {"))
  noneSelect(block(css, "\n.dj-disc {\n  position: relative;"))
  noneSelect(block(css, "\n.dj-waves {"))
  assert.match(css, /:is\(\s*button,[\s\S]*?\.cd-btn,[\s\S]*?-webkit-touch-callout:\s*none/)
})

test("page copy outside the DJ instrument stays selectable", () => {
  assert.doesNotMatch(block(css, "\nhtml {"), /user-select:\s*none/)
  assert.doesNotMatch(block(css, "\n.page-heading {"), /user-select:\s*none/)
  assert.doesNotMatch(css, /\nbody \{[^}]*user-select:\s*none/)
  const services = css.indexOf(".cd-section > h2")
  assert.ok(services >= 0)
  assert.doesNotMatch(css.slice(services, services + 80), /user-select:\s*none/)
})

test("dj.ts blocks selectstart, contextmenu and leftover iOS selection on mixer controls", () => {
  assert.match(dj, /mixer-dialog/)
  assert.match(dj, /addEventListener\("selectstart"/)
  assert.match(dj, /addEventListener\("contextmenu"/)
  assert.match(dj, /addEventListener\("selectionchange"/)
  assert.match(dj, /removeAllRanges/)
  assert.match(dj, /preventDefault\(\)/)
})
