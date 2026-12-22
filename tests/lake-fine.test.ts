import assert from "node:assert/strict"
import { test } from "node:test"
import { buildFine, OPEN } from "../src/lake-fine.ts"
import { buildScene, COLORS, HEIGHT, HORIZON } from "../src/lake-scene.ts"

test("the fine picture uses the same palette, at every size", () => {
  for (const [cols, k] of [[195, 3], [480, 2]] as const) {
    const f = buildFine(cols, k, buildScene(cols).screens)
    assert.equal(f.px.length, cols * k * HEIGHT * k)
    assert.equal(f.light.length, cols * k * HORIZON * k)
    assert.ok(f.px.every((v) => (v & 511) > 0 && (v & 511) < COLORS))
    // Boats sail in front of the lake and the city, behind the raft.
    assert.ok(f.px[(HORIZON + 10) * k * cols * k + 5]! & OPEN)
    assert.ok(!(f.px[(HEIGHT - 26) * k * cols * k + (cols * k) / 2 | 0]! & OPEN))
  }
})
