import assert from "node:assert/strict"
import { test } from "node:test"
import { buildScene, COLORS, HEIGHT, HOURS, hourAt, renderScene, sunTimes, type Frame, type HourName } from "../src/lake-scene.ts"

const frame = (over: Partial<Frame> = {}): Frame => ({
  hour: HOURS.night, waves: 3, surf: 0.25, beam: 0.2, drift: 3, wheel: 2, sway: 0.3, sail: 0.4, aurora: 0, curtain: 4, ramp: null, low: 0, mid: 0, high: 0, heat: 0, dark: 0, ...over
})

test("every pixel of the picture has a color, at phone and desktop widths", () => {
  for (const w of [160, 195, 256, 480, 853]) {
    const s = buildScene(w)
    assert.equal(s.px.length, w * HEIGHT)
    s.px.forEach((v, i) => assert.ok(v > 0 && v < COLORS, `index ${v} at ${i % w},${Math.floor(i / w)} (${w} wide)`))
  }
})

test("only colors move: a frame never changes the picture", () => {
  const s = buildScene(240)
  const before = s.px.slice()
  const a = new Uint32Array(s.px.length), b = new Uint32Array(s.px.length)
  renderScene(s, frame(), a)
  renderScene(s, frame({ waves: 9, surf: 0.7, beam: 0.6 }), b)
  assert.deepEqual(s.px, before)
  assert.ok(a.some((v, i) => v !== b[i]))
})

test("the monitors mirror each other", () => {
  const s = buildScene(480)
  for (let y = HEIGHT - 74; y < HEIGHT - 32; y++) for (let x = 151; x < 199; x++) assert.equal(s.px[y * 480 + x], s.px[y * 480 + 479 - x], `${x},${y}`)
})

test("every hour is opaque and comes from the page's black and returns to it", () => {
  const s = buildScene(200)
  const out = new Uint32Array(s.px.length)
  for (const name of Object.keys(HOURS) as HourName[]) {
    renderScene(s, frame({ hour: HOURS[name] }), out)
    assert.ok(out.every((v) => v >>> 24 === 255))
    let top = 0
    for (let x = 0; x < s.w; x++) top = Math.max(top, out[x]! & 255, (out[x]! >> 8) & 255, (out[x]! >> 16) & 255)
    assert.ok(top < 24, `${name} starts at ${top}`)
    // And goes back into it: nothing left on the last row.
    assert.ok(out.subarray(-s.w).every((v) => v === 0xff000000), `${name} ends in black`)
  }
})

test("the waves and the surf loop without a jump, and run backward for a scratch", () => {
  const s = buildScene(200)
  const at = (o: Partial<Frame>) => {
    const out = new Uint32Array(s.px.length)
    renderScene(s, frame({ sail: 0, ...o }), out)
    return out
  }
  assert.deepEqual(at({ waves: 3 }), at({ waves: 19 }))
  assert.deepEqual(at({ waves: 3 }), at({ waves: -13 }))
  assert.deepEqual(at({ surf: 0.25 }), at({ surf: -0.75 }))
})

test("the yacht passes behind the dune and the pier, never over them", () => {
  for (const w of [195, 480, 853]) {
    const s = buildScene(w)
    // The dune, its grass, the pier and the harbor light, one run of indices.
    const shore = (v: number) => v >= 272 && v < 300
    const away = new Uint32Array(s.px.length), here = new Uint32Array(s.px.length)
    renderScene(s, frame({ sail: 0 }), away)
    for (let sail = 0; sail < 1; sail += 0.05) {
      renderScene(s, frame({ sail }), here)
      s.px.forEach((v, i) => { if (shore(v)) assert.equal(here[i], away[i], `sail ${sail.toFixed(2)} at ${i % w},${Math.floor(i / w)}`) })
    }
  }
})

test("the clock follows the sun at the lake", () => {
  const { rise, set } = sunTimes(new Date("2026-12-21T18:00:00Z"))
  // Michigan City on the solstice: up about 7:10, down about 4:21 Central.
  assert.ok(Math.abs(rise - (13 + 10 / 60)) < 0.1)
  assert.ok(Math.abs(set - (22 + 21 / 60)) < 0.1)
  assert.equal(hourAt(new Date("2026-12-22T06:00:00Z")), HOURS.night)
  assert.deepEqual(hourAt(new Date("2026-12-21T18:00:00Z")), HOURS.day)
  // A summer evening is past midnight UTC and still light.
  assert.notEqual(hourAt(new Date("2026-06-22T00:00:00Z")), HOURS.night)
})

test("each boat gets its turn, and leaves open water in between", () => {
  const s = buildScene(480)
  const empty = new Uint32Array(s.px.length), out = new Uint32Array(s.px.length)
  renderScene(s, frame({ sail: 0 }), empty)
  const seen = (sail: number) => {
    renderScene(s, frame({ sail }), out)
    return out.reduce((n, v, i) => n + (v === empty[i] ? 0 : 1), 0)
  }
  assert.equal(seen(0.5), 0)
  assert.equal(seen(0.97), 0)
  assert.ok(seen(0.12) > 100, "yacht")
  assert.ok(seen(0.205) > seen(0.3) + 50, "jet ski beside the yacht")
  assert.ok(seen(0.72) > 300, "sailboat")
})
