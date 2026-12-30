import assert from "node:assert/strict"
import { test } from "node:test"
import {
  COLOR_MAKEUP,
  LIM_CEIL,
  applyColorSat,
  applySoftClip,
  colorSat,
  colorSatCurve,
  lookupCurve,
  softClipCurve
} from "../src/master-color.ts"

const SR = 48000
const N = 48000
const F0 = 1000

const sine = (amp: number) => {
  const x = new Float64Array(N)
  for (let i = 0; i < N; i++) x[i] = amp * Math.sin((2 * Math.PI * F0 * i) / SR)
  return x
}

const goertzel = (buf: ArrayLike<number>, freq: number) => {
  const w = (2 * Math.PI * freq) / SR
  const c = 2 * Math.cos(w)
  let s0 = 0
  let s1 = 0
  let s2 = 0
  for (let i = 0; i < buf.length; i++) {
    s0 = buf[i]! + c * s1 - s2
    s2 = s1
    s1 = s0
  }
  const re = s1 - s2 * Math.cos(w)
  const im = s2 * Math.sin(w)
  return Math.hypot(re, im) * (2 / buf.length)
}

const harmonics = (buf: ArrayLike<number>) => {
  const h1 = goertzel(buf, F0)
  const hs = [2, 3, 4, 5, 6, 7].map((k) => goertzel(buf, F0 * k))
  const thd = Math.sqrt(hs.reduce((s, h) => s + h * h, 0)) / h1
  return { h1, h2: hs[0]! / h1, h3: hs[1]! / h1, thd }
}

const render = (amp: number, fn: (x: number) => number) => {
  const x = sine(amp)
  const y = new Float64Array(N)
  for (let i = 0; i < N; i++) y[i] = fn(x[i]!)
  return y
}

test("limiter curve is monotonic and never exceeds the -0.5 dBFS ceiling", () => {
  const curve = softClipCurve()
  for (let i = 1; i < curve.length; i++) {
    assert.ok(curve[i]! >= curve[i - 1]! - 1e-7, `curve dipped at ${i}`)
    assert.ok(Math.abs(curve[i]!) <= LIM_CEIL + 1e-6)
  }
  assert.ok(Math.abs(curve[0]!) <= LIM_CEIL + 1e-6)
  for (let x = -4; x <= 4; x += 0.01) {
    const y = applySoftClip(x, curve)
    assert.ok(Math.abs(y) <= LIM_CEIL + 1e-6, `ceiling broken at ${x}: ${y}`)
  }
  let prev = applySoftClip(-4, curve)
  for (let x = -3.99; x <= 4; x += 0.01) {
    const y = applySoftClip(x, curve)
    assert.ok(y >= prev - 1e-7, `limiter not monotonic at ${x}`)
    prev = y
  }
})

test("limiter stays linear below the knee and holds full-scale peaks under the ceiling", () => {
  const knee = 0.75
  assert.ok(Math.abs(applySoftClip(0.5) - 0.5) < 2e-3)
  assert.ok(Math.abs(applySoftClip(knee) - knee) < 3e-3)
  const hot = applySoftClip(2)
  assert.ok(hot <= LIM_CEIL + 1e-6)
  assert.ok(hot > 0.9)
})

test("color saturator curve is monotonic", () => {
  const curve = colorSatCurve()
  for (let i = 1; i < curve.length; i++) {
    assert.ok(curve[i]! >= curve[i - 1]! - 1e-7, `color curve dipped at ${i}`)
  }
  let prev = applyColorSat(-2, curve)
  for (let x = -1.99; x <= 2; x += 0.01) {
    const y = applyColorSat(x, curve)
    assert.ok(y >= prev - 1e-7, `color not monotonic at ${x}`)
    prev = y
  }
})

test("color saturator is near unity for small signals", () => {
  const eps = 1e-4
  const g = (colorSat(eps) - colorSat(-eps)) / (2 * eps)
  assert.ok(Math.abs(g - 1) < 1e-6, `small-signal gain ${g}`)
  const y = applyColorSat(0.01)
  assert.ok(Math.abs(y / 0.01 - 1) < 0.01, `table gain ${y / 0.01}`)
  assert.ok(Math.abs(COLOR_MAKEUP - 1) < 0.05)
})

test("color saturator THD stays at or under 0.3% for a -13 dBFS sine", () => {
  const amp = 10 ** (-13 / 20)
  const curve = colorSatCurve()
  const y = render(amp, (x) => applyColorSat(x, curve))
  const h = harmonics(y)
  assert.ok(h.thd <= 0.003, `THD ${(h.thd * 100).toFixed(3)}%`)
  const dry = harmonics(render(amp, (x) => x))
  assert.ok(dry.thd < 1e-4)
})

test("color saturator is asymmetric and puts 2nd harmonic ahead of 3rd at -13 dBFS", () => {
  assert.ok(Math.abs(colorSat(0.5) + colorSat(-0.5)) > 0.01)
  assert.ok(colorSat(0.5) !== -colorSat(-0.5))
  const amp = 10 ** (-13 / 20)
  const curve = colorSatCurve()
  const h = harmonics(render(amp, (x) => applyColorSat(x, curve)))
  assert.ok(h.h2 > h.h3, `h2 ${h.h2} h3 ${h.h3}`)
  assert.ok(h.h2 > 0.001, `2nd harmonic too small: ${h.h2}`)
})

test("color saturator THD rises as the sine is driven from -13 dBFS toward 0 dBFS", () => {
  const curve = colorSatCurve()
  const quiet = harmonics(render(10 ** (-13 / 20), (x) => applyColorSat(x, curve)))
  const loud = harmonics(render(1, (x) => applyColorSat(x, curve)))
  assert.ok(loud.thd > quiet.thd * 3, `quiet ${quiet.thd} loud ${loud.thd}`)
})

test("WaveShaper lookup clamps outside -1..1", () => {
  const curve = colorSatCurve()
  assert.equal(lookupCurve(curve, -2), curve[0])
  assert.equal(lookupCurve(curve, 2), curve[curve.length - 1])
})
