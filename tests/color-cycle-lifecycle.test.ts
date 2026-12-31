import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import * as dblcup from "../src/color-cycle-dblcup.ts"
import * as motion from "../src/color-cycle-motion.ts"
import * as volume from "../src/color-cycle-volume.ts"
import * as geometry from "../src/color-cycle-word.ts"

const canvasFixture = (position = 0, channel = 1, silent = false) => {
  let running = true
  let frame: ((ms: number) => void) | null = null
  let intersection: ((entries: { isIntersecting: boolean }[]) => void) | undefined
  let tint = -1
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
    ...geometry, ...motion, ...volume, ...dblcup,
    frameWord: (...args: Parameters<typeof geometry.frameWord>) => { tint = args[2]; geometry.frameWord(...args) },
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
    isPlayPending: () => false,
    platterOmega: () => running ? 200 : 0,
    isHeld: () => false, isSpinningUp: () => false, deckCruise: () => 1, DEG_PER_SEC_AT_1X: 200,
    currentBpm: () => 120, currentTrack: () => null, getPitch: () => 0, getMode300: () => false, isWorked: () => false,
    getEngine: () => ({
      visualMixer: () => ({position, channels: {a: channel, b: 1}}),
      barLoopRepeats: () => null,
      scopeAnalyser: () => ({
        getFloatFrequencyData: (a: Float32Array) => a.fill(-Infinity),
        getFloatTimeDomainData: (a: Float32Array) => a.fill(running && !silent ? 0.2 : 0),
        frequencyBinCount: 1024, context: {sampleRate: 48000}, fftSize: 2048
      }),
      masterAnalyser: () => ({
        getFloatTimeDomainData: (a: Float32Array) => a.fill(running && !silent ? 0.2 : 0),
        fftSize: 2048
      })
    })
  }
  // Execute the shipped binding with the smallest DOM/worklet surface.
  const source = readFileSync(new URL("../src/color-cycle.ts", import.meta.url), "utf8")
    .replace(/^import .*$/gm, "").replace(/^export /gm, "")
  const js = new Bun.Transpiler({loader:"ts"}).transformSync(source)
  const api = runInNewContext(js + "\n;djAsked=true;retarget();bind(document.querySelector());({retarget,onMove})", env)
  return {
    step(ms: number) { assert.ok(frame); (frame as (ms: number) => void)(ms) },
    intersects(value: boolean) { assert.ok(intersection); intersection([{isIntersecting:value}]) },
    stop(cue = false) { if (cue) api.onMove({kind:"cue",deck:"a"}); running = false; api.retarget() },
    tint: () => tint, rows: () => rows, flashes: () => flashes, scheduled: () => frame !== null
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

test("a playing deck lights the word even before the analyser reports audio", () => {
  const c = canvasFixture(0, 1, true)
  c.step(100)
  c.step(140)
  c.step(180)
  assert.ok(c.rows() > 1)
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

test("title loses its tint when playback stops", () => {
  const c = canvasFixture()
  c.step(100)
  assert.ok(c.tint() > 0)
  c.stop()
  c.step(200)
  assert.equal(c.tint(), 0)
})
