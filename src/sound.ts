// Sound toggle controller. This file is in the main bundle and stays tiny:
// the AudioContext is created synchronously inside the tap (so iOS unlocks
// audio), and everything else (the engine, the worklet) is imported lazily.

import { setSpinListener } from "./cd-drag.ts"
import type { Engine } from "./sound-engine.ts"

const KEY = "ss-sound"

type AudioSessionNav = Navigator & { audioSession?: { type: string } }
type AnyWindow = Window & { webkitAudioContext?: typeof AudioContext }

let wanted = false
let ctx: AudioContext | null = null
let engine: Engine | null = null
let enginePromise: Promise<Engine | null> | null = null
let failed = false

const read = () => {
  try {
    return localStorage.getItem(KEY) === "1"
  } catch {
    return false
  }
}
const write = (on: boolean) => {
  try {
    localStorage.setItem(KEY, on ? "1" : "0")
  } catch {}
}

export const getEngine = () => engine
export const isSoundOn = () => wanted

type Listener = () => void
const listeners = new Set<Listener>()
export const onSoundChange = (fn: Listener) => {
  listeners.add(fn)
}
const emit = () => listeners.forEach((fn) => fn())

// Must run inside a user gesture. Creates and unlocks the context.
export const unlockAudio = (): AudioContext | null => {
  if (failed) return null
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as AnyWindow).webkitAudioContext
    if (!Ctor || !("audioWorklet" in Ctor.prototype)) {
      failed = true
      return null
    }
    try {
      // iOS: route Web Audio as "playback" so the silent switch doesn't mute it.
      const s = (navigator as AudioSessionNav).audioSession
      if (s) s.type = "playback"
    } catch {}
    ctx = new Ctor({ latencyHint: "interactive" })
  }
  if (ctx.state !== "running") void ctx.resume().catch(() => {})
  try {
    // A silent one-sample buffer completes the iOS unlock.
    const b = ctx.createBuffer(1, 1, 22050)
    const src = ctx.createBufferSource()
    src.buffer = b
    src.connect(ctx.destination)
    src.start(0)
  } catch {}
  return ctx
}

export const loadEngine = (): Promise<Engine | null> => {
  if (engine) return Promise.resolve(engine)
  if (enginePromise) return enginePromise
  if (!ctx) return Promise.resolve(null)
  const c = ctx
  enginePromise = import("./sound-engine.ts")
    .then((m) => m.createEngine(c))
    .then((e) => {
      engine = e
      e.setEnabled(wanted)
      setSpinListener(onFrame)
      emit()
      return e
    })
    .catch(() => {
      failed = true
      wanted = false
      write(false)
      syncUi()
      return null
    })
  return enginePromise
}

const onFrame = (f: Parameters<NonNullable<Parameters<typeof setSpinListener>[0]>>[0]) => {
  engine?.frame(f)
}

// Keep the context alive while a track is playing even if sound is muted, so
// the playhead stays in step with the disc.
let keepRunning: () => boolean = () => false
export const setKeepRunning = (fn: () => boolean) => {
  keepRunning = fn
}

export const setSound = (on: boolean, opts?: { quiet?: boolean }) => {
  wanted = on
  write(on)
  if (on) {
    unlockAudio()
    void loadEngine().then((e) => {
      if (!e || !wanted) return
      e.setEnabled(true)
      void e.ctx.resume().catch(() => {})
      if (!opts?.quiet && !e.hasTrack()) e.blip()
    })
  } else {
    engine?.setEnabled(false)
    window.setTimeout(() => {
      if (!wanted && !keepRunning()) void ctx?.suspend().catch(() => {})
    }, 400)
  }
  syncUi()
  emit()
}

export const soundSupported = () => !failed

const syncUi = () => {
  document.querySelectorAll<HTMLButtonElement>(".cd-sound").forEach((b) => {
    const v = wanted ? "true" : "false"
    if (b.getAttribute("aria-pressed") !== v) b.setAttribute("aria-pressed", v)
    b.disabled = failed
    b.title = failed ? "Sound isn't supported in this browser" : wanted ? "Sound on" : "Sound off"
  })
}

export const installSound = () => {
  wanted = read()
  syncUi()

  document.addEventListener("click", (e) => {
    const btn = (e.target as Element | null)?.closest?.<HTMLButtonElement>(".cd-sound")
    if (btn) {
      e.preventDefault()
      setSound(!wanted)
    }
  })

  // The saved preference is "on" but browsers only allow audio after a
  // gesture: unlock on the first touch/click/key anywhere. pointerup and click
  // are what iOS counts, so listen for those too.
  const unlockOnGesture = () => {
    if (wanted && !failed) {
      unlockAudio()
      void loadEngine()
    }
    if (ctx && ctx.state === "running" && engine) {
      for (const t of ["pointerup", "click", "keydown"]) document.removeEventListener(t, unlockOnGesture, true)
    }
  }
  for (const t of ["pointerdown", "pointerup", "click", "keydown"]) {
    document.addEventListener(t, unlockOnGesture, true)
  }

  document.addEventListener("visibilitychange", () => {
    if (!ctx) return
    if (document.hidden) void ctx.suspend().catch(() => {})
    else if (wanted || keepRunning()) void ctx.resume().catch(() => {})
  })

  // The app re-renders on route changes and may recreate the buttons.
  let queued = false
  const root = document.getElementById("app")
  if (root) {
    new MutationObserver(() => {
      if (queued) return
      queued = true
      requestAnimationFrame(() => {
        queued = false
        syncUi()
        emit()
      })
    }).observe(root, { childList: true, subtree: true })
  }
  // Hydration may land after this runs; sync again once it has settled.
  window.setTimeout(syncUi, 300)
}
