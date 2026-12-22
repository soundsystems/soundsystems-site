// What everything that floats is drawn with: a pen, its shapes, and the light of
// the hour and of the party. Lengths are in units, x forward and y down, from a
// boat's middle at the waterline.

import { clamp, LAMPS, loop, mix, rampAt, type Frame, type RGB } from "./lake-scene.ts"

export type Pen = CanvasRenderingContext2D
export const TAU = 2 * Math.PI

export const css = (v: RGB, a = 1) => `rgba(${v[0] | 0},${v[1] | 0},${v[2] | 0},${a.toFixed(3)})`
export const WHITE: RGB = [255, 255, 255]
export const WARM: RGB = [255, 206, 132]

export type Light = { of: (v: RGB) => RGB; hull: RGB; side: RGB; low: RGB; north: RGB; night: number; on: number; hue: (i: number) => RGB; pulse: number }
export const lightOf = (f: Frame): Light => {
  const o = f.hour
  const of = (v: RGB): RGB => [v[0] * (o.light[0] / 255), v[1] * (o.light[1] / 255), v[2] * (o.light[2] / 255)]
  return {
    of,
    hull: mix(of([250, 246, 238]), WHITE, 0.22),
    side: mix(of([190, 186, 200]), o.trough, 0.12),
    low: of([110, 96, 130]),
    north: f.ramp ? rampAt(f.ramp, f.curtain / 64) : [60, 230, 150],
    night: clamp(o.windowA),
    on: clamp(f.aurora),
    hue: (i) => (f.ramp ? mix(rampAt(f.ramp, f.curtain / 64 + i * 0.17), WHITE, 0.12) : LAMPS[loop(i, LAMPS.length)]!),
    pulse: clamp(0.3 + 0.7 * f.low)
  }
}

export const box = (g: Pen, x: number, y: number, w: number, h: number, c: string) => {
  g.fillStyle = c
  g.fillRect(x, y, w, h)
}
export const dot = (g: Pen, x: number, y: number, r: number, c: string) => {
  g.fillStyle = c
  g.beginPath()
  g.arc(x, y, r, 0, TAU)
  g.fill()
}
export const limb = (g: Pen, wide: number, c: string, ...at: number[]) => {
  g.strokeStyle = c
  g.lineWidth = wide
  g.beginPath()
  g.moveTo(at[0]!, at[1]!)
  for (let i = 2; i < at.length; i += 2) g.lineTo(at[i]!, at[i + 1]!)
  g.stroke()
}
export const shape = (g: Pen, c: string | CanvasGradient, path: (g: Pen) => void) => {
  g.fillStyle = c
  g.beginPath()
  path(g)
  g.closePath()
  g.fill()
}

// A straw hat with a band: on somebody's head, or on its way up.
export const sunhat = (g: Pen, x: number, y: number, turn: number, straw: string, band: string) => {
  g.save()
  g.translate(x, y)
  g.rotate(turn)
  shape(g, straw, (p) => p.ellipse(0, 0, 1.75, 0.42, 0, 0, TAU))
  shape(g, straw, (p) => p.arc(0, -0.05, 0.92, Math.PI, TAU))
  box(g, -0.92, -0.34, 1.84, 0.28, band)
  g.restore()
}
