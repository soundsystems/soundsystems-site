// Two-deck controls, loaded lazily once the playlist has tracks (player.ts).
// Deck A is the big disc (top record), deck B the small one (bottom record):
// two independent decks, each with its own track, platter and pitch fader.
// Scratch or hold one while the other plays. Pitch faders change platter speed
// (vinyl style), the crossfader mixes the decks (centre = both open), and the
// tool row jumps the last touched deck by a beat fraction (to beat match),
// syncs the other deck to it, or instant-doubles one deck onto the other.
// Pitch link (off by default) moves both pitch faders together. Two FX dials
// (CDJ beat-FX style) drive the master FX bus.

import { nudgePlatter, onPlatterTouch, type Deck } from "./cd-drag.ts"
import { DEG_PER_SEC_AT_1X } from "./sound-engine-consts.ts"
import {
  bpmIsManual,
  currentBpm,
  doubleDeck,
  getActive,
  getPitch,
  isPlaying,
  currentTrack,
  onPlayerChange,
  setActive,
  setPitch,
  syncDeck,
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
let linked = false // pitch link: moving one pitch fader moves the other
let xf = 0.5
let installed = false

/** Seconds per jump at the current BPM and interval (pitch not included:
 * the jump is in track time, which is what stays on the beat grid). */
export const jumpSeconds = () => {
  const bpm = currentBpm(getActive())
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
  let d: Deck = xf > 0.5 ? "b" : "a"
  if (!isPlaying(d) && isPlaying(d === "a" ? "b" : "a")) d = d === "a" ? "b" : "a"
  const bpm = (currentBpm(d) || 120) * (1 + getPitch(d))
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
  const target = getActive()
  const ready = trackReady(target)
  const bpm = currentBpm(target)
  document.querySelectorAll<HTMLElement>(".dj").forEach((root) => {
    for (const d of ["a", "b"] as const) {
      const p = getPitch(d)
      const dbpm = currentBpm(d)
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
      if (input) input.setAttribute("aria-valuetext", `${fmtPct(p)}${dbpm ? `, ${(dbpm * (1 + p)).toFixed(1)} BPM` : ""}`)
      const chip = root.querySelector<HTMLElement>(`.dj-chip[data-deck="${d}"]`)
      if (chip) {
        chip.classList.toggle("is-target", target === d)
        chip.setAttribute("aria-pressed", target === d ? "true" : "false")
      }
      const bpmEl = root.querySelector<HTMLElement>(`.dj-bpm[data-deck="${d}"]`)
      if (bpmEl) {
        const text = dbpm ? (dbpm * (1 + p)).toFixed(1) : "--.-"
        if (bpmEl.textContent !== text) bpmEl.textContent = text
      }
      const tempo = root.querySelector<HTMLElement>(`.dj-tempo[data-deck="${d}"]`)
      if (tempo) tempo.title = dbpm ? `${dbpm} BPM${bpmIsManual(d) ? " (set in admin)" : " (detected)"}` : "BPM not known yet"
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
      link.setAttribute("aria-pressed", linked ? "true" : "false")
      link.title = linked ? "pitch linked (tap to unlink)" : "pitch unlinked (tap to link)"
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
    const to = target === "a" ? "B" : "A"
    const from = target.toUpperCase()
    const rs = root.querySelector<HTMLButtonElement>(".dj-resync")
    if (rs) {
      rs.disabled = !ready || !currentTrack(target === "a" ? "b" : "a")
      const label = `Sync deck ${to} to deck ${from}`
      if (rs.getAttribute("aria-label") !== label) rs.setAttribute("aria-label", label)
      rs.title = `sync ${to.toLowerCase()} to ${from.toLowerCase()}`
    }
    for (const d of ["a", "b"] as const) {
      const dbl = root.querySelector<HTMLButtonElement>(`.dj-double[data-from="${d}"]`)
      if (!dbl) continue
      const dst = d === "a" ? "B" : "A"
      dbl.disabled = !trackReady(d)
      const label = `Instant double: copy deck ${d.toUpperCase()} onto deck ${dst}`
      if (dbl.getAttribute("aria-label") !== label) dbl.setAttribute("aria-label", label)
      dbl.title = `instant double ${d} \u2192 ${dst.toLowerCase()}`
    }
    const art = root.querySelector<HTMLImageElement>(".dj-label-art")
    if (art) {
      const src = currentTrack("b")?.art ?? ""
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
  linked = on
  // Linking: the other deck takes the touched deck's pitch.
  if (on) setPitch(getActive() === "a" ? "b" : "a", getPitch(getActive()))
  sync()
}

const setTarget = (d: Deck) => {
  setActive(d)
  sync()
}

const jump = (dir: 1 | -1) => {
  const eng = getEngine()
  const secs = jumpSeconds()
  const target = getActive()
  if (!eng || !trackReady(target) || !secs) return
  eng.skip(target, secs * dir)
  // Turn the platter by the same amount of record, so disc and audio agree.
  nudgePlatter(target, secs * dir * DEG_PER_SEC_AT_1X)
}

// Sync: the other deck follows the last touched one. Same track: snapped onto
// its playhead and speed. Different tracks: pitch tempo matched (needs BPMs).
const resync = () => {
  const from = getActive()
  syncDeck(from, from === "a" ? "b" : "a", range() / 100)
  sync()
}

const setDeckPct = (d: Deck, pct: number) => {
  const r = range()
  const v = Math.max(-r, Math.min(r, Math.round(pct * 10) / 10)) / 100
  setPitch(d, v)
  if (linked) setPitch(d === "a" ? "b" : "a", v)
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
      if (Math.abs(xf - 0.5) < 0.03) xf = 0.5 // detent at the centre
      getEngine()?.setXfade(xf)
      applyFxSoon()
      el.setAttribute("aria-valuetext", xf < 0.02 ? "deck A only" : xf > 0.98 ? "deck B only" : xf === 0.5 ? "both decks" : `${Math.round((1 - xf) * 100)}% A, ${Math.round(xf * 100)}% B`)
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
      ".dj-skip-back,.dj-skip-fwd,.dj-interval,.dj-resync,.dj-double,.dj-chip,.dj-link,.dj-range,.dj-fx-type"
    )
    if (!btn) return
    if (btn.classList.contains("dj-link")) return setLinked(!linked)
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
    else if (btn.classList.contains("dj-double")) {
      doubleDeck(btn.dataset.from === "b" ? "b" : "a")
      sync()
    } else if (btn.classList.contains("dj-chip")) setTarget(btn.dataset.deck === "b" ? "b" : "a")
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
  getEngine()?.setXfade(xf)
  applyFx()
  sync(true)
}
