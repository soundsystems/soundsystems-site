import { artRamp } from "./color-cycle-art.ts"
import { BAND_NAMES, bands, onsetNew, onsetStep, RELEASES, type Band, type Onset } from "./color-cycle-bands.ts"
import { crossfadeWordmark, deckMotion } from "./color-cycle-motion.ts"
import { onPlatterWork, isWorked, platterOmega } from "./cd-drag.ts"
import { currentBpm, currentTrack, getPitch, gridOffset, isPlaying, onPlayerChange, trackReady } from "./player.ts"
import { getEngine } from "./sound.ts"
import type { Frame, Hour, Scene } from "./lake-scene.ts"

// Drives Lake Effect at the foot of the home page (src/lake-scene.ts, which is
// only fetched once the page is scrolled near it).
//
// Left alone, it shows the lake at its own time of day, moving slowly. When a
// deck plays, night falls, the aurora comes out in the colors of the track's
// cover, and the water follows the louder deck:
// - a wave reaches the sand every two bars (or one, or four, whichever is
//   nearest an unhurried pace), on the downbeat when the track has a beat grid;
// - it all runs off the platter, so pitch, brake, holds and scratches carry
//   over, backward included;
// - kicks push the woofers and swell the aurora; kicks, snares and hi-hats climb
//   the windows of the towers, one band to each, and move the meters in the rack;
// - the yacht rocks a beat to each side.
//
// The button steps through the hours by hand. A picked hour stays, music or not.
//
// Reduced motion: a still picture, repainted only when something changes.

const PICKS = ["now", "dawn", "day", "sunset", "dusk", "night"] as const
type Pick = (typeof PICKS)[number]
const DECKS = ["a", "b"] as const
type Deck = (typeof DECKS)[number]

const FRAME_MS = 1000 / 30
const IDLE = { waves: 3.2, surf: 1 / 9, beam: 1 / 11, curtain: 2, wheel: 1.6, sway: 0.4 } // a second
const CROSSING = 110 // seconds for the yacht to cross and come round again
const WASH_SECONDS = 4.6 // the pace a wave is fitted to when music plays
const FADE = 0.9 // seconds for one hour to ease into another

const reduceMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
const ease = (dt: number, seconds: number) => 1 - Math.exp(-dt / seconds)

let art: typeof import("./lake-scene.ts") | null = null
let pick: Pick = "now"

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
  const canvas = root.querySelector<HTMLCanvasElement>("canvas")
  const button = root.querySelector<HTMLButtonElement>(".lake-hour")
  const ctx = canvas?.getContext("2d", { alpha: false })
  if (!canvas || !ctx || !button) return () => {}

  let scene: Scene | null = null
  let image: ImageData | null = null
  let dst = new Uint32Array(0)
  let hour: Hour | null = null // as shown, easing toward the one it should be
  let local: Hour | null = null // the lake's own hour, looked up now and then
  let looked = 0
  let cover: string | null = null
  let target: Float32Array | null = null
  let ramp: Float32Array | null = null
  const hits: Record<Band, Onset> = { kick: onsetNew(), snare: onsetNew(), hat: onsetNew() }
  const now = { waves: 0, surf: 0.2, beam: 0.62, drift: 0, aurora: 0, curtain: 0, wheel: 0, sway: 0, sail: 0.3 }

  let frame = 0
  let last = 0
  let acc = 0
  let near = false
  let onScreen = false
  let alive = true
  let asked = false

  const label = () => {
    button.dataset.hour = pick
    button.setAttribute("aria-label", `Time of day at the lake: ${pick}. Tap for the next`)
  }

  // One picture pixel is a whole number of device pixels: about 2 CSS pixels
  // on phones, 3 on wider screens, 4 on very wide ones.
  const layout = () => {
    if (!art) return
    const width = root.clientWidth
    if (!width) return
    const dpr = window.devicePixelRatio || 1
    const cell = Math.max(1, Math.floor((width < 768 ? 2 : width < 2000 ? 3 : 4) * dpr + 0.01))
    const cols = Math.ceil((width * dpr) / cell)
    canvas.style.width = `${(cols * cell) / dpr}px`
    canvas.style.height = `${(art.HEIGHT * cell) / dpr}px`
    if (scene?.w === cols) return
    scene = art.buildScene(cols)
    canvas.width = scene.w
    canvas.height = scene.h
    image = ctx.createImageData(scene.w, scene.h)
    dst = new Uint32Array(image.data.buffer)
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
    const f: Frame = { hour, ...now, ramp, low: hits.kick.level, mid: hits.snare.level, high: hits.hat.level }
    art.renderScene(scene, f, dst)
    ctx.putImageData(image, 0, 0)
    root.dataset.lakeReady = ""
  }

  const step = (at: number, dt: number) => {
    const on = lead()
    const music = Boolean(on && on.level > 0.02)
    const goal = wanted(at, music)
    if (hour !== goal) hour = hour ? art!.mixHours(hour, goal, ease(dt, FADE)) : goal

    now.drift += dt
    now.sail += dt / CROSSING
    now.aurora += ((on?.level ?? 0) - now.aurora) * ease(dt, music ? 1.4 : 0.8)
    if (on) readCover(on.deck, false)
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
      }
    } else {
      now.waves += IDLE.waves * dt
      now.surf += IDLE.surf * dt
      now.beam += IDLE.beam * dt
      now.curtain += IDLE.curtain * dt
      now.wheel += IDLE.wheel * dt
      now.sway += IDLE.sway * dt
    }

    const heard = on && music ? bands(getEngine()?.scopeAnalyser(on.deck)) : null
    for (const b of BAND_NAMES) onsetStep(hits[b], heard ? heard[b] : 0, dt, RELEASES[b] * 1.6)
  }

  const tick = (at: number) => {
    frame = requestAnimationFrame(tick)
    const dt = Math.min(0.1, last ? (at - last) / 1000 : 0)
    last = at
    acc += dt
    if (acc * 1000 < FRAME_MS - 2 && hour) return
    step(at, acc)
    acc = 0
    draw()
  }

  const still = () => {
    const on = lead() ?? DECKS.filter((d) => isPlaying(d) && trackReady(d)).map((deck) => ({ deck, speed: 0, level: 1 }))[0]
    const music = Boolean(on && isPlaying(on.deck))
    if (on && music) readCover(on.deck, true)
    now.aurora = music ? 1 : 0
    ramp = target
    for (const b of BAND_NAMES) hits[b].level = 0
    hour = wanted(performance.now(), music)
    draw()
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
    frame = requestAnimationFrame(tick)
  }
  const stop = () => {
    cancelAnimationFrame(frame)
    frame = 0
  }

  const load = () => {
    if (asked) return
    asked = true
    import("./lake-scene.ts").then(
      (m) => {
        art = m
        if (!alive) return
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
  const io = new IntersectionObserver((entries) => {
    onScreen = entries.at(-1)?.isIntersecting ?? onScreen
    onScreen ? start() : stop()
  })
  io.observe(root)

  return () => {
    alive = false
    changed = () => {}
    stop()
    ro?.disconnect()
    early.disconnect()
    io.disconnect()
    button.removeEventListener("click", onPick)
    document.removeEventListener("visibilitychange", onVisibility)
    motion?.removeEventListener?.("change", onMotion)
  }
}

let changed = () => {}

export const installLake = () => {
  if (typeof IntersectionObserver !== "function") return
  onPlayerChange(() => changed())
  onPlatterWork(() => changed())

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
