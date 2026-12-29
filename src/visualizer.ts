// Per-deck WebGPU sheen on the existing platters. Feature-detects WebGPU,
// stays silent when it is missing, and leaves the CSS records untouched
// under prefers-reduced-motion.
import { beatPhase } from "./phosphor-levels.ts"
import { currentBpm, gridOffset } from "./player.ts"
import { getEngine, isSoundOn } from "./sound.ts"
import {
  bandsFromFft,
  LABEL_A,
  LABEL_B,
  silentDeck,
  type DeckBands,
  type DeckView,
  type Tint,
  type VisualizerState
} from "./visualizer-params.ts"

type Deck = "a" | "b"

const CANVAS = "dj-vgpu"

let installed = false
let failed = false
let handle: { stop: () => void; setActive: (on: boolean) => void } | null = null
let starting = false
const freq: Record<Deck, Uint8Array<ArrayBuffer> | null> = { a: null, b: null }
const motionQuery = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null

const reducedMotion = () => !!motionQuery?.matches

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

const platterOf = (d: Deck) =>
  document.querySelector<HTMLElement>(d === "a" ? ".cd-scene" : ".dj-disc")

const spinOf = (d: Deck) => {
  const el = platterOf(d)
  const raw = el ? getComputedStyle(el).getPropertyValue("--cd-spin") : "0"
  const deg = Number.parseFloat(raw)
  return Number.isFinite(deg) ? deg / 360 : 0
}

const labelOf = (d: Deck) => {
  const host = platterOf(d)
  const label = host?.querySelector<HTMLElement>(d === "a" ? ".cd-label" : ".dj-label")
  if (!host || !label || !(host.clientWidth > 0)) return d === "a" ? LABEL_A : LABEL_B
  return Math.max(0.18, Math.min(0.86, label.clientWidth / host.clientWidth))
}

const viewOf = (d: Deck): DeckView => ({
  deck: d === "b" ? 1 : 0,
  spin: spinOf(d),
  label: labelOf(d)
})

const readState = (dpr: number, time: number): VisualizerState => {
  const xf = readCrossfader()
  const deck: Deck = xf > 0.5 ? "b" : "a"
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

const spinHost = (d: Deck) =>
  document.querySelector<HTMLElement>(d === "a" ? ".cd-scene .cd-spin" : ".dj-disc .dj-spin")

const ensureCanvas = (d: Deck) => {
  const host = spinHost(d)
  if (!host) return null
  let canvas = host.querySelector<HTMLCanvasElement>(`canvas.${CANVAS}[data-deck="${d}"]`)
  if (!canvas) {
    canvas = document.createElement("canvas")
    canvas.className = CANVAS
    canvas.dataset.deck = d
    canvas.setAttribute("aria-hidden", "true")
    host.append(canvas)
  }
  return canvas
}

const removeCanvases = () => {
  document.querySelectorAll(`canvas.${CANVAS}`).forEach((el) => el.remove())
}

const tearDown = () => {
  failed = true
  handle?.stop()
  handle = null
  removeCanvases()
}

const stopGpu = () => {
  handle?.stop()
  handle = null
}

const startGpu = async () => {
  if (failed || handle || starting || reducedMotion()) return
  const canvasA = ensureCanvas("a")
  const canvasB = ensureCanvas("b")
  if (!canvasA || !canvasB) return
  starting = true
  try {
    const gpu = await import("./visualizer-gpu.ts")
    if (failed || handle || reducedMotion()) return
    handle = await gpu.startVisualizerGpu(
      [
        { canvas: canvasA, view: () => viewOf("a") },
        { canvas: canvasB, view: () => viewOf("b") }
      ],
      readState
    )
  } catch {
    tearDown()
  } finally {
    starting = false
  }
}

const syncMotion = () => {
  if (failed) return
  if (reducedMotion()) {
    stopGpu()
    removeCanvases()
    return
  }
  void startGpu()
}

export const installVisualizer = () => {
  if (installed || failed) return
  if (!hasWebGpu()) return
  installed = true
  void (async () => {
    try {
      if (!(await probeAdapter())) {
        failed = true
        installed = false
        return
      }
      if (reducedMotion()) {
        motionQuery?.addEventListener("change", syncMotion)
        return
      }
      await startGpu()
      motionQuery?.addEventListener("change", syncMotion)
      window.addEventListener("pageshow", () => {
        if (failed || reducedMotion()) return
        if (!handle) void startGpu()
      })
      document.addEventListener("visibilitychange", () => {
        handle?.setActive(!document.hidden && !reducedMotion())
      })
    } catch {
      tearDown()
      installed = false
    }
  })()
}
