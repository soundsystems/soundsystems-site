// Two-deck controls, loaded lazily once the playlist has tracks (player.ts).
// Deck A is the big disc, deck B the small one: the same track (an "instant
// double", one decoded buffer, two playheads in the audio engine), each on its
// own platter. Pitch faders change platter speed (vinyl style), the
// crossfader mixes the decks with an equal-power curve, and the tool row jumps
// the last touched deck by a beat fraction or snaps deck B back onto deck A.
// Link (on by default) moves both pitch faders together and makes either disc
// scratch both. Two FX dials (CDJ beat-FX style) drive the master FX bus.

import {
  matchPlatter,
  nudgePlatter,
  onPlatterTouch,
  plattersLinked,
  setPlattersLinked,
  type Deck
} from "./cd-drag.ts"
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

const RANGES = [33, 66] as const // pitch fader range, +/- percent
const DETENT = 0.3 // snap to 0 within this many percent
// Power-of-two beat steps, 1/32 beat to 32 beats.
const BEATS = [
  { v: 1 / 32, label: "1/32" },
  { v: 1 / 16, label: "1/16" },
  { v: 1 / 8, label: "1/8" },
  { v: 1 / 4, label: "1/4" },
  { v: 1 / 2, label: "1/2" },
  { v: 1, label: "1" },
  { v: 2, label: "2" },
  { v: 4, label: "4" },
  { v: 8, label: "8" },
  { v: 16, label: "16" },
  { v: 32, label: "32" }
] as const
const INTERVALS = [
  { v: 1 / 8, label: "1/8" },
  { v: 1 / 4, label: "1/4" },
  { v: 1 / 2, label: "1/2" }
] as const

let iv = 1
let rangeIx = 0
const range = () => RANGES[rangeIx]
let fxType: "reverb" | "flanger" = "reverb"
let fxWet = 0 // percent
let fxBeat = 5 // index into BEATS (1 beat)
let target: Deck = "a"
let xf = 0
let installed = false

/** Seconds per jump at the current BPM and interval (pitch not included:
 * the jump is in track time, which is what stays on the beat grid). */
export const jumpSeconds = () => {
  const bpm = currentBpm()
  return bpm ? (60 / bpm) * INTERVALS[iv].v : 0
}

// Fader position x in [-1, 1] <-> pitch in percent: pct = R * sign(x) * x^2,
// so the middle of the fader is fine-grained and the ends are fast.
const posToPct = (x: number) => {
  const r = range()
  const v = Math.round(r * Math.sign(x) * x * x * 10) / 10
  return Math.abs(v) < DETENT ? 0 : Math.max(-r, Math.min(r, v))
}
const pctToPos = (pct: number) => Math.sign(pct) * Math.sqrt(Math.min(1, Math.abs(pct) / range()))

/** Step length in seconds at the playing tempo (deck A, or B when the
 * crossfader is on B's side). Falls back to 120 BPM. */
export const fxSeconds = () => {
  const d: Deck = xf > 0.5 ? "b" : "a"
  const bpm = (currentBpm() || 120) * (1 + getPitch(d))
  return (BEATS[fxBeat].v * 60) / bpm
}
const applyFx = () => getEngine()?.setFx({ type: fxType, wet: fxWet / 100, seconds: fxSeconds() })

// Mirrors the clamps in sound-engine.ts setFx, so the readout matches what
// is heard: flanger LFO period 1/16 s to 64 s, reverb decay 0.12 s to 32 s.
const effectiveFxSeconds = (sec: number) =>
  fxType === "flanger"
    ? Math.max(1 / 16, Math.min(64, sec))
    : Math.max(0.12, Math.min(32, sec))
const fmtFxSeconds = (sec: number) => (sec < 1 ? `${Math.round(sec * 1000)} ms` : `${sec.toFixed(sec < 10 ? 2 : 1)} s`)
let fxTimer = 0
const applyFxSoon = () => {
  window.clearTimeout(fxTimer)
  fxTimer = window.setTimeout(applyFx, 120)
}

const fmtPct = (p: number) => `${p > 0 ? "+" : p < 0 ? "\u2212" : "\u00b1"}${Math.abs(p * 100).toFixed(1)}%`

const sync = (force = false) => {
  const ready = trackReady()
  const bpm = currentBpm()
  const t = currentTrack()
  document.querySelectorAll<HTMLElement>(".dj").forEach((root) => {
    for (const d of ["a", "b"] as const) {
      const p = getPitch(d)
      const input = root.querySelector<HTMLInputElement>(`.dj-pitch[data-deck="${d}"]`)
      if (input && (force || document.activeElement !== input || Math.abs(posToPct(Number(input.value)) - p * 100) > 0.05)) {
        const v = String(+pctToPos(p * 100).toFixed(3))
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
    const link = root.querySelector<HTMLButtonElement>(".dj-link")
    if (link) {
      const on = plattersLinked()
      link.setAttribute("aria-pressed", on ? "true" : "false")
      link.title = on ? "decks linked (tap to unlink)" : "decks unlinked (tap to link)"
    }
    const rg = root.querySelector<HTMLButtonElement>(".dj-range")
    if (rg) {
      const r = String(range())
      if (rg.textContent !== r) rg.textContent = r
      rg.setAttribute("aria-pressed", rangeIx === 1 ? "true" : "false")
      rg.setAttribute("aria-label", `Pitch range \u00b1${r}%. Tap for \u00b1${RANGES[1 - rangeIx]}%`)
    }
    const ft = root.querySelector<HTMLButtonElement>(".dj-fx-type")
    if (ft) {
      const t = fxType === "reverb" ? "rev" : "flg"
      if (ft.textContent !== t) ft.textContent = t
      ft.setAttribute("aria-label", `Effect: ${fxType}. Tap for ${fxType === "reverb" ? "flanger" : "reverb"}`)
    }
    setKnob(root.querySelector(".dj-knob-wet"), fxWet / 100, fxWet, `${fxWet}%`, fxWet === 0 ? "0%, off" : `${fxWet}% ${fxType}`)
    const sec = fxSeconds()
    setKnob(
      root.querySelector(".dj-knob-beat"),
      fxBeat / (BEATS.length - 1),
      fxBeat,
      BEATS[fxBeat].label,
      `${BEATS[fxBeat].label} ${BEATS[fxBeat].v > 1 ? "beats" : "beat"}, ${fmtFxSeconds(effectiveFxSeconds(sec))}`
    )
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

const setKnob = (el: HTMLElement | null, frac: number, now: number, shown: string, text: string) => {
  if (!el) return
  el.style.setProperty("--knob", `${-135 + 270 * frac}deg`)
  el.setAttribute("aria-valuenow", String(now))
  el.setAttribute("aria-valuetext", text)
  const val = el.parentElement?.querySelector(".dj-knob-val")
  if (val && val.textContent !== shown) val.textContent = shown
}

const setWet = (v: number) => {
  const n = Math.max(0, Math.min(100, Math.round(v)))
  if (n === fxWet) return
  fxWet = n
  applyFx()
  sync()
}
const setBeat = (i: number) => {
  const n = Math.max(0, Math.min(BEATS.length - 1, Math.round(i)))
  if (n === fxBeat) return
  fxBeat = n
  applyFx()
  sync()
}
const knobStep = (el: HTMLElement, dir: number, big = false) => {
  if (el.classList.contains("dj-knob-wet")) setWet(fxWet + dir * (big ? 10 : 1))
  else setBeat(fxBeat + dir)
}

const setLinked = (on: boolean) => {
  setPlattersLinked(on)
  // Re-linking: B takes A's pitch; the decks keep their current offset.
  if (on) setPitch("b", getPitch("a"))
  sync()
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

const setDeckPct = (d: Deck, pct: number) => {
  const r = range()
  const v = Math.max(-r, Math.min(r, Math.round(pct * 10) / 10)) / 100
  setPitch(d, v)
  if (plattersLinked()) setPitch(d === "a" ? "b" : "a", v)
}

const onPitchInput = (input: HTMLInputElement) => {
  const d: Deck = input.dataset.deck === "b" ? "b" : "a"
  let x = Number(input.value)
  if (!Number.isFinite(x)) x = 0
  const pct = posToPct(x)
  if (pct === 0 && input.value !== "0") input.value = "0"
  setDeckPct(d, pct)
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

  // Pitch fader keys move in 0.1% steps (1% with PageUp/PageDown), not in
  // fader-position steps.
  document.addEventListener("keydown", (e) => {
    const el = e.target as HTMLElement | null
    if (el instanceof HTMLInputElement && el.classList.contains("dj-pitch")) {
      const d: Deck = el.dataset.deck === "b" ? "b" : "a"
      const k = e.key
      const step = k === "PageUp" ? 1 : k === "PageDown" ? -1 : k === "ArrowUp" || k === "ArrowRight" ? 0.1 : k === "ArrowDown" || k === "ArrowLeft" ? -0.1 : 0
      if (!step && k !== "Home" && k !== "End") return
      e.preventDefault()
      const cur = getPitch(d) * 100
      setDeckPct(d, k === "Home" ? -range() : k === "End" ? range() : cur + step)
      setTarget(d)
      sync(true)
      return
    }
    if (el?.classList.contains("dj-knob")) {
      const k = e.key
      if (el.classList.contains("dj-knob-wet") && (k === "Home" || k === "End")) setWet(k === "Home" ? 0 : 100)
      else if (el.classList.contains("dj-knob-beat") && (k === "Home" || k === "End")) setBeat(k === "Home" ? 0 : BEATS.length - 1)
      else if (k === "ArrowUp" || k === "ArrowRight") knobStep(el, 1)
      else if (k === "ArrowDown" || k === "ArrowLeft") knobStep(el, -1)
      else if (k === "PageUp") knobStep(el, 1, true)
      else if (k === "PageDown") knobStep(el, -1, true)
      else return
      e.preventDefault()
    }
  })

  // Knobs: drag up/down (1.5px per %, 22px per beat step), or the wheel.
  let drag: { el: HTMLElement; id: number; y: number; start: number } | null = null
  document.addEventListener("pointerdown", (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>(".dj-knob")
    if (!el) return
    e.preventDefault()
    el.focus({ preventScroll: true })
    try {
      el.setPointerCapture(e.pointerId)
    } catch {}
    drag = { el, id: e.pointerId, y: e.clientY, start: el.classList.contains("dj-knob-wet") ? fxWet : fxBeat }
  })
  document.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return
    const dy = drag.y - e.clientY
    if (drag.el.classList.contains("dj-knob-wet")) setWet(drag.start + dy / 1.5)
    else setBeat(drag.start + dy / 22)
  })
  const endDrag = (e: PointerEvent) => {
    if (drag && e.pointerId === drag.id) drag = null
  }
  document.addEventListener("pointerup", endDrag)
  document.addEventListener("pointercancel", endDrag)
  let wheelAcc = 0
  document.addEventListener(
    "wheel",
    (e) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(".dj-knob")
      if (!el) return
      e.preventDefault()
      wheelAcc += e.deltaY
      const n = el.classList.contains("dj-knob-wet") ? 25 : 60
      while (Math.abs(wheelAcc) >= n) {
        knobStep(el, wheelAcc > 0 ? -1 : 1, false)
        wheelAcc -= Math.sign(wheelAcc) * n
      }
    },
    { passive: false }
  )

  document.addEventListener("input", (e) => {
    const el = e.target as HTMLElement | null
    if (el instanceof HTMLInputElement && el.classList.contains("dj-pitch")) onPitchInput(el)
    else if (el instanceof HTMLInputElement && el.classList.contains("dj-xfade")) {
      xf = Math.max(0, Math.min(1, Number(el.value) || 0))
      getEngine()?.setXfade(xf)
      applyFxSoon()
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
    const btn = el?.closest?.<HTMLElement>(
      ".dj-skip-back,.dj-skip-fwd,.dj-interval,.dj-resync,.dj-chip,.dj-link,.dj-range,.dj-fx-type"
    )
    if (!btn) return
    if (btn.classList.contains("dj-link")) return setLinked(!plattersLinked())
    if (btn.classList.contains("dj-range")) {
      // Same pitch in the new range, clamped if it doesn't fit.
      rangeIx = 1 - rangeIx
      for (const d of ["a", "b"] as const) setPitch(d, Math.max(-range(), Math.min(range(), getPitch(d) * 100)) / 100)
      return sync(true)
    }
    if (btn.classList.contains("dj-fx-type")) {
      fxType = fxType === "reverb" ? "flanger" : "reverb"
      applyFx()
      return sync()
    }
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
    applyFx()
    sync()
  })
  onPlayerChange(() => {
    applyFxSoon()
    sync()
  })
  setLinked(true)
  getEngine()?.setXfade(xf)
  applyFx()
  sync(true)
}
