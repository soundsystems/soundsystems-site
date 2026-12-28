import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { renderScenes } from "../scripts/shader-render.ts"

const SIZE = 160

const lumaAt = (px: Uint8Array, width: number, x: number, y: number) => {
  const i = (y * width + x) * 4
  return 0.299 * px[i]! + 0.587 * px[i + 1]! + 0.114 * px[i + 2]!
}

const ringEnergy = (px: Uint8Array, width: number, height: number) => {
  let sum = 0
  let n = 0
  const cx = width / 2
  const cy = height / 2
  const r0 = Math.min(width, height) * 0.40
  const r1 = Math.min(width, height) * 0.48
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const r = Math.hypot(x - cx, y - cy)
      if (r < r0 || r > r1) continue
      sum += lumaAt(px, width, x, y)
      n++
    }
  }
  return n ? sum / n : 0
}

const labelEnergy = (px: Uint8Array, width: number, height: number) => {
  let sum = 0
  let n = 0
  const cx = width / 2
  const cy = height / 2
  const rMax = Math.min(width, height) * 0.16
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (Math.hypot(x - cx, y - cy) > rMax) continue
      sum += lumaAt(px, width, x, y) + px[(y * width + x) * 4 + 3]!
      n++
    }
  }
  return n ? sum / n : 0
}

const litCount = (px: Uint8Array) => {
  let n = 0
  for (let i = 0; i < px.length; i += 4) {
    if (px[i]! + px[i + 1]! + px[i + 2]! + px[i + 3]! > 18) n++
  }
  return n
}

const maxAbsDiff = (a: Uint8Array, b: Uint8Array) => {
  let m = 0
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(a[i]! - b[i]!))
  return m
}

const loadFrames = async () => {
  if (typeof Bun === "undefined") return renderScenes(SIZE, SIZE)
  const out = "/tmp/sndsys-visualizer"
  const run = spawnSync(
    "node",
    ["--experimental-strip-types", "scripts/shader-render-json.ts"],
    {
      encoding: "utf8",
      cwd: join(import.meta.dir, ".."),
      env: { ...process.env, SHADER_OUT: out },
      maxBuffer: 8 * 1024 * 1024
    }
  )
  assert.equal(run.status, 0, run.stderr || run.stdout)
  const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8")) as {
    width: number
    height: number
    errors: string[]
    frames: string[]
  }
  const frames: Record<string, Uint8Array> = {}
  for (const id of manifest.frames) frames[id] = new Uint8Array(readFileSync(join(out, `${id}.rgba`)))
  return { frames, errors: manifest.errors, width: manifest.width, height: manifest.height }
}

test("headless per-deck record scenes stay non-blank and deck-separated", async () => {
  const { frames, errors, width, height } = await loadFrames()
  assert.deepEqual(errors, [])

  for (const [name, px] of Object.entries(frames)) {
    assert.equal(px.length, width * height * 4, name)
    assert.ok(litCount(px) > width * height * 0.04, `${name} rendered blank`)
    assert.ok(labelEnergy(px, width, height) < 8, `${name} painted over the label cutout`)
  }

  const idleA = ringEnergy(frames["idle-a"]!, width, height)
  const idleB = ringEnergy(frames["idle-b"]!, width, height)
  const dropA = ringEnergy(frames["deck-a-bass-drop-a"]!, width, height)
  const dropB = ringEnergy(frames["deck-a-bass-drop-b"]!, width, height)
  const peakA = ringEnergy(frames["deck-b-peak-a"]!, width, height)
  const peakB = ringEnergy(frames["deck-b-peak-b"]!, width, height)
  const blendA = ringEnergy(frames["mid-blend-a"]!, width, height)
  const blendB = ringEnergy(frames["mid-blend-b"]!, width, height)
  const cutA = ringEnergy(frames["deck-a-cut"]!, width, height)

  assert.ok(dropA > idleA + 2, `deck A bass drop should lift deck A (${dropA} vs ${idleA})`)
  assert.ok(dropA > dropB + 2, `deck A bass drop should light A more than B (${dropA} vs ${dropB})`)
  assert.ok(peakB > idleB + 2, `deck B peak should lift deck B (${peakB} vs ${idleB})`)
  assert.ok(peakB > peakA + 2, `deck B peak should light B more than A (${peakB} vs ${peakA})`)
  assert.ok(blendA > idleA + 1, "mid-blend should lift deck A over idle")
  assert.ok(blendB > idleB + 1, "mid-blend should lift deck B over idle")
  assert.ok(dropA > cutA + 2, `crossfader toward B should dim deck A (${dropA} vs ${cutA})`)

  assert.equal(
    maxAbsDiff(frames["reduced-motion"]!, frames["reduced-motion-later"]!),
    0,
    "reduced motion must freeze time-based pixels"
  )
})
