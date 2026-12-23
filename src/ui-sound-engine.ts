// Isolated Pipiu player for UI cues. Loaded lazily so the first paint stays
// free of the sound library. Uses its own AudioContext: never the deck engine.

import { createSoundPlayer, spatialFromInteraction, type SpatialOptions } from "@pipiu/core"
import { close } from "@pipiu/core/sounds/close"
import { open } from "@pipiu/core/sounds/open"
import { select } from "@pipiu/core/sounds/select"
import { tap } from "@pipiu/core/sounds/tap"
import { toggleOff } from "@pipiu/core/sounds/toggle-off"
import { toggleOn } from "@pipiu/core/sounds/toggle-on"

export type UiCue = "tap" | "select" | "toggle-on" | "toggle-off" | "open" | "close"

const CUE_VOLUME: Record<UiCue, number> = {
  tap: 0.42,
  select: 0.38,
  "toggle-on": 0.4,
  "toggle-off": 0.38,
  open: 0.28,
  close: 0.28
}

const player = createSoundPlayer([tap, select, toggleOn, toggleOff, open, close], {
  volume: 0.18,
  muted: true,
  maxPolyphony: 3,
  overlap: false,
  spatial: true,
  spatialMode: "stereo"
})

export const setUiMuted = (muted: boolean) => {
  player.setMuted(muted)
  if (muted) player.stopAll()
}

export const playUiCue = (
  id: UiCue,
  source?: Event | Element | null,
  spatial?: Pick<SpatialOptions, "x" | "y">
) => {
  const pan = spatial ?? spatialFromInteraction(source) ?? { x: 0 }
  void player.play(id, {
    volume: CUE_VOLUME[id],
    spatial: { mode: "stereo", intensity: 0.72, distance: 0.28, ...pan }
  })
}
