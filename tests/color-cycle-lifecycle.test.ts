import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import * as meters from "../src/color-cycle-bands.ts"
import * as motion from "../src/color-cycle-motion.ts"
import * as geometry from "../src/color-cycle-word.ts"

const canvasFixture = (position = 0, channel = 1, running = true, calm = false) => {
  let frame: ((ms: number) => void) | null = null
  let intersection: ((entries: { isIntersecting: boolean }[]) => void) | undefined
  let rows = 0
  let flashes = 0
  const noop = () => {}
  const rc = {
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    createLinearGradient: () => ({addColorStop: noop}),
    clearRect: noop, beginPath: noop, rect: noop, clip: noop,
    save: noop, restore: noop, putImageData: noop, drawImage: noop,
    fillRect: () => { flashes++ }
  }
  const display = { style: {}, getContext: () => ({
    ...rc,
    clearRect: () => { rows = 0 },
    drawImage: () => { rows++ }
  }) }
  const heading = {
    querySelector: (s: string) => s.includes("canvas") ? display : {},
    addEventListener: noop, hasAttribute: () => true, toggleAttribute: noop
  }
  const env = {
    matchMedia: (q: string) => ({ matches: q.includes("reduced-motion") ? calm : true }),
    ...geometry, ...motion, ...meters,
    window: { devicePixelRatio: 1 },
    document: {
      querySelector: () => heading, querySelectorAll: () => [],
      createElement: () => ({getContext: () => ({...rc})}),
      addEventListener: noop
    },
    IntersectionObserver: class {
      constructor(fn: typeof intersection) { intersection = fn }
      observe() {}
    },
    getComputedStyle: () => ({fontSize: "39.42px", color: "rgb(237, 237, 237)"}),
    requestAnimationFrame: (fn: typeof frame) => { frame = fn; return 1 },
    cancelAnimationFrame: () => { frame = null },
    trackReady: (d: string) => d === "a",
    isPlaying: (d?: string) => running && d !== "b",
    platterOmega: () => running ? 200 : 0,
    currentBpm: () => 120, currentTrack: () => null, getPitch: () => 0, isWorked: () => false,
    getEngine: () => ({
      visualMixer: () => ({position, channels: {a: channel, b: 1}}),
      barLoopRepeats: () => null,
      scopeAnalyser: () => ({
        getFloatFrequencyData: (a: Float32Array) => a.fill(-Infinity),
        frequencyBinCount: 1024, context: {sampleRate: 48000}, fftSize: 2048
      })
    })
  }
  // Execute the shipped binding with the smallest DOM/worklet surface.
  const source = readFileSync(new URL("../src/color-cycle.ts", import.meta.url), "utf8")
    .replace(/^import .*$/gm, "").replace("export const install", "const install")
  const js = new Bun.Transpiler({loader:"ts"}).transformSync(source)
  const api = runInNewContext(js + "\n;djAsked=true;retarget();bind(document.querySelector());({retarget,onMove,again:()=>bind(document.querySelector())})", env)
  return {
    step(ms: number) { assert.ok(frame); (frame as (ms: number) => void)(ms) },
    intersects(value: boolean) { assert.ok(intersection); intersection([{isIntersecting:value}]) },
    stop(cue = false) { if (cue) api.onMove({kind:"cue",deck:"a"}); running = false; api.retarget() },
    again: () => { frame = null; api.again() },
    rows: () => rows, flashes: () => flashes, scheduled: () => frame !== null
  }
}

test("cue flashes for a loaded deck after the motor stops, but never for a muted or faded-out deck", () => {
  for (const [position, channel, shouldFlash] of [[0,1,true],[.5,1,true],[1,1,false],[0,0,false]] as const) {
    const c = canvasFixture(position,channel)
    c.step(100)
    const before = c.flashes()
    c.stop(true)
    for (let ms = 120; ms < 1000 && c.scheduled(); ms += 20) c.step(ms)
    assert.equal(c.flashes() > before, shouldFlash)
    assert.equal(c.rows(), 1)
    assert.equal(c.scheduled(), false)
  }
})

test("an offscreen stop between painted frames repaints the word flat on return", () => {
  const c = canvasFixture()
  c.step(100)
  assert.ok(c.rows() > 1)
  c.stop()
  c.step(116)
  assert.ok(c.rows() > 1, "stop happened before the next painted frame")
  c.intersects(false)
  assert.equal(c.scheduled(), false)
  c.intersects(true)
  assert.equal(c.rows(), 1)
  assert.equal(c.scheduled(), false)
})

test("a band of color crosses the plain word once per page load, then leaves it still", () => {
  const c = canvasFixture(0, 1, false)
  assert.equal(c.flashes(), 0, "the first frame matches the text it replaces")
  assert.ok(c.scheduled())
  let ms = 0
  for (; ms < 3000 && c.scheduled(); ms += 16) c.step(ms)
  assert.ok(ms > 600 && ms < 1200, `took ${ms} ms`)
  const drawn = c.flashes()
  assert.ok(drawn > 0)
  c.again()
  assert.equal(c.scheduled(), false, "coming back to the page doesn't replay it")
  assert.equal(c.flashes(), drawn)
})

test("the opening band is skipped for reduced motion and when music is already playing", () => {
  const calm = canvasFixture(0, 1, false, true)
  assert.equal(calm.scheduled(), false)
  assert.equal(calm.flashes(), 0)
  const loud = canvasFixture()
  loud.stop()
  loud.step(100)
  assert.equal(loud.scheduled(), false)
})

test("the inlined pixel fonts cover every letter the title and page headings use", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")
  const app = readFileSync(new URL("../src/App.ts", import.meta.url), "utf8")
  const faces = css.match(/@font-face \{[^}]*\}/g)!
  const covers = (family: string) => {
    const face = faces.find((f) => f.includes(`"${family}"`) && f.includes("data:font/woff2"))!
    const ranges = face.match(/unicode-range: ([^;]+);/)![1]!.split(", ").map((r) => r.slice(2).split("-").map((h) => parseInt(h, 16)))
    return (text: string) => [...text].every((ch) => ranges.some(([lo, hi]) => ch.charCodeAt(0) >= lo! && ch.charCodeAt(0) <= (hi ?? lo!)))
  }
  assert.ok(covers("Geist Pixel Grid")("sound systems"))
  const headings = [...app.matchAll(/page-heading"\)\.children\("([^"]+)"\)/g)].map((m) => m[1]!)
  assert.ok(headings.length >= 5)
  for (const h of headings) assert.ok(covers("Geist Pixel Circle")(h), h)
  for (const f of faces.filter((f) => f.includes("Geist Pixel"))) assert.ok(f.includes("font-display: block"))
})
