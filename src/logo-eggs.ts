// Header logo: hover spin, press-and-hold vinyl brake, triple-click 300 mode.
// Listeners sit on the document so they survive route remounts.

import { HOLD_MS, nextClickCount, SPIN_DEG, SPIN_MS, TRIPLE_MS } from "./logo-eggs-gesture.ts"
import { getMode300, setLogoBrake, setMode300 } from "./player.ts"

export { HOLD_MS, nextClickCount, SPIN_DEG, SPIN_MS, TRIPLE_MS }

const reducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

const logoFrom = (target: EventTarget | null) =>
  (target as Element | null)?.closest?.<SVGElement>(".logo") ?? null

const linkFrom = (target: EventTarget | null) =>
  (target as Element | null)?.closest?.<HTMLAnchorElement>("a.logo-link") ?? null

const onHome = () => location.pathname.replace(/\/+$/, "") === ""

const paintMode = () => {
  const on = getMode300()
  document.querySelectorAll<SVGElement>(".logo").forEach((el) => {
    if (on) el.setAttribute("data-mode", "300")
    else el.removeAttribute("data-mode")
  })
}

const readRotate = (el: Element) => {
  const t = getComputedStyle(el).transform
  if (!t || t === "none") return 0
  const m = new DOMMatrixReadOnly(t)
  return (Math.atan2(m.b, m.a) * 180) / Math.PI
}

export const installLogoEggs = () => {
  let spin: Animation | null = null
  let holdTimer = 0
  let holdPointer: number | null = null
  let holding = false
  let suppressClick = false
  let clicks = 0
  let lastClick = 0
  let clickTimer = 0

  const resetClicks = () => {
    clicks = 0
    lastClick = 0
    if (clickTimer) {
      window.clearTimeout(clickTimer)
      clickTimer = 0
    }
  }

  const stopHold = () => {
    if (holdTimer) {
      window.clearTimeout(holdTimer)
      holdTimer = 0
    }
    if (holding) {
      holding = false
      setLogoBrake(false)
    }
    holdPointer = null
  }

  const interruptGesture = () => {
    const held = holding || holdTimer !== 0 || holdPointer !== null
    stopHold()
    resetClicks()
    if (held) suppressClick = true
  }

  const spinLogo = (el: SVGElement) => {
    if (reducedMotion()) return
    const from = readRotate(el)
    spin?.cancel()
    spin = el.animate(
      [
        { transform: `rotate(${from}deg)` },
        { transform: `rotate(${SPIN_DEG}deg)` },
        { transform: "rotate(0deg)" }
      ],
      { duration: SPIN_MS, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
    )
  }

  document.addEventListener(
    "pointerover",
    (e) => {
      const logo = logoFrom(e.target)
      if (!logo || e.pointerType === "touch") return
      const from = e.relatedTarget
      if (from instanceof Node && logo.contains(from)) return
      spinLogo(logo)
    },
    true
  )

  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return
      const link = linkFrom(e.target)
      if (!link) return
      stopHold()
      holdPointer = e.pointerId
      try {
        link.setPointerCapture(e.pointerId)
      } catch {}
      holdTimer = window.setTimeout(() => {
        holdTimer = 0
        holding = true
        suppressClick = true
        setLogoBrake(true)
      }, HOLD_MS)
    },
    true
  )

  const endPointer = (e: PointerEvent) => {
    if (holdPointer !== e.pointerId) return
    const wasHold = holding
    stopHold()
    if (wasHold) suppressClick = true
  }
  document.addEventListener("pointerup", endPointer, true)
  document.addEventListener(
    "pointercancel",
    (e) => {
      if (holdPointer !== null && holdPointer !== e.pointerId && !linkFrom(e.target)) return
      interruptGesture()
    },
    true
  )

  document.addEventListener(
    "pointermove",
    (e) => {
      if (!holding || holdPointer !== e.pointerId) return
      e.preventDefault()
    },
    { capture: true, passive: false }
  )

  // iOS link callout ("Open in New Tab / Copy Link") cancels hold-to-brake.
  // CSS already sets -webkit-touch-callout: none; still swallow the menu.
  document.addEventListener(
    "contextmenu",
    (e) => {
      if (!linkFrom(e.target)) return
      e.preventDefault()
      interruptGesture()
    },
    true
  )

  document.addEventListener(
    "dragstart",
    (e) => {
      if (linkFrom(e.target) || logoFrom(e.target)) e.preventDefault()
    },
    true
  )

  document.addEventListener(
    "click",
    (e) => {
      const link = linkFrom(e.target)
      if (!link) return
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
      if (suppressClick) {
        suppressClick = false
        e.preventDefault()
        e.stopPropagation()
        return
      }
      const now = performance.now()
      clicks = nextClickCount(clicks, lastClick, now)
      lastClick = now
      window.clearTimeout(clickTimer)
      clickTimer = window.setTimeout(() => {
        clicks = 0
      }, TRIPLE_MS)

      if (clicks >= 3) {
        clicks = 0
        setMode300(!getMode300())
        paintMode()
        e.preventDefault()
        e.stopPropagation()
        return
      }
      if (onHome()) e.preventDefault()
    },
    true
  )

  window.addEventListener("blur", interruptGesture)
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) interruptGesture()
  })

  const root = document.getElementById("app")
  if (root) {
    new MutationObserver(() => paintMode()).observe(root, { childList: true, subtree: true })
  }
  paintMode()
}
