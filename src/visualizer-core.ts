// Shared visualizer draw path. Browser code passes the "vgpu" module; Node
// tests pass "vgpu/node". Both expose init/effect/target/frame with the same
// API, so the WGSL shader and uniform packing stay identical.
import type { ShaderSource } from "vgpu"
import { paramsFor, type VisualizerState } from "./visualizer-params.ts"

export type VgpuModule = typeof import("vgpu")

export type VisualizerGpu = Awaited<ReturnType<VgpuModule["init"]>>

export type VisualizerOptions = {
  gpu: VisualizerGpu
  vgpu: Pick<VgpuModule, "effect" | "frame">
  shader: ShaderSource
}

export const createVisualizer = ({ gpu, vgpu, shader }: VisualizerOptions) => {
  const fx = vgpu.effect(gpu, shader)
  const renderTo = (
    dst: Parameters<typeof fx.draw>[0],
    state: VisualizerState,
    width: number,
    height: number
  ) => {
    fx.set({ params: paramsFor(state, width, height) })
    vgpu.frame(gpu, (f) => {
      f.pass(dst as never, fx)
    })
  }
  return { fx, renderTo, dispose: () => gpu.dispose() }
}
