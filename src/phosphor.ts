// Channel phosphor VU columns sit in each volume fader track. The mixer
// center holds the XY pad for the selected FX. The phase canvas in the
// tempo grid shows deck lock beside the BPM rows. The loop stops once
// audio is silent, trails have faded, and the pad is idle or a latched
// glow has settled.
import { onPlatterWork } from "./cd-drag.ts"
import { artTint } from "./color-cycle-art.ts"
import {
  currentBpm,
  currentTrack,
  deckCruise,
  gridOffset,
  isPlaying,
  onPlayerChange,
  trackReady
} from "./player.ts"
import {
  advancePadGlow,
  beatPhase,
  bufferPeakRms,
  clearClipLadder,
  clearVuPeaks,
  clipGlowAmt,
  clipLadderOn,
  inTrackOverSegs,
  lightPadGlow,
  meterDelta,
  N,
  newClipLadder,
  newVuMeter,
  overloadSteps,
  padGlowAbove,
  padTrailAbove,
  PHASE_LOCK,
  phaseDelta,
  restVuMeter,
  stepClipLadder,
  stepVuMeter,
  vuAfterglow,
  vuAriaNow,
  vuBackingSize,
  vuCapSkipSegs,
  vuCoolWhite,
  vuFallbackSize,
  vuHeardBpm,
  vuMeterLive,
  vuMeterTint,
  vuPeakHoldS,
  vuPeakRgb,
  vuRgbFrom255,
  vuSegmentCount,
  vuSegmentRgb,
  vuStereoLevels,
  vuTintFollow,
  vuTintSettled,
  VU_ARIA_MS,
  VU_OVER_SEGS,
  VU_OVER_STEPS,
  type ClipLadderState,
  type VuMeterState,
  type VuRgb
} from "./phosphor-levels.ts"
import { getEngine, isSoundOn, loadEngine, onSoundChange } from "./sound.ts"

const SILENT = 0.008
const DECAY_EPS = 0.02
const REDUCED_MS = 480
const DEAD = 0.08

type Deck = "a" | "b"

let installed = false
let raf = 0
let timer = 0
let meterOn = false
let padOn = false
let phaseOn = false
let held = false
let last = 0
let latched = false
let dragging = false
let padTouched = false
let padX = 0
let padY = 0.5
let snapX = 0
let snapY = 0.5
let timeA: Float32Array<ArrayBuffer> | null = null
let timeB: Float32Array<ArrayBuffer> | null = null
let meterIo: IntersectionObserver | null = null
let padIo: IntersectionObserver | null = null
let phaseIo: IntersectionObserver | null = null
let meterWatched: Element | null = null
let padWatched: Element | null = null
let phaseWatched: Element | null = null
const padGlow = new Float32Array(N * N)
const vuMeter: Record<Deck, VuMeterState> = { a: newVuMeter(), b: newVuMeter() }
const clipLadder: Record<Deck, ClipLadderState> = { a: newClipLadder(), b: newClipLadder() }
const clipSteps: Record<Deck, number> = { a: -1, b: -1 }
const vuTintNow: Record<Deck, VuRgb> = { a: vuCoolWhite(), b: vuCoolWhite() }
const vuTintTo: Record<Deck, VuRgb> = { a: vuCoolWhite(), b: vuCoolWhite() }
const vuTintSrc: Record<Deck, string> = { a: "", b: "" }
const meterCtx = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>()
const ariaAt: Record<Deck, number> = { a: 0, b: 0 }
const ariaNow: Record<Deck, number> = { a: -1, b: -1 }
const reduced = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null

const VU_VERT = `
attribute vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`
const VU_FRAG = `
precision mediump float;
uniform vec2 uRes;
uniform float uLevelL;
uniform float uLevelR;
uniform float uPeakL;
uniform float uPeakR;
uniform float uSegs;
uniform float uGlow;
uniform float uOver;
uniform float uOverSkip;
uniform float uOverSegs;
uniform vec3 uTint;
vec3 mixRgb(vec3 a, vec3 b, float t) {
  return a + (b - a) * t;
}
vec3 channelCol(vec2 uv, float xCenter, float halfW, float level, float peak) {
  float dx = abs(uv.x - xCenter);
  float insideX = 1.0 - smoothstep(halfW - 0.004, halfW + 0.004, dx);
  if (insideX <= 0.001) return vec3(0.0);
  float segs = uSegs;
  float segY = fract(uv.y * segs);
  float maskSeg = smoothstep(0.16, 0.24, segY) * (1.0 - smoothstep(0.84, 0.92, segY));
  float lit = step(uv.y, level);
  float decay = exp(-max(0.0, uv.y - level) * 26.0) * 0.42 * uGlow;
  float trail = lit > 0.5 ? 0.0 : decay;
  float pk = (1.0 - smoothstep(0.003, 0.011, abs(uv.y - peak))) * 0.95;
  float base = 0.075;
  float body = insideX * maskSeg;
  vec3 cool = vec3(0.92, 0.96, 1.0);
  vec3 clip = vec3(1.0, 0.36, 0.22);
  vec3 guide = mixRgb(cool, uTint, 0.5);
  vec3 litC = mixRgb(cool, uTint, 0.14);
  vec3 trailC = mixRgb(cool, uTint, 0.58);
  vec3 peakC = mixRgb(cool, uTint, 0.18);
  float fromTop = segs - 1.0 - floor(uv.y * segs);
  float inZone = step(uOverSkip, fromTop + 0.01) * (1.0 - step(uOverSkip + uOverSegs, fromTop + 0.01));
  float zoneBot = uOverSkip + uOverSegs - 1.0;
  float litFromBot = zoneBot - fromTop;
  float redOn = inZone * step(litFromBot + 0.5, uOver);
  float zoneGuide = inZone * (1.0 - lit);
  guide = mixRgb(guide, clip, max(redOn, zoneGuide));
  litC = mixRgb(litC, clip, redOn);
  trailC = mixRgb(trailC, clip, inZone);
  float overY = 1.0 - (uOverSkip + uOverSegs) / segs;
  float overTop = 1.0 - uOverSkip / segs;
  peakC = mixRgb(peakC, clip, step(overY, peak) * (1.0 - step(overTop, peak)));
  float v = body * (base + lit * 0.88 + decay);
  vec3 rgb = guide * body * base + litC * body * lit * 0.88 + trailC * body * trail;
  rgb += peakC * insideX * pk;
  float glow = max(v, insideX * pk);
  rgb += rgb * pow(glow, 3.0) * 0.22;
  return rgb;
}
void main() {
  vec2 uv = vec2(gl_FragCoord.x / uRes.x, gl_FragCoord.y / uRes.y);
  vec3 cL = channelCol(uv, 0.28, 0.19, uLevelL, uPeakL);
  vec3 cR = channelCol(uv, 0.72, 0.19, uLevelR, uPeakR);
  gl_FragColor = vec4(max(cL, cR), 1.0);
}
`

type VuGl = {
  canvas: HTMLCanvasElement
  gl: WebGLRenderingContext
  prog: WebGLProgram
  buf: WebGLBuffer
  uRes: WebGLUniformLocation | null
  uLevelL: WebGLUniformLocation | null
  uLevelR: WebGLUniformLocation | null
  uPeakL: WebGLUniformLocation | null
  uPeakR: WebGLUniformLocation | null
  uSegs: WebGLUniformLocation | null
  uGlow: WebGLUniformLocation | null
  uOver: WebGLUniformLocation | null
  uOverSkip: WebGLUniformLocation | null
  uOverSegs: WebGLUniformLocation | null
  uTint: WebGLUniformLocation | null
}

let vuGl: VuGl | null = null
let vuGlFailed = false

const meters = () => [...document.querySelectorAll<HTMLCanvasElement>("canvas.dj-ch-meter")]
const padOf = () => document.querySelector<HTMLCanvasElement>("canvas.dj-xy-pad")
const phases = () => [...document.querySelectorAll<HTMLCanvasElement>("canvas.dj-phase")]
const phaseShown = (c: HTMLCanvasElement) => c.clientWidth > 0 && c.clientHeight > 0
const phaseOf = () => phases().find(phaseShown) ?? null

const fit = (c: HTMLCanvasElement, cssW: number, cssH: number) => {
  const dpr = Math.min(window.devicePixelRatio || 1, 3)
  const w = Math.round(cssW * dpr)
  const h = Math.round(cssH * dpr)
  if (c.width !== w || c.height !== h) {
    c.width = w
    c.height = h
  }
  return dpr
}

const compileShader = (gl: WebGLRenderingContext, type: number, src: string) => {
  const sh = gl.createShader(type)
  if (!sh) return null
  gl.shaderSource(sh, src)
  gl.compileShader(sh)
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh)
    return null
  }
  return sh
}

const bindVuGl = (gpu: VuGl) => {
  const { gl, prog, buf } = gpu
  gl.useProgram(prog)
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  const loc = gl.getAttribLocation(prog, "aPos")
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
}

const dropVuGl = () => {
  vuGl = null
  vuGlFailed = true
}

const ensureVuGl = () => {
  if (vuGlFailed) return null
  if (vuGl) {
    if (vuGl.gl.isContextLost()) {
      dropVuGl()
      return null
    }
    return vuGl
  }
  const canvas = document.createElement("canvas")
  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
    powerPreference: "low-power"
  })
  if (!gl) {
    vuGlFailed = true
    return null
  }
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault()
    dropVuGl()
  })
  const vs = compileShader(gl, gl.VERTEX_SHADER, VU_VERT)
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, VU_FRAG)
  const prog = gl.createProgram()
  const buf = gl.createBuffer()
  if (!vs || !fs || !prog || !buf) {
    vuGlFailed = true
    return null
  }
  gl.attachShader(prog, vs)
  gl.attachShader(prog, fs)
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    vuGlFailed = true
    return null
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  vuGl = {
    canvas,
    gl,
    prog,
    buf,
    uRes: gl.getUniformLocation(prog, "uRes"),
    uLevelL: gl.getUniformLocation(prog, "uLevelL"),
    uLevelR: gl.getUniformLocation(prog, "uLevelR"),
    uPeakL: gl.getUniformLocation(prog, "uPeakL"),
    uPeakR: gl.getUniformLocation(prog, "uPeakR"),
    uSegs: gl.getUniformLocation(prog, "uSegs"),
    uGlow: gl.getUniformLocation(prog, "uGlow"),
    uOver: gl.getUniformLocation(prog, "uOver"),
    uOverSkip: gl.getUniformLocation(prog, "uOverSkip"),
    uOverSegs: gl.getUniformLocation(prog, "uOverSegs"),
    uTint: gl.getUniformLocation(prog, "uTint")
  }
  bindVuGl(vuGl)
  return vuGl
}

const drawXy = () => {
  const c = padOf()
  if (!c) return
  const ctx = c.getContext("2d")
  if (!ctx) return
  const cssW = c.clientWidth || 120
  const cssH = c.clientHeight || 120
  const dpr = fit(c, cssW, cssH)
  const w = c.width
  const h = c.height
  ctx.clearRect(0, 0, w, h)
  const pitchX = w / N
  const pitchY = h / N
  const r = Math.max(1, Math.min(pitchX, pitchY) * 0.22)
  for (let row = 0; row < N; row++) {
    for (let col = 0; col < N; col++) {
      const v = padGlow[row * N + col]!
      const a = 0.14 + 0.78 * (v < 0 ? 0 : v > 1 ? 1 : v)
      ctx.fillStyle = `rgba(237,237,237,${a.toFixed(3)})`
      ctx.beginPath()
      ctx.arc((col + 0.5) * pitchX, (row + 0.5) * pitchY, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  if (dragging || latched || Math.abs(padX) > DEAD) {
    const cx = ((padX + 1) / 2) * w
    const cy = (1 - padY) * h
    ctx.strokeStyle = "rgba(237,237,237,0.55)"
    ctx.lineWidth = Math.max(1, dpr * 0.7)
    ctx.beginPath()
    ctx.moveTo(cx, 0)
    ctx.lineTo(cx, h)
    ctx.moveTo(0, cy)
    ctx.lineTo(w, cy)
    ctx.stroke()
    ctx.fillStyle = "rgba(255,255,255,0.95)"
    ctx.beginPath()
    ctx.arc(cx, cy, Math.max(1.6, 1.8 * dpr), 0, Math.PI * 2)
    ctx.fill()
  }
}

const meterContext = (c: HTMLCanvasElement) => {
  let ctx = meterCtx.get(c)
  if (!ctx) {
    ctx = c.getContext("2d") ?? undefined
    if (ctx) meterCtx.set(c, ctx)
  }
  return ctx ?? null
}

const meterBox = (c: HTMLCanvasElement) => {
  const track = c.parentElement
  const trackW = track?.clientWidth || 44
  const trackH = c.clientHeight || track?.clientHeight || 0
  return vuFallbackSize(trackW, trackH)
}

const fitVu = (c: HTMLCanvasElement) => {
  const box = meterBox(c)
  const back = vuBackingSize(box.cssW, box.cssH, window.devicePixelRatio || 1)
  if (c.width !== back.w || c.height !== back.h) {
    c.width = back.w
    c.height = back.h
  }
  return { ...box, ...back }
}

const rgb255 = (c: VuRgb) => ({
  r: Math.round(c.r * 255),
  g: Math.round(c.g * 255),
  b: Math.round(c.b * 255)
})

const drawVu2d = (
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  meter: VuMeterState,
  segs: number,
  glow: boolean,
  tint: VuRgb,
  over: number,
  skip: number
) => {
  ctx.fillStyle = "#000"
  ctx.fillRect(0, 0, w, h)
  const cols = [
    { x0: 0.09, x1: 0.47, col: meter.l },
    { x0: 0.53, x1: 0.91, col: meter.r }
  ] as const
  const gap = 0.16
  for (const { x0, x1, col } of cols) {
    const x = Math.round(x0 * w)
    const cw = Math.max(1, Math.round((x1 - x0) * w))
    const level = col.persist
    const peak = col.peak
    for (let i = 0; i < segs; i++) {
      const y0 = i / segs
      const y1 = (i + 1) / segs
      const mid = (y0 + y1) / 2
      const cellTop = Math.round((1 - y1 + (y1 - y0) * gap * 0.5) * h)
      const cellBot = Math.round((1 - y0 - (y1 - y0) * gap * 0.5) * h)
      const ch = Math.max(1, cellBot - cellTop)
      const lit = mid <= level ? 1 : 0
      const after = glow ? vuAfterglow(mid, level) : 0
      const v = Math.min(1, 0.075 + lit * 0.88 + after)
      const bloom = v * v * v * 0.22
      const rgb = rgb255(vuSegmentRgb(mid, tint, segs, lit, lit ? 0 : after, over, skip))
      const a = Math.min(1, v + bloom)
      ctx.fillStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},${a.toFixed(3)})`
      ctx.fillRect(x, cellTop, cw, ch)
    }
    if (peak > 0.004) {
      const thick = Math.max(1, Math.round(h / segs / 5))
      const y = Math.max(0, Math.min(h - thick, Math.round((1 - peak) * h - thick / 2)))
      const rgb = rgb255(vuPeakRgb(peak, tint, segs, skip))
      ctx.fillStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},0.95)`
      ctx.fillRect(x, y, cw, thick)
    }
  }
}

const drawVuGl = (
  meter: VuMeterState,
  w: number,
  h: number,
  segs: number,
  glow: boolean,
  tint: VuRgb,
  over: number,
  skip: number
) => {
  const gpu = ensureVuGl()
  if (!gpu) return false
  const { canvas, gl } = gpu
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
    bindVuGl(gpu)
  } else {
    bindVuGl(gpu)
  }
  gl.viewport(0, 0, w, h)
  gl.uniform2f(gpu.uRes, w, h)
  gl.uniform1f(gpu.uLevelL, meter.l.persist)
  gl.uniform1f(gpu.uLevelR, meter.r.persist)
  gl.uniform1f(gpu.uPeakL, meter.l.peak)
  gl.uniform1f(gpu.uPeakR, meter.r.peak)
  gl.uniform1f(gpu.uSegs, segs)
  gl.uniform1f(gpu.uGlow, glow ? 1 : 0)
  gl.uniform1f(gpu.uOver, over)
  gl.uniform1f(gpu.uOverSkip, skip)
  gl.uniform1f(gpu.uOverSegs, VU_OVER_SEGS)
  gl.uniform3f(gpu.uTint, tint.r, tint.g, tint.b)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  return !gl.isContextLost()
}

const requestDeckTint = (deck: Deck) => {
  const src = currentTrack(deck)?.art ?? ""
  if (src === vuTintSrc[deck]) return
  vuTintSrc[deck] = src
  if (!src) {
    vuTintTo[deck] = vuCoolWhite()
    return
  }
  void artTint(src).then((tint) => {
    if (vuTintSrc[deck] !== src) return
    vuTintTo[deck] = tint ? vuMeterTint(vuRgbFrom255(tint)) : vuCoolWhite()
    kick()
  })
}

const stepDeckTint = (deck: Deck, dt: number, snap: boolean) => {
  requestDeckTint(deck)
  vuTintNow[deck] = vuTintFollow(vuTintNow[deck], vuTintTo[deck], dt, snap)
}

const tintsNeedFrames = () =>
  !vuTintSettled(vuTintNow.a, vuTintTo.a) || !vuTintSettled(vuTintNow.b, vuTintTo.b)

const deckHoldS = (deck: Deck) => vuPeakHoldS(vuHeardBpm(currentBpm(deck), deckCruise(deck)))

const syncMeterAria = (c: HTMLCanvasElement, deck: Deck, nowMs: number) => {
  const next = vuAriaNow(vuMeter[deck])
  if (next === ariaNow[deck]) return
  if (nowMs - ariaAt[deck] < VU_ARIA_MS && ariaNow[deck] >= 0) return
  ariaNow[deck] = next
  ariaAt[deck] = nowMs
  c.setAttribute("aria-valuenow", String(next))
}

const drawMeter = (c: HTMLCanvasElement, deck: Deck, nowMs: number) => {
  const ctx = meterContext(c)
  if (!ctx) return
  const box = fitVu(c)
  if (box.w < 2 || box.h < 2) return
  const still = reduced?.matches ?? false
  const glow = !still
  const meter = vuMeter[deck]
  const segs = box.segs || vuSegmentCount(box.cssH)
  const tint = vuTintNow[deck]
  const over = inTrackOverSegs(clipLadder[deck].steps)
  const skip = vuCapSkipSegs(box.cssH, segs)
  if (drawVuGl(meter, box.w, box.h, segs, glow, tint, over, skip) && vuGl) {
    ctx.drawImage(vuGl.canvas, 0, 0, box.w, box.h)
  } else {
    drawVu2d(ctx, box.w, box.h, meter, segs, glow, tint, over, skip)
  }
  syncMeterAria(c, deck, nowMs)
}

const drawPhase = () => {
  const c = phaseOf()
  if (!c) return
  const ctx = c.getContext("2d")
  if (!ctx) return
  const dpr = fit(c, c.clientWidth || 48, c.clientHeight || 14)
  const w = c.width
  const h = c.height
  ctx.clearRect(0, 0, w, h)
  const mid = w / 2
  const both = isPlaying("a") && isPlaying("b") && trackReady("a") && trackReady("b")
  // A full-width rail plus a bright centre tick so the idle meter still
  // reads on a phone. The old 1 px, 28% hairline vanished beside the scopes.
  const railH = Math.max(1, Math.round(dpr))
  const railY = Math.round((h - railH) / 2)
  ctx.fillStyle = both ? "rgba(170,170,170,0.7)" : "rgba(150,150,150,0.62)"
  ctx.fillRect(0, railY, w, railH)
  const tickW = Math.max(1, Math.round(dpr))
  ctx.fillStyle = both ? "rgba(230,230,230,0.95)" : "rgba(210,210,210,0.88)"
  ctx.fillRect(Math.round(mid - tickW / 2), 0, tickW, h)
  if (!both) return
  const eng = getEngine()
  const bpmA = currentBpm("a")
  const bpmB = currentBpm("b")
  if (!eng || !bpmA || !bpmB) return
  const pa = beatPhase(eng.trackTime("a"), bpmA, gridOffset("a"))
  const pb = beatPhase(eng.trackTime("b"), bpmB, gridOffset("b"))
  const d = phaseDelta(pa, pb)
  const locked = Math.abs(d) <= PHASE_LOCK
  const span = w * 0.4
  ctx.fillStyle = locked ? "rgba(255,255,255,1)" : "rgba(220,220,220,0.8)"
  const tw = Math.max(1, dpr)
  ctx.fillRect(mid + d * span - tw / 2, 0, tw, h)
  ctx.fillRect(mid - d * span - tw / 2, 0, tw, h)
}

const syncClipUi = (deck: Deck, steps: number) => {
  if (clipSteps[deck] === steps) return
  clipSteps[deck] = steps
  const on = steps > 0
  const top = steps >= VU_OVER_STEPS
  const glow = clipGlowAmt(steps)
  for (const el of document.querySelectorAll<HTMLElement>(`.dj-fader.is-vol[data-deck="${deck}"]`)) {
    el.classList.toggle("is-clip", on)
    el.classList.toggle("is-clip-top", top)
    if (on) el.style.setProperty("--clip-glow", glow.toFixed(3))
    else el.style.removeProperty("--clip-glow")
  }
}

const restClipUi = () => {
  clearClipLadder(clipLadder.a)
  clearClipLadder(clipLadder.b)
  syncClipUi("a", 0)
  syncClipUi("b", 0)
}

const restMeters = () => {
  restVuMeter(vuMeter.a)
  restVuMeter(vuMeter.b)
  restClipUi()
}

const paintIdle = () => {
  restMeters()
  padGlow.fill(0)
  const nowMs = performance.now()
  const still = reduced?.matches ?? false
  for (const d of ["a", "b"] as const) stepDeckTint(d, 0, still)
  for (const c of meters()) drawMeter(c, c.dataset.deck === "b" ? "b" : "a", nowMs)
  drawXy()
  drawPhase()
}

const paintTrail = (x: number, y: number, amt: number) => {
  lightPadGlow(padGlow, x, y, amt)
}

type PadHandler = (x: number, y: number, active: boolean) => void
let padHandler: PadHandler | null = null
export const setXyPadHandler = (fn: PadHandler) => {
  padHandler = fn
}

const padDriving = () => (dragging || latched) && padTouched

const applyPad = (x: number, y: number) => {
  padX = x
  padY = y
  padHandler?.(x, y, padDriving())
}

const readPeak = (an: AnalyserNode | undefined, slot: Deck) => {
  if (!an) return { peak: 0, rms: 0 }
  let buf = slot === "a" ? timeA : timeB
  if (!buf || buf.length !== an.fftSize) {
    buf = new Float32Array(an.fftSize)
    if (slot === "a") timeA = buf
    else timeB = buf
  }
  an.getFloatTimeDomainData(buf)
  return bufferPeakRms(buf)
}

/** Existing channel tap is one AnalyserNode. Time-domain reads are mono. */
const readVuPeaks = (an: AnalyserNode | undefined, slot: Deck) => {
  const { peak, rms } = readPeak(an, slot)
  return { peak, rms, ...vuStereoLevels(peak) }
}

const padBusy = () => dragging || latched || Math.abs(padX) > DEAD || Math.abs(snapX) > 0.001

const padSnapping = () => !dragging && !latched && (Math.abs(snapX) > 0.001 || Math.abs(snapY - 0.5) > 0.001)

/** Keep frames while the pad is moving, a trail is fading, or unlock is easing home. */
const padNeedsFrames = () => {
  if (dragging || padSnapping()) return true
  if (latched) return padTrailAbove(padGlow, padX, padY, DECAY_EPS)
  return padGlowAbove(padGlow, DECAY_EPS)
}

const tick = (nowMs: number, snap: boolean) => {
  const engine = getEngine()
  const dt = meterDelta(nowMs, last)
  last = nowMs
  const now = nowMs / 1000

  if (padSnapping()) {
    const k = snap ? 1 : 1 - Math.exp(-dt / 0.07)
    snapX += (0 - snapX) * k
    snapY += (0.5 - snapY) * k
    if (Math.abs(snapX) < 0.01) snapX = 0
    if (Math.abs(snapY - 0.5) < 0.01) snapY = 0.5
    padX = snapX
    padY = snapY
  }

  const muted = !isSoundOn()
  let live = false
  for (const d of ["a", "b"] as const) {
    const sample = muted ? { peak: 0, rms: 0, l: 0, r: 0 } : readVuPeaks(engine?.channelAnalyser(d), d)
    stepVuMeter(vuMeter[d], sample.l, sample.r, dt, now, snap, deckHoldS(d))
    stepClipLadder(clipLadder[d], overloadSteps(sample.peak, sample.rms), now, deckHoldS(d), snap)
    const clipping = clipLadderOn(clipLadder[d])
    syncClipUi(d, clipLadder[d].steps)
    stepDeckTint(d, dt, snap)
    if (vuMeterLive(vuMeter[d], sample.peak, SILENT) || clipping) live = true
  }
  if (tintsNeedFrames()) live = true

  advancePadGlow(padGlow, dt, {
    snap,
    dragging,
    latched,
    x: padX,
    y: padY,
    clearIdle: !padBusy()
  })

  for (const c of meters()) drawMeter(c, c.dataset.deck === "b" ? "b" : "a", nowMs)
  drawXy()
  drawPhase()
  const both = isPlaying("a") && isPlaying("b")
  return live || both || padNeedsFrames()
}

const stop = () => {
  if (raf) cancelAnimationFrame(raf)
  if (timer) window.clearTimeout(timer)
  raf = 0
  timer = 0
}

const visible = () => (meterOn || padOn || phaseOn || held) && !document.hidden && (!!meters().length || !!padOf() || !!phaseOf())

const loop = (now: number) => {
  raf = 0
  timer = 0
  watch()
  const still = reduced?.matches ?? false
  if (!visible()) {
    paintIdle()
    return
  }
  const keep = tick(now, still)
  if (!keep) {
    restMeters()
    for (const c of meters()) drawMeter(c, c.dataset.deck === "b" ? "b" : "a", now)
    if (still && !latched) paintIdle()
    return
  }
  if (still) timer = window.setTimeout(() => loop(performance.now()), REDUCED_MS)
  else raf = requestAnimationFrame(loop)
}

const kick = () => {
  if (!installed || raf || timer) return
  if (!meters().length && !padOf() && !phaseOf()) return
  raf = requestAnimationFrame(loop)
}

const observe = (
  target: Element | null,
  watched: Element | null,
  io: IntersectionObserver | null,
  setIo: (next: IntersectionObserver) => void,
  setWatched: (next: Element | null) => void,
  setOn: (on: boolean) => void
) => {
  if (typeof IntersectionObserver !== "function") {
    setOn(true)
    return io
  }
  if (target === watched && (target === null || target.isConnected)) return io
  if (!io) {
    io = new IntersectionObserver((entries) => {
      const e = entries[entries.length - 1]!
      setOn(e.isIntersecting)
      if (e.isIntersecting) kick()
    })
    setIo(io)
  }
  if (watched) io.unobserve(watched)
  setWatched(target)
  setOn(false)
  if (target) io.observe(target)
  return io
}

const watch = () => {
  meterIo = observe(meters()[0] ?? null, meterWatched, meterIo, (v) => { meterIo = v }, (v) => { meterWatched = v }, (v) => { meterOn = v })
  padIo = observe(padOf(), padWatched, padIo, (v) => { padIo = v }, (v) => { padWatched = v }, (v) => { padOn = v })
  phaseIo = observe(phaseOf(), phaseWatched, phaseIo, (v) => { phaseIo = v }, (v) => { phaseWatched = v }, (v) => { phaseOn = v })
}

const syncLatch = () => {
  document.querySelector<HTMLButtonElement>(".dj-xy-latch")?.setAttribute("aria-pressed", latched ? "true" : "false")
}

const resetPad = () => {
  latched = false
  dragging = false
  padTouched = false
  snapX = 0
  snapY = 0.5
  applyPad(0, 0.5)
  syncLatch()
  kick()
}

/** Knob override: unlock, stop driving FX, and ease the point / trail home. */
export const yieldXyPad = () => {
  if (!installed) return
  const active = latched || dragging || padTouched
  latched = false
  dragging = false
  padTouched = false
  syncLatch()
  const still = reduced?.matches ?? false
  if (still) {
    snapX = 0
    snapY = 0.5
    padGlow.fill(0)
    applyPad(0, 0.5)
  } else {
    if (active || Math.abs(padX) > DEAD || Math.abs(padY - 0.5) > 0.01) {
      snapX = padX
      snapY = padY
    }
    applyPad(padX, padY)
  }
  kick()
}

const pointOf = (c: HTMLCanvasElement, e: PointerEvent) => {
  const r = c.getBoundingClientRect()
  const x = r.width ? ((e.clientX - r.left) / r.width) * 2 - 1 : 0
  const y = r.height ? 1 - (e.clientY - r.top) / r.height : 0.5
  return {
    x: Math.max(-1, Math.min(1, x)),
    y: Math.max(0, Math.min(1, y))
  }
}

const onPadDown = (e: PointerEvent) => {
  const c = padOf()
  if (!c || e.button !== 0) return
  e.preventDefault()
  dragging = true
  padTouched = true
  try {
    c.setPointerCapture(e.pointerId)
  } catch {}
  if (isSoundOn()) void loadEngine()
  const p = pointOf(c, e)
  if (latched && Math.abs(p.x) < DEAD && Math.abs(p.y - 0.5) < 0.18) {
    resetPad()
    return
  }
  snapX = p.x
  snapY = p.y
  applyPad(p.x, p.y)
  paintTrail(p.x, p.y, 1)
  kick()
}

const onPadMove = (e: PointerEvent) => {
  if (!dragging) return
  const c = padOf()
  if (!c) return
  const p = pointOf(c, e)
  snapX = p.x
  snapY = p.y
  applyPad(p.x, p.y)
  paintTrail(p.x, p.y, 1)
  kick()
}

const onPadUp = (e: PointerEvent) => {
  if (!dragging) return
  const c = padOf()
  if (c?.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId)
  dragging = false
  if (!latched) {
    snapX = padX
    snapY = padY
    padTouched = false
    applyPad(padX, padY)
  }
  kick()
}

/** Tempo readout travels into the mixer sheet: keep drawing even if the
 * page spot is off-screen. */
export const holdPhosphor = (on: boolean) => {
  held = on
  // Sheet open/close reparents the waveforms and can swap which canvas
  // is laid out. Rewatch so drawing follows the visible meter.
  watch()
  kick()
}

export const installPhosphor = () => {
  if (installed) return
  installed = true
  watch()
  paintIdle()
  syncLatch()
  const pad = padOf()
  pad?.addEventListener("pointerdown", onPadDown)
  pad?.addEventListener("pointermove", onPadMove)
  pad?.addEventListener("pointerup", onPadUp)
  pad?.addEventListener("pointercancel", onPadUp)
  document.querySelector<HTMLButtonElement>(".dj-xy-latch")?.addEventListener("click", () => {
    latched = !latched
    if (!latched) resetPad()
    else {
      padTouched = true
      snapX = padX
      snapY = padY
      syncLatch()
      applyPad(padX, padY)
    }
    kick()
  })
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stop()
      paintIdle()
    } else kick()
  })
  reduced?.addEventListener?.("change", () => {
    stop()
    last = 0
    kick()
  })
  // Crossing 64rem resizes the tempo-grid phase canvas. Rewatch and redraw
  // so the meter gets a crisp DPR fit.
  if (typeof matchMedia === "function") {
    matchMedia("(min-width: 64rem)").addEventListener("change", () => {
      watch()
      kick()
    })
  }
  window.addEventListener("pageshow", () => {
    watch()
    kick()
  })
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return
    clearVuPeaks(vuMeter.a)
    clearVuPeaks(vuMeter.b)
    kick()
  })
  onSoundChange(() => kick())
  onPlayerChange(() => kick())
  onPlatterWork(() => kick())
  document.addEventListener("input", (e) => {
    const t = e.target
    if (t instanceof HTMLInputElement && (t.classList.contains("dj-xfade") || t.classList.contains("dj-vol") || t.classList.contains("dj-pitch"))) kick()
  })
  kick()
}
