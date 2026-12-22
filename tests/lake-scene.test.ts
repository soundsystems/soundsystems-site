import assert from "node:assert/strict"
import { test } from "node:test"
import { beach } from "../src/lake-beach.ts"
import { raft } from "../src/lake-raft.ts"
import { buildScene, COLORS, HEIGHT, HOURS, hourAt, renderScene, sunsetBearing, sunTimes, type Frame, type HourName } from "../src/lake-scene.ts"

const frame = (over: Partial<Frame> = {}): Frame => ({
  hour: HOURS.night, waves: 3, surf: 0.25, beam: 0.2, drift: 3, wheel: 2, sway: 0.3, sail: 0.4, aurora: 0, curtain: 4, ramp: null, low: 0, mid: 0, high: 0, heat: 0, dark: 0, ...over
})

test("every pixel of the picture has a color, at phone and desktop widths", () => {
  for (const place of [raft, beach]) for (const w of [160, 195, 256, 480, 853]) {
    const s = buildScene(w, place)
    assert.equal(s.px.length, w * HEIGHT)
    s.px.forEach((v, i) => assert.ok(v > 0 && v < COLORS, `index ${v} at ${i % w},${Math.floor(i / w)} (${w} wide)`))
  }
})

test("only colors move: a frame never changes the picture", () => {
  const s = buildScene(240, raft)
  const before = s.px.slice()
  const a = new Uint32Array(s.px.length), b = new Uint32Array(s.px.length)
  renderScene(s, frame(), a)
  renderScene(s, frame({ waves: 9, surf: 0.7, beam: 0.6 }), b)
  assert.deepEqual(s.px, before)
  assert.ok(a.some((v, i) => v !== b[i]))
})

test("the monitors mirror each other", () => {
  const s = buildScene(480, raft)
  for (let y = HEIGHT - 80; y < HEIGHT - 39; y++) for (let x = 151; x < 199; x++) assert.equal(s.px[y * 480 + x], s.px[y * 480 + 479 - x], `${x},${y}`)
})

test("every hour is opaque and comes from the page's black and returns to it", () => {
  for (const place of [raft, beach]) {
  const s = buildScene(200, place)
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
  }
})

test("the waves and the surf loop without a jump, and run backward for a scratch", () => {
  const s = buildScene(200, raft)
  const at = (o: Partial<Frame>) => {
    const out = new Uint32Array(s.px.length)
    renderScene(s, frame({ sail: 0, ...o }), out)
    return out
  }
  assert.deepEqual(at({ waves: 3 }), at({ waves: 19 }))
  assert.deepEqual(at({ waves: 3 }), at({ waves: -13 }))
  assert.deepEqual(at({ surf: 0.25 }), at({ surf: -0.75 }))
})

test("boats pass behind the raft and the float, never over them", () => {
  for (const w of [195, 480, 853]) {
    const s = buildScene(w, raft)
    const away = new Uint32Array(s.px.length), here = new Uint32Array(s.px.length)
    renderScene(s, frame({ sail: 0 }), away)
    for (let sail = 0; sail < 1; sail += 0.05) {
      renderScene(s, frame({ sail }), here)
      s.px.forEach((_, i) => { if (s.before[i] === 255) assert.equal(here[i], away[i], `sail ${sail.toFixed(2)} at ${i % w},${Math.floor(i / w)}`) })
    }
  }
})

test("the sun goes down behind the city, not over the lake", () => {
  const s = buildScene(480, raft)
  const out = new Uint32Array(s.px.length)
  renderScene(s, frame({ hour: HOURS.sunset, sail: 0 }), out)
  // The brightest patch of sky, by column.
  const red = (x: number) => { let n = 0; for (let y = 60; y < 90; y++) n += (out[y * 480 + x]! & 255) + ((out[y * 480 + x]! >> 8) & 255); return n }
  let best = 0
  for (let x = 1; x < 480; x++) if (red(x) > red(best)) best = x
  assert.ok(best > 300 && best < 380, `at ${best}`)
})

test("the lake climbs the raft on the kick, and rings run out with the beat", () => {
  const s = buildScene(480, raft)
  const at = (o: Partial<Frame>) => {
    const out = new Uint32Array(s.px.length)
    renderScene(s, frame({ sail: 0, aurora: 1, ...o }), out)
    return out
  }
  const moved = (a: Uint32Array, b: Uint32Array, y0: number, y1: number, x0: number, x1: number) => {
    let n = 0
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (a[y * 480 + x] !== b[y * 480 + x]) n++
    return n
  }
  assert.ok(moved(at({}), at({ low: 1 }), 216, 223, 130, 350) > 200, "the barrels go under")
  assert.ok(moved(at({ sway: 0.2 }), at({ sway: 0.9 }), 185, 215, 90, 150) > 60, "rings")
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
  const s = buildScene(480, raft)
  const empty = new Uint32Array(s.px.length), out = new Uint32Array(s.px.length)
  renderScene(s, frame({ sail: 0 }), empty)
  const seen = (sail: number) => {
    renderScene(s, frame({ sail }), out)
    return out.reduce((n, v, i) => n + (v === empty[i] ? 0 : 1), 0)
  }
  assert.equal(seen(0.4), 0)
  assert.equal(seen(0.74), 0)
  assert.equal(seen(0.99), 0)
  assert.ok(seen(0.12) > 1000, "party boat")
  assert.ok(seen(0.2) > seen(0.24) + 50, "jet ski beside the party boat")
  assert.ok(seen(0.55) > 100, "yacht")
  assert.ok(seen(0.84) > 300, "sailboat")
})

test("the party only starts with the music, and dances on the beat", () => {
  const s = buildScene(480, raft)
  const at = (o: Partial<Frame>) => {
    const out = new Uint32Array(s.px.length)
    renderScene(s, frame({ sail: 0.19, sway: 0, ...o }), out)
    return out
  }
  // The lower deck, which nothing shows through. The boat is mid-lake here.
  const moved = (a: Uint32Array, b: Uint32Array) => {
    let n = 0
    for (let y = 117; y < 124; y++) for (let x = 232; x < 286; x++) if (a[y * 480 + x] !== b[y * 480 + x]) n++
    return n
  }
  assert.ok(moved(at({ aurora: 1 }), at({ aurora: 1, sway: 1 })) > 60, "dancing")
  assert.ok(moved(at({ aurora: 1, low: 0 }), at({ aurora: 1, low: 1 })) > 60, "on the kick")
  assert.equal(moved(at({}), at({ low: 1, mid: 1, high: 1 })), 0, "standing about")
})

test("on the beach, near boats pass in front of the pier and far ones behind it", () => {
  for (const w of [195, 480]) {
    const s = buildScene(w, beach)
    assert.ok(s.before.some((v) => v > 8 && v < 24), "the pier stands in the water")
    const away = new Uint32Array(s.px.length), here = new Uint32Array(s.px.length)
    renderScene(s, frame({ sail: 0 }), away)
    for (let sail = 0.42; sail < 0.72; sail += 0.02) {
      renderScene(s, frame({ sail }), here) // the yacht, 8 rows out
      s.px.forEach((_, i) => { if (s.before[i]! >= 8) assert.equal(here[i], away[i], `sail ${sail.toFixed(2)}`) })
    }
  }
})

test("the sun goes down behind the dune in December and the city in late August", () => {
  const at = (day: string) => sunsetBearing(new Date(`${day}T18:00:00Z`))
  assert.ok(Math.abs(at("2026-12-21") - 238) < 1)
  assert.ok(Math.abs(at("2026-06-21") - 302.5) < 1)
  assert.ok(at("2026-08-23") > 284 && at("2026-08-23") < 287.5)
  const w = 480, x = (day: string) => beach.view(w, at(day)).sunX
  const willis = beach.view(w, 285.5).sunX, hancock = beach.view(w, 287.7).sunX
  assert.ok(x("2026-12-21") < w * 0.32 && x("2026-08-23") > willis - 30 && x("2026-08-23") < hancock)
})

test("surf runs up the sand and drains, without a jump", () => {
  const s = buildScene(480, beach)
  const at = (surf: number) => {
    const out = new Uint32Array(s.px.length)
    renderScene(s, frame({ sail: 0, surf }), out)
    return out
  }
  assert.notDeepEqual(at(0.1), at(0.4))
  assert.deepEqual(at(0.25), at(1.25))
})
