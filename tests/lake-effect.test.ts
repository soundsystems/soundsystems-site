import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { chooseMuralBeat, muralBandLevel, muralRmsLevel } from "../src/lake-effect-signal.ts"

test("the shipped mural geometry, speaker symmetry, beat rock and rack loops hold", () => {
  const scene = readFileSync(new URL("../public/lake-effect-scene.html", import.meta.url), "utf8")
  const source = scene.match(/<script>([\s\S]+)<\/script>/)?.[1]
  assert.ok(source)
  const result = spawnSync("node", ["-e", source, "--", "--verify"], { encoding: "utf8" })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /speaker symmetry held/)
})

test("the mural uses the audible deck's clock and does not guess a beat", () => {
  const a = { deck: "a", gain: 0.5, beat: { deck: "a", bpm: 100, beats: 2 } } as const
  const b = { deck: "b", gain: 0.54, beat: { deck: "b", bpm: 144, beats: 4.25 } } as const
  assert.equal(chooseMuralBeat(a, b, "a"), a)
  assert.equal(chooseMuralBeat(a, b, null), b)
  assert.equal(chooseMuralBeat(a, { ...b, gain: 0.9, beat: null }, "a")?.beat, null)
  assert.equal(chooseMuralBeat({ ...a, gain: 0 }, { ...b, gain: 0 }, "a"), null)
})

test("audio values stay bounded and do not manufacture energy in other bands", () => {
  const bins = Float32Array.from([-Infinity, -Infinity, -21, -Infinity, -Infinity])
  assert.equal(muralBandLevel(bins, 20, 30, 60), 1)
  assert.equal(muralBandLevel(bins, 20, 60, 220), 0)
  assert.equal(muralRmsLevel(Float32Array.from([0, 0])), 0)
  assert.equal(muralRmsLevel(Float32Array.from([1, -1])), 1)
})
