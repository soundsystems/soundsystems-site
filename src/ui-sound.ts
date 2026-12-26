// Subtle procedural UI cues for deck and mixer controls. Stays silent unless
// the existing speaker toggle is on, never talks to the DJ AudioContext, and
// loads @pipiu/core only after first paint or the first matching gesture.
// Cues fire on pointerup / click, which iOS counts as a user activation.

import { isSoundOn, onSoundChange } from "./sound.ts"
import type { UiCue } from "./ui-sound-engine.ts"

type Pan = { x: number; y?: number }

type Engine = typeof import("./ui-sound-engine.ts")

const TAP =
  ".cd-play,.deck-play,.dj-play,.cd-next,.deck-next,.cd-prev,.mini-sound,.dj-skip-back,.dj-skip-fwd,.dj-double,.dj-resync,.dj-interval,.dj-aim,.cd-track-btn,.dj-track-btn,.queue-load"
const CUE = ".cd-cue"
const TOGGLE = ".dj-slip,.dj-link,.dj-sync-deck,.dj-range,.dj-fx-on,.dj-stem,.dj-chip"
const OPENERS = ".cd-mixer,.cd-track-btn,.dj-track-btn"
const CLOSERS = ".queue-close,.mixer-backdrop"

const DECK_PAN: Record<"a" | "b", Pan> = {
  a: { x: -0.78, y: 0.04 },
  b: { x: 0.78, y: 0.04 }
}

let engine: Engine | null = null
let loading: Promise<Engine | null> | null = null
let lastOn = false
let muteTimer = 0
let lastTouchAt = 0

const deckOf = (el: Element | null): "a" | "b" | null => {
  const node = el?.closest?.("[data-deck],.mixer-chan[data-deck]")
  const deck = node?.getAttribute("data-deck")
  return deck === "a" || deck === "b" ? deck : null
}

const panFor = (el: Element | null): Pan | undefined => {
  const deck = deckOf(el)
  return deck ? DECK_PAN[deck] : undefined
}

const loadEngine = (): Promise<Engine | null> => {
  if (engine) return Promise.resolve(engine)
  if (loading) return loading
  loading = import("./ui-sound-engine.ts")
    .then((mod) => {
      engine = mod
      mod.setUiMuted(!isSoundOn())
      return mod
    })
    .catch(() => null)
    .finally(() => {
      loading = null
    })
  return loading
}

const warm = () => {
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => void loadEngine(), { timeout: 1200 })
  else window.setTimeout(() => void loadEngine(), 400)
}

const play = (id: UiCue, el: Element | null, event?: Event) => {
  if (document.hidden) return
  if (!isSoundOn() && id !== "toggle-on" && id !== "toggle-off") return
  const spatial = panFor(el)
  if (engine) {
    engine.setUiMuted(false)
    engine.playUiCue(id, event ?? el, spatial)
    return
  }
  void loadEngine().then((mod) => {
    if (!mod) return
    if (!isSoundOn() && id !== "toggle-on" && id !== "toggle-off") return
    mod.setUiMuted(false)
    mod.playUiCue(id, event ?? el, spatial)
  })
}

const mixerSheetOpen = () => {
  const dlg = document.querySelector<HTMLDialogElement>(".mixer-dialog")
  return !!dlg?.open && document.documentElement.classList.contains("mixer-open")
}

const queueOpen = () => !!document.querySelector<HTMLDialogElement>(".queue-dialog")?.open

const toggleCue = (btn: HTMLElement): UiCue =>
  btn.getAttribute("aria-pressed") === "true" ? "toggle-off" : "toggle-on"

const stemCue = (btn: HTMLElement): UiCue => {
  // Stems rest with aria-pressed false while the part is audible.
  const state = btn.getAttribute("data-state")
  return state === "on" || state === null ? "toggle-off" : "toggle-on"
}

const onPress = (el: HTMLElement, event: Event) => {
  if (el instanceof HTMLButtonElement && el.disabled) return
  if (el.closest("[hidden]")) return

  if (el.matches(".cd-sound")) return

  if (el.matches(CUE)) {
    play("select", el, event)
    return
  }
  if (el.matches(".dj-stem")) {
    if (el.hasAttribute("data-off")) return
    play(stemCue(el), el, event)
    return
  }
  if (el.matches(TOGGLE)) {
    if (el.matches(".dj-chip")) {
      if (el.classList.contains("is-muted")) play("toggle-on", el, event)
      else if (el.getAttribute("aria-pressed") === "true") play("toggle-off", el, event)
      else play("select", el, event)
      return
    }
    play(toggleCue(el), el, event)
    return
  }
  if (el.matches(".cd-mixer")) {
    play(mixerSheetOpen() ? "close" : "open", el, event)
    return
  }
  if (el.matches(".cd-track-btn,.dj-track-btn")) {
    play("open", el, event)
    return
  }
  if (el.matches(".queue-close")) {
    play("close", el, event)
    return
  }
  if (el.matches(TAP) || el.matches(OPENERS)) play("tap", el, event)
}

export const installUiSounds = () => {
  lastOn = isSoundOn()
  onSoundChange(() => {
    const on = isSoundOn()
    if (on === lastOn) {
      engine?.setUiMuted(!on)
      return
    }
    lastOn = on
    window.clearTimeout(muteTimer)
    if (on) {
      engine?.unlockUiAudio()
      play("toggle-on", document.querySelector(".cd-sound"))
      return
    }
    play("toggle-off", document.querySelector(".cd-sound"))
    muteTimer = window.setTimeout(() => {
      if (!isSoundOn()) engine?.setUiMuted(true)
    }, 140)
  })

  const fromEvent = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>(
    `${TAP},${CUE},${TOGGLE},.cd-mixer,.queue-close,${CLOSERS}`
  ) ?? null

  const handle = (e: Event) => {
    const el = fromEvent(e)
    if (!el) return
    if (el.matches(".mixer-backdrop")) {
      if (mixerSheetOpen()) play("close", el, e)
      return
    }
    onPress(el, e)
  }

  document.addEventListener(
    "pointerup",
    (e) => {
      if (e.pointerType === "mouse" || e.button !== 0) return
      lastTouchAt = performance.now()
      if (isSoundOn()) engine?.unlockUiAudio()
      handle(e)
    },
    { capture: true, passive: true }
  )

  document.addEventListener(
    "touchend",
    () => {
      if (isSoundOn()) engine?.unlockUiAudio()
    },
    { capture: true, passive: true }
  )

  document.addEventListener(
    "click",
    (e) => {
      const soundBtn = (e.target as Element | null)?.closest?.(".cd-sound")
      if (isSoundOn() || soundBtn) engine?.unlockUiAudio()
      if (e.detail !== 0 && performance.now() - lastTouchAt < 700) return
      handle(e)
    },
    { capture: true, passive: true }
  )

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return
    if (isSoundOn()) engine?.unlockUiAudio()
    if (mixerSheetOpen()) play("close", document.querySelector(".mixer-dialog"))
    else if (queueOpen()) play("close", document.querySelector(".queue-dialog"))
  })

  document.addEventListener("pointerdown", () => void loadEngine(), { capture: true, passive: true, once: true })
  void loadEngine()
  warm()
}
