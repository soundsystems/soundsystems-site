// Headless Node renderer for the sndsys vgpu visualizer.
// usage: bun scripts/shader-render.ts [width] [height]
// Writes frames under /tmp so the public repo never stores screenshots.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { prepareShader } from "@vgpu/wgsl/prepare"
import { effect, frame, init, target } from "vgpu/node"
import { LABEL_A, LABEL_B, paramsFor, type DeckBands, type DeckView, type VisualizerState } from "../src/visualizer-params.ts"

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = process.env.SHADER_OUT ?? "/tmp/sndsys-visualizer"
mkdirSync(OUT, { recursive: true })

const W = Number(process.argv[2] ?? 256)
const H = Number(process.argv[3] ?? 256)

const deck = (
  b: [number, number, number, number, number, number, number],
  level: number
): DeckBands => ({
  sub: b[0],
  bass: b[1],
  lowMid: b[2],
  mid: b[3],
  highMid: b[4],
  presence: b[5],
  air: b[6],
  level
})

export type Scene = { id: string; state: VisualizerState }

const base = { dpr: 1, reducedMotion: false }

export const SCENES: Scene[] = [
  {
    id: "idle",
    state: {
      ...base,
      deckA: deck([0.10, 0.08, 0.06, 0.05, 0.04, 0.03, 0.02], 0.08),
      deckB: deck([0.08, 0.07, 0.05, 0.05, 0.03, 0.03, 0.02], 0.07),
      crossfader: 0.5,
      beatPhase: 0.62,
      bpm: 90,
      time: 4.2
    }
  },
  {
    id: "deck-a-bass-drop",
    state: {
      ...base,
      deckA: deck([0.98, 0.92, 0.70, 0.55, 0.48, 0.40, 0.34], 0.95),
      deckB: deck([0.22, 0.18, 0.16, 0.14, 0.10, 0.08, 0.06], 0.18),
      crossfader: 0.08,
      beatPhase: 0.04,
      bpm: 140,
      time: 7.5
    }
  },
  {
    id: "mid-blend",
    state: {
      ...base,
      deckA: deck([0.80, 0.86, 0.62, 0.58, 0.36, 0.22, 0.11], 0.74),
      deckB: deck([0.76, 0.82, 0.66, 0.70, 0.44, 0.26, 0.14], 0.76),
      crossfader: 0.5,
      beatPhase: 0.30,
      bpm: 66,
      time: 11.3
    }
  },
  {
    id: "deck-b-peak",
    state: {
      ...base,
      deckA: deck([0.30, 0.26, 0.22, 0.20, 0.18, 0.16, 0.14], 0.25),
      deckB: deck([0.90, 0.88, 0.84, 0.86, 0.90, 0.92, 0.88], 0.98),
      crossfader: 0.94,
      beatPhase: 0.0,
      bpm: 150,
      time: 15.1
    }
  }
]

export const reducedMotionState = (): VisualizerState => ({
  ...SCENES[3]!.state,
  reducedMotion: true
})

const shaderPath = join(HERE, "..", "src", "visualizer.wgsl")

export const renderScenes = async (width = W, height = H) => {
  const gpu = await init({ adapter: "software" })
  const errors: string[] = []
  gpu.onError((e) => errors.push(String((e as { message?: string })?.message ?? e)))
  const shader = prepareShader(readFileSync(shaderPath, "utf8"), "visualizer")
  const fx = effect(gpu, shader)
  const out = target(gpu, { size: [width, height], format: "rgba8unorm" })

  const viewA: DeckView = { deck: 0, spin: 0.08, label: LABEL_A }
  const viewB: DeckView = { deck: 1, spin: 0.21, label: LABEL_B }

  const render = async (s: VisualizerState, view: DeckView) => {
    fx.set({ params: paramsFor(s, width, height, view) })
    frame(gpu, (f) => {
      f.pass(out, fx)
    })
    await gpu.settled()
    const px = await out.color.read({ mipLevel: 0, region: "all" })
    return px instanceof Uint8Array ? px : new Uint8Array(px)
  }

  await render(SCENES[0]!.state, viewA)
  const frames: Record<string, Uint8Array> = {}
  for (const sc of SCENES) {
    frames[`${sc.id}-a`] = await render(sc.state, viewA)
    frames[`${sc.id}-b`] = await render(sc.state, viewB)
  }
  frames["deck-a-cut"] = await render({ ...SCENES[1]!.state, crossfader: 0.94 }, viewA)
  frames["reduced-motion"] = await render(reducedMotionState(), viewB)
  frames["reduced-motion-later"] = await render({ ...reducedMotionState(), time: 9.4 }, viewB)
  gpu.dispose()
  return { frames, errors, width, height }
}

const invoked = /shader-render\.ts$/.test(process.argv[1] ?? "")

if (invoked) {
  const { frames, errors, width, height } = await renderScenes()
  for (const [id, px] of Object.entries(frames)) {
    writeFileSync(join(OUT, `${id}.rgba`), px)
  }
  const report = { size: [width, height], out: OUT, errors, frames: Object.keys(frames) }
  writeFileSync(join(OUT, "render-report.json"), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report))
}
