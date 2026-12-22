import assert from "node:assert/strict"
import { test } from "node:test"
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
