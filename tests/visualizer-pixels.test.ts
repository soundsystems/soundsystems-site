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

const halfEnergy = (px: Uint8Array, width: number, height: number, side: "left" | "right") => {
  let sum = 0
  let n = 0
  const x0 = side === "left" ? Math.floor(width * 0.18) : Math.floor(width * 0.52)
  const x1 = side === "left" ? Math.floor(width * 0.48) : Math.floor(width * 0.82)
  const y0 = Math.floor(height * 0.22)
  const y1 = Math.floor(height * 0.78)
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      sum += lumaAt(px, width, x, y)
      n++
    }
  }
  return n ? sum / n : 0
}

const litCount = (px: Uint8Array) => {
  let n = 0
  for (let i = 0; i < px.length; i += 4) {
    if (px[i]! + px[i + 1]! + px[i + 2]! > 18) n++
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

test("headless visualizer scenes stay non-blank and deck-separated", async () => {
  const { frames, errors, width, height } = await loadFrames()
  assert.deepEqual(errors, [])

  const idle = frames.idle!
  const deckA = frames["deck-a-bass-drop"]!
  const blend = frames["mid-blend"]!
  const deckB = frames["deck-b-peak"]!
  const reduced = frames["reduced-motion"]!
  const reducedLater = frames["reduced-motion-later"]!

  for (const [name, px] of Object.entries(frames)) {
    assert.equal(px.length, width * height * 4, name)
    assert.ok(litCount(px) > width * height * 0.08, `${name} rendered blank`)
  }

  const aLeft = halfEnergy(deckA, width, height, "left")
  const aRight = halfEnergy(deckA, width, height, "right")
  assert.ok(aLeft > aRight + 4, `deck A bass drop should light the left half (${aLeft} vs ${aRight})`)

  const bLeft = halfEnergy(deckB, width, height, "left")
  const bRight = halfEnergy(deckB, width, height, "right")
  assert.ok(bRight > bLeft + 4, `deck B peak should light the right half (${bRight} vs ${bLeft})`)

  const blendLeft = halfEnergy(blend, width, height, "left")
  const blendRight = halfEnergy(blend, width, height, "right")
  const idleLeft = halfEnergy(idle, width, height, "left")
  const idleRight = halfEnergy(idle, width, height, "right")
  assert.ok(blendLeft > idleLeft + 2, "mid-blend should lift deck A over idle")
  assert.ok(blendRight > idleRight + 2, "mid-blend should lift deck B over idle")

  assert.ok(aLeft > bLeft + 3, "crossfader toward A should keep more left energy than the B peak")
  assert.ok(bRight > aRight + 3, "crossfader toward B should keep more right energy than the A drop")

  assert.equal(maxAbsDiff(reduced, reducedLater), 0, "reduced motion must freeze time-based pixels")
})
