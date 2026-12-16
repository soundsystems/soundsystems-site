// Tap feedback for every button and knob: a short press animation (scale and
// a soft fill pulse, or a plain opacity flash with reduced motion) that plays
// on pointerdown and fades back on its own. It is driven by a class that
// removes itself, never by :focus or :hover, so nothing stays lit on touch.
// Real on/off state (aria-pressed) is styled separately and persists.

// The services hint is a button so it can flip the disc, and it has to keep
// looking like the line of text it was: no press scale, no fill flash.
const SELECTOR = "button:not(.cd-scene):not(.cd-hint),.dj-knob"
const FALLBACK_MS = 400

const play = (el: HTMLElement) => {
  if (el instanceof HTMLButtonElement && el.disabled) return
  el.classList.remove("is-tap")
  void el.offsetWidth // restart the animation on a fast second press
  el.classList.add("is-tap")
  const done = () => el.classList.remove("is-tap")
  el.addEventListener("animationend", done, { once: true })
  window.setTimeout(done, FALLBACK_MS)
}

export const installTap = () => {
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(SELECTOR)
      if (el) play(el)
    },
    { passive: true, capture: true }
  )
  // Keyboard activation (Enter / Space fire a click with no pointer).
  document.addEventListener(
    "click",
    (e) => {
      if (e.detail !== 0) return
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(SELECTOR)
      if (el) play(el)
    },
    { passive: true, capture: true }
  )
}
