import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import * as platter from "../src/cd-drag.ts"

const dragSrc = readFileSync(new URL("../src/cd-drag.ts", import.meta.url), "utf8")
const engineSrc = readFileSync(new URL("../src/sound-engine.ts", import.meta.url), "utf8")
const playerSrc = readFileSync(new URL("../src/player.ts", import.meta.url), "utf8")
const djSrc = readFileSync(new URL("../src/dj.ts", import.meta.url), "utf8")

const QUANTUM = 1 << 6

const workletSource = () => {
  const code = engineSrc.split("const WORKLET = " + String.fromCharCode(96))[1]?.split(String.fromCharCode(96))[0]
  assert.ok(code)
  return code
}

const seen = new Map<string, { omega: number; held: boolean }>()
platter.setSpinListener((frame, deck) => seen.set(deck, frame))
if (typeof document === "undefined" || typeof document.querySelector !== "function") {
  Object.assign(globalThis, {
    document: {
      hidden: false,
      querySelector: () => null,
      addEventListener() {}
    }
  })
}
if (typeof matchMedia !== "function") {
  Object.assign(globalThis, {
    matchMedia: () => ({ matches: false, addEventListener() {} })
  })
}

const windDown = { velocity: 0, rate: 2.2, decel: 170 }
const windUp = { velocity: 200, rate: 5.5 }

test("pause brake starts on the transport change, before the next frame", () => {
  platter.setTransport(windUp, "a")
  platter.snapPlatter("a", 200)
  platter.setTransport(windUp, "b")
  platter.snapPlatter("b", 200)
  const beforeA = platter.platterVelocity("a")
  const beforeB = platter.platterVelocity("b")
  assert.ok(beforeA > 190, `deck A cruise ${beforeA}`)
  assert.ok(beforeB > 190, `deck B cruise ${beforeB}`)
  platter.setTransport(windDown, "a")
  platter.setTransport(windDown, "b")
  assert.ok(platter.platterVelocity("a") < beforeA - 1, `deck A brake waited: ${platter.platterVelocity("a")}`)
  assert.ok(platter.platterVelocity("b") < beforeB - 1, `deck B brake waited: ${platter.platterVelocity("b")}`)
  assert.ok((seen.get("a")?.omega ?? 200) < beforeA - 1, "deck A audio rate must drop on pause")
  assert.ok((seen.get("b")?.omega ?? 200) < beforeB - 1, "deck B audio rate must drop on pause")
})

test("play spin-up starts on the transport change, before the next frame", () => {
  platter.setTransport(windDown, "a")
  platter.snapPlatter("a", 0)
  platter.setTransport(windDown, "b")
  platter.snapPlatter("b", 0)
  platter.setTransport(windUp, "a")
  platter.setTransport(windUp, "b")
  assert.ok(platter.platterVelocity("a") > 4, `deck A spin-up waited: ${platter.platterVelocity("a")}`)
  assert.ok(platter.platterVelocity("b") > 4, `deck B spin-up waited: ${platter.platterVelocity("b")}`)
  assert.ok((seen.get("a")?.omega ?? 0) > 4, "deck A audio rate must rise on play")
  assert.ok((seen.get("b")?.omega ?? 0) > 4, "deck B audio rate must rise on play")
  assert.equal(platter.isSpinningUp("a"), true)
  assert.equal(platter.isSpinningUp("b"), true)
})

test("spin-up keeps winding after the first kick instead of jumping to cruise", () => {
  platter.setTransport(windDown, "a")
  platter.snapPlatter("a", 0)
  platter.setTransport(windUp, "a")
  const kicked = platter.platterVelocity("a")
  assert.ok(kicked > 4 && kicked < 80, `kick should start the ramp, not skip it: ${kicked}`)
  platter.setTransport(windDown, "b")
  platter.snapPlatter("b", 0)
  platter.setTransport(windUp, "b")
  const kickedB = platter.platterVelocity("b")
  assert.ok(kickedB > 4 && kickedB < 80, `deck B kick should start the ramp: ${kickedB}`)
})

test("play and pause fire on pointerdown, with keyboard still on click", () => {
  assert.match(playerSrc, /addEventListener\("pointerdown"[\s\S]*\.cd-play,\.deck-play/)
  assert.match(playerSrc, /if \(e\.detail === 0\) playDeck\(btn\.dataset\.deck === "b" \? "b" : "a"\)/)
  assert.match(djSrc, /addEventListener\("pointerdown"[\s\S]*\.dj-play/)
  assert.match(djSrc, /if \(e\.detail === 0\) playDeck\(getActive\(\)\)/)
  assert.match(playerSrc, /vinyl = live && st\.mode === "playing" && isSpinningUp\(d\)/)
  assert.match(dragSrc, /if \(assignTransport\(deck, t\)\) kickTransport\(deck\)/)
  assert.match(dragSrc, /export const setPairedTransport/)
})

test("miniplayer play fires on pointerup, queues decode, and keyboard stays on click", () => {
  assert.match(playerSrc, /addEventListener\("pointerup"[\s\S]*\.mini-sound/)
  assert.match(playerSrc, /if \(miniSwipeBlocksClick\(\)\) return/)
  assert.match(playerSrc, /if \(e\.detail === 0\) toggleMiniSound\(\)/)
  assert.match(playerSrc, /playArm\[d\] = true/)
  assert.match(playerSrc, /export const isPlayPending/)
  assert.doesNotMatch(playerSrc, /if \(st\.loading\) return\n  gesture\(\)/)
})

const makeDeck = () => {
  const sr = 44100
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
  const sine = new Float32Array(sr * 2)
  for (let i = 0; i < sine.length; i++) sine[i] = Math.sin((2 * Math.PI * 440 * i) / sr)
  send({ load: sine, sr, voice: 0 })
  send({ load: sine, sr, voice: 1 })
  const render = (blocks: number, rate: number, voice = 0) => {
    const out = new Float32Array(blocks * QUANTUM)
    for (let b = 0; b < blocks; b++) {
      const a = new Float32Array(QUANTUM)
      const bBuf = new Float32Array(QUANTUM)
      deck.process([], [[a], [bBuf]], { rate: [voice === 0 ? rate : 1], rateB: [voice === 1 ? rate : 1] })
      out.set(voice === 0 ? a : bBuf, b * QUANTUM)
    }
    return out
  }
  const rms = (buf: Float32Array) => {
    let s = 0
    for (let i = 0; i < buf.length; i++) s += buf[i]! * buf[i]!
    return Math.sqrt(s / buf.length)
  }
  return { sr, send, render, rms, deck }
}

const pitchHz = (buf: Float32Array, sr: number) => {
  let crosses = 0
  for (let i = 1; i < buf.length; i++) {
    if ((buf[i - 1]! < 0 && buf[i]! >= 0) || (buf[i - 1]! >= 0 && buf[i]! < 0)) crosses++
  }
  return (crosses * sr) / (2 * buf.length)
}

test("spin-up keeps needle pitch through the wind-up instead of locking early", () => {
  const { sr, send, render } = makeDeck()
  send({ keyLock: true, voice: 0 })
  send({ slip: { vinyl: true }, voice: 0 })
  send({ keyLock: true, voice: 1 })
  send({ slip: { vinyl: true }, voice: 1 })
  render(40, 0.7, 0)
  render(40, 0.7, 1)
  const needleA = pitchHz(render(30, 0.7, 0), sr)
  const needleB = pitchHz(render(30, 0.7, 1), sr)
  assert.ok(needleA > 270 && needleA < 350, `deck A spin-up pitch ${needleA}`)
  assert.ok(needleB > 270 && needleB < 350, `deck B spin-up pitch ${needleB}`)
  send({ slip: { vinyl: false }, voice: 0 })
  render(50, 0.7, 0)
  const locked = pitchHz(render(30, 0.7, 0), sr)
  assert.ok(locked > 400 && locked < 490, `after spin-up key lock pitch ${locked}`)
})

test("spin-up stays audible at low rate while spin-down still fades near stop", () => {
  const risingDeck = makeDeck()
  risingDeck.send({ slip: { vinyl: true }, voice: 0 })
  risingDeck.render(8, 0, 0)
  risingDeck.render(40, 0.05, 0)
  const rising = risingDeck.rms(risingDeck.render(20, 0.05, 0))
  const fallingDeck = makeDeck()
  fallingDeck.render(20, 0.4, 0)
  fallingDeck.render(40, 0.05, 0)
  const falling = fallingDeck.rms(fallingDeck.render(20, 0.05, 0))
  const cruise = fallingDeck.rms(fallingDeck.render(20, 1, 0))
  assert.ok(rising > falling * 1.4, `spin-up rms ${rising} should beat faded spin-down ${falling}`)
  assert.ok(falling < cruise * 0.7, `spin-down near stop should still fade: ${falling} vs ${cruise}`)
})

test("worklet spin-up path covers both decks and stem reads", () => {
  const code = workletSource()
  assert.match(code, /if \(d\.slip\.vinyl !== undefined\) one\.vinyl = !!d\.slip\.vinyl/)
  assert.match(code, /const klOk = \(v\.kl \|\| shifted\) && !v\.vinyl && !scratching && r > 0\.45 && r < 2/)
  assert.match(code, /const rising = v\.vinyl \|\| tgt > v\.r/)
  assert.match(engineSrc, /vinyl\?: boolean/)
})
