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

test("the stacked waveforms keep a single canvas and a clean seam", () => {
  const wavesMarkup = app.slice(app.indexOf('class: "dj-waves"'), app.indexOf('class: "dj-tempo'))
  assert.doesNotMatch(wavesMarkup, /class: "dj-phase"/)
  assert.match(app, /class: "dj-tempo[\s\S]*class: "dj-phase"/)
  assert.doesNotMatch(css, /\.dj-waves \.dj-phase/)
  assert.match(css, /\.dj-waves \{[\s\S]*?--wave-gap:\s*2px/)
})

test("desktop parks the phase meter beside the A/B BPM and key rows", () => {
  assert.doesNotMatch(css, /@media \(min-width: 64rem\) \{[\s\S]*?\.dj-tempo \.dj-phase \{\s*display:\s*none;/)
  const desktopPhase = block(css, "\n  .dj-tempo .dj-phase {")
  assert.match(desktopPhase, /display:\s*block/)
  assert.doesNotMatch(desktopPhase, /position:\s*absolute/)
  assert.doesNotMatch(desktopPhase, /left:\s*50%/)
  assert.match(desktopPhase, /width:\s*56px/)
  assert.match(desktopPhase, /height:\s*22px/)
  const phase = block(css, "\n.dj-phase {")
  assert.match(phase, /grid-column:\s*3/)
  assert.match(phase, /grid-row:\s*1\s*\/\s*span\s*2/)
})

test("phase meter keeps a reserved footprint so lock never shifts layout", () => {
  const phase = block(css, "\n.dj-phase {")
  assert.match(phase, /min-width:\s*48px/)
  assert.match(phase, /min-height:\s*14px/)
  assert.match(phase, /flex:\s*none/)
  assert.match(css, /@media \(min-width: 64rem\) \{[\s\S]*?\.dj-tempo \.dj-phase \{[\s\S]*?min-width:\s*56px;[\s\S]*?min-height:\s*22px;/)
})

test("phase meter grows on desktop and wide screens", () => {
  assert.match(css, /@media \(min-width: 64rem\) \{[\s\S]*?\.dj-tempo \.dj-phase \{[\s\S]*?width:\s*56px;[\s\S]*?height:\s*22px;/)
  assert.match(css, /@media \(min-width: 96rem\) \{\s*\.dj-tempo \.dj-phase \{\s*width:\s*72px;\s*min-width:\s*72px;\s*height:\s*24px;/)
})

test("phase drawing follows the laid-out canvas size", () => {
  assert.match(phosphor, /fit\(c, c\.clientWidth \|\| 48, c\.clientHeight \|\| 14\)/)
  assert.match(phosphor, /phases\(\)\.find\(phaseShown\)/)
  assert.match(phosphor, /c\.clientWidth > 0 && c\.clientHeight > 0/)
})

test("phones keep a readable phase meter beside the scopes", () => {
  const phase = block(css, "\n.dj-phase {")
  assert.match(phase, /width:\s*48px/)
  assert.match(phase, /height:\s*14px/)
  assert.match(phase, /grid-column:\s*3/)
  assert.match(phase, /display:\s*block/)
  assert.match(app, /class: "dj-phase", width: "48", height: "14"/)
})

test("docked sheet meter is wide enough to see under the tempo lines", () => {
  const dockPhase = block(css, "\n.dj-tempo.is-tp-dock .dj-phase {")
  assert.match(dockPhase, /grid-row:\s*3/)
  assert.match(dockPhase, /width:\s*72px/)
  assert.match(dockPhase, /height:\s*14px/)
  const slot = block(css, "\n.dj-tempo-slot {")
  assert.match(slot, /min-height:\s*4\.5rem/)
})

test("idle phase drawing paints a rail and a bright centre tick", () => {
  assert.match(phosphor, /ctx\.fillRect\(0, railY, w, railH\)/)
  assert.match(phosphor, /rgba\(210,210,210,0\.88\)/)
  assert.match(phosphor, /rgba\(150,150,150,0\.62\)/)
})

test("opening the mixer sheet rewatches the visible phase canvas", () => {
  assert.match(phosphor, /export const holdPhosphor = \(on: boolean\) => \{\s*held = on\s*[\s\S]*?watch\(\)\s*kick\(\)/)
})

test("desktop waveform gap stays a tight seam without a phase meter", () => {
  assert.match(waveform, /--wave-gap/)
  assert.match(css, /\.dj-wave-controls \{[\s\S]*?gap:\s*var\(--wave-gap\)/)
  assert.doesNotMatch(css, /--wave-gap:\s*16px/)
  assert.doesNotMatch(css, /--wave-gap:\s*18px/)
  assert.match(css, /\.dj-waves \{[\s\S]*?height:\s*4\.5rem/)
})
