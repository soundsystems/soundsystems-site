// Long-press the mixer lock to cycle the hidden master color models.
// A short tap still latches the XY effect. Mouse and touch share this path.

import {
  COLOR_FLASH_MS,
  COLOR_FLASH_NAME,
  COLOR_HOLD_MS,
  nextColorModel,
  readColorModel,
  writeColorModel,
  type ColorModel
} from "./color-model.ts"
import { getEngine, loadEngine } from "./sound.ts"

const reducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

const latchFrom = (target: EventTarget | null) =>
  (target as Element | null)?.closest?.<HTMLButtonElement>(".dj-xy-latch") ?? null

let installed = false
let model: ColorModel = "lem"
let flashTimer = 0
let holdTimer = 0
let holdPointer: number | null = null
let suppressClick = false

const flashEl = () => {
  const host = document.querySelector<HTMLElement>(".dj-xy")
  if (!host) return null
  let el = host.querySelector<HTMLElement>(".dj-color-flash")
  if (!el) {
    el = document.createElement("span")
    el.className = "dj-color-flash"
    el.setAttribute("aria-hidden", "true")
    host.appendChild(el)
  }
  return el
}

const showFlash = (name: string) => {
  const el = flashEl()
  if (!el) return
  el.textContent = name
  el.classList.toggle("is-still", reducedMotion())
  el.classList.add("is-on")
  if (flashTimer) window.clearTimeout(flashTimer)
  flashTimer = window.setTimeout(() => {
    flashTimer = 0
    el.classList.remove("is-on")
  }, COLOR_FLASH_MS)
}

const applyModel = async (next: ColorModel) => {
  model = next
  writeColorModel(next)
  const engine = getEngine() ?? (await loadEngine())
  engine?.setMasterColorModel(next)
  showFlash(COLOR_FLASH_NAME[next])
}

export const currentColorModel = () => model

export const installMixerModelEgg = () => {
  if (installed) return
  installed = true
  model = readColorModel()

  const clearHold = () => {
    if (holdTimer) {
      window.clearTimeout(holdTimer)
      holdTimer = 0
    }
    holdPointer = null
  }

  document.addEventListener(
    "pointerdown",
    (e) => {
      const latch = latchFrom(e.target)
      if (!latch) return
      if (e.pointerType === "mouse" && e.button !== 0) return
      clearHold()
      holdPointer = e.pointerId
      holdTimer = window.setTimeout(() => {
        holdTimer = 0
        suppressClick = true
        const current = getEngine()?.masterColorModel() ?? readColorModel()
        const next = nextColorModel(current)
        void applyModel(next)
      }, COLOR_HOLD_MS)
    },
    true
  )

  const endPointer = (e: PointerEvent) => {
    if (holdPointer !== e.pointerId) return
    clearHold()
  }
  document.addEventListener("pointerup", endPointer, true)
  document.addEventListener("pointercancel", endPointer, true)

  document.addEventListener(
    "click",
    (e) => {
      if (!suppressClick) return
      if (!latchFrom(e.target)) return
      suppressClick = false
      e.preventDefault()
      e.stopPropagation()
    },
    true
  )
}
