// Deck A's services-disc ring follows the colors palette. Named themes paint a
// looping conic from PALETTES. Track leaves the warm pearl ::before ring.
// Two stacked layers crossfade by opacity so the disc can keep spinning.
// Layers are also painted inline: iOS Safari can keep a cached composited
// bitmap when only inherited custom properties change under will-change.

import { PALETTES, type PaletteName } from "./color-cycle-word.ts"

export const RING_STORE = "sndsys:palette"
export const RING_UNLOCK = "sndsys:dblcup"

const RING_HOLE = "radial-gradient(circle at 50% 50%, #1a1a1a 0 24%, transparent 24.5%)"
const RING_VEIL = "linear-gradient(rgb(0 0 0 / 0.6666), rgb(0 0 0 / 0.6666))"
const OKLCH_CONIC = "conic-gradient(from 200deg in oklch, #000 0%, #fff 100%)"

const isPaletteName = (value: string): value is PaletteName => value in PALETTES

const stopPct = (index: number, count: number) => {
  const pct = (index / count) * 100
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(2)}%`
}

export type RingSpace = "oklch" | "srgb"

/** Looping conic from palette stops, first stop repeated at 100% so the ring has no seam. */
export const ringConic = (stops: readonly string[], space: RingSpace = "oklch") => {
  const parts = stops.map((color, index) => `${color} ${stopPct(index, stops.length)}`)
  parts.push(`${stops[0]} 100%`)
  const interp = space === "oklch" ? " in oklch" : ""
  return `conic-gradient(from 200deg${interp}, ${parts.join(", ")})`
}

export const ringThemes = (space: RingSpace = "oklch") => {
  const out: Record<string, string> = {}
  for (const name of Object.keys(PALETTES) as PaletteName[]) out[name] = ringConic(PALETTES[name], space)
  return out
}

export const ringSpace = (): RingSpace => {
  try {
    if (typeof CSS !== "undefined" && typeof CSS.supports === "function") {
      return CSS.supports("background", OKLCH_CONIC) ? "oklch" : "srgb"
    }
  } catch {}
  return "oklch"
}

const layerFill = (conic: string) => `${RING_HOLE}, ${RING_VEIL}, ${conic}`

/** Blocking head script: restore a stored named theme before first paint. */
export const ringBootScript = () => {
  const oklch = JSON.stringify(ringThemes("oklch"))
  const srgb = JSON.stringify(ringThemes("srgb"))
  return `(function(){try{var o=${oklch};var s=${srgb};var ok=true;try{ok=!window.CSS||!CSS.supports||CSS.supports("background","${OKLCH_CONIC}")}catch(e){}var t=ok?o:s;var v=localStorage.getItem("${RING_STORE}");if(v==="dblcup"&&localStorage.getItem("${RING_UNLOCK}")!=="1")v="track";var g=v&&t[v];if(!g)return;var r=document.documentElement;r.setAttribute("data-cd-ring",v);r.style.setProperty("--cd-ring-a",g);r.style.setProperty("--cd-ring-op-a","1");r.style.setProperty("--cd-ring-op-b","0")}catch(e){}})();`
}

type Root = {
  style?: { setProperty?: (name: string, value: string) => void; getPropertyValue?: (name: string) => string }
  getAttribute?: (name: string) => string | null
  setAttribute?: (name: string, value: string) => void
  removeAttribute?: (name: string) => void
  classList?: { add: (name: string) => void; remove: (name: string) => void }
}

type LayerEl = {
  style?: {
    setProperty?: (name: string, value: string) => void
    opacity?: string
    backgroundImage?: string
  }
}

let ready = false
let front: "a" | "b" = "a"
let current = "track"
let fillA = ""
let fillB = ""
let opA = "0"
let opB = "0"

const rootEl = (): Root | null => {
  if (typeof document === "undefined") return null
  return (document.documentElement as Root | undefined) ?? null
}

const setVar = (root: Root, name: string, value: string) => {
  root.style?.setProperty?.(name, value)
}

const readVar = (root: Root, name: string) => root.style?.getPropertyValue?.(name) ?? ""

const blankFill = () => ringConic(["#000", "#000"], ringSpace())

const themeFill = (name: string) => {
  if (!isPaletteName(name)) return blankFill()
  return ringConic(PALETTES[name], ringSpace())
}

const eachLayer = (sel: string, paint: (el: LayerEl) => void) => {
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return
  document.querySelectorAll(sel).forEach((node) => paint(node as LayerEl))
}

const paintLayer = (el: LayerEl, fill: string, opacity: string) => {
  if (!el?.style) return
  if (fill) {
    if (el.style.setProperty) el.style.setProperty("background-image", layerFill(fill))
    else el.style.backgroundImage = layerFill(fill)
  }
  if (el.style.setProperty) el.style.setProperty("opacity", opacity)
  else el.style.opacity = opacity
}

/** Write the current ring fills and opacities onto the live disc layers. */
export const syncDeckARingLayers = () => {
  const fallback = fillA || fillB || blankFill()
  eachLayer(".cd-face .cd-ring-swap-a", (el) => paintLayer(el, fillA || fallback, opA))
  eachLayer(".cd-face .cd-ring-swap-b", (el) => paintLayer(el, fillB || fallback, opB))
}

const syncFromDom = (root: Root) => {
  const stored = root.getAttribute?.("data-cd-ring")
  if (stored && isPaletteName(stored)) {
    current = stored
    fillA = readVar(root, "--cd-ring-a") || themeFill(stored)
    opA = readVar(root, "--cd-ring-op-a") || "1"
    opB = readVar(root, "--cd-ring-op-b") || "0"
    fillB = readVar(root, "--cd-ring-b")
    if (opB === "1") front = "b"
    else front = "a"
    if (front === "b") {
      fillB = fillB || themeFill(stored)
    }
  } else {
    current = "track"
    opA = "0"
    opB = "0"
    front = "a"
  }
  ready = true
}

const withInstant = (root: Root, instant: boolean, run: () => void) => {
  if (!instant) {
    run()
    return
  }
  root.classList?.add("cd-ring-instant")
  run()
  const clear = () => root.classList?.remove("cd-ring-instant")
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => requestAnimationFrame(clear))
  else clear()
}

const hideTheme = (root: Root) => {
  opA = "0"
  opB = "0"
  setVar(root, "--cd-ring-op-a", "0")
  setVar(root, "--cd-ring-op-b", "0")
  root.removeAttribute?.("data-cd-ring")
  current = "track"
  syncDeckARingLayers()
}

/** Paint Deck A's ring for the current colors choice. Track fades back to warm pearl. */
export const applyDeckARing = (choice: string, instant = false) => {
  const root = rootEl()
  if (!root?.style?.setProperty) return
  if (!ready) syncFromDom(root)
  const next = choice !== "track" && isPaletteName(choice) ? choice : "track"
  if (next === current) {
    if (next === "track") hideTheme(root)
    else syncDeckARingLayers()
    return
  }
  withInstant(root, instant, () => {
    if (next === "track") {
      hideTheme(root)
      return
    }
    const back = front === "a" ? "b" : "a"
    const fill = themeFill(next)
    if (back === "a") {
      fillA = fill
      opA = "1"
      opB = "0"
    } else {
      fillB = fill
      opB = "1"
      opA = "0"
    }
    setVar(root, `--cd-ring-${back}`, fill)
    setVar(root, `--cd-ring-op-${back}`, "1")
    setVar(root, `--cd-ring-op-${front}`, "0")
    front = back
    current = next
    root.setAttribute?.("data-cd-ring", next)
    syncDeckARingLayers()
  })
}
