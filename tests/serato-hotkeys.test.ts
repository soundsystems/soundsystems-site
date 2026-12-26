import assert from "node:assert/strict"
import { test } from "node:test"
import {
  focusedControlOwnsKey,
  hotkeysBlocked,
  isTypingTarget,
  modalDialogOpen,
  playerSurfaceReady,
  reservedHotkey,
  resolveHotkey,
  type HotkeyAction,
  type HotkeyEvent
} from "../src/serato-hotkeys.ts"

const ev = (partial: Partial<HotkeyEvent> & { key: string }): HotkeyEvent => ({
  shiftKey: false,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  ...partial
})

const down = (key: string, extra: Partial<HotkeyEvent> = {}) => resolveHotkey(ev({ key, ...extra }), "down")
const up = (key: string, extra: Partial<HotkeyEvent> = {}) => resolveHotkey(ev({ key, ...extra }), "up")

test("W and S play deck A and deck B", () => {
  assert.deepEqual(down("w"), { type: "play", deck: "a" })
  assert.deepEqual(down("W"), { type: "play", deck: "a" })
  assert.deepEqual(down("s"), { type: "play", deck: "b" })
  assert.deepEqual(down("S"), { type: "play", deck: "b" })
})

test("I and K cue deck A and deck B on keydown and keyup", () => {
  assert.deepEqual(down("i"), { type: "cue", deck: "a", phase: "down" })
  assert.deepEqual(up("i"), { type: "cue", deck: "a", phase: "up" })
  assert.deepEqual(down("K"), { type: "cue", deck: "b", phase: "down" })
  assert.deepEqual(up("k"), { type: "cue", deck: "b", phase: "up" })
})

test("cue keyup still maps when Shift changed during the hold", () => {
  assert.deepEqual(up("i", { shiftKey: true }), { type: "cue", deck: "a", phase: "up" })
})

test("number keys hit the first five pads on each deck", () => {
  assert.deepEqual(down("1"), { type: "pad", deck: "a", pad: 0, phase: "down" })
  assert.deepEqual(down("5"), { type: "pad", deck: "a", pad: 4, phase: "down" })
  assert.deepEqual(up("3"), { type: "pad", deck: "a", pad: 2, phase: "up" })
  assert.deepEqual(down("6"), { type: "pad", deck: "b", pad: 0, phase: "down" })
  assert.deepEqual(down("0"), { type: "pad", deck: "b", pad: 4, phase: "down" })
  assert.deepEqual(up("9"), { type: "pad", deck: "b", pad: 3, phase: "up" })
})

test("T and G toggle pitch sync, including Shift for unsync", () => {
  assert.deepEqual(down("t"), { type: "sync", deck: "a" })
  assert.deepEqual(down("g"), { type: "sync", deck: "b" })
  assert.deepEqual(down("T", { shiftKey: true }), { type: "sync", deck: "a" })
  assert.deepEqual(down("G", { shiftKey: true }), { type: "sync", deck: "b" })
})

test("E R D H bend while held; H is deck B up because F stays FX", () => {
  assert.deepEqual(down("e"), { type: "bend", deck: "a", dir: -1, phase: "down" })
  assert.deepEqual(up("e"), { type: "bend", deck: "a", dir: -1, phase: "up" })
  assert.deepEqual(down("r"), { type: "bend", deck: "a", dir: 1, phase: "down" })
  assert.deepEqual(down("d"), { type: "bend", deck: "b", dir: -1, phase: "down" })
  assert.deepEqual(down("h"), { type: "bend", deck: "b", dir: 1, phase: "down" })
  assert.equal(down("f"), null)
})

test("Shift + bend keys step tempo instead of bending", () => {
  assert.deepEqual(down("e", { shiftKey: true }), { type: "pitch", deck: "a", dir: -1 })
  assert.deepEqual(down("r", { shiftKey: true }), { type: "pitch", deck: "a", dir: 1 })
  assert.deepEqual(down("d", { shiftKey: true }), { type: "pitch", deck: "b", dir: -1 })
  assert.deepEqual(down("f", { shiftKey: true }), { type: "pitch", deck: "b", dir: 1 })
  assert.deepEqual(down("F", { shiftKey: true }), { type: "pitch", deck: "b", dir: 1 })
})

test("Shift arrows instant-double, including Ctrl+Shift", () => {
  assert.deepEqual(down("ArrowLeft", { shiftKey: true }), { type: "double", from: "a" })
  assert.deepEqual(down("ArrowRight", { shiftKey: true }), { type: "double", from: "b" })
  assert.deepEqual(down("ArrowLeft", { shiftKey: true, ctrlKey: true }), { type: "double", from: "a" })
  assert.deepEqual(down("ArrowRight", { shiftKey: true, ctrlKey: true }), { type: "double", from: "b" })
  assert.equal(down("ArrowLeft"), null)
})

test("record, keylock and deck A censor use free Serato keys", () => {
  assert.deepEqual(down("\\"), { type: "record" })
  assert.deepEqual(down("F5"), { type: "keylock", deck: "a" })
  assert.deepEqual(down("F10"), { type: "keylock", deck: "b" })
  assert.deepEqual(down("u"), { type: "censor" })
})

test("repeat, composing and defaultPrevented do not retrigger toggles", () => {
  assert.equal(down("w", { repeat: true }), null)
  assert.equal(down("i", { repeat: true }), null)
  assert.equal(down("w", { isComposing: true }), null)
  assert.equal(down("s", { defaultPrevented: true }), null)
})

test("meta ctrl and alt block deck keys unless the combo is intended", () => {
  assert.equal(down("w", { metaKey: true }), null)
  assert.equal(down("i", { ctrlKey: true }), null)
  assert.equal(down("t", { altKey: true }), null)
  assert.equal(down("1", { shiftKey: true }), null)
  assert.equal(down("e", { ctrlKey: true }), null)
})

test("existing Space C F and Escape stay reserved", () => {
  assert.equal(down(" "), null)
  assert.equal(down("c"), null)
  assert.equal(down("C"), null)
  assert.equal(down("f"), null)
  assert.equal(down("Escape"), null)
  assert.equal(reservedHotkey(ev({ key: " " })), true)
  assert.equal(reservedHotkey(ev({ key: "c" })), true)
  assert.equal(reservedHotkey(ev({ key: "f" })), true)
  assert.equal(reservedHotkey(ev({ key: "F", shiftKey: true })), false)
  assert.equal(reservedHotkey(ev({ key: "Escape" })), true)
  assert.equal(reservedHotkey(ev({ key: "w" })), false)
})

test("typing targets block hotkeys and range inputs do not", () => {
  assert.equal(isTypingTarget({ tagName: "INPUT", type: "text" } as unknown as EventTarget), true)
  assert.equal(isTypingTarget({ tagName: "TEXTAREA" } as unknown as EventTarget), true)
  assert.equal(isTypingTarget({ tagName: "SELECT" } as unknown as EventTarget), true)
  assert.equal(isTypingTarget({ tagName: "DIV", isContentEditable: true } as unknown as EventTarget), true)
  assert.equal(isTypingTarget({ tagName: "INPUT", type: "range" } as unknown as EventTarget), false)
  assert.equal(isTypingTarget({ tagName: "BUTTON" } as unknown as EventTarget), false)
})

test("queue and connect dialogs block; the mixer sheet does not", () => {
  const mixerOnly = {
    querySelectorAll: () => [{ classList: { contains: (c: string) => c === "mixer-dialog" } }],
    querySelector: () => null
  } as unknown as Document
  const queueOpen = {
    querySelectorAll: () => [{ classList: { contains: () => false } }],
    querySelector: () => null
  } as unknown as Document
  const connectOpen = {
    querySelectorAll: () => [],
    querySelector: () => ({
      hasAttribute: () => false,
      getAttribute: () => null,
      getClientRects: () => [{ width: 10 }]
    })
  } as unknown as Document
  assert.equal(modalDialogOpen(mixerOnly), false)
  assert.equal(modalDialogOpen(queueOpen), true)
  assert.equal(modalDialogOpen(connectOpen), true)
})

test("hidden player surface blocks hotkeys", () => {
  const hidden = {
    querySelector: () => ({ hidden: true })
  } as unknown as Document
  const shown = {
    querySelector: () => ({ hidden: false })
  } as unknown as Document
  const missing = {
    querySelector: () => null
  } as unknown as Document
  assert.equal(playerSurfaceReady(hidden), false)
  assert.equal(playerSurfaceReady(shown), true)
  assert.equal(playerSurfaceReady(missing), false)
})

test("hotkeysBlocked covers typing, dialogs, hidden player and owned keys", () => {
  const play: HotkeyAction = { type: "play", deck: "a" }
  const shown = {
    querySelectorAll: () => [],
    querySelector: (sel: string) => (sel === ".cd-player" ? { hidden: false } : null)
  } as unknown as Document
  assert.equal(
    hotkeysBlocked({
      target: { tagName: "INPUT", type: "text" } as unknown as EventTarget,
      active: null,
      action: play,
      doc: shown
    }),
    true
  )
  const hidden = {
    querySelectorAll: () => [],
    querySelector: (sel: string) => (sel === ".cd-player" ? { hidden: true } : null)
  } as unknown as Document
  assert.equal(hotkeysBlocked({ target: null, active: null, action: play, doc: hidden }), true)
  assert.equal(hotkeysBlocked({ target: null, active: null, action: play, doc: shown }), false)
})

test("waveform Shift+arrows and key-dial 0 stay with the focused control", () => {
  const wave = {
    closest: (sel: string) => (sel === ".dj-wave-scrub" ? {} : null)
  } as unknown as Element
  const dial = {
    closest: (sel: string) => (sel === ".dj-key-dial" ? {} : null)
  } as unknown as Element
  assert.equal(focusedControlOwnsKey(wave, { type: "double", from: "a" }), true)
  assert.equal(focusedControlOwnsKey(dial, { type: "pad", deck: "b", pad: 4, phase: "down" }), true)
  assert.equal(focusedControlOwnsKey(dial, { type: "pad", deck: "a", pad: 0, phase: "down" }), false)
})
