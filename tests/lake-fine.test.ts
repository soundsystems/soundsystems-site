import assert from "node:assert/strict"
import { test } from "node:test"
import { fit } from "../src/lake-detail.ts"
import { buildFine, NEAR, OPEN } from "../src/lake-fine.ts"
import { buildScene, COLORS, HEIGHT, HORIZON, WATER } from "../src/lake-scene.ts"

test("the fine picture uses the same palette, at every size", () => {
  for (const [cols, k] of [[195, 3], [480, 2]] as const) {
    const f = buildFine(cols, k, buildScene(cols).screens)
    assert.equal(f.px.length, cols * k * HEIGHT * k)
    assert.equal(f.light.length, cols * k * HORIZON * k)
    assert.ok(f.px.every((v) => (v & 511) > 0 && (v & 511) < COLORS))
    // Boats sail on water, and pass in front of what stands behind them.
    assert.ok(f.px.every((v) => !(v & OPEN) || (v & 511) >= WATER - 8))
    assert.ok(f.px.some((v) => (v >> NEAR) & 31))
  }
})

test("retina screens get sixteen times the pixels, others nine", () => {
  const gpu = { most: 99, evens: true, limit: Infinity }, cpu = { most: 3, evens: false, limit: Infinity }
  assert.equal(fit(3, 1, gpu), 3) // an ordinary monitor: every pixel it has
  assert.equal(fit(4, 1, gpu), 4) // a very wide one
  assert.equal(fit(4, 2, gpu), 4) // 2x phone
  assert.equal(fit(6, 3, gpu), 4) // 3x phone
  assert.equal(fit(6, 2, gpu), 4) // 2x laptop
  assert.equal(fit(6, 3, { ...gpu, limit: 3 }), 3) // too slow for sixteen
  assert.equal(fit(6, 3, { ...gpu, limit: 1 }), 1) // too slow for nine
  // Without a GPU, only whole numbers of screen pixels.
  assert.equal(fit(6, 3, cpu), 3)
  assert.equal(fit(4, 2, cpu), 2)
  assert.equal(fit(3, 1, cpu), 3)
})
