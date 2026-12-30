import assert from "node:assert/strict"
import { test } from "node:test"
import {
  arcCapacityEm,
  arcDropEm,
  arcLength,
  arcPathD,
  arcSweepDeg,
  estimateEmWidth,
  fitServiceItems,
  lineFitsArc,
  topItemRadiusEm,
  wrapArcLine
} from "../src/cd-arc.ts"

test("top arc runs left to right over the top of the circle", () => {
  assert.equal(arcPathD(40, "top", 40, 40), "M 0 40 A 40 40 0 0 1 80 40")
  assert.equal(arcPathD(50, "top"), "M 0 50 A 50 50 0 0 1 100 50")
})

test("bottom arc runs left to right under the bottom of the circle", () => {
  assert.equal(arcPathD(40, "bottom", 40, 40), "M 0 40 A 40 40 0 0 0 80 40")
  assert.equal(arcPathD(25, "bottom", 50, 50), "M 25 50 A 25 25 0 0 0 75 50")
})

test("arc length is the semicircle pi times radius", () => {
  assert.equal(arcLength(0), 0)
  assert.ok(Math.abs(arcLength(50) - Math.PI * 50) < 1e-9)
  assert.ok(arcCapacityEm(4) < arcLength(4))
})

test("short lines stay on one arc and keep their wording", () => {
  assert.deepEqual(wrapArcLine("Design systems", 20), ["Design systems"])
  assert.deepEqual(wrapArcLine("Tour & Party DJ", 20), ["Tour & Party DJ"])
  assert.deepEqual(wrapArcLine("Product & Design", 20, true), ["Product & Design"])
})

test("a line longer than its arc wraps on spaces without changing words", () => {
  const text = "Inventory and fulfillment integrations"
  const wrapped = wrapArcLine(text, 13)
  assert.ok(wrapped.length > 1)
  assert.equal(wrapped.join(" "), text)
  for (const line of wrapped) {
    assert.ok(estimateEmWidth(line) <= 13 || line.split(" ").length === 1)
  }
})

test("a single long token is left intact", () => {
  assert.deepEqual(wrapArcLine("Supercalifragilistic", 4), ["Supercalifragilistic"])
})

test("a long commerce line wraps until its ends stay on their own ring", () => {
  const source = [
    "Storefront operations",
    "Conversion optimization",
    "Inventory and fulfillment integrations"
  ]
  const fitted = fitServiceItems(source)
  assert.equal(fitted.join(" "), source.join(" "))
  assert.deepEqual(fitted, [
    "Storefront operations",
    "Conversion optimization",
    "Inventory and fulfillment",
    "integrations"
  ])
})

test("side A service lines stay intact", () => {
  assert.deepEqual(
    fitServiceItems(["Product strategy", "UX and UI design", "Design systems", "Design advisory"]),
    ["Product strategy", "UX and UI design", "Design systems", "Design advisory"]
  )
  assert.deepEqual(
    fitServiceItems(["Web apps", "iOS and Android apps", "APIs and backends", "Audio engineering"]),
    ["Web apps", "iOS and Android apps", "APIs and backends", "Audio engineering"]
  )
})

test("short lines keep a semicircle and a long line gets a wider sweep", () => {
  assert.equal(arcSweepDeg(6, 4), 180)
  assert.ok(arcSweepDeg(17, 3.6) > 180)
  const wide = arcPathD(50, "top", 50, 50, 220)
  assert.match(wide, /A 50 50 0 1 1 /)
})
