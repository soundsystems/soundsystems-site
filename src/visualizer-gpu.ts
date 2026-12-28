// Browser WebGPU loop for the sndsys visualizer. Loaded only after
// navigator.gpu is present, so the vgpu runtime stays out of the first paint.
import { effect, frameLoop, init, surface } from "vgpu"
import visualizerShader from "./visualizer.wgsl"
import { paramsFor, silentDeck, type VisualizerState } from "./visualizer-params.ts"

export type VisualizerHandle = {
  stop: () => void
}

const DPR_MIN = 1
const DPR_MAX = 2

const idleState = (dpr: number): VisualizerState => ({
  deckA: silentDeck(),
  deckB: silentDeck(),
  crossfader: 0.5,
  beatPhase: 0,
  bpm: 0,
  time: 0,
  reducedMotion: true,
  dpr
})

export const startVisualizerGpu = async (
  canvas: HTMLCanvasElement,
  readState: (dpr: number, time: number) => VisualizerState
): Promise<VisualizerHandle> => {
  const gpu = await init()
  const failures: unknown[] = []
  gpu.onError((error) => {
    failures.push(error)
  })
  const canvasSurface = surface(gpu, canvas, {
    dpr: [DPR_MIN, DPR_MAX],
    alphaMode: "premultiplied",
    clearColor: [0, 0, 0, 0]
  })
  const fx = effect(gpu, visualizerShader)
  fx.set({ params: paramsFor(idleState(canvasSurface.dpr), canvasSurface.size[0], canvasSurface.size[1]) })
  await fx.compile(canvasSurface)
  await gpu.settled()
  if (failures.length) {
    canvasSurface.dispose()
    gpu.dispose()
    throw failures[0]
  }
  const t0 = performance.now()
  const live = frameLoop(gpu, (frame) => {
    const dpr = canvasSurface.dpr
    const width = canvasSurface.size[0]
    const height = canvasSurface.size[1]
    const time = (performance.now() - t0) / 1000
    let state = idleState(dpr)
    try {
      state = readState(dpr, time)
    } catch {
      state = idleState(dpr)
    }
    fx.set({ params: paramsFor(state, width, height) })
    frame.pass(canvasSurface, fx)
  })
  return {
    stop: () => {
      live.stop()
      canvasSurface.dispose()
      gpu.dispose()
    }
  }
}
