import assert from "node:assert/strict"
import { test } from "node:test"
import { beach } from "../src/lake-beach.ts"
import { buildFine } from "../src/lake-fine.ts"
import { NEAR, OPEN } from "../src/lake-view.ts"
import { raft } from "../src/lake-raft.ts"
import { buildScene, COLORS, HEIGHT, HORIZON } from "../src/lake-scene.ts"

test("the fine picture uses the same palette, at every size", () => {
  for (const place of [raft, beach]) for (const [cols, k] of [[195, 3], [480, 2]] as const) {
    const f = buildFine(place, { cols, k, screens: buildScene(cols, place).screens, bearing: 286 })
    assert.doesNotThrow(() => structuredClone(f)) // it is drawn in a worker, and has to get out of there
    assert.equal(f.px.length, cols * k * HEIGHT * k)
    assert.equal(f.light.length, cols * k * HORIZON * k)
    assert.ok(f.px.every((v) => (v & 511) > 0 && (v & 511) < COLORS))
    // Boats sail in front of the lake and the city, behind the rig.
    assert.ok(f.px[(HORIZON + 14) * k * cols * k + cols * k - 5]! & OPEN)
    assert.equal(f.px.some((v) => (v >> NEAR) & 31), place === beach)
    assert.ok(!(f.px[(HEIGHT - 26) * k * cols * k + (cols * k) / 2 | 0]! & OPEN))
  }
})
