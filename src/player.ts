// Serato-style playlist for the home disc. The platter drives the playhead:
// one revolution is 1.8s of audio (33 1/3 rpm), forward and backward. The
// playlist comes from /api/playlist (managed at /admin); when it is empty the
// player UI stays hidden and only the scratch sound is available.

import { setTransport, type Deck } from "./cd-drag.ts"
import {
  getEngine,
  isSoundOn,
  loadEngine,
  onSoundChange,
  setKeepRunning,
  setSound,
  unlockAudio
} from "./sound.ts"

type Track = { id: string; title: string; url: string; art?: string | null; bpm?: number | null }
type Mode = "idle" | "playing" | "paused"

const DECODE_RATE = 22050 // mono at 22.05kHz, 16-bit: ~2.6MB per minute

let tracks: Track[] = []
let index = 0
let loadedId: string | null = null
let mode: Mode = "idle"
let loading = false
let failed = false
let loadSeq = 0
let fetched = false
let gone = 0

const SPIN_UP_RATE = 5.5 // 0 -> 1x in about half a second
const WIND_DOWN = { velocity: 0, rate: 2.2, decel: 170 } // 1x -> stop in about a second

// Pitch per deck as a fraction (+0.08 = +8%). Like a turntable's pitch fader
// it changes the platter speed, so tempo and pitch move together.
const pitch: Record<Deck, number> = { a: 0, b: 0 }

// While the page is hidden there are no animation frames, so the platter
// model doesn't run. The audio keeps going on its own clock: hold or ramp the
// deck rates there (the playhead lives in the audio thread either way).
const driveHidden = () => {
  const eng = getEngine()
  if (!eng || !document.hidden) return
  if (mode === "playing") eng.driveRates(1 + pitch.a, 1 + pitch.b, 0.12)
  else eng.driveRates(0, 0, 0.3)
}

const applyTransport = () => {
  driveHidden()
  for (const d of ["a", "b"] as const) {
    setTransport(
      mode === "playing"
        ? { velocity: 200 * (1 + pitch[d]), rate: SPIN_UP_RATE }
        : mode === "paused"
          ? WIND_DOWN
          : null,
      d
    )
  }
}

export const getPitch = (d: Deck) => pitch[d]
export const setPitch = (d: Deck, v: number) => {
  pitch[d] = Math.max(-0.7, Math.min(0.7, v))
  applyTransport()
}

// Tempo of the current track: the manual BPM from /admin, else the detected
// one (cached per track URL in localStorage).
const detected = new Map<string, number>()
export const currentBpm = (): number | null => {
  const t = tracks[index]
  if (!t) return null
  if (typeof t.bpm === "number" && t.bpm > 0) return t.bpm
  return detected.get(t.url) ?? null
}
export const bpmIsManual = () => typeof tracks[index]?.bpm === "number"
/** The current track is decoded and in the decks. */
export const trackReady = () => !!getEngine()?.hasTrack() && loadedId === tracks[index]?.id && !loading
export const currentTrack = () => tracks[index] ?? null
export const isPlaying = () => mode === "playing"

type Listener = () => void
const listeners = new Set<Listener>()
export const onPlayerChange = (fn: Listener) => {
  listeners.add(fn)
}

const analyse = async (t: Track, pcm: Int16Array, sr: number) => {
  if (typeof t.bpm === "number" || detected.has(t.url)) return
  try {
    const m = await import("./bpm.ts")
    const hit = m.cachedBpm(t.url)
    const bpm = hit ?? m.detectBpm(pcm, sr)
    if (bpm) {
      detected.set(t.url, bpm)
      if (hit === null) m.saveBpm(t.url, bpm)
    }
  } catch {}
}

// Decode to mono Int16 at a low rate so only one small buffer stays resident.
const withTimeout = <T>(p: Promise<T>, ms: number) =>
  new Promise<T>((resolve, reject) => {
    const id = window.setTimeout(() => reject(new Error("timeout")), ms)
    p.then(
      (v) => {
        window.clearTimeout(id)
        resolve(v)
      },
      (e) => {
        window.clearTimeout(id)
        reject(e)
      }
    )
  })

const decode = async (data: ArrayBuffer, ctx: BaseAudioContext) => {
  const copy = data.slice(0)
  let audio: AudioBuffer
  try {
    audio = await withTimeout(new OfflineAudioContext(1, 1, DECODE_RATE).decodeAudioData(data), 45000)
  } catch {
    audio = await withTimeout(ctx.decodeAudioData(copy), 45000)
  }
  const n = audio.length
  const chans = audio.numberOfChannels
  const out = new Int16Array(n)
  const planes = Array.from({ length: chans }, (_, c) => audio.getChannelData(c))
  for (let i = 0; i < n; i++) {
    let v = 0
    for (let c = 0; c < chans; c++) v += planes[c][i]
    v /= chans
    out[i] = v < -1 ? -32768 : v > 1 ? 32767 : Math.round(v * 32767)
  }
  return { pcm: out, sr: audio.sampleRate }
}

const loadAt = async (i: number): Promise<boolean> => {
  const t = tracks[i]
  const seq = ++loadSeq
  loading = true
  failed = false
  syncUi()
  try {
    const eng = await loadEngine()
    if (!eng) throw new Error("no engine")
    const res = await fetch(t.url)
    if (!res.ok) throw new Error(String(res.status))
    const { pcm, sr } = await decode(await res.arrayBuffer(), eng.ctx)
    if (seq !== loadSeq) return false
    // Tempo first: loadTrack hands the samples over to the audio thread.
    await analyse(t, pcm, sr)
    if (seq !== loadSeq) return false
    eng.loadTrack(pcm, sr)
    eng.onTrackEnded(onEnded)
    loadedId = t.id
    return true
  } catch {
    if (seq === loadSeq) failed = true
    return false
  } finally {
    if (seq === loadSeq) loading = false
    syncUi()
  }
}

// Warm the HTTP cache with the next track; nothing is kept in memory.
const prefetchNext = () => {
  if (tracks.length < 2) return
  const next = tracks[(index + 1) % tracks.length]
  void fetch(next.url, { priority: "low" } as RequestInit)
    .then((r) => r.blob())
    .catch(() => {})
}

const startAt = async (i: number) => {
  index = i
  const eng = getEngine()
  if (eng?.hasTrack() && loadedId === tracks[i].id) {
    mode = "playing"
    applyTransport()
    syncUi()
    return
  }
  syncUi()
  const ok = await loadAt(i)
  if (!ok) {
    if (mode === "playing") {
      mode = "paused"
      applyTransport()
    }
    syncUi()
    return
  }
  mode = "playing"
  applyTransport()
  syncUi()
  prefetchNext()
}

const onEnded = () => {
  if (tracks.length < 2) {
    getEngine()?.seekTrack(0)
    return
  }
  void startAt((index + 1) % tracks.length)
}

const gesture = () => {
  // Inside the tap: creates and unlocks the context (iOS), and turns sound on
  // since pressing play means you want to hear it.
  unlockAudio()
  if (!isSoundOn()) setSound(true, { quiet: true })
  void getEngine()?.ctx.resume().catch(() => {})
}

const onPlay = () => {
  if (loading || !tracks.length) return
  if (mode === "playing") {
    mode = "paused"
    applyTransport()
    syncUi()
    return
  }
  gesture()
  if (getEngine()?.hasTrack() && loadedId === tracks[index].id) {
    mode = "playing"
    applyTransport()
    syncUi()
    return
  }
  void startAt(index)
}

const onStep = (d: number) => {
  if (loading || !tracks.length) return
  gesture()
  mode = mode === "idle" ? "playing" : mode
  void startAt((index + d + tracks.length) % tracks.length)
}

// Media Session: lock screen / notification / hardware keys.
type MS = MediaSession & { setPositionState?: unknown }
let msTrack = ""
const syncMediaSession = () => {
  const ms = (navigator as Navigator & { mediaSession?: MS }).mediaSession
  if (!ms) return
  const t = tracks[index]
  if (t && msTrack !== t.id + (t.art ?? "")) {
    msTrack = t.id + (t.art ?? "")
    try {
      ms.metadata = new MediaMetadata({
        title: t.title,
        artist: "sound systems",
        album: "sndsys.co",
        artwork: t.art ? [{ src: t.art, sizes: "512x512" }] : [{ src: "/logo-512.png", sizes: "512x512", type: "image/png" }]
      })
    } catch {}
  }
  ms.playbackState = mode === "playing" ? "playing" : mode === "paused" ? "paused" : "none"
}
const installMediaSession = () => {
  const ms = (navigator as Navigator & { mediaSession?: MS }).mediaSession
  if (!ms) return
  const on = (a: MediaSessionAction, fn: () => void) => {
    try {
      ms.setActionHandler(a, fn)
    } catch {}
  }
  on("play", () => {
    if (mode !== "playing") onPlay()
  })
  on("pause", () => {
    if (mode === "playing") onPlay()
  })
  on("previoustrack", () => onStep(-1))
  on("nexttrack", () => onStep(1))
}

let djLoaded = false
const syncUi = () => {
  syncMediaSession()
  const has = tracks.length > 0
  document.querySelectorAll<HTMLElement>(".dj").forEach((el) => {
    if (el.hidden !== !has) el.hidden = !has
  })
  if (has && !djLoaded && document.querySelector(".dj")) {
    // The decks (pitch, crossfader, beat jump) load only when there is music.
    djLoaded = true
    void import("./dj.ts").then((m) => m.installDj()).catch(() => {
      djLoaded = false
    })
  }
  document.querySelectorAll<HTMLElement>(".cd-player").forEach((root) => {
    if (root.hidden !== !has) root.hidden = !has
    const play = root.querySelector<HTMLButtonElement>(".cd-play")
    if (play) {
      const playing = mode === "playing"
      play.classList.toggle("is-playing", playing)
      const label = playing ? "Pause" : "Play"
      if (play.getAttribute("aria-label") !== label) play.setAttribute("aria-label", label)
      play.toggleAttribute("aria-busy", loading)
      play.classList.toggle("is-loading", loading)
    }
    root.querySelectorAll<HTMLButtonElement>(".cd-prev,.cd-next").forEach((b) => {
      b.disabled = tracks.length < 2
    })
  })
  document.querySelectorAll<HTMLElement>(".cd-track").forEach((el) => {
    el.hidden = !has
    if (!has) return
    const t = tracks[index]
    const text = failed ? "couldn't load that one, try again" : loading ? `loading ${t.title}` : t.title
    const label = el.querySelector<HTMLElement>(".cd-track-title")
    if (label && label.textContent !== text) label.textContent = text
    const art = el.querySelector<HTMLImageElement>(".cd-track-art")
    if (art) {
      const src = t.art ?? ""
      if ((art.getAttribute("src") ?? "") !== src) {
        if (src) art.setAttribute("src", src)
        else art.removeAttribute("src")
      }
      art.hidden = !src
    }
  })
  listeners.forEach((fn) => fn())
}

// Fisher-Yates: every permutation equally likely. Returns a new array.
const shuffle = <T,>(list: readonly T[]): T[] => {
  const out = list.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

const loadPlaylist = async () => {
  if (fetched) return
  fetched = true
  try {
    const res = await fetch("/api/playlist", { cache: "no-cache", headers: { accept: "application/json" } })
    if (!res.ok) return
    const data = (await res.json()) as { tracks?: Track[] }
    // Public player only: shuffle once per page load (client side, after the
    // fetch), so a different song starts on deck A each visit. Deck B is an
    // instant double of whatever deck A loads. /admin reads its own copy and
    // keeps the canonical order.
    tracks = shuffle((data.tracks ?? []).filter((t) => t && typeof t.url === "string" && typeof t.title === "string"))
    index = 0
    syncUi()
  } catch {}
}

const SPACE_OWN_MEANING = [
  "input",
  "textarea",
  "select",
  "button",
  "a[href]",
  "summary",
  "video[controls]",
  "audio[controls]",
  "[contenteditable]:not([contenteditable='false'])",
  "[role='button']",
  "[role='link']",
  "[role='slider']",
  "[role='checkbox']",
  "[role='switch']",
  "[role='radio']",
  "[role='menuitem']",
  "[role='menuitemcheckbox']",
  "[role='menuitemradio']",
  "[role='tab']",
  "[role='option']",
  "[role='combobox']",
  "[role='textbox']",
  "[role='searchbox']",
  "[tabindex]:not([tabindex='-1'])"
].join(",")

const spaceHasOwnMeaning = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(SPACE_OWN_MEANING) !== null

export const installPlayer = () => {
  setKeepRunning(() => mode === "playing")
  installMediaSession()
  document.addEventListener("visibilitychange", driveHidden)
  onSoundChange(syncUi)

  document.addEventListener("click", (e) => {
    const el = e.target as Element | null
    if (el?.closest(".cd-play")) onPlay()
    else if (el?.closest(".cd-next")) onStep(1)
    else if (el?.closest(".cd-prev")) onStep(-1)
  })

  // Space toggles play/pause (same turntable wind up/down as the play button)
  // unless the focused element gives Space its own meaning: typing fields,
  // buttons (including the main record, which flips on Space, and the play
  // button itself, so it never fires twice), links, sliders and so on.
  document.addEventListener("keydown", (e) => {
    if (e.code !== "Space" && e.key !== " ") return
    if (e.defaultPrevented || e.repeat || e.isComposing) return
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    if (spaceHasOwnMeaning(e.target) || spaceHasOwnMeaning(document.activeElement)) return
    const player = document.querySelector<HTMLElement>(".cd-player")
    if (!player || player.hidden || !tracks.length) return
    e.preventDefault()
    onPlay()
  })

  const check = () => {
    const present = document.querySelector(".cd-player") !== null
    if (present) {
      gone = 0
      void loadPlaylist()
      syncUi()
    } else if (mode === "playing" && !gone) {
      // The controls left with a route change: don't keep playing unseen.
      gone = window.setTimeout(() => {
        gone = 0
        if (!document.querySelector(".cd-player") && mode === "playing") {
          mode = "paused"
          applyTransport()
        }
      }, 400)
    }
  }
  let queued = false
  const root = document.getElementById("app")
  if (root) {
    new MutationObserver(() => {
      if (queued) return
      queued = true
      requestAnimationFrame(() => {
        queued = false
        check()
      })
    }).observe(root, { childList: true, subtree: true })
  }
  window.setTimeout(check, 50)
}
