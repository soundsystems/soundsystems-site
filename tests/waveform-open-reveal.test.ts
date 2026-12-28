import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { nextWavesOpen } from "../src/wave-reveal.ts"

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")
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

test("stacked waveforms start closed and tucked", () => {
  assert.equal(nextWavesOpen(false, false, false), false)
  const waves = block(css, "\n.dj-waves {")
  assert.match(waves, /clip-path:\s*inset\(50% 0\)/)
  assert.match(waves, /opacity:\s*0/)
  assert.match(waves, /pointer-events:\s*none/)
  assert.match(waves, /height:\s*4\.5rem/)
  assert.doesNotMatch(app, /class: "dj-waves is-open"/)
  assert.match(app, /class: "dj-waves"/)
})

test("Deck A play opens the stacked waveforms", () => {
  assert.equal(nextWavesOpen(false, true, false), true)
})

test("Deck B play opens the stacked waveforms", () => {
  assert.equal(nextWavesOpen(false, false, true), true)
})

test("waveforms stay open after pause, cue, or a track switch", () => {
  assert.equal(nextWavesOpen(true, false, false), true)
  assert.equal(nextWavesOpen(true, true, false), true)
  assert.equal(nextWavesOpen(true, false, true), true)
})

test("open reveal uses a clip and fade, and stays interactive", () => {
  const open = block(css, "\n.dj-waves.is-open {")
  assert.match(open, /clip-path:\s*inset\(0\)/)
  assert.match(open, /opacity:\s*1/)
  assert.match(open, /pointer-events:\s*auto/)
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.dj-waves \{\s*transition:\s*clip-path 0\.56s cubic-bezier\(0\.22, 1, 0\.36, 1\),\s*opacity 0\.4s cubic-bezier\(0\.22, 1, 0\.36, 1\);/)
})

test("reduced motion snaps the waveforms open with no transition", () => {
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.dj-waves,\s*\.dj-waves\.is-open \{\s*transition:\s*none;/)
})

test("waveform renderer latches open from either deck and ignores later pauses", () => {
  assert.match(waveform, /import \{ nextWavesOpen \} from "\.\/wave-reveal\.ts"/)
  assert.match(waveform, /isPlaying/)
  assert.match(waveform, /wavesOpen = nextWavesOpen\(wavesOpen, isPlaying\("a"\), isPlaying\("b"\)\)/)
  assert.match(waveform, /classList\.toggle\("is-open", wavesOpen\)/)
  assert.match(waveform, /onPlayerChange\(syncReveal\)/)
  assert.match(waveform, /if \(!wavesOpen\) return null/)
  assert.match(waveform, /tabindex: live \? "0" : "-1"/)
})

test("desktop console and phone mixer slot share the same stacked waveforms node", () => {
  assert.match(css, /\.cd-readouts > \.dj-waves \{\s*display:\s*none;/)
  assert.match(css, /\.mixer-dialog\[open\] \.dj-waves-slot \{/)
  assert.match(css, /\.dj-waves-slot > \.dj-waves \{/)
  assert.match(app, /class\("dj-waves-slot"\)/)
})
