import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import {
  WAVE_BRAKE_DECEL,
  WAVE_BRAKE_RATE,
  WAVE_SPIN_UP_RATE,
  WAVE_SPIN_UP_RATIO,
  platterRevealSpeed,
  waveRevealAt,
  waveRevealSeconds,
  wavesWantOpen
} from "../src/wave-reveal.ts"

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")
const app = readFileSync(new URL("../src/App.ts", import.meta.url), "utf8")
const waveform = readFileSync(new URL("../src/waveform.ts", import.meta.url), "utf8")
const player = readFileSync(new URL("../src/player.ts", import.meta.url), "utf8")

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

const defaultStop = 1

test("stacked waveforms start closed and tucked", () => {
  assert.equal(wavesWantOpen(false, false), false)
  const waves = block(css, "\n.dj-waves {")
  assert.match(waves, /--wave-reveal:\s*0/)
  assert.match(waves, /clip-path:\s*inset\(calc\(\(1 - var\(--wave-reveal\)\) \* 50%\) 0\)/)
  assert.match(waves, /opacity:\s*var\(--wave-reveal\)/)
  assert.match(waves, /pointer-events:\s*none/)
  assert.match(waves, /height:\s*4\.5rem/)
  assert.doesNotMatch(app, /class: "dj-waves is-open"/)
  assert.match(app, /class: "dj-waves"/)
})

test("Deck A play opens the stacked waveforms", () => {
  assert.equal(wavesWantOpen(true, false), true)
})

test("Deck B play opens the stacked waveforms", () => {
  assert.equal(wavesWantOpen(false, true), true)
})

test("waveforms close when neither deck is playing", () => {
  assert.equal(wavesWantOpen(false, false), false)
  assert.equal(wavesWantOpen(true, true), true)
})

test("open and close durations follow the deck brake", () => {
  assert.equal(defaultStop, 1)
  assert.equal(WAVE_SPIN_UP_RATIO, 0.5)
  assert.equal(waveRevealSeconds(true, defaultStop), 0.5)
  assert.equal(waveRevealSeconds(false, defaultStop), 1)
  assert.equal(waveRevealSeconds(true, 0), 0)
  assert.equal(waveRevealSeconds(false, 3.5), 3.5)
  assert.match(player, /return t === 0 \? 400 : 5\.5 \/ t/)
  assert.match(player, /rate: 2\.2 \/ t, decel: 170 \/ t/)
  assert.equal(WAVE_SPIN_UP_RATE, 5.5)
  assert.equal(WAVE_BRAKE_RATE, 2.2)
  assert.equal(WAVE_BRAKE_DECEL, 170)
})

test("reveal progress follows spin-up and brake curves", () => {
  assert.equal(platterRevealSpeed(true, defaultStop, 0), 0)
  assert.ok(platterRevealSpeed(true, defaultStop, 0.25) > 0.6)
  assert.equal(platterRevealSpeed(true, defaultStop, 0.5), 1)
  assert.equal(platterRevealSpeed(false, defaultStop, 0), 1)
  assert.ok(platterRevealSpeed(false, defaultStop, 0.5) < 0.4)
  assert.equal(platterRevealSpeed(false, defaultStop, 1), 0)
  assert.equal(waveRevealAt(0, 1, 0, defaultStop), 0)
  assert.equal(waveRevealAt(0, 1, 0.5, defaultStop), 1)
  assert.equal(waveRevealAt(1, 0, 1, defaultStop), 0)
})

test("mid-animation reverse starts from the current progress", () => {
  const mid = waveRevealAt(0, 1, 0.2, defaultStop)
  assert.ok(mid > 0.4 && mid < 1)
  const reversed = waveRevealAt(mid, 0, 0, defaultStop)
  assert.equal(reversed, mid)
  const later = waveRevealAt(mid, 0, 0.2, defaultStop)
  assert.ok(later < mid && later > 0)
})

test("open reveal keeps the reserved strip and stays interactive", () => {
  const open = block(css, "\n.dj-waves.is-open {")
  assert.match(open, /pointer-events:\s*auto/)
  assert.match(css, /\.dj-waves \{[\s\S]*?height:\s*4\.5rem/)
})

test("reduced motion snaps the waveforms with no transition", () => {
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.dj-waves \{\s*transition:\s*none;/)
  assert.match(waveform, /reduced\?\.matches \|\| revealStop <= 0 \|\| revealFrom === revealTarget/)
})

test("waveform renderer opens on play and closes on pause from the live brake", () => {
  assert.match(waveform, /import \{ waveRevealAt, wavesWantOpen \} from "\.\/wave-reveal\.ts"/)
  assert.match(waveform, /brakeSeconds, currentTrack, getBrake, isPlaying/)
  assert.match(waveform, /wavesWantOpen\(playingA, playingB\)/)
  assert.match(waveform, /brakeSeconds\(getBrake\(/)
  assert.match(waveform, /classList\.toggle\("is-open", wavesOpen\)/)
  assert.match(waveform, /onPlayerChange\(syncReveal\)/)
  assert.match(waveform, /if \(!wavesOpen\) return null/)
  assert.match(waveform, /tabindex: live \? "0" : "-1"/)
  assert.match(waveform, /requestAnimationFrame\(tickReveal\)/)
})

test("desktop console and phone mixer slot share the same stacked waveforms node", () => {
  assert.match(css, /\.cd-readouts > \.dj-waves \{\s*display:\s*none;/)
  assert.match(css, /\.mixer-dialog\[open\] \.dj-waves-slot \{/)
  assert.match(css, /\.dj-waves-slot > \.dj-waves \{/)
  assert.match(app, /class\("dj-waves-slot"\)/)
})
