// Toggleable ambient platter for the DJ. Feature-detects WebGPU, never throws
// or logs when it is missing, and lazy-loads the vgpu chunk on first use.
import { beatPhase } from "./phosphor-levels.ts"
import { currentBpm, gridOffset } from "./player.ts"
import { getEngine, isSoundOn } from "./sound.ts"
import { bandsFromFft, silentDeck, type DeckBands, type Tint, type VisualizerState } from "./visualizer-params.ts"

type Deck = "a" | "b"

const ROOT = "ss-viz"
const TOGGLE = "ss-viz-toggle"
const KEY = "ss-viz"

let installed = false
let failed = false
let open = true
let handle: { stop: () => void } | null = null
let starting = false
const freq: Record<Deck, Uint8Array<ArrayBuffer> | null> = { a: null, b: null }

const reducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

const hasWebGpu = () => {
  try {
    return typeof navigator !== "undefined" && "gpu" in navigator && navigator.gpu != null
  } catch {
    return false
  }
}

const probeAdapter = async () => {
  try {
    if (!hasWebGpu() || !navigator.gpu) return false
    return !!(await navigator.gpu.requestAdapter())
  } catch {
    return false
  }
}

const readPref = () => {
  try {
    return localStorage.getItem(KEY) !== "0"
  } catch {
    return true
  }
}

const writePref = (on: boolean) => {
  try {
    localStorage.setItem(KEY, on ? "1" : "0")
  } catch {}
}

const parseTint = (raw: string): Tint | undefined => {
  const m = raw.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/)
  if (!m) return undefined
  return [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255, 1]
}

const tintFrom = (selector: string): Tint | undefined => {
  const el = document.querySelector<HTMLElement>(selector)
  if (!el) return undefined
  const style = getComputedStyle(el)
  return parseTint(style.getPropertyValue("--platter-tint")) ?? parseTint(style.getPropertyValue("--album-tint"))
}

const readDeck = (d: Deck): DeckBands => {
  if (!isSoundOn()) return silentDeck()
  const engine = getEngine()
  if (!engine) return silentDeck()
  try {
    const an = engine.channelAnalyser(d)
    let buf = freq[d]
    if (!buf || buf.length !== an.frequencyBinCount) {
      buf = new Uint8Array(an.frequencyBinCount)
      freq[d] = buf
    }
    an.getByteFrequencyData(buf)
    return bandsFromFft(buf, an.context.sampleRate, an.fftSize)
  } catch {
    return silentDeck()
  }
}

const readCrossfader = () => {
  const el = document.querySelector<HTMLInputElement>(".dj-xfade")
  const n = el ? Number(el.value) : 0.5
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.5
}

const masterDeck = (xf: number): Deck => (xf > 0.5 ? "b" : "a")

const readState = (dpr: number, time: number): VisualizerState => {
  const xf = readCrossfader()
  const deck = masterDeck(xf)
  const bpm = currentBpm(deck) ?? 0
  const engine = getEngine()
  const t = engine ? engine.timelineTime(deck) : 0
  const tintA = tintFrom(".cd-scene")
  const tintB = tintFrom(".dj-disc")
  const state: VisualizerState = {
    deckA: readDeck("a"),
    deckB: readDeck("b"),
    crossfader: xf,
    beatPhase: beatPhase(t, bpm, gridOffset(deck)),
    bpm,
    time,
    reducedMotion: reducedMotion(),
    dpr
  }
  if (tintA) state.tintA = tintA
  if (tintB) state.tintB = tintB
  return state
}

const djHost = () => document.querySelector<HTMLElement>(".dj")
const vizHost = () => document.querySelector<HTMLElement>(".cd-section:has(.dj)") ?? djHost()

const tearDown = () => {
  failed = true
  stopGpu()
  document.querySelector(`.${ROOT}`)?.remove()
  document.querySelector(`.${TOGGLE}`)?.remove()
}

const ensureDom = () => {
  if (failed) return null
  const host = vizHost()
  let root = document.querySelector<HTMLElement>(`.${ROOT}`)
  if (!root) {
    root = document.createElement("div")
    root.className = ROOT
    root.setAttribute("aria-hidden", "true")
    const canvas = document.createElement("canvas")
    canvas.className = `${ROOT}-canvas`
    root.append(canvas)
  }
  if (host && root.parentElement !== host) {
    stopGpu()
    host.prepend(root)
  }
  if (host && !host.querySelector(`.${TOGGLE}`)) {
    const btn = document.createElement("button")
    btn.type = "button"
    btn.className = TOGGLE
    btn.setAttribute("aria-pressed", open ? "true" : "false")
    btn.setAttribute("aria-label", "Visualizer")
    btn.title = "visualizer"
    btn.addEventListener("click", () => {
      open = !open
      writePref(open)
      syncOpen()
    })
    host.append(btn)
  }
  return root
}

const syncOpen = () => {
  if (failed) return
  const root = document.querySelector<HTMLElement>(`.${ROOT}`)
  const btn = document.querySelector<HTMLButtonElement>(`.${TOGGLE}`)
  const dj = djHost()
  const show = open && !!dj && !dj.hidden
  root?.classList.toggle("is-on", show)
  if (btn) btn.setAttribute("aria-pressed", open ? "true" : "false")
  if (show) void startGpu()
  else stopGpu()
}

const stopGpu = () => {
  handle?.stop()
  handle = null
}

const startGpu = async () => {
  if (failed || handle || starting || !open) return
  const canvas = document.querySelector<HTMLCanvasElement>(`.${ROOT}-canvas`)
  if (!canvas) return
  starting = true
  try {
    const gpu = await import("./visualizer-gpu.ts")
    if (failed || !open || handle) return
    handle = await gpu.startVisualizerGpu(canvas, readState)
  } catch {
    tearDown()
  } finally {
    starting = false
  }
}

export const installVisualizer = () => {
  if (installed || failed) return
  if (!hasWebGpu()) return
  installed = true
  open = readPref()
  void (async () => {
    try {
      if (!(await probeAdapter())) {
        failed = true
        installed = false
        return
      }
      ensureDom()
      syncOpen()
      window.addEventListener("pageshow", () => {
        if (failed) return
        ensureDom()
        syncOpen()
      })
    } catch {
      tearDown()
      installed = false
    }
  })()
}
