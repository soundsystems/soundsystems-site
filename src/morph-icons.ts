// Spring morphs for the deck's two-state icons. Markup stays as rendered;
// this binds after hydrate and follows the same class/aria state the CSS
// swap already uses. Reduced motion jumps.

import { createMorph, preloadRegion, type Morph } from "morphicons/dom"
import type { IconInput } from "morphicons"

const NS = "http://www.w3.org/2000/svg"

const PLAY: IconInput = [["path", { d: "M8.5 5.5v13l10.5-6.5z", fill: "currentColor" }]]
const PAUSE: IconInput = [["path", { d: "M7 5.5h3.4v13H7zM13.6 5.5H17v13h-3.4z", fill: "currentColor" }]]
const MUTE: IconInput = "M16.5 9.5l5 5M21.5 9.5l-5 5"
const UNMUTE: IconInput = "M16 9.2a4 4 0 0 1 0 5.6M18.6 6.6a7.7 7.7 0 0 1 0 10.8"
const CHIP_MUTE: IconInput = "M7.5 7.5l9 9M16.5 7.5l-9 9"
const CHIP_LIVE: IconInput = "M8.5 9.4a3.6 3.6 0 0 1 0 5.2M11.2 7.2a6.6 6.6 0 0 1 0 9.6"
const CLOSE: IconInput = "M6 6l12 12M18 6L6 18"
const MIXER: IconInput = [
  ["path", { d: "M6 4v16M12 4v16M18 4v16", fill: "none", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round" }],
  ["path", { d: "M3.8 14h4.4v3H3.8zM9.8 7h4.4v3H9.8zM15.8 11h4.4v3h-4.4z", fill: "currentColor" }]
]

type Bound = { morph: Morph; key: string; path: SVGPathElement }

const bound = new WeakMap<Element, Bound>()

const svgPath = (strokeWidth?: string) => {
  const path = document.createElementNS(NS, "path")
  if (strokeWidth) {
    path.setAttribute("fill", "none")
    path.setAttribute("stroke", "currentColor")
    path.setAttribute("stroke-width", strokeWidth)
    path.setAttribute("stroke-linecap", "round")
  } else {
    path.setAttribute("fill", "currentColor")
  }
  return path
}

const ensure = (
  host: Element,
  svg: SVGSVGElement,
  icon: IconInput,
  key: string,
  strokeWidth: number,
  overlayStroke?: string,
  keep?: SVGPathElement | null
) => {
  const prev = bound.get(host)
  if (prev && prev.path.isConnected && svg.contains(prev.path)) {
    if (prev.key !== key) {
      prev.morph.morphTo(icon, "smooth")
      prev.key = key
    }
    return
  }
  prev?.morph.destroy()
  const path = svgPath(overlayStroke)
  if (keep) svg.replaceChildren(keep, path)
  else svg.replaceChildren(path)
  host.classList.add("is-morph")
  svg.classList.add("is-morph")
  const morph = createMorph(path, icon, { reducedMotion: "user", strokeWidth })
  bound.set(host, { morph, key, path })
}

const playIcon = (btn: Element) => (btn.classList.contains("is-playing") ? PAUSE : PLAY)

const syncPlay = () => {
  document.querySelectorAll<HTMLButtonElement>(".cd-play,.deck-play,.dj-play").forEach((btn) => {
    const svg = btn.querySelector<SVGSVGElement>("svg.cd-btn-icon")
    if (!svg) return
    const playing = btn.classList.contains("is-playing")
    ensure(btn, svg, playIcon(btn), playing ? "pause" : "play", 2)
  })
}

const syncSound = () => {
  document.querySelectorAll<HTMLButtonElement>(".cd-sound").forEach((btn) => {
    const svg = btn.querySelector<SVGSVGElement>("svg.cd-sound-icon")
    if (!svg) return
    const on = btn.getAttribute("aria-pressed") === "true"
    const keep = svg.querySelector<SVGPathElement>("path:first-child")
    ensure(btn, svg, on ? UNMUTE : MUTE, on ? "on" : "off", 1.7, "1.7", keep)
  })
}

const syncMini = () => {
  document.querySelectorAll<HTMLButtonElement>(".mini-sound").forEach((btn) => {
    const svg = btn.querySelector<SVGSVGElement>("svg.mini-icon")
    if (!svg) return
    // Speaker on/off, same as .cd-sound. is-on means playing. The cone stays.
    const on = btn.classList.contains("is-on")
    const keep = svg.querySelector<SVGPathElement>("path:first-child")
    ensure(btn, svg, on ? UNMUTE : MUTE, on ? "on" : "off", 1.7, "1.7", keep)
  })
}

const syncChipMute = () => {
  document.querySelectorAll<HTMLButtonElement>(".dj-chip").forEach((btn) => {
    const svg = btn.querySelector<SVGSVGElement>("svg.dj-chip-mute")
    if (!svg) return
    const muted = btn.classList.contains("is-muted")
    ensure(btn, svg, muted ? CHIP_MUTE : CHIP_LIVE, muted ? "mute" : "live", 1.7, "1.7")
  })
}

const mixerOpen = () => document.documentElement.classList.contains("mixer-open")

const syncSheet = (sel: string, open: boolean, idle: IconInput, idleKey: string, strokeWidth: number) => {
  document.querySelectorAll<HTMLButtonElement>(sel).forEach((btn) => {
    const svg = btn.querySelector<SVGSVGElement>("svg.cd-btn-icon")
    if (!svg) return
    ensure(btn, svg, open ? CLOSE : idle, open ? "close" : idleKey, strokeWidth, open ? "1.8" : undefined)
  })
}

const sync = () => {
  syncPlay()
  syncSound()
  syncMini()
  syncChipMute()
  syncSheet(".cd-mixer", mixerOpen(), MIXER, "mixer", 1.6)
}

export const installMorphIcons = () => {
  void preloadRegion()
  sync()
  let queued = false
  const kick = () => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      sync()
    })
  }
  const root = document.getElementById("app")
  if (root) {
    new MutationObserver(kick).observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "aria-pressed", "data-mini"]
    })
  }
  new MutationObserver(kick).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"]
  })
  window.setTimeout(sync, 300)
}
