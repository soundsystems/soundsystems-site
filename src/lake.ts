import { artRamp } from "./color-cycle-art.ts"
import { BAND_NAMES, bands, onsetNew, onsetStep, RELEASES, type Band, type Onset } from "./color-cycle-bands.ts"
import { crossfadeWordmark, deckMotion } from "./color-cycle-motion.ts"
import { onDeckMove } from "./deck-moves.ts"
import { isHeld, isWorked, onPlatterWork, platterOmega } from "./cd-drag.ts"
import { currentBpm, currentTrack, getPitch, gridOffset, isPlaying, onPlayerChange, stemView, trackReady } from "./player.ts"
import { getEngine } from "./sound.ts"
import type { Frame, Hour, Scene } from "./lake-scene.ts"
import type { Screens, Signal } from "./lake-screens.ts"
import type { Lens } from "./lake-gl.ts"
import type { Scene as Big } from "./lake-crowd.ts"
import type { Desk, Heard, Reader } from "./lake-moves.ts"
import type { Fine, Place } from "./lake-view.ts"

// Drives Lake Effect on the home page (src/lake-scene.ts, and the
// rack's screens in src/lake-screens.ts; both are only fetched once the page is
// scrolled near them).
//
// Left alone, it shows the lake at its own time of day, moving slowly. When a
// deck plays, night falls, the aurora comes out in the colors of the track's
// cover, and the water follows the louder deck:
// - a swell runs out from the raft every two bars (or one, or four, whichever is
//   nearest an unhurried pace), on the downbeat when the track has a beat grid;
// - it all runs off the platter, so pitch, brake, holds and scratches carry
//   over, backward included;
// - kicks push the woofers and swell the aurora; kicks, snares and hi-hats climb
//   the windows of the towers, one band to each, and move the meters in the rack;
// - boats rock a beat to each side, the jet ski jumps every other one, and the
//   party boat dances, on the beat where the track has a grid. That boat comes out
//   when the music starts and stays while it plays, and its crowd answers the DJ
//   (src/lake-moves.ts);
// - the rack's screens show the deck itself: a needle on its loudness, its
//   spectrum and its waveform, at the display's full frame rate and resolution;
// - and its effects: reverb, flanger, filters, rolls and the trans gate, each as
//   far as it is turned up. The gate dims the rack's lamps too.
//
// One button steps through the hours by hand. A picked hour stays, music or not.
// The other changes the view: from a raft off Oak Street Beach (src/lake-raft.ts)
// or from the sand at Michigan City (src/lake-beach.ts). Only the one that is
// showing is fetched.
//
// It draws as often as the display asks, and does less on a device that can't
// keep that up (`keepUp`).
//
// Reduced motion: a still picture, repainted only when something changes.

const PICKS = ["now", "dawn", "day", "sunset", "dusk", "night"] as const
type Choice = (typeof PICKS)[number]
const DECKS = ["a", "b"] as const
type Deck = (typeof DECKS)[number]

const EASY_MS = 1000 / 30 // between frames without a GPU, or on a phone that can't keep up
const IDLE = { waves: 3.2, surf: 1 / 9, beam: 1 / 11, curtain: 2, wheel: 1.6, sway: 0.4 } // a second
const ROUND = 240 // seconds for every boat to have had its turn
const SCREEN_MS = 1000 / 60
const FINEST = 8 // most screen pixels to one picture pixel, each way
const WASH_SECONDS = 4.6 // the pace a wave is fitted to when music plays
const FADE = 0.9 // seconds for one hour to ease into another

const reduceMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
const ease = (dt: number, seconds: number) => 1 - Math.exp(-dt / seconds)

let art: typeof import("./lake-scene.ts") | null = null
let glass: typeof import("./lake-screens.ts") | null = null
let pick: Choice = "now"

type ViewName = Place["name"]
let view: ViewName = "raft"
const places: Partial<Record<ViewName, Place>> = {}
const fetchPlace = async (name: ViewName): Promise<Place> =>
  (places[name] ??= name === "raft" ? (await import("./lake-raft.ts")).raft : (await import("./lake-beach.ts")).beach)
const painter = (name: ViewName) =>
  name === "raft"
    ? new Worker(new URL("./lake-fine-raft.ts", import.meta.url), { type: "module" })
    : new Worker(new URL("./lake-fine-beach.ts", import.meta.url), { type: "module" })
const SEEN: Record<ViewName, { from: string; picture: string }> = {
  raft: { from: "from a raft off Oak Street Beach", picture: "on a raft off Oak Street Beach, with the towers of Chicago standing over them" },
  beach: { from: "from the dunes at Michigan City", picture: "on the beach at Michigan City, with Mount Baldy, the pierhead lighthouse and Chicago far across Lake Michigan" }
}
// The definition test: 0 is the picture as it was, 1 about nine times the
// pixels, 2 as many as the screen has, up to 64 times.
let detail = 4 // fine pixels to a picture pixel, each way, or the nearest step under it

// The mixer's effects, once its module is there (the player loads it too).
let dj: typeof import("./dj.ts") | null = null
let djAsked = false
const askDj = () => {
  if (djAsked) return
  djAsked = true
  import("./dj.ts").then(
    (m) => (dj = m),
    () => (djAsked = false)
  )
}
// Beats in the roll pad held on each deck, 0 for none.
const pads: Record<Deck, number> = { a: 0, b: 0 }

// The wordmark's ramps carry a white-hot band at their start, for its sweep. In
// the sky that shows as white specks, so close the loop over it here.
const BAND = 4
const withoutBand = (ramp: Float32Array): Float32Array => {
  const out = ramp.slice()
  const n = ramp.length / 3
  for (let i = -BAND + 1; i < BAND; i++) {
    const t = (i + BAND) / (2 * BAND)
    for (let c = 0; c < 3; c++) out[((i + n) % n) * 3 + c] = ramp[(n - BAND) * 3 + c]! * (1 - t) + ramp[BAND * 3 + c]! * t
  }
  return out
}

// Which deck the water follows, and how strongly it is heard.
const lead = (): { deck: Deck; speed: number; level: number } | null => {
  const mixer = getEngine()?.visualMixer()
  const side = crossfadeWordmark(mixer?.position ?? 0.5)
  let best: { deck: Deck; speed: number; level: number } | null = null
  for (const deck of DECKS) {
    const active = trackReady(deck) && (isPlaying(deck) || isWorked(deck))
    const m = deckMotion(active, platterOmega(deck), getPitch(deck), mixer?.channels[deck] ?? 1)
    // A deck in the middle of the crossfader is heard in full.
    const level = m.color * Math.min(1, side[deck] * 2)
    if (active && (!best || level > best.level)) best = { deck, speed: m.speed, level }
  }
  return best
}

const bind = (root: HTMLElement): (() => void) => {
  const canvas = root.querySelector<HTMLCanvasElement>(".lake-canvas")
  const panel = root.querySelector<HTMLCanvasElement>(".lake-screens")
  const button = root.querySelector<HTMLButtonElement>(".lake-hour")
  const fineCanvas = root.querySelector<HTMLCanvasElement>(".lake-fine")
  const detailButton = root.querySelector<HTMLButtonElement>(".lake-detail")
  const waterButton = root.querySelector<HTMLButtonElement>(".lake-water")
  const viewButton = root.querySelector<HTMLButtonElement>(".lake-view")
  const rateText = root.querySelector<HTMLElement>(".lake-rate")
  const saidText = root.querySelector<HTMLElement>(".lake-said")
  const bigButtons = root.querySelector<HTMLElement>(".lake-moments")
  let mirror = true // the test preview can show the water with and without its reflections
  const ctx = canvas?.getContext("2d", { alpha: false })
  const panelCtx = panel?.getContext("2d")
  if (!canvas || !ctx || !panel || !panelCtx || !button) return () => {}

  let scene: Scene | null = null
  let image: ImageData | null = null
  let dst = new Uint32Array(0)
  let screens: Screens | null = null
  let panes: { x: number; y: number; image: ImageData }[] = []
  let samples: Float32Array<ArrayBuffer> | null = null
  let spectrum: Float32Array<ArrayBuffer> | null = null
  let on: ReturnType<typeof lead> = null // the deck being followed
  let hour: Hour | null = null // as shown, easing toward the one it should be
  let local: Hour | null = null // the lake's own hour, looked up now and then
  let looked = 0
  let cover: string | null = null
  let target: Float32Array | null = null
  let ramp: Float32Array | null = null
  const hits: Record<Band, Onset> = { kick: onsetNew(), snare: onsetNew(), hat: onsetNew() }
  const now = { waves: 0, surf: 0.2, beam: 0.62, drift: 0, aurora: 0, curtain: 0, wheel: 0, sway: 0, sail: 0.12, heat: 0 }

  let frame = 0
  let last = 0
  let acc = 0
  let dark = 0 // the trans gate, softened
  let wobble = 0 // the filter effect's sweep, in turns
  let rolling: { deck: Deck; from: number } | null = null // where a roll began
  let crew: Reader | null = null // the party boat's ears
  let party: number | undefined // where that boat is while it is off its round, in units
  let idle = 0 // seconds since there was anything to dance to
  let called = false // from the test preview
  let screenAcc = 0
  let easy = false // every other frame, for a phone that can't keep up
  let near = false
  let onScreen = false
  let alive = true
  let asked = false

  const label = () => {
    button.dataset.hour = pick
    button.setAttribute("aria-label", `Time of day at the lake: ${pick}. Tap for the next`)
    if (!viewButton) return
    viewButton.dataset.view = view === "raft" ? "raft" : "dunes"
    viewButton.setAttribute("aria-label", `View: ${SEEN[view].from}. Tap for the other`)
    canvas.setAttribute("aria-label", `Pixel art of two studio monitors and a rack of audio gear ${SEEN[view].picture}`)
  }

  // ---- the definition test
  let lens: Lens | null = null
  let lensAsked = false
  let worker: { name: ViewName; at: Worker } | null = null
  const drawn = new Map<string, Fine>() // the last two fine pictures, one to a view
  let order = 0
  let cellNow = 1
  let wantedK = 1 // fine pixels to a picture pixel, each way
  let failed = false
  let limit = Infinity // the finest step this device has been found to keep up at
  let chosen = false // a step picked by hand stays
  const paces: Record<ViewName, { limit: number; easy: boolean }> = { raft: { limit, easy }, beach: { limit, easy } }
  const fineOn = () => Boolean(lens && lens.k > 1 && lens.k === wantedK && lens.cols === scene?.w && lens.cell === cellNow && lens.place === scene.place)
  const steps = () => {
    let most = Math.min(cellNow, FINEST, lens?.most ?? FINEST)
    while (cellNow % most) most--
    const middle = most % 3 === 0 && most > 3 ? 3 : most % 2 === 0 && most > 2 ? 2 : most
    // Four each way isn't a whole number of screen pixels everywhere, so the
    // GPU evens it out.
    const four = most > 4 && (lens?.most ?? FINEST) > 4 ? 4 : most
    return [...new Set([1, middle, four, most])].sort((a, b) => a - b)
  }
  const detailLabel = () => {
    if (!detailButton) return
    const waiting = wantedK > 1 && !fineOn() && !failed
    const text = `${wantedK * wantedK}x${failed ? " (not on this browser)" : waiting ? ", drawing" : lens && !lens.gpu && wantedK > 1 ? ", no GPU" : ""}`
    if (detailButton.dataset.detail === text) return
    detailButton.dataset.detail = text
    detailButton.setAttribute("aria-label", `Detail of the picture: ${wantedK * wantedK} times the pixels. Tap for the next`)
  }
  const refine = () => {
    if (!scene || !fineCanvas) return
    wantedK = steps().filter((n) => n <= Math.min(detail, limit)).at(-1)!
    root.toggleAttribute("data-lake-fine", fineOn())
    detailLabel()
    if (wantedK < 2 || fineOn() || failed) return
    if (!lens) {
      if (lensAsked) return
      lensAsked = true
      import("./lake-gl.ts").then(async (m) => {
        if (!alive) return
        lens = m.makeLens(fineCanvas)
        // With no GPU, a slower drawing of the middle step.
        lens ??= (await import("./lake-soft.ts")).makeSoft(fineCanvas)
        if (!alive) return
        failed = !lens
        refine()
      })
      return
    }
    const show = (picture: Fine) => {
      failed = !lens!.load(picture, cellNow)
      pace.from = 0
      if (!failed && hour) draw()
      root.toggleAttribute("data-lake-fine", fineOn())
      detailLabel()
    }
    const { w: cols, place: name } = scene
    const id = ++order
    const key = `${name}/${cols}/${wantedK}/${Math.round(bearing)}`
    const kept = drawn.get(key)
    if (kept) return show(kept)
    if (worker?.name !== name) {
      worker?.at.terminate()
      worker = { name, at: painter(name) }
    }
    worker.at.onerror = () => {
      failed = true
      detailLabel()
    }
    worker.at.onmessage = (e: MessageEvent<{ id: number; picture: Fine }>) => {
      if (!alive || e.data.id !== order || !lens) return
      drawn.set(key, e.data.picture)
      if (drawn.size > 2) drawn.delete(drawn.keys().next().value!)
      show(e.data.picture)
    }
    worker.at.postMessage({ id, cols, k: wantedK, screens: scene.screens, bearing })
  }

  // Keeps to the display's own rate, up to 60 a second at least. When frames
  // come late for a while, it first holds still for a moment to see how often
  // the browser would call if there was nothing to draw: a phone saving its
  // battery only calls 30 times a second, and drawing less would change nothing.
  // Otherwise it goes from sixteen times the pixels to nine, then to every other
  // frame, then to the plain picture, and stays there.
  const pace = { from: 0, last: 0, calls: 0, frames: 0, late: 0, own: 60, rate: 60, hold: 0, quick: Infinity, asked: 0 }
  const keepUp = (at: number, drew: boolean): boolean => {
    const gap = at - pace.last
    pace.last = at
    if (pace.hold) {
      // The first few of these still wait on what was drawn before.
      if (--pace.hold < 4) pace.quick = Math.min(pace.quick, gap)
      if (pace.hold) return true
      pace.own = Math.min(240, 1000 / pace.quick)
      pace.from = 0
      if (pace.late >= 2 && !fits(pace.rate)) easier()
      pace.late = 0
      return false
    }
    if (!pace.from || gap > 500) {
      pace.from = at
      pace.calls = pace.frames = 0
      return false
    }
    pace.calls++
    if (drew) pace.frames++
    const seconds = (at - pace.from) / 1000
    if (seconds < 1) return false
    pace.rate = pace.calls / seconds
    if (rateText) rateText.textContent = `${Math.round(pace.frames / seconds)} fps`
    if (pace.rate > pace.own) pace.own = pace.rate
    pace.from = at
    pace.calls = pace.frames = 0
    if (!fineOn() && !easy && wantedK > 1) return false // still loading
    pace.late = fits(pace.rate) ? 0 : pace.late + 1
    if (pace.late < 3 || at - pace.asked < 8000) return false
    pace.asked = at
    pace.hold = 7
    pace.quick = Infinity
    return true
  }
  const fits = (rate: number) => (lens?.gpu === false ? rate > 15 : rate > 0.8 * Math.min(60, pace.own) * (easy ? 0.6 : 1))
  const easier = () => {
    if (chosen) return
    if (lens?.gpu && wantedK > 3) limit = 3
    else if (!easy && lens?.gpu) easy = true
    else limit = 1
    refine()
    if (hour) draw()
  }
  // Phones take the GPU back from pages in the background.
  const onLost = (e: Event) => {
    e.preventDefault()
    if (!alive) return
    lens = null
    root.removeAttribute("data-lake-fine")
    if (hour) draw()
  }
  const onRestored = () => {
    if (!alive) return
    lensAsked = false
    refine()
  }
  const onWater = () => {
    mirror = !mirror
    waterButton!.dataset.water = mirror ? "mirror" : "cycling only"
    waterButton!.setAttribute("aria-label", mirror ? "Water: mirror. Tap for color cycling only" : "Water: color cycling only. Tap for the mirror")
    if (hour) draw()
    if (reduceMotion()) start()
  }
  const onDetail = () => {
    limit = Infinity
    chosen = true
    easy = false
    paces.raft = paces.beach = { limit, easy }
    detail = steps().find((n) => n > wantedK) ?? 1
    refine()
    if (hour) draw()
    if (reduceMotion()) start()
  }

  // One picture pixel is a whole number of device pixels: about 2 CSS pixels
  // on phones, 3 on wider screens, 4 on very wide ones.
  let bearing = 286
  const layout = () => {
    const place = places[view]
    if (!art || !place) return
    const width = root.clientWidth
    if (!width) return
    const dpr = window.devicePixelRatio || 1
    const cell = Math.max(1, Math.floor((width < 768 ? 2 : width < 2000 ? 3 : 4) * dpr + 0.01))
    const cols = Math.ceil((width * dpr) / cell)
    const resized = cell !== cellNow
    cellNow = cell
    if (fineCanvas) {
      fineCanvas.style.width = `${(cols * cell) / dpr}px`
      fineCanvas.style.height = `${(art.HEIGHT * cell) / dpr}px`
    }
    canvas.style.width = `${(cols * cell) / dpr}px`
    canvas.style.height = `${(art.HEIGHT * cell) / dpr}px`
    const grown = scene?.w !== cols || scene.place !== view
    if (grown) {
      bearing = art.sunsetBearing(new Date())
      scene = art.buildScene(cols, place, bearing)
    }
    if (scene) layScreens(scene, cell, dpr, grown)
    if (!grown || !scene) {
      if (resized) refine()
      return
    }
    canvas.width = scene.w
    canvas.height = scene.h
    image = ctx.createImageData(scene.w, scene.h)
    dst = new Uint32Array(image.data.buffer)
    refine()
  }

  // The screens' canvas covers just the three openings in the rack.
  let laid = ""
  const layScreens = (s: Scene, cell: number, dpr: number, grown: boolean) => {
    if (!glass || (!grown && laid === `${cell}/${dpr}`)) return
    laid = `${cell}/${dpr}`
    const x0 = Math.min(...s.screens.map((b) => b.x)), x1 = Math.max(...s.screens.map((b) => b.x + b.w))
    const y0 = Math.min(...s.screens.map((b) => b.y)), y1 = Math.max(...s.screens.map((b) => b.y + b.h))
    const sub = Math.min(cell, FINEST)
    panel.width = (x1 - x0) * sub
    panel.height = (y1 - y0) * sub
    panel.style.left = `${(x0 * cell) / dpr}px`
    panel.style.bottom = `${((s.h - y1) * cell) / dpr}px`
    panel.style.width = `${((x1 - x0) * cell) / dpr}px`
    panel.style.height = `${((y1 - y0) * cell) / dpr}px`
    const made = glass.makeScreens(s.screens, sub)
    screens = made
    panes = s.screens.map((b, i) => ({
      x: (b.x - x0) * sub,
      y: (b.y - y0) * sub,
      image: new ImageData(new Uint8ClampedArray(made.words[i]!.buffer), made.sizes[i]!.w, made.sizes[i]!.h)
    }))
    made.settle()
    showScreens()
  }
  const showScreens = () => {
    for (const p of panes) panelCtx.putImageData(p.image, p.x, p.y)
  }

  // The effects on the followed deck, or on whatever still rings after it.
  const effects = (dt: number): Pick<Signal, "filter" | "reverb" | "flanger" | "sweep" | "roll" | "dark"> => {
    const state = dj?.fxState(), view = dj?.fxView()
    const deck = on?.deck ?? null
    const here = state && state.type !== "off" && (!deck || state.deck === "both" || state.deck === deck) ? state : null
    const mix = here?.mix ?? 0, seconds = here?.seconds ?? 1
    wobble = (wobble + dt / Math.max(0.0625, seconds)) % 1
    let shut = 0
    let roll: Signal["roll"] = null
    const engine = getEngine()
    if (deck && on && engine && view) {
      const beat = 60 / (currentBpm(deck) || 120) // in the track's own time
      const at = engine.trackTime(deck), grid = gridOffset(deck)
      if (here?.type === "trans") {
        const step = view.beats * beat
        if (((((at - grid) / step) % 1) + 1) % 1 >= 0.5) shut = glass!.gateShade(mix, Math.abs(on.speed) / step)
      }
      const held = pads[deck] || (here?.type === "roll" ? view.beats : 0)
      if (held) {
        const length = held * beat
        // A pad's loop starts on the grid, the effect's where it was turned on.
        if (rolling?.deck !== deck) rolling = { deck, from: at }
        const turn = (at - (pads[deck] ? grid : rolling.from)) / length
        roll = { at: turn - Math.floor(turn), seconds: length }
      } else rolling = null
    } else rolling = null
    dark += (shut - dark) * ease(dt, 0.03)
    return {
      filter: deck ? (dj?.mixState().filter[deck] ?? 0) : 0,
      reverb: here?.type === "reverb" ? { mix, seconds: Math.min(32, Math.max(0.12, seconds)) } : null,
      flanger: here?.type === "flanger" && deck ? { mix, seconds } : null,
      // A fast wobble is drawn smaller, so the curve doesn't shiver.
      sweep: here?.type === "filter" && deck && view ? { mix, pos: view.pos, wobble: view.wobble ? Math.sin(2 * Math.PI * wobble) * Math.min(1, seconds / 0.25) : 0 } : null,
      roll,
      dark
    }
  }

  // What the followed deck sounds like this instant.
  const listen = (dt: number): Signal => {
    const an = on && on.level > 0.02 ? getEngine()?.scopeAnalyser(on.deck) : undefined
    if (an) {
      if (samples?.length !== an.fftSize) samples = new Float32Array(an.fftSize)
      if (spectrum?.length !== an.frequencyBinCount) spectrum = new Float32Array(an.frequencyBinCount)
      an.getFloatTimeDomainData(samples)
      an.getFloatFrequencyData(spectrum)
    }
    return {
      speed: on?.speed ?? 0,
      level: now.aurora,
      low: hits.kick.level,
      mid: hits.snare.level,
      high: hits.hat.level,
      wave: an ? samples : null,
      spectrum: an ? spectrum : null,
      hz: an ? an.context.sampleRate / an.fftSize : 47,
      ramp,
      ...effects(dt)
    }
  }

  const wanted = (at: number, music: boolean): Hour => {
    const { HOURS, hourAt } = art!
    if (pick !== "now") return HOURS[pick]
    if (music) return HOURS.night
    if (!local || at - looked > 20_000) {
      local = hourAt(new Date())
      looked = at
    }
    return local
  }

  // The cover of the deck being followed gives the aurora its colors.
  const readCover = (deck: Deck, still: boolean) => {
    const src = currentTrack(deck)?.art ?? null
    if (src === cover) return
    cover = src
    target = null
    if (!src) return
    artRamp(src).then((r) => {
      if (!alive || cover !== src) return
      target = r && withoutBand(r)
      if (still) start()
    })
  }

  const draw = () => {
    if (!art || !scene || !image || !hour) return
    const f: Frame = { hour, ...now, bend: mirror ? 1 : 0, ...(crew ? { crowd: crew.crowd } : {}), ...(party === undefined ? {} : { party }), ramp, low: hits.kick.level, mid: hits.snare.level, high: hits.hat.level, dark }
    if (fineOn()) lens!.draw(f)
    else {
      art.renderScene(scene, f, dst)
      ctx.putImageData(image, 0, 0)
    }
    if (!("lakeReady" in root.dataset)) root.dataset.lakeReady = ""
  }

  // Both decks, as the crowd hears them.
  const heardOn = (d: Deck, share: number, gain: number): Heard | null => {
    // A deck that was braked still turns for a bit.
    const turning = Math.abs(platterOmega(d)) > 8
    if (!trackReady(d) || !(isPlaying(d) || isWorked(d) || turning)) return null
    const engine = getEngine(), track = currentTrack(d), bpm = currentBpm(d), pitch = 1 + getPitch(d)
    const m = deckMotion(true, platterOmega(d), getPitch(d), gain)
    const beat = engine && track?.grid && bpm ? ((engine.timelineTime(d) - gridOffset(d)) * bpm) / 60 : null
    const stems = stemView(d), bar = beat === null ? 0 : beat / 4
    return {
      level: m.color * Math.min(1, share * 2),
      bpm: (bpm || 120) * pitch,
      beat,
      speed: m.speed / pitch,
      held: isHeld(d), // a hand on it: a deck winding down is braking, not scratching
      filter: dj?.mixState().filter[d] ?? 0,
      vocals: stems.has ? stems.levels.v : 1,
      drums: stems.has ? stems.levels.d : 1,
      rest: stems.has ? stems.levels.o : 1,
      roll: pads[d],
      part: beat === null ? null : (track?.sections?.find((s) => bar >= s.start && bar < s.end) ?? null)
    }
  }
  const desk = (): Desk => {
    const mixer = getEngine()?.visualMixer()
    const side = crossfadeWordmark(mixer?.position ?? 0.5)
    const state = dj?.fxState(), view = dj?.fxView()
    return {
      decks: { a: heardOn("a", side.a, mixer?.channels.a ?? 1), b: heardOn("b", side.b, mixer?.channels.b ?? 1) },
      lead: on?.deck ?? null,
      fx: { type: state?.type ?? "off", mix: state?.mix ?? 0, seconds: state?.seconds ?? 1, pos: view?.pos ?? 0, beats: view?.beats ?? 1, on: (d) => state?.deck === "both" || state?.deck === d },
      shut: dark
    }
  }
  // The party boat comes out for the music and holds off the raft while it lasts.
  // The rest of the time it keeps to its round.
  const sail = (dt: number, music: boolean) => {
    if (!scene || !crew) return
    idle = music || crew.crowd.scene ? 0 : idle + dt
    if (idle === 0) called ||= music
    const spot = scene.spot.party + 1.6 * Math.sin(now.drift * 0.13), w = scene.w
    const round = now.sail % 1
    if (party === undefined) {
      if (!called) return
      party = round < 0.38 ? -40 + (w + 120) * (round / 0.38) : -60
      if (party > w + 44) party = -60
    }
    if (idle > 14 && !crew.waiting()) {
      called = false
      party += dt * 5
      if (party > w + 70) {
        party = undefined
        if (round < 0.4) now.sail += 0.4 - round // its turn has been
      }
      return
    }
    party += Math.max(-5, Math.min(crew.waiting() ? 34 : 20, (spot - party) * 0.8)) * dt
  }
  const moored = () => party !== undefined && scene !== null && Math.abs(party - scene.spot.party) < 12
  const step = (at: number, dt: number) => {
    on = lead()
    const music = Boolean(on && on.level > 0.02)
    const goal = wanted(at, music)
    if (hour !== goal) hour = hour ? art!.mixHours(hour, goal, ease(dt, FADE)) : goal

    now.drift += dt
    now.sail += dt / ROUND
    now.aurora += ((on?.level ?? 0) - now.aurora) * ease(dt, music ? 1.4 : 0.8)
    now.heat += (hits.kick.level * 0.5 + (music ? 0.5 : 0) - now.heat) * ease(dt, 5)
    if (on) {
      askDj()
      readCover(on.deck, false)
    }
    // A new cover's colors come over the old ones; from none, wait for dark.
    if (target && (!ramp || now.aurora < 0.02)) ramp = target.slice()
    else if (target && ramp) for (let i = 0; i < ramp.length; i++) ramp[i]! += (target[i]! - ramp[i]!) * ease(dt, 0.8)
    else if (!target && music && now.aurora < 0.02) ramp = null

    if (on) {
      const bpm = currentBpm(on.deck) || 120
      const beats = (bpm / 60) * on.speed // a second, signed
      // Two bars to a wave, or half or twice that where the tempo asks for it.
      const per = 8 * 2 ** Math.round(Math.log2((WASH_SECONDS * bpm) / 60 / 8))
      now.waves += beats * dt * 4
      now.surf += (beats * dt) / per
      now.beam += (beats * dt) / 16
      now.curtain += beats * dt * 3
      now.wheel += beats * dt * 1.5
      now.sway += beats * dt
      // With a beat grid, bring each wave in on the downbeat.
      const engine = getEngine()
      const grid = currentTrack(on.deck)?.grid
      if (engine && grid && (grid.conf ?? 1) >= 0.55 && Math.abs(on.speed) > 0.5) {
        const beat = ((engine.trackTime(on.deck) - gridOffset(on.deck)) * bpm) / 60
        const off = beat / per - now.surf
        now.surf += (off - Math.round(off)) * ease(dt, 0.6)
        const early = beat - now.sway
        now.sway += (early - Math.round(early)) * ease(dt, 0.4)
      }
    } else {
      now.waves += IDLE.waves * dt
      now.surf += IDLE.surf * dt
      now.beam += IDLE.beam * dt
      now.curtain += IDLE.curtain * dt
      now.wheel += IDLE.wheel * dt
      now.sway += IDLE.sway * dt
    }

    if (crew) {
      crew.step(desk(), dt, moored(), !boatSeen)
      if (saidText) {
        const text = crew.said || (crew.crowd.scene ? "" : "listening")
        const line = `${text}${text ? ", " : ""}hype ${Math.min(100, Math.round(crew.hype * 100))}%`
        if (saidText.textContent !== line) saidText.textContent = line
      }
    }
    sail(dt, music)

    const heard = on && music ? bands(getEngine()?.scopeAnalyser(on.deck)) : null
    for (const b of BAND_NAMES) onsetStep(hits[b], heard ? heard[b] : 0, dt, RELEASES[b] * 1.6)
  }

  const tick = (at: number) => {
    frame = requestAnimationFrame(tick)
    const dt = Math.min(0.1, last ? (at - last) / 1000 : 0)
    last = at
    acc += dt
    screenAcc += dt
    const draws = !hour || acc * 1000 >= (fineOn() && lens!.gpu && !easy ? 0 : EASY_MS - 2)
    if (keepUp(at, draws)) return
    if (draws) {
      step(at, acc)
      acc = 0
      draw()
    }
    if (screens && screenAcc * 1000 >= SCREEN_MS - 3) {
      screens.step(screenAcc, listen(screenAcc))
      screenAcc = 0
      screens.draw()
      showScreens()
    }
  }

  const still = () => {
    const deck = lead() ?? DECKS.filter((d) => isPlaying(d) && trackReady(d)).map((d) => ({ deck: d, speed: 0, level: 1 }))[0]
    const music = Boolean(deck && isPlaying(deck.deck))
    if (deck && music) readCover(deck.deck, true)
    now.aurora = music ? 1 : 0
    now.heat = dark = 0
    ramp = target
    for (const b of BAND_NAMES) hits[b].level = 0
    hour = wanted(performance.now(), music)
    draw()
    screens?.settle()
    showScreens()
  }

  const start = () => {
    if (!alive || !scene || !onScreen || document.hidden) return
    if (reduceMotion()) {
      stop()
      still()
      return
    }
    if (frame) return
    last = 0
    acc = 0
    screenAcc = 0
    frame = requestAnimationFrame(tick)
  }
  const stop = () => {
    cancelAnimationFrame(frame)
    frame = 0
  }
  // On a phone the decks and the lake don't share a screen. Mixing down there still
  // counts: nothing is drawn, but the boat hears it.
  let ears = 0, heardAt = 0, boatSeen = true
  const overhear = () => {
    const at = performance.now(), dt = Math.min(0.2, (at - heardAt) / 1000)
    heardAt = at
    if (frame || document.hidden || !crew) return
    on = lead()
    if (on) called = true
    crew.step(desk(), dt, false, true)
  }

  const load = () => {
    if (asked) return
    asked = true
    Promise.all([import("./lake-scene.ts"), import("./lake-screens.ts"), import("./lake-moves.ts"), fetchPlace(view)]).then(
      ([scenery, displays, moves]) => {
        art = scenery
        glass = displays
        if (!alive) return
        if (!reduceMotion()) crew = moves.makeReader()
        layout()
        start()
      },
      () => (asked = false)
    )
  }

  const onPick = () => {
    pick = PICKS[(PICKS.indexOf(pick) + 1) % PICKS.length]!
    label()
    if (reduceMotion()) start()
  }
  // Through black, so neither view shows half drawn.
  let turning = false
  const onView = async () => {
    if (turning || !scene) return
    turning = true
    const to: ViewName = view === "raft" ? "beach" : "raft"
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
    root.dataset.lakeTurning = ""
    try {
      await Promise.all([fetchPlace(to), wait(reduceMotion() ? 0 : 300)])
      if (!alive) return
      // What this device can keep up with is found out for each view on its own.
      paces[view] = { limit, easy }
      ;({ limit, easy } = paces[to])
      pace.from = pace.late = pace.hold = 0
      view = to
      label()
      layout()
      if (hour) draw()
      if (reduceMotion()) start()
      for (let i = 0; i < 30 && wantedK > 1 && !failed && !fineOn(); i++) await wait(50)
    } catch {
      // The other view couldn't be fetched, so this one stays.
    }
    delete root.dataset.lakeTurning
    turning = false
  }
  const onVisibility = () => (document.hidden ? stop() : start())
  const motion = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null
  const onMotion = () => {
    stop()
    start()
  }
  // Only a still picture needs telling; a moving one reads the decks itself.
  const onChange = () => {
    if (reduceMotion()) start()
  }
  changed = onChange

  label()
  button.addEventListener("click", onPick)
  viewButton?.addEventListener("click", onView)
  // The test preview can call up any scene.
  const onBig = (e: Event) => {
    const name = (e.target as HTMLElement).closest<HTMLElement>("[data-moment]")?.dataset.moment
    if (!name || !crew) return
    called = true
    idle = 0
    if (name === "drop") crew.drop(2)
    else crew.call(name as Big)
  }
  bigButtons?.addEventListener("click", onBig)
  fineCanvas?.addEventListener("webglcontextlost", onLost)
  fineCanvas?.addEventListener("webglcontextrestored", onRestored)
  detailButton?.addEventListener("click", onDetail)
  waterButton?.addEventListener("click", onWater)
  document.addEventListener("visibilitychange", onVisibility)
  motion?.addEventListener?.("change", onMotion)
  const ro =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(() => {
          layout()
          if (scene && hour) draw()
          start()
        })
      : null
  ro?.observe(root)
  // Fetch and draw it a screen early; animate only while it can be seen.
  const early = new IntersectionObserver(
    (entries) => {
      near = entries.at(-1)?.isIntersecting ?? near
      if (near) load()
    },
    { rootMargin: "100% 0px" }
  )
  early.observe(root)
  // Down at the decks a big screen can still show the foot of the lake. The boat is
  // what counts, across the middle of it.
  const io = new IntersectionObserver((entries) => {
    const e = entries.at(-1)
    onScreen = e?.isIntersecting ?? onScreen
    if (e) {
      const { top, height } = e.boundingClientRect, view = e.rootBounds?.height ?? innerHeight
      boatSeen = onScreen && top + height * 0.47 > 0 && top + height * 0.42 < view
    }
    onScreen ? start() : stop()
    clearInterval(ears)
    heardAt = performance.now()
    ears = onScreen ? 0 : window.setInterval(overhear, 50)
  }, { threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8] })
  io.observe(root)

  return () => {
    alive = false
    changed = () => {}
    stop()
    clearInterval(ears)
    ro?.disconnect()
    early.disconnect()
    io.disconnect()
    button.removeEventListener("click", onPick)
    viewButton?.removeEventListener("click", onView)
    bigButtons?.removeEventListener("click", onBig)
    fineCanvas?.removeEventListener("webglcontextlost", onLost)
    fineCanvas?.removeEventListener("webglcontextrestored", onRestored)
    detailButton?.removeEventListener("click", onDetail)
    waterButton?.removeEventListener("click", onWater)
    worker?.at.terminate()
    lens?.free()
    document.removeEventListener("visibilitychange", onVisibility)
    motion?.removeEventListener?.("change", onMotion)
  }
}

let changed = () => {}

export const installLake = () => {
  if (typeof IntersectionObserver !== "function") return
  onPlayerChange(() => changed())
  onPlatterWork(() => changed())
  onDeckMove((m) => {
    if (m.kind === "loop") pads[m.deck] = m.beats
  })

  // It only exists on the home page, and client-side navigation replaces it,
  // so (re)bind whenever a new one appears.
  let current: HTMLElement | null = null
  let unbind = () => {}
  const check = () => {
    const el = document.querySelector<HTMLElement>(".lake")
    if (el === current) return
    unbind()
    current = el
    unbind = el ? bind(el) : () => {}
  }
  check()
  const app = document.getElementById("app")
  if (!app) return
  let queued = false
  new MutationObserver(() => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      check()
    })
  }).observe(app, { childList: true, subtree: true })
}
