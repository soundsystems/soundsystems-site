// Hidden master-color model choice. LEM stays the default.
// The mixer lock long-press cycles the three models.

export const COLOR_MODELS = ["lem", "urei", "boz"] as const
export type ColorModel = (typeof COLOR_MODELS)[number]

export const COLOR_MODEL_STORE = "ss-color-model"
export const COLOR_HOLD_MS = 666
export const COLOR_FLASH_MS = 1300
export const COLOR_XFADE_S = 0.04

export const COLOR_FLASH_NAME: Record<ColorModel, string> = {
  lem: "lem dm 82",
  urei: "urei 1620",
  boz: "bozak"
}

export const isColorModel = (v: unknown): v is ColorModel =>
  v === "lem" || v === "urei" || v === "boz"

export const nextColorModel = (model: ColorModel): ColorModel => {
  const i = COLOR_MODELS.indexOf(model)
  return COLOR_MODELS[(i + 1) % COLOR_MODELS.length]!
}

export const readColorModel = (): ColorModel => {
  try {
    const v = localStorage.getItem(COLOR_MODEL_STORE)
    if (isColorModel(v)) return v
  } catch {}
  return "lem"
}

export const writeColorModel = (model: ColorModel) => {
  try {
    localStorage.setItem(COLOR_MODEL_STORE, model)
  } catch {}
}

/** Hold vs tap: a press shorter than the hold window stays a tap. */
export const holdReached = (heldMs: number, holdMs = COLOR_HOLD_MS) => heldMs >= holdMs
