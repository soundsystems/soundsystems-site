import assert from "node:assert/strict"
import { test } from "node:test"
import {
  arcPathD,
  arcSweepDeg,
  estimateEmWidth,
  fitServiceItems,
  halfLines,
  quadsOverlap,
  radiusForSweep,
  sideArcPathD
} from "../src/cd-arc.ts"

test("top arc runs left to right over the top of the circle", () => {
  assert.equal(arcPathD(40, "top", 40, 40), "M 0 40 A 40 40 0 0 1 80 40")
  assert.equal(arcPathD(50, "top"), "M 0 50 A 50 50 0 0 1 100 50")
})

test("side marks curve through 3 and 9 and read upright-ish", () => {
  const right = sideArcPathD(50, "right", 50, 50, 48)
  const left = sideArcPathD(50, "left", 50, 50, 48)
  assert.match(right, /^M /)
  assert.match(left, /^M /)
  const rightStartY = Number(right.split(" ")[2])
  const leftStartY = Number(left.split(" ")[2])
  assert.ok(rightStartY < 50)
  assert.ok(leftStartY > 50)
})

test("a wider top arc still starts on the left and ends on the right", () => {
  const wide = arcPathD(50, "top", 50, 50, 220)
  assert.match(wide, /^M /)
  assert.match(wide, /A 50 50 0 1 1 /)
})

test("service lines keep their wording and reading order", () => {
  assert.deepEqual(
    fitServiceItems(["Product strategy", "UX and UI design", "Design systems", "Design advisory"]),
    ["Product strategy", "UX and UI design", "Design systems", "Design advisory"]
  )
  const commerce = fitServiceItems([
    "Storefront operations",
    "Conversion optimization",
    "Inventory and fulfillment integrations"
  ])
  assert.deepEqual(commerce, [
    "Storefront operations",
    "Conversion optimization",
    "Inventory and fulfillment",
    "integrations"
  ])
  assert.equal(commerce.join(" "), "Storefront operations Conversion optimization Inventory and fulfillment integrations")
})

test("a half lists the side label, then the group, then its items", () => {
  assert.deepEqual(
    halfLines("side a", "Product & Design", ["Product strategy"]).map((line) => line.text),
    ["side a", "Product & Design", "Product strategy"]
  )
  assert.deepEqual(
    halfLines(null, "Engineering", ["Web apps"]).map((line) => line.kind),
    ["name", "item"]
  )
})

test("radius grows until a line stays within a modest sweep", () => {
  const width = estimateEmWidth("Inventory and fulfillment") * 14.4
  const radius = radiusForSweep(width, 100)
  assert.ok(arcSweepDeg(width, radius) <= 100.01)
  assert.ok(arcSweepDeg(width, radius - 1) > 100)
})

test("rotated glyph quads on neighboring rings stay apart", () => {
  const upper = [[0, 0], [10, 2], [9, 8], [-1, 6]] as const
  const lower = [[0, 14], [10, 16], [9, 22], [-1, 20]] as const
  const crossed = [[4, 4], [14, 6], [13, 11], [3, 9]] as const
  assert.equal(quadsOverlap(upper, lower), false)
  assert.equal(quadsOverlap(upper, crossed), true)
})

test("short label lines already fit a modest sweep on the original rings", () => {
  const width = estimateEmWidth("Design advisory") * 14.4
  assert.ok(arcSweepDeg(width, 58) < 110)
  assert.ok(estimateEmWidth("UX and UI design") < estimateEmWidth("iOS and Android apps"))
})
