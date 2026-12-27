import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")
const phosphor = readFileSync(new URL("../src/phosphor.ts", import.meta.url), "utf8")
const app = readFileSync(new URL("../src/App.ts", import.meta.url), "utf8")
const waveform = readFileSync(new URL("../src/waveform.ts", import.meta.url), "utf8")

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

test("phase meter sits in the tempo grid, not over the key readout", () => {
  const phase = block(css, "\n.dj-phase {")
  assert.match(phase, /grid-column:\s*3/)
  assert.match(phase, /grid-row:\s*1\s*\/\s*span\s*2/)
  assert.match(phase, /justify-self:\s*start/)
  assert.match(phase, /align-self:\s*center/)
  assert.doesNotMatch(phase, /position:\s*absolute/)
  assert.doesNotMatch(phase, /left:\s*50%/)
  assert.match(app, /class: "dj-phase"/)
})

test("docked sheet keeps the phase meter under the two tempo lines", () => {
  const dock = block(css, "\n.dj-tempo.is-tp-dock {")
  assert.match(dock, /grid-template-columns:\s*1fr/)
  const dockPhase = block(css, "\n.dj-tempo.is-tp-dock .dj-phase {")
  assert.match(dockPhase, /grid-column:\s*1/)
  assert.match(dockPhase, /grid-row:\s*3/)
  assert.match(dockPhase, /justify-self:\s*center/)
})

test("phones hide the waveform phase canvas so the sheet never doubles the meter", () => {
  const wavesPhase = block(css, "\n.dj-waves .dj-phase {")
  assert.match(wavesPhase, /display:\s*none/)
  const wavesMarkup = app.slice(app.indexOf('class: "dj-waves"'), app.indexOf('class: "dj-tempo'))
  assert.match(wavesMarkup, /class: "dj-phase"/)
  assert.match(app, /class: "dj-tempo[\s\S]*class: "dj-phase"/)
})

test("desktop parks the phase meter in the seam between the stacked waveforms", () => {
  assert.match(css, /@media \(min-width: 64rem\) \{[\s\S]*?\.dj-tempo \.dj-phase \{\s*display:\s*none;/)
  assert.match(
    css,
    /@media \(min-width: 64rem\) \{[\s\S]*?\.dj-waves \.dj-phase \{\s*display:\s*block;\s*position:\s*absolute;\s*left:\s*50%;\s*top:\s*50%;/
  )
  assert.match(css, /@media \(min-width: 64rem\) \{[\s\S]*?\.dj-waves \.dj-phase \{[\s\S]*?transform:\s*translate\(-50%,\s*-50%\)/)
  assert.match(css, /@media \(min-width: 64rem\) \{[\s\S]*?--wave-gap:\s*16px/)
})

test("phase meter grows on desktop and wide screens", () => {
  assert.match(css, /@media \(min-width: 64rem\) \{[\s\S]*?\.dj-waves \.dj-phase \{[\s\S]*?width:\s*88px;\s*height:\s*14px;/)
  assert.match(css, /@media \(min-width: 96rem\) \{[\s\S]*?\.dj-waves \.dj-phase \{\s*width:\s*110px;\s*height:\s*16px;/)
})

test("phase drawing follows the laid-out canvas size", () => {
  assert.match(phosphor, /fit\(c, c\.clientWidth \|\| 32, c\.clientHeight \|\| 10\)/)
  assert.match(phosphor, /phases\(\)\.find\(phaseShown\)/)
  assert.match(phosphor, /c\.clientWidth > 0 && c\.clientHeight > 0/)
})

test("desktop waveform gap follows the phase-meter seam", () => {
  assert.match(waveform, /--wave-gap/)
  assert.match(css, /\.dj-wave-controls \{[\s\S]*?gap:\s*var\(--wave-gap\)/)
})
