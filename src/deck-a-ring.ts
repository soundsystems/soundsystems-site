// Deck A's services-disc ring follows the colors palette. Named themes paint a
// looping oklch conic from PALETTES. Track leaves the warm pearl ::before ring.
// Two stacked layers crossfade by opacity so the disc can keep spinning.

import { PALETTES, type PaletteName } from "./color-cycle-word.ts"

export const RING_STORE = "sndsys:palette"
export const RING_UNLOCK = "sndsys:dblcup"

const isPaletteName = (value: string): value is PaletteName => value in PALETTES

const stopPct = (index: number, count: number) => {
  const pct = (index / count) * 100
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(2)}%`
}

/** Looping conic from palette stops, first stop repeated at 100% so the ring has no seam. */
export const ringConic = (stops: readonly string[]) => {
  const parts = stops.map((color, index) => `${color} ${stopPct(index, stops.length)}`)
  parts.push(`${stops[0]} 100%`)
  return `conic-gradient(from 200deg in oklch, ${parts.join(", ")})`
}

export const ringThemes = () => {
  const out: Record<string, string> = {}
  for (const name of Object.keys(PALETTES) as PaletteName[]) out[name] = ringConic(PALETTES[name])
  return out
}

/** Blocking head script: restore a stored named theme before first paint. */
export const ringBootScript = () => {
  const themes = JSON.stringify(ringThemes())
  return `(function(){try{var t=${themes};var v=localStorage.getItem("${RING_STORE}");if(v==="dblcup"&&localStorage.getItem("${RING_UNLOCK}")!=="1")v="track";var g=v&&t[v];if(!g)return;var r=document.documentElement;r.setAttribute("data-cd-ring",v);r.style.setProperty("--cd-ring-a",g);r.style.setProperty("--cd-ring-op-a","1");r.style.setProperty("--cd-ring-op-b","0")}catch(e){}})();`
}

type Root = {
  style?: { setProperty?: (name: string, value: string) => void; getPropertyValue?: (name: string) => string }
  getAttribute?: (name: string) => string | null
  setAttribute?: (name: string, value: string) => void
  removeAttribute?: (name: string) => void
  classList?: { add: (name: string) => void; remove: (name: string) => void }
}

let ready = false
let front: "a" | "b" = "a"
let current = "track"

const rootEl = (): Root | null => {
  if (typeof document === "undefined") return null
  return (document.documentElement as Root | undefined) ?? null
}

const setVar = (root: Root, name: string, value: string) => {
  root.style?.setProperty?.(name, value)
}

const readVar = (root: Root, name: string) => root.style?.getPropertyValue?.(name) ?? ""

const syncFromDom = (root: Root) => {
  const stored = root.getAttribute?.("data-cd-ring")
  if (stored && isPaletteName(stored)) current = stored
  if (readVar(root, "--cd-ring-op-b") === "1") front = "b"
  else front = "a"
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

/** Paint Deck A's ring for the current colors choice. Track fades back to warm pearl. */
export const applyDeckARing = (choice: string, instant = false) => {
  const root = rootEl()
  if (!root?.style?.setProperty) return
  if (!ready) syncFromDom(root)
  const next = choice !== "track" && isPaletteName(choice) ? choice : "track"
  if (next === current) {
    if (next === "track") {
      setVar(root, "--cd-ring-op-a", "0")
      setVar(root, "--cd-ring-op-b", "0")
      root.removeAttribute?.("data-cd-ring")
    }
    return
  }
  withInstant(root, instant, () => {
    if (next === "track") {
      setVar(root, "--cd-ring-op-a", "0")
      setVar(root, "--cd-ring-op-b", "0")
      root.removeAttribute?.("data-cd-ring")
      current = "track"
      return
    }
    const back = front === "a" ? "b" : "a"
    setVar(root, `--cd-ring-${back}`, ringConic(PALETTES[next]))
    setVar(root, `--cd-ring-op-${back}`, "1")
    setVar(root, `--cd-ring-op-${front}`, "0")
    front = back
    current = next
    root.setAttribute?.("data-cd-ring", next)
  })
}
