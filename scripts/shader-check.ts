// Validate visualizer.wgsl with the same prepare path Node pixel tests use,
// then ask the vgpu CLI to compile it against a real device.
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { prepareShader } from "@vgpu/wgsl/prepare"
import { effect, init, target } from "vgpu/node"
import { paramsFor, silentDeck } from "../src/visualizer-params.ts"

const HERE = dirname(fileURLToPath(import.meta.url))
const shaderPath = join(HERE, "..", "src", "visualizer.wgsl")
const source = readFileSync(shaderPath, "utf8")
const shader = prepareShader(source, "visualizer")

if (!shader.wgsl.includes("@fragment fn fs_main")) {
  throw new Error("visualizer.wgsl is missing the fullscreen fragment entry")
}

const gpu = await init({ adapter: "software" })
const errors: string[] = []
gpu.onError((e) => errors.push(String((e as { message?: string })?.message ?? e)))
const fx = effect(gpu, shader)
const out = target(gpu, { size: [64, 64], format: "rgba8unorm" })
await fx.compile(out)
fx.set({
  params: paramsFor(
    {
      deckA: silentDeck(),
      deckB: silentDeck(),
      crossfader: 0.5,
      beatPhase: 0,
      bpm: 90,
      time: 0,
      reducedMotion: true,
      dpr: 1
    },
    64,
    64,
    { deck: 0, spin: 0, label: 0.74 }
  )
})
fx.draw(out)
await gpu.settled()
gpu.dispose()

if (errors.length) {
  throw new Error(errors.join("\n"))
}

console.log(JSON.stringify({ ok: true, shader: "src/visualizer.wgsl", bytes: source.length }))
