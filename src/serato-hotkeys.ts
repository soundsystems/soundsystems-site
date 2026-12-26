// Serato DJ Pro keyboard map for the two-deck player. Pure matching and
// guards live here so the handlers in player.ts / dj.ts stay thin and the
// keymap can be tested without the audio engine.

export type DeckId = "a" | "b"

export type HotkeyEvent = {
  key: string
  code?: string
  shiftKey: boolean
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  repeat?: boolean
  isComposing?: boolean
  defaultPrevented?: boolean
}

export type HotkeyAction =
  | { type: "play"; deck: DeckId }
  | { type: "cue"; deck: DeckId; phase: "down" | "up" }
  | { type: "pad"; deck: DeckId; pad: number; phase: "down" | "up" }
  | { type: "sync"; deck: DeckId }
  | { type: "bend"; deck: DeckId; dir: -1 | 1; phase: "down" | "up" }
  | { type: "pitch"; deck: DeckId; dir: -1 | 1 }
  | { type: "double"; from: DeckId }
  | { type: "record" }
  | { type: "keylock"; deck: DeckId }
  | { type: "censor" }

/** Temporary pitch bend while the key is held, as a fraction of 1x. */
export const PITCH_BEND = 0.04
/** Pitch-fader step for Shift + bend keys, in percent. Matches the fader arrows. */
export const PITCH_STEP_PCT = 0.1

const PAD_A = ["1", "2", "3", "4", "5"] as const
const PAD_B = ["6", "7", "8", "9", "0"] as const

const letter = (key: string) => (key.length === 1 ? key.toLowerCase() : key)

const padOf = (key: string): { deck: DeckId; pad: number } | null => {
  const a = PAD_A.indexOf(key as (typeof PAD_A)[number])
  if (a >= 0) return { deck: "a", pad: a }
  const b = PAD_B.indexOf(key as (typeof PAD_B)[number])
  if (b >= 0) return { deck: "b", pad: b }
  return null
}

const modifierBlocked = (e: HotkeyEvent, allowShift: boolean, allowCtrlShift: boolean) => {
  if (e.metaKey || e.altKey) return true
  if (e.ctrlKey) return !(allowCtrlShift && e.shiftKey)
  if (e.shiftKey && !allowShift) return true
  return false
}

/** Map a key event to a deck/mixer action. Null when the key is not ours. */
export const resolveHotkey = (e: HotkeyEvent, phase: "down" | "up"): HotkeyAction | null => {
  if (e.isComposing || e.defaultPrevented) return null
  const key = letter(e.key)

  // Instant doubles: Shift+Left/Right, or Ctrl+Shift+Left/Right (Serato double).
  if (key === "ArrowLeft" || key === "ArrowRight") {
    if (phase !== "down" || e.repeat) return null
    if (!e.shiftKey || e.metaKey || e.altKey) return null
    return { type: "double", from: key === "ArrowLeft" ? "a" : "b" }
  }

  const pad = padOf(e.key)
  if (pad) {
    if (modifierBlocked(e, false, false)) return null
    if (phase === "down" && e.repeat) return null
    return { type: "pad", deck: pad.deck, pad: pad.pad, phase }
  }

  // Cue hold needs keyup even when Shift is down, so match the letter only.
  if (key === "i" || key === "k") {
    if (e.metaKey || e.ctrlKey || e.altKey) return null
    if (phase === "down" && (e.repeat || e.shiftKey)) return null
    return { type: "cue", deck: key === "i" ? "a" : "b", phase }
  }

  // Pitch bend is a hold: keyup releases even if Shift changed mid-hold.
  const bend =
    key === "e" ? { deck: "a" as const, dir: -1 as const }
    : key === "r" ? { deck: "a" as const, dir: 1 as const }
    : key === "d" ? { deck: "b" as const, dir: -1 as const }
    : key === "h" ? { deck: "b" as const, dir: 1 as const }
    : null
  if (bend) {
    if (e.metaKey || e.ctrlKey || e.altKey) return null
    if (e.shiftKey) {
      if (phase !== "down" || e.repeat) return null
      return { type: "pitch", deck: bend.deck, dir: bend.dir }
    }
    if (phase === "down" && e.repeat) return null
    return { type: "bend", deck: bend.deck, dir: bend.dir, phase }
  }

  // Shift+F is Deck B pitch up. Bare F stays the existing FX toggle.
  if (key === "f") {
    if (phase !== "down" || e.repeat) return null
    if (!e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return null
    return { type: "pitch", deck: "b", dir: 1 }
  }

  if (phase !== "down" || e.repeat) return null

  if (key === "w" || key === "s") {
    if (modifierBlocked(e, false, false)) return null
    return { type: "play", deck: key === "w" ? "a" : "b" }
  }

  // T / G sync. Shift+T / Shift+G hit the same latch (re-press unsyncs).
  if (key === "t" || key === "g") {
    if (modifierBlocked(e, true, false)) return null
    return { type: "sync", deck: key === "t" ? "a" : "b" }
  }

  if (e.key === "\\" || e.code === "Backslash") {
    if (modifierBlocked(e, false, false)) return null
    return { type: "record" }
  }

  if (e.key === "F5" || e.key === "F10") {
    if (modifierBlocked(e, false, false)) return null
    return { type: "keylock", deck: e.key === "F5" ? "a" : "b" }
  }

  if (key === "u") {
    if (modifierBlocked(e, false, false)) return null
    return { type: "censor" }
  }

  return null
}

export const isTypingTarget = (t: EventTarget | null) => {
  if (!t || typeof t !== "object") return false
  const el = t as { tagName?: string; type?: string; isContentEditable?: boolean; closest?: (s: string) => unknown }
  const tag = el.tagName?.toLowerCase()
  if (tag === "textarea" || tag === "select") return true
  if (tag === "input" && el.type !== "range") return true
  if (el.isContentEditable) return true
  return false
}

export const focusedControlOwnsKey = (t: EventTarget | null, action: HotkeyAction) => {
  if (!t || typeof t !== "object") return false
  const el = t as { closest?: (s: string) => Element | null; classList?: { contains: (s: string) => boolean } }
  const node = typeof el.closest === "function" ? (t as Element) : null
  if (!node) return false
  // Key dial uses 0 to reset; leave that alone.
  if (action.type === "pad" && action.deck === "b" && action.pad === 4 && node.closest(".dj-key-dial")) return true
  // Waveform Shift+arrows already seek; do not steal them for doubles.
  if (action.type === "double" && node.closest(".dj-wave-scrub")) return true
  return false
}

export const modalDialogOpen = (doc: Document = document) => {
  for (const dlg of doc.querySelectorAll<HTMLDialogElement>("dialog[open]")) {
    if (!dlg.classList.contains("mixer-dialog")) return true
  }
  const popup = doc.querySelector<HTMLElement>(".dialog-popup")
  if (!popup) return false
  if (popup.hasAttribute("hidden") || popup.getAttribute("aria-hidden") === "true") return false
  if (popup.hasAttribute("data-ending-style")) return false
  return popup.getClientRects().length > 0
}

export const playerSurfaceReady = (doc: Document = document) => {
  const player = doc.querySelector<HTMLElement>(".cd-player")
  return !!player && !player.hidden
}

export const hotkeysBlocked = (opts: {
  target: EventTarget | null
  active: EventTarget | null
  action: HotkeyAction
  doc?: Document
}) => {
  if (isTypingTarget(opts.target) || isTypingTarget(opts.active)) return true
  const doc = opts.doc ?? document
  if (modalDialogOpen(doc)) return true
  if (!playerSurfaceReady(doc)) return true
  if (focusedControlOwnsKey(opts.target, opts.action) || focusedControlOwnsKey(opts.active, opts.action)) return true
  return false
}

/** Existing shortcuts that this map must never claim. */
export const reservedHotkey = (e: HotkeyEvent) => {
  const key = letter(e.key)
  if (e.key === " " || e.key === "Spacebar" || key === "c" || (key === "f" && !e.shiftKey) || e.key === "Escape") return true
  return false
}
