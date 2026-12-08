// Two-deck controls, loaded lazily once the playlist has tracks (player.ts).
// Deck A is the big disc, deck B the small one: the same track (an "instant
// double", one decoded buffer, two playheads in the audio engine), each on its
// own platter. Pitch faders change platter speed (vinyl style), the
// crossfader mixes the decks with an equal-power curve, and the tool row jumps
// the last touched deck by a beat fraction or snaps deck B back onto deck A.

import { matchPlatter, nudgePlatter, onPlatterTouch, type Deck } from "./cd-drag.ts"
import { DEG_PER_SEC_AT_1X } from "./sound-engine-consts.ts"
import {
  bpmIsManual,
  currentBpm,
  currentTrack,
  getPitch,
  onPlayerChange,
  setPitch,
  trackReady
} from "./player.ts"
import { getEngine, onSoundChange } from "./sound.ts"

const RANGE = 8 // pitch fader range, +/- percent
const DETENT = 0.35 // snap to 0 within this many percent
const INTERVALS = [
  { v: 1 / 8, label: "1/8" },
  { v: 1 / 4, label: "1/4" },
  { v: 1 / 2, label: "1/2" }
] as const

let iv = 1
let target: Deck = "a"
let xf = 0
let installed = false

/** Seconds per jump at the current BPM and interval (pitch not included:
 * the jump is in track time, which is what stays on the beat grid). */
export const jumpSeconds = () => {
  const bpm = currentBpm()
  return bpm ? (60 / bpm) * INTERVALS[iv].v : 0
}

const fmtPct = (p: number) => `${p > 0 ? "+" : p < 0 ? "\u2212" : "\u00b1"}${Math.abs(p * 100).toFixed(1)}%`

const sync = () => {
  const ready = trackReady()
  const bpm = currentBpm()
  const t = currentTrack()
  document.querySelectorAll<HTMLElement>(".dj").forEach((root) => {
    for (const d of ["a", "b"] as const) {
      const p = getPitch(d)
      const input = root.querySelector<HTMLInputElement>(`.dj-pitch[data-deck="${d}"]`)
      if (input && document.activeElement !== input) {
        const v = String(+(p * 100).toFixed(2))
        if (input.value !== v) input.value = v
      }
      const out = root.querySelector<HTMLElement>(`.dj-pitch-val[data-deck="${d}"]`)
      if (out) {
        const text = fmtPct(p)
        if (out.textContent !== text) out.textContent = text
      }
      if (input) input.setAttribute("aria-valuetext", `${fmtPct(p)}${bpm ? `, ${(bpm * (1 + p)).toFixed(1)} BPM` : ""}`)
      const chip = root.querySelector<HTMLElement>(`.dj-chip[data-deck="${d}"]`)
      if (chip) {
        chip.classList.toggle("is-target", target === d)
        chip.setAttribute("aria-pressed", target === d ? "true" : "false")
      }
      const bpmEl = root.querySelector<HTMLElement>(`.dj-bpm[data-deck="${d}"]`)
      if (bpmEl) {
        const text = bpm ? (bpm * (1 + p)).toFixed(1) : "--.-"
        if (bpmEl.textContent !== text) bpmEl.textContent = text
      }
    }
    root.querySelector(".dj-disc")?.classList.toggle("is-target", target === "b")
    const frac = root.querySelector<HTMLElement>(".dj-frac")
    if (frac && frac.textContent !== INTERVALS[iv].label) frac.textContent = INTERVALS[iv].label
    const ivBtn = root.querySelector<HTMLButtonElement>(".dj-interval")
    if (ivBtn) {
      const label = `Jump size: ${INTERVALS[iv].label} beat. Tap to change`
      if (ivBtn.getAttribute("aria-label") !== label) ivBtn.setAttribute("aria-label", label)
      ivBtn.title = `jump ${INTERVALS[iv].label} beat`
    }
    const deckName = target.toUpperCase()
    root.querySelectorAll<HTMLButtonElement>(".dj-skip-back,.dj-skip-fwd").forEach((b) => {
      b.disabled = !ready || !bpm
      const back = b.classList.contains("dj-skip-back")
      const label = `Jump deck ${deckName} ${back ? "back" : "forward"} ${INTERVALS[iv].label} beat`
      if (b.getAttribute("aria-label") !== label) b.setAttribute("aria-label", label)
      b.title = `${back ? "back" : "forward"} ${INTERVALS[iv].label} beat (deck ${target})`
    })
    const rs = root.querySelector<HTMLButtonElement>(".dj-resync")
    if (rs) rs.disabled = !ready
    const tempo = root.querySelector<HTMLElement>(".dj-tempo")
    if (tempo) tempo.title = bpm ? `${bpm} BPM${bpmIsManual() ? " (set in admin)" : " (detected)"}` : "BPM not known yet"
    const art = root.querySelector<HTMLImageElement>(".dj-label-art")
    if (art) {
      const src = t?.art ?? ""
      if ((art.getAttribute("src") ?? "") !== src) {
        if (src) art.setAttribute("src", src)
        else art.removeAttribute("src")
      }
      art.hidden = !src
    }
  })
}

const setTarget = (d: Deck) => {
  if (target === d) return
  target = d
  sync()
}

const jump = (dir: 1 | -1) => {
  const eng = getEngine()
  const secs = jumpSeconds()
  if (!eng || !trackReady() || !secs) return
  eng.skip(target, secs * dir)
  // Turn the platter by the same amount of record, so disc and audio agree.
  nudgePlatter(target, secs * dir * DEG_PER_SEC_AT_1X)
}

const resync = () => {
  const eng = getEngine()
  if (!eng || !trackReady()) return
  setPitch("b", getPitch("a"))
  eng.resync()
  matchPlatter("a", "b")
  sync()
}

const onPitchInput = (input: HTMLInputElement) => {
  const d: Deck = input.dataset.deck === "b" ? "b" : "a"
  let v = Number(input.value)
  if (!Number.isFinite(v)) v = 0
  if (Math.abs(v) < DETENT) {
    v = 0
    if (input.value !== "0") input.value = "0"
  }
  setPitch(d, Math.max(-RANGE, Math.min(RANGE, v)) / 100)
  setTarget(d)
  sync()
}

const resetPitch = (input: HTMLInputElement) => {
  input.value = "0"
  onPitchInput(input)
}

export const installDj = () => {
  if (installed) return
  installed = true

  document.addEventListener("input", (e) => {
    const el = e.target as HTMLElement | null
    if (el instanceof HTMLInputElement && el.classList.contains("dj-pitch")) onPitchInput(el)
    else if (el instanceof HTMLInputElement && el.classList.contains("dj-xfade")) {
      xf = Math.max(0, Math.min(1, Number(el.value) || 0))
      getEngine()?.setXfade(xf)
      el.setAttribute("aria-valuetext", xf < 0.02 ? "deck A" : xf > 0.98 ? "deck B" : `${Math.round((1 - xf) * 100)}% A, ${Math.round(xf * 100)}% B`)
    }
  })

  // Double tap (or double click) a pitch fader to reset it to 0.
  let lastTap = { t: 0, el: null as Element | null, x: 0, y: 0 }
  document.addEventListener("pointerup", (e) => {
    const el = (e.target as Element | null)?.closest?.(".dj-pitch")
    if (!(el instanceof HTMLInputElement)) return
    const now = performance.now()
    if (lastTap.el === el && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 24) {
      resetPitch(el)
      lastTap = { t: 0, el: null, x: 0, y: 0 }
    } else {
      lastTap = { t: now, el, x: e.clientX, y: e.clientY }
    }
  })
  document.addEventListener("dblclick", (e) => {
    const el = (e.target as Element | null)?.closest?.(".dj-pitch")
    if (el instanceof HTMLInputElement) resetPitch(el)
  })
  document.addEventListener("focusin", (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>(".dj-pitch")
    if (el) setTarget(el.dataset.deck === "b" ? "b" : "a")
  })

  document.addEventListener("click", (e) => {
    const el = e.target as Element | null
    const btn = el?.closest?.<HTMLElement>(".dj-skip-back,.dj-skip-fwd,.dj-interval,.dj-resync,.dj-chip")
    if (!btn) return
    if (btn.classList.contains("dj-skip-back")) jump(-1)
    else if (btn.classList.contains("dj-skip-fwd")) jump(1)
    else if (btn.classList.contains("dj-interval")) {
      iv = (iv + 1) % INTERVALS.length
      sync()
    } else if (btn.classList.contains("dj-resync")) resync()
    else if (btn.classList.contains("dj-chip")) setTarget(btn.dataset.deck === "b" ? "b" : "a")
  })

  onPlatterTouch(setTarget)
  onSoundChange(() => {
    getEngine()?.setXfade(xf)
    sync()
  })
  onPlayerChange(sync)
  getEngine()?.setXfade(xf)
  sync()
}
