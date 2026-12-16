// Text roll for readouts that change in steps (BPM, pitch, track titles), via
// the slot-text library (https://www.npmjs.com/package/slot-text, MIT, zero
// dependencies; only its vanilla core is used). The library and its stylesheet
// load on demand after first paint, so they add nothing to the initial bundle.
//
// At rest an element holds plain text, so measuring, ellipsis and copying all
// work as before. A roll swaps in the library's cells for its duration and
// puts the plain text back when it ends. Titles roll by word, which keeps
// kerning, so the text is exactly as wide in the middle of a roll as at rest. Until the library is ready, with
// reduced motion, on a hidden element, and for values that are being dragged
// (changes closer together than BUSY_MS) the text just swaps.
type Lib = typeof import("slot-text")
type Opts = import("slot-text").SlotOptions

let lib: Lib | null = null
let loading: Promise<void> | null = null

export const loadRoll = () =>
  (loading ??= Promise.all([import("slot-text"), import("slot-text/style.css")])
    .then(([m]) => {
      lib = m
    })
    .catch(() => {
      loading = null
    }))

type Live = { text: string; at: number; timer: number; inner: HTMLElement | null }
const live = new WeakMap<HTMLElement, Live>()

const BUSY_MS = 300
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

// The text an element shows, also while it is mid-roll.
export const readText = (el: Element) => live.get(el as HTMLElement)?.text ?? el.textContent ?? ""

const settle = (el: HTMLElement, st: Live) => {
  window.clearTimeout(st.timer)
  st.inner = null
  el.removeAttribute("aria-label")
  el.removeAttribute("role")
  el.textContent = st.text
}

export const setText = (el: HTMLElement, text: string, opts: Opts = {}) => {
  let st = live.get(el)
  if (!st) {
    st = { text: el.textContent ?? "", at: 0, timer: 0, inner: null }
    live.set(el, st)
  }
  if (st.text === text) return
  const prev = st.text
  const busy = performance.now() - st.at < BUSY_MS
  st.at = performance.now()
  st.text = text
  const idle = !lib || reduced() || busy || !prev || !text || !el.isConnected || !el.getClientRects().length
  if (idle) {
    void loadRoll()
    if (st.inner) settle(el, st)
    else el.textContent = text
    return
  }
  const l = lib!
  const from = st.inner ? Array.from(st.inner.querySelectorAll<HTMLElement>(".char-slot")).map((s) => s.dataset.char ?? "").join("") : prev
  let inner = st.inner
  if (!inner) {
    inner = document.createElement("span")
    inner.setAttribute("aria-hidden", "true")
    el.replaceChildren(inner)
    st.inner = inner
    el.setAttribute("role", "img")
  }
  el.setAttribute("aria-label", text)
  l.buildSlotText(inner, from)
  const o = { duration: 260, stagger: 38, bounce: 0.35, ...opts }
  l.animateSlotText(inner, text, o)
  window.clearTimeout(st.timer)
  const count = (t: string) => (o.rollBy === "word" ? (t.match(/\s+|\S+/g)?.length ?? 0) : t.length)
  const n = Math.max(count(from), count(text))
  const s = st
  s.timer = window.setTimeout(() => settle(el, s), n * o.stagger * 1.3 + o.duration * 1.5 + 220)
}

// Track titles: whole words, so the width never differs from plain text.
export const setTitle = (el: HTMLElement, text: string) => setText(el, text, { rollBy: "word", stagger: 70, duration: 280 })
