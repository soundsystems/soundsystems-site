import assert from "node:assert/strict"
import { test } from "node:test"
import {
  COLOR_FLASH_NAME,
  COLOR_HOLD_MS,
  holdReached,
  nextColorModel
} from "../src/color-model.ts"
import {
  COLOR_VOICES,
  applyColorSatModel,
  colorSatCurveFor,
  colorSmallSignalGain
} from "../src/master-color.ts"

test("lock hold cycles lem then urei then boz", () => {
  assert.equal(nextColorModel("lem"), "urei")
  assert.equal(nextColorModel("urei"), "boz")
  assert.equal(nextColorModel("boz"), "lem")
})

test("a press shorter than the hold window stays a tap", () => {
  assert.equal(COLOR_HOLD_MS, 666)
  assert.equal(holdReached(665), false)
  assert.equal(holdReached(666), true)
  assert.equal(holdReached(700), true)
})

test("flash names stay lowercase and name the three models", () => {
  assert.equal(COLOR_FLASH_NAME.lem, "lem dm 82")
  assert.equal(COLOR_FLASH_NAME.urei, "urei 1620")
  assert.equal(COLOR_FLASH_NAME.boz, "bozak")
})

test("urei and boz saturator curves are monotonic", () => {
  for (const model of ["urei", "boz"] as const) {
    const curve = colorSatCurveFor(model)
    for (let i = 1; i < curve.length; i++) {
      assert.ok(curve[i]! >= curve[i - 1]! - 1e-7, `${model} curve dipped at ${i}`)
    }
    let prev = applyColorSatModel(-1.5, model)
    for (let x = -1.49; x <= 1.5; x += 0.01) {
      const y = applyColorSatModel(x, model)
      assert.ok(y >= prev - 1e-7, `${model} not monotonic at ${x}`)
      prev = y
    }
  }
})

const SR = 48000

const shelf = (type: "low" | "high", freq: number, gainDb: number, q: number) => {
  const A = 10 ** (gainDb / 40)
  const w = (2 * Math.PI * freq) / SR
  const cos = Math.cos(w)
  const sin = Math.sin(w)
  const alpha = sin / (2 * q)
  const two = 2 * Math.sqrt(A) * alpha
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number
  if (type === "low") {
    b0 = A * ((A + 1) - (A - 1) * cos + two)
    b1 = 2 * A * ((A - 1) - (A + 1) * cos)
    b2 = A * ((A + 1) - (A - 1) * cos - two)
    a0 = (A + 1) + (A - 1) * cos + two
    a1 = -2 * ((A - 1) + (A + 1) * cos)
    a2 = (A + 1) + (A - 1) * cos - two
  } else {
    b0 = A * ((A + 1) + (A - 1) * cos + two)
    b1 = -2 * A * ((A - 1) + (A + 1) * cos)
    b2 = A * ((A + 1) + (A - 1) * cos - two)
    a0 = (A + 1) - (A - 1) * cos + two
    a1 = 2 * ((A - 1) - (A + 1) * cos)
    a2 = (A + 1) - (A - 1) * cos - two
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 }
}

const runShelf = (x: Float64Array, c: ReturnType<typeof shelf>) => {
  const y = new Float64Array(x.length)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) {
    const v = c.b0 * x[i]! + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2
    y[i] = v
    x2 = x1
    x1 = x[i]!
    y2 = y1
    y1 = v
  }
  return y
}

const renderVoice = (model: "lem" | "urei" | "boz", input: Float64Array) => {
  const voice = COLOR_VOICES[model]
  let y = runShelf(input, shelf("low", voice.lowHz, voice.lowDb, voice.lowQ))
  y = runShelf(y, shelf("high", voice.highHz, voice.highDb, voice.highQ))
  const out = new Float64Array(y.length)
  for (let i = 0; i < y.length; i++) out[i] = applyColorSatModel(y[i]!, model) * voice.makeup
  return out
}

const rms = (x: Float64Array) => {
  let e = 0
  for (let i = 800; i < x.length; i++) e += x[i]! * x[i]!
  return Math.sqrt(e / (x.length - 800))
}

test("urei and boz stay within 0.3 dB of lem on a fixed program-like buffer", () => {
  const input = new Float64Array(SR)
  let seed = 1
  for (let i = 0; i < input.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0
    const t = i / SR
    const bass = 0.22 * Math.sin(2 * Math.PI * 55 * t)
    const mid = 0.08 * Math.sin(2 * Math.PI * 220 * t)
    const hat = ((seed / 0xffffffff) * 2 - 1) * 0.03
    input[i] = bass + mid + hat
  }
  const lem = rms(renderVoice("lem", input))
  for (const model of ["urei", "boz"] as const) {
    const delta = Math.abs(20 * Math.log10(rms(renderVoice(model, input)) / lem))
    assert.ok(delta <= 0.3, `${model} loudness delta ${delta} dB`)
  }
  assert.ok(colorSmallSignalGain("lem") > 0.9)
})
