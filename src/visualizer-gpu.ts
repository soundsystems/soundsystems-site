// Browser WebGPU loop for the per-deck record shader. One device drives both
// platters. Loaded only after navigator.gpu is present.
import { effect, frameLoop, init, surface } from "vgpu"
import visualizerShader from "./visualizer.wgsl"
import { paramsFor, silentDeck, type DeckView, type VisualizerState } from "./visualizer-params.ts"

export type DeckSurface = {
  canvas: HTMLCanvasElement
  view: () => DeckView
}

export type VisualizerHandle = {
  stop: () => void
  setActive: (on: boolean) => void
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

const liveEnergy = (s: VisualizerState) =>
  s.deckA.level + s.deckB.level + s.deckA.sub + s.deckB.sub

export const startVisualizerGpu = async (
  decks: DeckSurface[],
  readState: (dpr: number, time: number) => VisualizerState
): Promise<VisualizerHandle> => {
  const gpu = await init()
  const failures: unknown[] = []
  gpu.onError((error) => {
    failures.push(error)
  })
  const surfaces = decks.map((deck) => ({
    deck,
    fx: effect(gpu, visualizerShader),
    surface: surface(gpu, deck.canvas, {
      dpr: [DPR_MIN, DPR_MAX],
      alphaMode: "premultiplied",
      clearColor: [0, 0, 0, 0]
    })
  }))
  const first = surfaces[0]
  if (!first) {
    gpu.dispose()
    throw new Error("visualizer needs at least one platter canvas")
  }
  for (const item of surfaces) {
    item.fx.set({
      params: paramsFor(idleState(item.surface.dpr), item.surface.size[0], item.surface.size[1], item.deck.view())
    })
    await item.fx.compile(item.surface)
  }
  await gpu.settled()
  if (failures.length) {
    for (const item of surfaces) item.surface.dispose()
    gpu.dispose()
    throw failures[0]
  }

  const t0 = performance.now()
  let lastIdle = 0
  let active = true
  let stopped = false
  let live: { stop: () => void } | null = null

  const tick = (pass: { pass: (target: (typeof first)["surface"], fx: (typeof first)["fx"]) => void }) => {
    if (stopped || !active || document.hidden) return
    const now = performance.now()
    const time = (now - t0) / 1000
    let state = idleState(first.surface.dpr)
    try {
      state = readState(first.surface.dpr, time)
    } catch {
      state = idleState(first.surface.dpr)
    }
    const idle = liveEnergy(state) < 0.04
    if (idle && now - lastIdle < 80) return
    if (idle) lastIdle = now
    for (const item of surfaces) {
      const width = item.surface.size[0]
      const height = item.surface.size[1]
      if (width < 2 || height < 2) continue
      item.fx.set({ params: paramsFor(state, width, height, item.deck.view()) })
      pass.pass(item.surface, item.fx)
    }
  }

  const startLoop = () => {
    if (stopped || live || !active || document.hidden) return
    live = frameLoop(gpu, (pass) => {
      tick(pass)
    })
  }

  const stopLoop = () => {
    live?.stop()
    live = null
  }

  const onVis = () => {
    if (document.hidden) stopLoop()
    else startLoop()
  }
  document.addEventListener("visibilitychange", onVis)
  startLoop()

  return {
    setActive: (on) => {
      active = on
      if (!on) stopLoop()
      else startLoop()
    },
    stop: () => {
      stopped = true
      document.removeEventListener("visibilitychange", onVis)
      stopLoop()
      for (const item of surfaces) item.surface.dispose()
      gpu.dispose()
    }
  }
}
