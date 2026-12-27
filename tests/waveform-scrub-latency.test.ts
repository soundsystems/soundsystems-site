import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import * as platter from "../src/cd-drag.ts"

const waveSrc = readFileSync(new URL("../src/waveform.ts", import.meta.url), "utf8")
const dragSrc = readFileSync(new URL("../src/cd-drag.ts", import.meta.url), "utf8")
const engineSrc = readFileSync(new URL("../src/sound-engine.ts", import.meta.url), "utf8")
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")
const playerSrc = readFileSync(new URL("../src/player.ts", import.meta.url), "utf8")

const QUANTUM = 1 << 7

const workletSource = () => {
  const code = engineSrc.split("const WORKLET = " + String.fromCharCode(96))[1]?.split(String.fromCharCode(96))[0]
  assert.ok(code)
  return code
}

const listeners = new Map<string, (e?: unknown) => void>()
const targets = new Map<string, (now: number) => void>()
const scene = {
  isConnected: true,
  classList: { add() {}, remove() {}, contains() { return false } },
  style: { setProperty() {} },
  closest(sel: string) {
    return sel.includes("cd-scene") || sel.includes("data-platter") ? scene : null
  },
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 200, height: 200 }
  },
  setPointerCapture() {},
  getAttribute() { return null }
}
const platterB = {
  ...scene,
  closest(sel: string) {
    return sel.includes("data-platter") ? platterB : null
  },
  getAttribute(name: string) {
    return name === "data-platter" ? "b" : null
  }
}
const view = {
  getElementById: () => ({}),
  querySelector: (sel: string) => (sel.includes("data-platter") ? platterB : null),
  hidden: false,
  addEventListener: (name: string, fn: (e?: unknown) => void) => listeners.set(name, fn)
}
Object.assign(globalThis, {
  document: view,
  window: { addEventListener() {} },
  MutationObserver: class { observe() {} },
  requestAnimationFrame(fn: (now: number) => void) {
    targets.set("next", fn)
    return 1
  }
})
const seen = new Map<string, { omega: number; held: boolean }>()
platter.setSpinListener((frame, deck) => seen.set(deck, frame))
platter.setTransport({ velocity: 200, rate: 10 }, "a")
platter.setTransport({ velocity: 0, rate: 10 }, "b")
platter.installCdDrag()
let now = performance.now()
const tick = (ms = 20) => {
  now += ms
  targets.get("next")?.(now)
}
const restDecks = () => {
  platter.cancelWaveformRelease("a")
  platter.cancelWaveformRelease("b")
  platter.endWaveformDrag("a")
  platter.endWaveformDrag("b")
  tick()
  tick()
}

test("waveform pointer motion reaches the audio listener before the next frame", () => {
  restDecks()
  assert.equal(platter.beginWaveformDrag("a"), true)
  assert.equal(seen.get("a")?.held, true)
  assert.equal(seen.get("a")?.omega, 0)
  platter.moveWaveformDrag("a", 20)
  assert.ok((seen.get("a")?.omega ?? 0) > 200, "scratch rate must be heard on the pointer sample")
  platter.moveWaveformDrag("a", -20)
  assert.ok((seen.get("a")?.omega ?? 0) < -200, "reverse scratch must reverse immediately")
  tick()
  assert.equal(seen.get("a")?.held, true)
  tick()
  assert.equal(seen.get("a")?.omega, 0)
  platter.endWaveformDrag("a")
  tick()
  assert.equal(seen.get("a")?.held, false)
})

test("a still gap shorter than one frame keeps the last waveform scratch speed", () => {
  restDecks()
  assert.equal(platter.beginWaveformDrag("b"), true)
  platter.moveWaveformDrag("b", 18)
  const heard = seen.get("b")?.omega ?? 0
  assert.ok(heard > 200)
  tick(8)
  assert.equal(seen.get("b")?.held, true)
  assert.ok((seen.get("b")?.omega ?? 0) > 0, "a frame between touch samples must not mute the scratch")
  tick(20)
  assert.equal(seen.get("b")?.omega, 0)
  platter.endWaveformDrag("b")
})

test("waveform release still waits for the last signed flick, then parks", () => {
  restDecks()
  const landed: boolean[] = []
  assert.equal(platter.beginWaveformDrag("b"), true)
  platter.moveWaveformDrag("b", -20)
  platter.endWaveformDrag("b", (settle) => landed.push(settle))
  assert.deepEqual(landed, [])
  tick()
  assert.equal(seen.get("b")?.held, true)
  assert.ok((seen.get("b")?.omega ?? 0) < -200)
  tick()
  assert.equal(seen.get("b")?.held, false)
  assert.deepEqual(landed, [true])
})

test("waveform scrub pipeline drives audio on move and keeps vertical swipe cancel", () => {
  assert.match(waveSrc, /moveWaveformDrag\(d, \(next - s\.preview\) \* DEG_PER_SEC_AT_1X, now\)/)
  assert.match(waveSrc, /s\.preview = next/)
  assert.match(waveSrc, /if \(s\?\.moved && !s\.ending\) \{\s*syncControl\(d, target\)\s*draw\(\)/)
  assert.match(waveSrc, /getCoalescedEvents/)
  assert.match(waveSrc, /addEventListener\("pointermove", move, \{ passive: false \}\)/)
  assert.match(waveSrc, /Math\.abs\(dy\) >= SCRUB_THRESHOLD && Math\.abs\(dy\) > Math\.abs\(dx\)/)
  assert.match(dragSrc, /hearWaveform\(deck, degrees \/ dt, dt, now\)/)
  assert.match(dragSrc, /spinListener\?\.\(\{ omega, held: true, driven: true, dt, now \}, deck\)/)
  assert.match(dragSrc, /getCoalescedEvents/)
  assert.match(dragSrc, /if \(d !== 0\) hearWaveform\(deck, d \/ dt, dt, now\)/)
  assert.match(engineSrc, /const tau = held \? 0\.0025 : loaded\[deck\] \? 0\.018 : 0\.03/)
  assert.match(engineSrc, /scratching \? 0\.0025 : 0\.006/)
  assert.match(engineSrc, /scratchHold: held/)
  assert.match(playerSrc, /eng\.releaseWaveformHold\(d, to, isPlaying\(d\) \? deckCruise\(d\) : 0\)/)
  assert.match(playerSrc, /seconds !== null && trackReady\(d\) && !slip\[d\]/)
})

test("mixer sheet waveform touch stays horizontal without blocking a clear vertical swipe", () => {
  assert.match(css, /\.dj-wave-scrub\[aria-disabled="false"\] \{[\s\S]*touch-action:\s*pan-y pinch-zoom/)
  assert.match(css, /\.dj-wave-scrub\.is-scrubbing \{[\s\S]*touch-action:\s*none/)
  assert.match(css, /\.mixer-dialog\[open\] \.dj-wave-scrub\[aria-disabled="false"\] \{\s*touch-action:\s*none;/)
  assert.match(waveSrc, /if \(Math\.abs\(dy\) >= SCRUB_THRESHOLD && Math\.abs\(dy\) > Math\.abs\(dx\)\) return releaseScrub\(d\)/)
})

const pointer = (type: string, target: typeof scene, x: number, y: number, id = 1) => ({
  type,
  pointerType: "touch",
  button: 0,
  pointerId: id,
  clientX: x,
  clientY: y,
  target,
  cancelable: true,
  preventDefault() {}
})

const fire = (type: string, event: Record<string, unknown>) => listeners.get(type)?.(event)

test("a quick tap on Deck A does not drop playback rate to 0 before censor", () => {
  restDecks()
  platter.setTransport({ velocity: 200, rate: 10 }, "a")
  platter.snapPlatter("a", 200)
  tick()
  fire("pointerdown", pointer("pointerdown", scene, 100, 40))
  tick(80)
  tick(80)
  assert.equal(platter.isHeld("a"), false)
  assert.ok(platter.platterVelocity("a") > 150, `tap parked platter at ${platter.platterVelocity("a")}`)
  assert.equal(seen.get("a")?.held, false)
  assert.ok((seen.get("a")?.omega ?? 0) > 150, `tap cut omega to ${seen.get("a")?.omega}`)
  fire("pointerup", pointer("pointerup", scene, 100, 40))
  tick()
  assert.ok(platter.platterVelocity("a") > 150)
})

test("a desktop click tap on Deck A also keeps cruise through pointerdown", () => {
  restDecks()
  platter.setTransport({ velocity: 200, rate: 10 }, "a")
  platter.snapPlatter("a", 200)
  tick()
  fire("pointerdown", { ...pointer("pointerdown", scene, 100, 40), pointerType: "mouse" })
  tick(50)
  assert.equal(platter.isHeld("a"), false)
  assert.ok(Math.abs(platter.platterVelocity("a") - 200) < 20)
  fire("pointerup", { ...pointer("pointerup", scene, 100, 40), pointerType: "mouse" })
})

test("Deck A scratch past the drag threshold grabs and stops cruise", () => {
  restDecks()
  platter.setTransport({ velocity: 200, rate: 10 }, "a")
  platter.snapPlatter("a", 200)
  tick()
  fire("pointerdown", pointer("pointerdown", scene, 100, 40))
  tick(20)
  assert.equal(platter.isHeld("a"), false)
  fire("pointermove", pointer("pointermove", scene, 100, 20))
  tick()
  assert.equal(platter.isHeld("a"), true)
  assert.equal(platter.platterVelocity("a"), 0)
  fire("pointerup", pointer("pointerup", scene, 130, 20))
  tick()
  assert.equal(platter.isHeld("a"), false)
})

test("Deck A press-and-hold grabs once the tap window ends", async () => {
  restDecks()
  platter.setTransport({ velocity: 200, rate: 10 }, "a")
  platter.snapPlatter("a", 200)
  tick()
  fire("pointerdown", pointer("pointerdown", scene, 100, 40))
  tick(40)
  assert.equal(platter.isHeld("a"), false)
  await new Promise((resolve) => setTimeout(resolve, 340))
  tick()
  assert.equal(platter.isHeld("a"), true)
  assert.equal(platter.platterVelocity("a"), 0)
  fire("pointerup", pointer("pointerup", scene, 100, 40))
  tick()
  assert.equal(platter.isHeld("a"), false)
})

test("Deck B still grabs immediately on pointerdown", () => {
  restDecks()
  platter.setTransport({ velocity: 200, rate: 10 }, "b")
  platter.snapPlatter("b", 200)
  tick()
  fire("pointerdown", pointer("pointerdown", platterB, 100, 40, 2))
  assert.equal(platter.isHeld("b"), true)
  assert.equal(platter.platterVelocity("b"), 0)
  assert.equal(seen.get("b")?.held, true)
  assert.equal(seen.get("b")?.omega, 0)
  fire("pointerup", pointer("pointerup", platterB, 100, 40, 2))
})

test("platter pointer motion reaches the audio listener before the next frame", () => {
  restDecks()
  platter.setTransport({ velocity: 200, rate: 10 }, "b")
  platter.snapPlatter("b", 200)
  tick()
  fire("pointerdown", pointer("pointerdown", platterB, 100, 40, 2))
  fire("pointermove", pointer("pointermove", platterB, 160, 100, 2))
  assert.equal(platter.isHeld("b"), true)
  assert.ok((seen.get("b")?.omega ?? 0) > 200, "platter scratch rate must be heard on the pointer sample")
  fire("pointermove", pointer("pointermove", platterB, 100, 40, 2))
  assert.ok((seen.get("b")?.omega ?? 0) < -200, "reverse platter scratch must reverse immediately")
  fire("pointerup", pointer("pointerup", platterB, 100, 40, 2))
})

test("Deck B baby scratches are heard before the tap-or-drag travel threshold", () => {
  restDecks()
  platter.setTransport({ velocity: 0, rate: 10 }, "b")
  platter.snapPlatter("b", 0)
  tick()
  fire("pointerdown", pointer("pointerdown", platterB, 100, 40, 2))
  fire("pointermove", pointer("pointermove", platterB, 104, 40, 2))
  assert.equal(platter.isHeld("b"), true)
  assert.ok(Math.abs(seen.get("b")?.omega ?? 0) > 0, "a short Deck B move must already scratch")
  fire("pointerup", pointer("pointerup", platterB, 104, 40, 2))
})

test("Deck A scratch past the drag threshold is heard on that same pointer sample", () => {
  restDecks()
  platter.setTransport({ velocity: 200, rate: 10 }, "a")
  platter.snapPlatter("a", 200)
  tick()
  fire("pointerdown", pointer("pointerdown", scene, 100, 40))
  fire("pointermove", pointer("pointermove", scene, 160, 100))
  assert.equal(platter.isHeld("a"), true)
  assert.ok(Math.abs(seen.get("a")?.omega ?? 0) > 200, "Deck A scratch must be heard without waiting for a frame")
  fire("pointerup", pointer("pointerup", scene, 160, 100))
})

test("a still gap shorter than one frame keeps the last platter scratch speed", () => {
  restDecks()
  platter.setTransport({ velocity: 0, rate: 10 }, "b")
  platter.snapPlatter("b", 0)
  tick()
  fire("pointerdown", pointer("pointerdown", platterB, 100, 40, 2))
  fire("pointermove", pointer("pointermove", platterB, 160, 100, 2))
  const heard = seen.get("b")?.omega ?? 0
  assert.ok(heard > 200)
  tick(8)
  assert.equal(seen.get("b")?.held, true)
  assert.ok((seen.get("b")?.omega ?? 0) > 0, "a frame between touch samples must not mute the platter scratch")
  tick(20)
  assert.equal(seen.get("b")?.omega, 0)
  fire("pointerup", pointer("pointerup", platterB, 160, 100, 2))
})

test("held waveform scratch tracks the new rate quickly and lands cleanly on release", () => {
  const sr = 48000
  const code = workletSource()
  let Deck: any
  class Worklet {
    port = { onmessage: null as any, postMessage: (_d: unknown) => {} }
  }
  runInNewContext(code, {
    AudioWorkletProcessor: Worklet,
    sampleRate: sr,
    registerProcessor: (_: string, type: unknown) => {
      Deck = type
    }
  })
  const deck = new Deck({ processorOptions: { voices: 2 } })
  const send = (data: Record<string, unknown>) => deck.port.onmessage({ data })
  const bins = Array.from({ length: 2 }, () => [new Float32Array(QUANTUM), new Float32Array(QUANTUM)])
  const render = (a: number, b: number) => deck.process([], bins, { rate: [a], rateB: [b] })
  const tone = Float32Array.from({ length: sr * 4 }, (_, i) => Math.sin(i / 17))
  send({ voice: 0, load: tone, sr, start: 1 })
  send({ voice: 1, load: tone, sr, start: 2 })
  send({ voice: 0, scratchHold: true })
  send({ voice: 0, waveformHold: true })
  for (let i = 0; i < 8; i++) render(0, 1)
  const start = deck.v[0].pos / sr
  const other = deck.v[1].pos / sr
  const blocks = 6
  for (let i = 0; i < blocks; i++) render(2, 1)
  const advanced = deck.v[0].pos / sr - start
  const wall = (blocks * QUANTUM) / sr
  assert.ok(advanced > wall * 1.6, `held scratch lagged: advanced ${advanced} in ${wall}s at rate 2`)
  assert.ok(Math.abs(deck.v[0].r - 2) < 0.08, `held rate ${deck.v[0].r} should already sit near 2`)
  for (let i = 0; i < 4; i++) render(-2, 1)
  assert.ok(deck.v[0].pos / sr < start + advanced, "reverse scratch must pull the playhead back")
  const land = 1.5
  send({ voice: 0, waveformRelease: { seconds: land, rate: 0 } })
  for (let i = 0; i < 2; i++) render(-2, 1)
  for (let i = 0; i < 32; i++) render(0, 1)
  assert.ok(Math.abs(deck.v[0].pos / sr - land) < 0.0001, `landed at ${deck.v[0].pos / sr}`)
  assert.equal(deck.v[0].r, 0)
  assert.ok(deck.v[1].pos / sr > other + 0.05, "the other deck keeps playing through the scratch")
  assert.equal(deck.v[1].waveformHold, false)

  send({ voice: 1, slip: { on: true, divert: true, cruise: 1 } })
  send({ voice: 1, waveformHold: true })
  for (let i = 0; i < 8; i++) render(0, -1)
  const slipHead = deck.v[1].bg / sr
  const scratched = deck.v[1].pos / sr
  send({ voice: 1, waveformRelease: { seconds: null, rate: 1 } })
  send({ voice: 1, slip: { on: true, divert: false, cruise: 1 } })
  for (let i = 0; i < 2; i++) render(0, -1)
  for (let i = 0; i < 16; i++) render(0, 1)
  assert.ok(Math.abs(deck.v[1].pos / sr - scratched) > 0.02, "slip release must leave the scratched point")
  assert.ok(deck.v[1].pos / sr > slipHead - 0.01, "slip release rejoins the hidden cruise head")
})

test("held platter scratch uses the fast needle path and drops key lock", () => {
  const sr = 48000
  const code = workletSource()
  let Deck: any
  class Worklet {
    port = { onmessage: null as any, postMessage: (_d: unknown) => {} }
  }
  runInNewContext(code, {
    AudioWorkletProcessor: Worklet,
    sampleRate: sr,
    registerProcessor: (_: string, type: unknown) => {
      Deck = type
    }
  })
  const deck = new Deck({ processorOptions: { voices: 2 } })
  const send = (data: Record<string, unknown>) => deck.port.onmessage({ data })
  const bins = Array.from({ length: 2 }, () => [new Float32Array(QUANTUM), new Float32Array(QUANTUM)])
  const render = (a: number, b: number) => deck.process([], bins, { rate: [a], rateB: [b] })
  const tone = Float32Array.from({ length: sr * 4 }, (_, i) => Math.sin(i / 17))
  send({ voice: 0, load: tone, sr, start: 1 })
  send({ voice: 1, load: tone, sr, start: 2 })
  send({ voice: 0, keyLock: true })
  send({ voice: 0, scratchHold: true })
  for (let i = 0; i < 8; i++) render(1, 1)
  const start = deck.v[0].pos / sr
  const other = deck.v[1].pos / sr
  const blocks = 6
  for (let i = 0; i < blocks; i++) render(2, 1)
  const advanced = deck.v[0].pos / sr - start
  const wall = (blocks * QUANTUM) / sr
  assert.equal(deck.v[0].scratchHold, true)
  assert.equal(deck.v[0].waveformHold, false)
  assert.ok(advanced > wall * 1.6, `held platter scratch lagged: advanced ${advanced} in ${wall}s at rate 2`)
  assert.ok(Math.abs(deck.v[0].r - 2) < 0.08, `held platter rate ${deck.v[0].r} should already sit near 2`)
  for (let i = 0; i < 4; i++) render(-2, 1)
  assert.ok(deck.v[0].pos / sr < start + advanced, "reverse platter scratch must pull the playhead back")
  assert.ok(deck.v[0].kw < 0.2, `key lock blend ${deck.v[0].kw} should drop while the platter is held`)
  send({ voice: 0, scratchHold: false })
  for (let i = 0; i < 8; i++) render(1, 1)
  assert.equal(deck.v[0].scratchHold, false)
  assert.ok(deck.v[1].pos / sr > other + 0.04, "the other deck keeps playing through the platter scratch")
})
