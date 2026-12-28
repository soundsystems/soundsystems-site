// Stacked, Serato-style waveforms for the two decks (see .dj-waves in App.ts).
// Each loaded track is measured once into three bands (lows, mids, highs)
// before its samples are handed to the audio thread. Mobile WASM decode packs
// that overview in the worker; native decode still measures on this thread.
// The canvas scrolls those columns past a playhead fixed in the middle.
//
// The band colours follow the deck: the channel filter (the same low-pass /
// high-pass sweep as the engine) fades the bands it cuts, and stem gains
// approximate changes from vocals and drums using measured band peaks.
// Channel level dims the lane. The drawing reach buffer is reused.
//
// prefers-reduced-motion: the playhead steps twice a second instead of
// coasting every frame. The loop stops off-screen and while the tab is hidden.
import { beginWaveformDrag, cancelWaveformRelease, endWaveformDrag, isHeld, moveWaveformDrag, type Deck } from "./cd-drag.ts"
import { brakeSeconds, currentTrack, getBrake, isPlaying, onPlayerChange, seekPlayhead, setActive, settleWaveformDrag, trackReady } from "./player.ts"
import { DEG_PER_SEC_AT_1X } from "./sound-engine-consts.ts"
import { getEngine } from "./sound.ts"
import { buildPackedOverview, packBands, type PackedOverview } from "./wave-overview.ts"
import { waveRevealAt, wavesWantOpen } from "./wave-reveal.ts"

type Gains = { m: number; v: number; d: number }
type Overview = {
  hop: number
  sr: number
  n: number
  scale: number
  mix: Uint8Array
  voc?: Uint8Array
  drm?: Uint8Array
  duration: number
  /** Reliable beat grid for visual ticks only. No inferred bar-one accent. */
  beatGrid: { interval: number; offset: number } | null
}
type Coast = { pos: number; at: number; rate: number }

const PX_PER_SEC = 64
// make-keys.mjs flags grids below this coherence as loose. Coherence alone
// doesn't identify bar one, so every valid beat gets the same short tick.
const MIN_BEAT_CONFIDENCE = 0.64
const LOW_HZ = 180
const MID_HZ = 2200
// Serato-style RGB: lows red, mids green, highs blue, drawn additively so a
// full-spectrum peak goes white and a killed band simply disappears.
const LOW_RGB: readonly [number, number, number] = [232, 48, 44]
const MID_RGB: readonly [number, number, number] = [52, 208, 92]
const HIGH_RGB: readonly [number, number, number] = [64, 156, 255]

const waves: Record<Deck, Overview | null> = { a: null, b: null }
const gains: Record<Deck, Gains> = { a: { m: 1, v: 0, d: 0 }, b: { m: 1, v: 0, d: 0 } }
const coast: Record<Deck, Coast> = { a: { pos: 0, at: 0, rate: 0 }, b: { pos: 0, at: 0, rate: 0 } }
const DECKS = ["a", "b"] as const

type Scrub = {
  id: number
  target: HTMLElement
  trackId: string
  x: number
  y: number
  start: number
  preview: number
  moved: boolean
  ending: boolean
}
const scrubs: Record<Deck, Scrub | null> = { a: null, b: null }
const SCRUB_THRESHOLD = 5

let generation = 0
let installed = false
let wavesOpen = false
let reveal = 0
let revealFrom = 0
let revealTarget = 0
let revealStart = 0
let revealStop = 1
let revealRaf = 0
let revealDeck: Deck = "a"
let raf = 0
let timer = 0
let onScreen = false
let stamp = ""
let reach = new Float32Array(0)
let cssW = 0
let cssH = 0
let ro: ResizeObserver | null = null
let io: IntersectionObserver | null = null
let watched: Element | null = null
const reduced = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null

const canvasOf = () => document.querySelector<HTMLCanvasElement>("canvas.dj-waves-canvas")
const controlOf = (d: Deck) => document.querySelector<HTMLElement>(`.dj-wave-scrub[data-wave-deck="${d}"]`)
const clampTime = (t: number, duration: number) => Math.min(duration, Math.max(0, t))
const timeLabel = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`

const syncControl = (d: Deck, target = controlOf(d)) => {
  if (!target) return
  const eng = getEngine()
  const duration = eng && waves[d] && trackReady(d) ? eng.trackDuration(d) : 0
  const enabled = duration > 0
  const live = enabled && wavesOpen
  const time = enabled && eng ? clampTime(scrubs[d]?.preview ?? eng.trackTime(d), duration) : 0
  const attrs = {
    "aria-disabled": String(!live),
    "aria-valuemax": duration.toFixed(2),
    "aria-valuenow": Math.min(duration, Math.round(time * 10) / 10).toFixed(2),
    "aria-valuetext": enabled ? `${timeLabel(time)} of ${timeLabel(duration)}` : "Track not loaded",
    tabindex: live ? "0" : "-1"
  }
  for (const [name, value] of Object.entries(attrs)) {
    if (target.getAttribute(name) !== value) target.setAttribute(name, value)
  }
}

const syncControls = () => {
  for (const d of DECKS) syncControl(d)
}

const sameTrack = (d: Deck, s: Scrub) => trackReady(d) && currentTrack(d)?.id === s.trackId

const releaseScrub = (d: Deck, commit = false) => {
  const s = scrubs[d]
  if (!s) return
  if (s.ending) {
    if (!commit) cancelWaveformRelease(d)
    return
  }
  s.ending = true
  s.target.classList.remove("is-scrubbing")
  if (s.target.hasPointerCapture(s.id)) s.target.releasePointerCapture(s.id)
  const finish = (settle: boolean) => {
    if (scrubs[d] === s) scrubs[d] = null
    if (s.moved) {
      settleWaveformDrag(d, settle && sameTrack(d, s) ? s.preview : null)
    }
    resetCoast(d)
    syncControl(d, s.target)
    kick()
  }
  if (!s.moved) finish(false)
  else if (commit) endWaveformDrag(d, finish)
  else {
    endWaveformDrag(d)
    finish(false)
  }
}

export const cancelDeckWaveformDrag = (d: Deck) => releaseScrub(d)

const wavesBox = () => document.querySelector<HTMLElement>(".dj-waves")

const stopReveal = () => {
  if (revealRaf) cancelAnimationFrame(revealRaf)
  revealRaf = 0
}

const paintReveal = (progress: number) => {
  reveal = progress
  wavesOpen = revealTarget === 1
  const el = wavesBox()
  if (!el) return
  el.style.setProperty("--wave-reveal", String(progress))
  el.classList.toggle("is-open", wavesOpen)
}

const tickReveal = (now: number) => {
  revealRaf = 0
  const elapsed = (now - revealStart) / 1000
  const next = waveRevealAt(revealFrom, revealTarget, elapsed, revealStop)
  paintReveal(next)
  if (next !== revealTarget) revealRaf = requestAnimationFrame(tickReveal)
  else syncControls()
}

const revealStopSeconds = (playingA: boolean, playingB: boolean) => {
  if (playingA && playingB) return Math.max(brakeSeconds(getBrake("a")), brakeSeconds(getBrake("b")))
  if (playingA) {
    revealDeck = "a"
    return brakeSeconds(getBrake("a"))
  }
  if (playingB) {
    revealDeck = "b"
    return brakeSeconds(getBrake("b"))
  }
  return brakeSeconds(getBrake(revealDeck))
}

const syncReveal = () => {
  const playingA = isPlaying("a")
  const playingB = isPlaying("b")
  const want = wavesWantOpen(playingA, playingB) ? 1 : 0
  const stopSeconds = revealStopSeconds(playingA, playingB)
  if (want !== revealTarget || stopSeconds !== revealStop) {
    revealFrom = reveal
    revealTarget = want
    revealStop = stopSeconds
    revealStart = performance.now()
    stopReveal()
    if (reduced?.matches || revealStop <= 0 || revealFrom === revealTarget) {
      paintReveal(revealTarget)
      syncControls()
      return
    }
    paintReveal(revealFrom)
    revealRaf = requestAnimationFrame(tickReveal)
    syncControls()
    return
  }
  syncControls()
}

const scrubTarget = (e: Event) => {
  if (!wavesOpen) return null
  if (e.target instanceof Element) {
    const hit = e.target.closest<HTMLElement>(".dj-wave-scrub")
    if (hit) return hit
  }
  // Touches on the canvas or the stacked box still belong to a deck: the top
  // half is Deck A, including its top edge under the mixer grab strip.
  if (!(e instanceof MouseEvent) || !(e.target instanceof Element)) return null
  const waves = e.target.closest<HTMLElement>(".dj-waves")
  if (!waves) return null
  const box = waves.getBoundingClientRect()
  if (box.height <= 0) return null
  const deck = e.clientY < box.top + box.height / 2 ? "a" : "b"
  return waves.querySelector<HTMLElement>(`.dj-wave-scrub[data-wave-deck="${deck}"]`)
}
const scrubDeck = (target: HTMLElement): Deck => target.dataset.waveDeck === "b" ? "b" : "a"

const installScrubbing = () => {
  document.addEventListener("pointerdown", (e) => {
    const target = scrubTarget(e)
    if (!target || e.button !== 0) return
    const d = scrubDeck(target)
    const eng = getEngine()
    const track = currentTrack(d)
    if (!eng || !track || !waves[d] || !trackReady(d) || scrubs[d] || isHeld(d)) return
    const start = eng.trackTime(d)
    scrubs[d] = { id: e.pointerId, target, trackId: track.id, x: e.clientX, y: e.clientY, start, preview: start, moved: false, ending: false }
    try {
      target.setPointerCapture(e.pointerId)
    } catch {
      releaseScrub(d)
    }
  })
  const applyMove = (e: PointerEvent, clientX: number, clientY: number, now: number) => {
    const target = scrubTarget(e)
    if (!target) return
    const d = scrubDeck(target)
    const s = scrubs[d]
    const eng = getEngine()
    if (!s || s.ending || s.id !== e.pointerId || !eng) return
    if (!sameTrack(d, s)) return releaseScrub(d)
    const dx = clientX - s.x
    const dy = clientY - s.y
    if (!s.moved) {
      if (Math.abs(dy) >= SCRUB_THRESHOLD && Math.abs(dy) > Math.abs(dx)) return releaseScrub(d)
      if (Math.abs(dx) < SCRUB_THRESHOLD) return
      if (!beginWaveformDrag(d)) return releaseScrub(d)
      s.moved = true
      eng.beginWaveformHold(d)
      s.start = s.preview = eng.trackTime(d)
      target.classList.add("is-scrubbing")
    }
    if (e.cancelable) e.preventDefault()
    // Left moves forward and right rewinds. Make the same signed platter
    // motion a finger on the record would make, including reversals and holds.
    const next = clampTime(s.start - dx / PX_PER_SEC, eng.trackDuration(d))
    moveWaveformDrag(d, (next - s.preview) * DEG_PER_SEC_AT_1X, now)
    s.preview = next
  }
  const move = (e: PointerEvent) => {
    const samples = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : []
    if (samples.length) {
      for (const sample of samples) {
        const now = typeof sample.timeStamp === "number" && sample.timeStamp > 0 ? sample.timeStamp : performance.now()
        applyMove(e, sample.clientX, sample.clientY, now)
      }
    } else {
      const now = typeof e.timeStamp === "number" && e.timeStamp > 0 ? e.timeStamp : performance.now()
      applyMove(e, e.clientX, e.clientY, now)
    }
    const target = scrubTarget(e)
    if (!target) return
    const d = scrubDeck(target)
    const s = scrubs[d]
    if (s?.moved && !s.ending) {
      syncControl(d, target)
      draw()
      kick()
    }
  }
  document.addEventListener("pointermove", move, { passive: false })
  document.addEventListener("pointerup", (e) => {
    const target = scrubTarget(e)
    if (!target) return
    const d = scrubDeck(target)
    if (scrubs[d]?.id !== e.pointerId) return
    if (scrubs[d]?.moved) move(e)
    releaseScrub(d, true)
  })
  const cancel = (e: PointerEvent) => {
    for (const d of DECKS) {
      const s = scrubs[d]
      if (s?.id === e.pointerId && !s.ending) releaseScrub(d)
    }
  }
  document.addEventListener("pointercancel", cancel)
  document.addEventListener("lostpointercapture", cancel)
  window.addEventListener("blur", () => {
    for (const d of DECKS) releaseScrub(d)
  })
  document.addEventListener("keydown", (e) => {
    const target = scrubTarget(e)
    if (!target || e.altKey || e.ctrlKey || e.metaKey) return
    const d = scrubDeck(target)
    const eng = getEngine()
    if (!eng || !waves[d] || !trackReady(d) || isHeld(d)) return
    const current = eng.trackTime(d)
    const step = e.shiftKey ? 5 : 1
    const next = e.key === "ArrowLeft" || e.key === "ArrowDown" ? current - step
      : e.key === "ArrowRight" || e.key === "ArrowUp" ? current + step
      : e.key === "Home" ? 0
      : e.key === "End" ? eng.trackDuration(d)
      : null
    if (next === null) return
    e.preventDefault()
    setActive(d)
    seekPlayhead(d, next)
    resetCoast(d)
    syncControl(d, target)
    kick()
  })
  onPlayerChange(syncReveal)
}

const MEASURE_YIELD = 1 << 16

const measureYielding = async (pcm: Int16Array, sr: number, hop: number, n: number, pcmR: Int16Array | null = null) => {
  const raw = new Float32Array(n * 3)
  const aL = 1 - Math.exp((-2 * Math.PI * LOW_HZ) / sr)
  const aM = 1 - Math.exp((-2 * Math.PI * MID_HZ) / sr)
  let lp = 0
  let mp = 0
  let pkL = 0
  let pkM = 0
  let pkH = 0
  let count = 0
  let col = 0
  const commit = () => {
    if (col >= n) return
    const i = col * 3
    raw[i] = pkL
    raw[i + 1] = pkM
    raw[i + 2] = pkH
    pkL = 0
    pkM = 0
    pkH = 0
    count = 0
    col++
  }
  const last = pcm.length
  for (let i = 0; i < last && col < n; i++) {
    const sample = pcmR ? ((pcm[i]! + (pcmR[i] ?? 0)) >> 1) : pcm[i]!
    const x = sample * (1 / 32768)
    lp += aL * (x - lp)
    mp += aM * (x - mp)
    const lo = lp < 0 ? -lp : lp
    const mid = mp - lp
    const hi = x - mp
    const am = mid < 0 ? -mid : mid
    const ah = hi < 0 ? -hi : hi
    if (lo > pkL) pkL = lo
    if (am > pkM) pkM = am
    if (ah > pkH) pkH = ah
    if (++count === hop) commit()
    if (i > 0 && (i & (MEASURE_YIELD - 1)) === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
  if (count) commit()
  return raw
}

const resetCoast = (d: Deck) => {
  coast[d].pos = 0
  coast[d].at = 0
  coast[d].rate = 0
}

export const clearDeckWave = (d: Deck) => {
  releaseScrub(d)
  waves[d] = null
  gains[d] = { m: 1, v: 0, d: 0 }
  resetCoast(d)
  generation++
  stamp = ""
  kick()
}

type WaveMeta = { bpm: number | null; grid: number; confidence: number | undefined }

const beatGridOf = (meta: WaveMeta, duration: number) => {
  const { bpm, grid, confidence } = meta
  return bpm !== null && Number.isFinite(bpm) && bpm > 0 &&
    Number.isFinite(grid) && grid >= 0 && grid < duration &&
    typeof confidence === "number" && confidence >= MIN_BEAT_CONFIDENCE && confidence <= 1
    ? { interval: 60 / bpm, offset: grid }
    : null
}

const storeOverview = (d: Deck, packed: PackedOverview, meta: WaveMeta) => {
  waves[d] = {
    hop: packed.hop,
    sr: packed.sr,
    n: packed.n,
    scale: packed.scale,
    mix: packed.mix,
    duration: packed.duration,
    beatGrid: beatGridOf(meta, packed.duration)
  }
  gains[d] = { m: 1, v: 0, d: 0 }
  resetCoast(d)
  generation++
  stamp = ""
  kick()
}

/** Instant path: the decode worker already packed the mix overview. */
export const applyDeckWaveOverview = (d: Deck, packed: PackedOverview, meta: WaveMeta) => {
  storeOverview(d, packed, meta)
}

export const setDeckWave = (
  d: Deck, pcm: Int16Array, sr: number, meta: WaveMeta, pcmR: Int16Array | null = null
) => {
  storeOverview(d, buildPackedOverview(pcm, sr, pcmR), meta)
}

/** Vocals and drums, already fitted to the track. Same scale as the mix. */
export const setDeckWaveStems = async (
  d: Deck,
  vocals: Int16Array,
  drums: Int16Array,
  vocalsR: Int16Array | null = null,
  drumsR: Int16Array | null = null
) => {
  const o = waves[d]
  if (!o) return
  const voc = packBands(await measureYielding(vocals, o.sr, o.hop, o.n, vocalsR), o.scale)
  const drm = packBands(await measureYielding(drums, o.sr, o.hop, o.n, drumsR), o.scale)
  const cur = waves[d]
  if (!cur || cur !== o) return
  waves[d] = {
    ...cur,
    voc,
    drm
  }
  generation++
  stamp = ""
  kick()
}

export const setWaveStemGains = (d: Deck, g: Gains) => {
  gains[d] = { m: g.m, v: g.v, d: g.d }
  stamp = ""
  kick()
}

export const copyDeckWave = (from: Deck, to: Deck) => {
  waves[to] = waves[from]
  gains[to] = { ...gains[from] }
  resetCoast(to)
  generation++
  stamp = ""
  kick()
}

// Same cutoff maps as Engine.setChannelFilter. A 2-pole magnitude at each
// band's centre, so a low-pass takes the blue out first and a high-pass the red.
const mag = (ratio: number) => 1 / Math.sqrt(1 + ratio * ratio * ratio * ratio)
export const filterBandGains = (k: number): [number, number, number] => {
  const knob = k < -1 ? -1 : k > 1 ? 1 : k
  const dead = 0.04
  const m = Math.max(0, (Math.abs(knob) - dead) / (1 - dead))
  const lpF = knob < 0 ? 20000 * (150 / 20000) ** m : 20000
  const hpF = knob > 0 ? 20 * (7000 / 20) ** m : 20
  const g = (f: number) => mag(f / lpF) * mag(hpF / f)
  return [g(90), g(800), g(5500)]
}

const column = (src: Uint8Array, i: number, band: number) => (i < 0 || i * 3 + band >= src.length ? 0 : src[i * 3 + band]!)

const heard = (o: Overview, i: number, band: number, g: Gains) => {
  const mix = column(o.mix, i, band) / 255
  if (!o.voc || !o.drm || (g.m === 1 && g.v === 0 && g.d === 0)) return mix
  return Math.max(0, g.m * mix + (g.v * column(o.voc, i, band)) / 255 + (g.d * column(o.drm, i, band)) / 255)
}

const ampAt = (o: Overview, t: number, band: number, g: Gains) => {
  const x = (t * o.sr) / o.hop
  const i = Math.floor(x)
  const f = x - i
  const a = heard(o, i, band, g)
  if (f === 0) return a
  return a + (heard(o, i + 1, band, g) - a) * f
}

const knobOf = (d: Deck) => {
  const raw = document.querySelector<HTMLElement>(`.dj-knob[data-knob="filter-${d}"]`)?.getAttribute("aria-valuenow")
  const n = raw === null ? 0 : Number(raw)
  return Number.isFinite(n) ? n / 100 : 0
}

// level is crossfader gain times the squared up-fader (what the engine plays).
// Centre is about 0.8 and reads as full; a cut deck stays visible, just dim.
const shadeOf = (level: number) => {
  const t = level < 0 ? 0 : level > 1 ? 1 : level
  const u = Math.sqrt(Math.min(1, t / 0.85))
  return 0.42 + 0.58 * u
}

const shownTime = (d: Deck, pos: number, now: number) => {
  const c = coast[d]
  if (reduced?.matches) {
    // Stepped, including a seek: no in-between frame that would read as motion.
    c.pos = pos
    c.at = now
    c.rate = 0
    return Math.round(pos / 0.5) * 0.5
  }
  if (c.at === 0) {
    c.pos = pos
    c.at = now
    return pos
  }
  const jump = pos - c.pos
  const dt = (now - c.at) / 1000
  if (Math.abs(jump) > 0.25) {
    c.rate = 0
    c.pos = pos
    c.at = now
    return pos
  }
  if (Math.abs(jump) > 0.0008 && dt > 0.004 && dt < 0.2) {
    const rate = jump / dt
    c.rate = rate < 8 && rate > -8 ? rate : c.rate
    c.pos = pos
    c.at = now
  } else if (dt > 0.04) {
    c.rate = 0
    c.pos = pos
    c.at = now
  }
  const ahead = Math.max(0, Math.min(0.045, (now - c.at) / 1000))
  return c.pos + c.rate * ahead
}

const rgb = (c: readonly [number, number, number], shade: number) =>
  `rgb(${(c[0] * shade) | 0},${(c[1] * shade) | 0},${(c[2] * shade) | 0})`

const fillBand = (ctx: CanvasRenderingContext2D, buf: Float32Array, w: number, band: number, mid: number, color: string) => {
  ctx.beginPath()
  ctx.moveTo(0, mid - buf[band]!)
  for (let x = 1; x < w; x++) ctx.lineTo(x, mid - buf[x * 3 + band]!)
  for (let x = w - 1; x >= 0; x--) ctx.lineTo(x, mid + buf[x * 3 + band]!)
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
}

const drawBeats = (ctx: CanvasRenderingContext2D, o: Overview, t: number, w: number, dpr: number, top: number, laneH: number) => {
  if (!o.beatGrid) return
  const { interval, offset } = o.beatGrid
  const pixelsPerSec = PX_PER_SEC * dpr
  const halfSpan = w / pixelsPerSec / 2
  const first = Math.max(0, t - halfSpan)
  const last = Math.min(o.duration, t + halfSpan)
  const y = top + Math.round(dpr)
  const height = Math.max(1, Math.min(laneH - 2, Math.round(6 * dpr)))
  const width = Math.max(1, Math.round(dpr))
  const start = Math.ceil((first - offset) / interval)
  // Clip to the audio, including real pickup beats before the first full bar.
  // Draw over the spectrum in a thin top strip, with one dark pixel either
  // side for legibility over bright transients. The white playhead comes last.
  for (let i = start; i < start + 64; i++) {
    const beatTime = offset + i * interval
    if (beatTime > last || beatTime >= o.duration) break
    if (beatTime < 0) continue
    const x = Math.round((beatTime - t) * pixelsPerSec + w / 2)
    ctx.fillStyle = "rgba(0,0,0,0.72)"
    ctx.fillRect(x - 1, y, width + 2, height)
    ctx.fillStyle = "rgba(255,255,255,0.72)"
    ctx.fillRect(x, y, width, height)
  }
}

const draw = () => {
  const canvas = canvasOf()
  if (!canvas) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const wCss = cssW || canvas.clientWidth
  const hCss = cssH || canvas.clientHeight
  if (wCss < 2 || hCss < 2) return
  const w = Math.round(wCss * dpr)
  const h = Math.round(hCss * dpr)
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  const eng = getEngine()
  const now = performance.now()
  const levels = eng?.mixLevels()
  const shown = { a: 0, b: 0 }
  const ghost = { a: 0, b: 0 }
  const shade = { a: 1, b: 1 }
  const filt = { a: 0, b: 0 }
  for (const d of DECKS) {
    const pos = eng && waves[d] ? eng.trackTime(d) : 0
    const drag = scrubs[d]
    shown[d] = drag?.moved && sameTrack(d, drag) ? drag.preview : waves[d] ? shownTime(d, pos, now) : 0
    const slip = eng && waves[d] ? eng.timelineTime(d) - eng.trackTime(d) : 0
    ghost[d] = Math.abs(slip) > 0.001 ? shown[d] + slip : shown[d]
    shade[d] = levels ? shadeOf(levels[d]) : 1
    filt[d] = knobOf(d)
  }
  const ga = gains.a
  const gb = gains.b
  const key = `${w}x${h}|${generation}|${Math.round(shown.a * PX_PER_SEC)}|${Math.round(shown.b * PX_PER_SEC)}|${Math.round(ghost.a * PX_PER_SEC)}|${Math.round(ghost.b * PX_PER_SEC)}|${filt.a.toFixed(3)}|${filt.b.toFixed(3)}|${shade.a.toFixed(2)}|${shade.b.toFixed(2)}|${ga.m},${ga.v},${ga.d}|${gb.m},${gb.v},${gb.d}`
  if (key === stamp && canvas.width === w && canvas.height === h) return
  stamp = key
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  ctx.clearRect(0, 0, w, h)
  ctx.globalCompositeOperation = "source-over"
  const wavesBox = canvas.parentElement
  const gapCss = wavesBox ? parseFloat(getComputedStyle(wavesBox).getPropertyValue("--wave-gap")) : NaN
  const gap = Math.max(2, Math.round((Number.isFinite(gapCss) ? gapCss : 2) * dpr))
  const laneH = Math.floor((h - gap) / 2)
  const tops = [0, laneH + gap]
  if (reach.length < w * 3) reach = new Float32Array(w * 3)
  const half = laneH / 2
  for (let lane = 0; lane < 2; lane++) {
    const d = DECKS[lane]!
    const o = waves[d]
    const top = tops[lane]!
    const mid = top + half
    if (!o) {
      ctx.strokeStyle = "rgba(255,255,255,0.16)"
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(0, mid)
      ctx.lineTo(w, mid)
      ctx.stroke()
      continue
    }
    const g = gains[d]
    const [fl, fm, fh] = filterBandGains(filt[d])
    const filters = [fl, fm, fh]
    const secsPerPx = 1 / (PX_PER_SEC * dpr)
    const t0 = shown[d] - (w / 2) * secsPerPx
    let loud = 0
    for (let x = 0; x < w; x++) {
      const t = t0 + x * secsPerPx
      for (let b = 0; b < 3; b++) {
        const amp = ampAt(o, t, b, g) * filters[b]!
        const n = amp <= 0 ? 0 : amp >= 1 ? 1 : amp
        const r = half * 0.96 * n ** 0.58
        reach[x * 3 + b] = r
        if (r > loud) loud = r
      }
    }
    if (loud < 0.75) {
      ctx.strokeStyle = "rgba(255,255,255,0.16)"
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(0, mid)
      ctx.lineTo(w, mid)
      ctx.stroke()
    }
    const shade = shadeOf(levels ? levels[d] : 1)
    ctx.save()
    ctx.globalCompositeOperation = "lighter"
    fillBand(ctx, reach, w, 0, mid, rgb(LOW_RGB, shade))
    fillBand(ctx, reach, w, 1, mid, rgb(MID_RGB, shade))
    fillBand(ctx, reach, w, 2, mid, rgb(HIGH_RGB, shade))
    ctx.restore()
    drawBeats(ctx, o, shown[d], w, dpr, top, laneH)
  }
  const x = Math.round(w / 2)
  ctx.globalCompositeOperation = "source-over"
  for (let lane = 0; lane < 2; lane++) {
    const d = DECKS[lane]!
    if (!waves[d] || Math.abs(ghost[d] - shown[d]) < 0.001) continue
    const gx = Math.round(w / 2 + (ghost[d] - shown[d]) * PX_PER_SEC * dpr)
    if (gx < 0 || gx > w) continue
    ctx.fillStyle = "rgba(255,255,255,0.38)"
    ctx.fillRect(gx, tops[lane]!, 1, laneH)
  }
  ctx.fillStyle = "rgba(0,0,0,0.85)"
  ctx.fillRect(x - 1, 0, 1, h)
  ctx.fillStyle = "#fff"
  ctx.fillRect(x, 0, 1, h)
}

const stop = () => {
  if (raf) cancelAnimationFrame(raf)
  if (timer) window.clearTimeout(timer)
  raf = 0
  timer = 0
}

const loop = () => {
  raf = 0
  timer = 0
  watch()
  const live = onScreen && !document.hidden && !!canvasOf()
  if (live) {
    draw()
    // Keep keyboard and assistive-tech values current without per-frame DOM writes.
    if (document.activeElement instanceof HTMLElement && document.activeElement.matches(".dj-wave-scrub")) {
      syncControl(scrubDeck(document.activeElement), document.activeElement)
    }
  }
  if (!live || !installed || (!waves.a && !waves.b)) return
  if (reduced?.matches) timer = window.setTimeout(loop, 200)
  else raf = requestAnimationFrame(loop)
}

const kick = () => {
  if (!installed || raf || timer) return
  if (reduced?.matches) timer = window.setTimeout(loop, 0)
  else raf = requestAnimationFrame(loop)
}

const watch = () => {
  const target = canvasOf()
  if (typeof IntersectionObserver !== "function") {
    onScreen = true
    return
  }
  if (target === watched && (target === null || target.isConnected)) return
  if (!io) {
    io = new IntersectionObserver((entries) => {
      const e = entries[entries.length - 1]!
      if (e.target !== watched) return
      onScreen = e.isIntersecting
      if (onScreen) {
        stamp = ""
        kick()
      }
    })
  }
  if (watched) io.unobserve(watched)
  watched = target
  onScreen = false
  if (target) io.observe(target)
}

const watchSize = () => {
  const canvas = canvasOf()
  if (!canvas || typeof ResizeObserver !== "function") return
  if (!ro) {
    ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        if (e.target !== canvasOf()) continue
        const s = e.contentBoxSize?.[0]
        cssW = s ? s.inlineSize : e.contentRect.width
        cssH = s ? s.blockSize : e.contentRect.height
      }
      stamp = ""
      kick()
    })
  }
  ro.observe(canvas)
}

/** The canvas moved (into the phone sheet, or back). Draw at the new size. */
export const refreshWave = () => {
  if (!installed) return
  for (const d of DECKS) releaseScrub(d)
  syncReveal()
  cssW = 0
  cssH = 0
  stamp = ""
  // Keep the current observation when the same canvas moves. Re-observing
  // the same element would not trigger a fresh IntersectionObserver entry.
  watch()
  watchSize()
  kick()
}

export const installWaveform = () => {
  if (installed) return
  installed = true
  installScrubbing()
  syncReveal()
  watch()
  watchSize()
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      for (const d of DECKS) releaseScrub(d)
    } else {
      stamp = ""
      kick()
    }
  })
  reduced?.addEventListener?.("change", () => {
    stamp = ""
    stop()
    kick()
  })
  window.addEventListener("pageshow", () => {
    stamp = ""
    watch()
    kick()
  })
  kick()
}
