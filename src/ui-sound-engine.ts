// Isolated Pipiu player for UI cues. Loaded lazily so the first paint stays
// free of the sound library. @pipiu/core always creates its own AudioContext,
// so this never joins the DJ worklet graph. Unlock follows the same iOS rules
// as src/sound.ts: playback session, resume, and a silent one-sample buffer.

import { createSoundPlayer, spatialFromInteraction, type SpatialOptions } from "@pipiu/core"
import { close } from "@pipiu/core/sounds/close"
import { open } from "@pipiu/core/sounds/open"
import { select } from "@pipiu/core/sounds/select"
import { tap } from "@pipiu/core/sounds/tap"
import { toggleOff } from "@pipiu/core/sounds/toggle-off"
import { toggleOn } from "@pipiu/core/sounds/toggle-on"

export type UiCue = "tap" | "select" | "toggle-on" | "toggle-off" | "open" | "close"

export const UI_MASTER_VOLUME = 1

export const CUE_VOLUME: Record<UiCue, number> = {
  tap: 0.92,
  select: 0.95,
  "toggle-on": 1,
  "toggle-off": 0.95,
  open: 1,
  close: 1
}

type AudioSessionNav = Navigator & { audioSession?: { type: string } }
type AnyWindow = Window & { webkitAudioContext?: typeof AudioContext }

const player = createSoundPlayer([tap, select, toggleOn, toggleOff, open, close], {
  volume: UI_MASTER_VOLUME,
  muted: true,
  maxPolyphony: 3,
  overlap: false,
  spatial: true,
  spatialMode: "stereo"
})

let uiCtx: AudioContext | null = null

const setPlaybackSession = () => {
  try {
    const session = (navigator as AudioSessionNav).audioSession
    if (session) session.type = "playback"
  } catch {}
}

const captureContext = (): (() => void) => {
  const w = window as AnyWindow
  const Orig = window.AudioContext ?? w.webkitAudioContext
  if (!Orig) return () => {}
  const wrapped = class extends Orig {
    constructor(...args: ConstructorParameters<typeof AudioContext>) {
      super(...args)
      uiCtx = this
    }
  }
  window.AudioContext = wrapped as typeof AudioContext
  if (w.webkitAudioContext) w.webkitAudioContext = wrapped as typeof AudioContext
  return () => {
    window.AudioContext = Orig
    if (w.webkitAudioContext) w.webkitAudioContext = Orig
  }
}

const unlockCaptured = (ctx: AudioContext) => {
  if (ctx.state !== "running") void ctx.resume().catch(() => {})
  try {
    const buffer = ctx.createBuffer(1, 1, 22050)
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.connect(ctx.destination)
    src.start(0)
  } catch {}
}

// Must run inside a click / pointerup / touchend / key gesture.
export const unlockUiAudio = () => {
  setPlaybackSession()
  if (uiCtx) {
    unlockCaptured(uiCtx)
    void player.initialize()
    return
  }
  const restore = captureContext()
  try {
    void player.initialize()
  } finally {
    restore()
  }
  if (uiCtx) unlockCaptured(uiCtx)
}

export const setUiMuted = (muted: boolean) => {
  player.setMuted(muted)
  if (muted) player.stopAll()
}

export const playUiCue = (
  id: UiCue,
  source?: Event | Element | null,
  spatial?: Pick<SpatialOptions, "x" | "y">
) => {
  unlockUiAudio()
  const pan = spatial ?? spatialFromInteraction(source) ?? { x: 0 }
  void player.play(id, {
    volume: CUE_VOLUME[id],
    spatial: { mode: "stereo", intensity: 0.62, distance: 0.22, ...pan }
  })
}
