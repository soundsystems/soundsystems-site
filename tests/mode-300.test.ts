import assert from "node:assert/strict"
import { afterAll, beforeAll, test } from "bun:test"
import { DBLCUP_PALETTE, DBLCUP_STORE, persistDblcupUnlock, readDblcupUnlock } from "../src/color-cycle-dblcup.ts"
import { SCREW_RATE } from "../src/logo-eggs-gesture.ts"

const MODE300_PITCH = -0.22

type DeckId = "a" | "b"

const loaded = { a: false, b: false }
const doubled: Array<[DeckId, DeckId]> = []
let holdTrackFetch: Promise<void> | null = null
let releaseTrackFetch: (() => void) | null = null
const armTrackFetchHold = () => {
  holdTrackFetch = new Promise((resolve) => {
    releaseTrackFetch = resolve
  })
}
const releaseHeldTrackFetch = () => {
  releaseTrackFetch?.()
  holdTrackFetch = null
  releaseTrackFetch = null
}
const engineBase = {
  hasTrack: (d?: DeckId) => (d ? loaded[d] : loaded.a || loaded.b),
  double(from: DeckId, to: DeckId) {
    doubled.push([from, to])
    loaded[to] = loaded[from]
  },
  loadTrack(d: DeckId) {
    loaded[d] = true
  },
  setKeyLock() {},
  setKeyShift() {},
  setSlip() {},
  setTrackGain() {},
  setEnabled() {},
  setXfade() {},
  setMasterFilter() {},
  setFx() {},
  driveRates() {},
  onTrackEnded() {},
  seekTrack() {},
  trackDuration: () => 8,
  trackTime: () => 1.25,
  timelineTime: () => 1.25,
  ctx: { resume: async () => {}, currentTime: 0, sampleRate: 44100 }
}
const engine = new Proxy(engineBase, {
  get(target, prop, receiver) {
    if (prop in target) return Reflect.get(target, prop, receiver)
    if (prop === "then") return undefined
    return () => {}
  }
})

const installDom = () => {
  const store = new Map<string, string>()
  const localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v))
    },
    removeItem: (k: string) => {
      store.delete(k)
    }
  }
  const makeEl = (tag = "div") => {
    const attrs = new Map<string, string>()
    const el: Record<string, unknown> = {
      tagName: tag.toUpperCase(),
      style: {
        setProperty() {},
        removeProperty() {},
        getPropertyValue() {
          return ""
        }
      },
      classList: {
        toggle() {},
        add() {},
        remove() {},
        contains() {
          return false
        }
      },
      dataset: {} as Record<string, string>,
      children: [] as unknown[],
      hidden: false,
      value: "0",
      textContent: "",
      innerHTML: "",
      open: false,
      disabled: false,
      isConnected: true,
      setAttribute(name: string, value: string) {
        attrs.set(name, String(value))
      },
      getAttribute(name: string) {
        return attrs.has(name) ? attrs.get(name)! : null
      },
      removeAttribute(name: string) {
        attrs.delete(name)
      },
      toggleAttribute() {},
      hasAttribute(name: string) {
        return attrs.has(name)
      },
      appendChild(child: unknown) {
        ;(el.children as unknown[]).push(child)
        return child
      },
      replaceChildren() {},
      remove() {},
      querySelector() {
        return null
      },
      querySelectorAll() {
        return []
      },
      closest() {
        return null
      },
      addEventListener() {},
      removeEventListener() {},
      getBoundingClientRect() {
        return { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 }
      },
      getClientRects() {
        return []
      },
      getContext() {
        return null
      },
      matches() {
        return false
      }
    }
    return el
  }

  const pitchInputs = { a: makeEl("input"), b: makeEl("input") }
  const pitchVals = { a: makeEl("output"), b: makeEl("output") }
  pitchInputs.a.dataset = { deck: "a" }
  pitchInputs.b.dataset = { deck: "b" }
  pitchVals.a.dataset = { deck: "a" }
  pitchVals.b.dataset = { deck: "b" }
  pitchVals.a.textContent = "\u00b10.0%"
  pitchVals.b.textContent = "\u00b10.0%"

  const djRoot = makeEl("div")
  djRoot.querySelector = (sel: string) => {
    if (sel === '.dj-pitch[data-deck="a"]') return pitchInputs.a
    if (sel === '.dj-pitch[data-deck="b"]') return pitchInputs.b
    if (sel === '.dj-pitch-val[data-deck="a"]') return pitchVals.a
    if (sel === '.dj-pitch-val[data-deck="b"]') return pitchVals.b
    return null
  }

  const paletteBtn = makeEl("button")

  const documentStub = {
    hidden: false,
    activeElement: null,
    body: makeEl("body"),
    documentElement: { style: { setProperty() {} } },
    fonts: { ready: Promise.resolve() },
    createElement: (tag: string) => makeEl(tag),
    getElementById: () => null,
    querySelector: (sel: string) => {
      if (sel === ".dj") return djRoot
      return null
    },
    querySelectorAll: (sel: string) => {
      if (sel === ".dj") return [djRoot]
      if (sel === ".cc-palette") return [paletteBtn]
      return []
    },
    addEventListener() {},
    removeEventListener() {}
  }

  const g = globalThis as typeof globalThis & Record<string, unknown>
  g.localStorage = localStorage
  g.document = documentStub
  g.window = g
  g.addEventListener = () => {}
  g.removeEventListener = () => {}
  g.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {}, removeEventListener() {} })
  g.requestAnimationFrame = (fn: (t: number) => void) => setTimeout(() => fn(0), 0) as unknown as number
  g.cancelAnimationFrame = (id: number) => clearTimeout(id)
  g.getComputedStyle = () => ({
    fontStyle: "",
    fontWeight: "",
    fontSize: "16px",
    lineHeight: "16px",
    fontFamily: "sans-serif",
    letterSpacing: "0",
    paddingLeft: "0",
    paddingRight: "0",
    transform: "none"
  })
  g.MutationObserver = class {
    observe() {}
    disconnect() {}
  }
  g.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  }
  g.navigator = { userAgent: "Mozilla/5.0", platform: "Linux", maxTouchPoints: 0 }
  g.AudioContext = class {
    state = "running"
    currentTime = 0
    sampleRate = 44100
    destination = {}
    audioWorklet = {}
    resume() {
      return Promise.resolve()
    }
    suspend() {
      return Promise.resolve()
    }
    createBuffer() {
      return {}
    }
    createBufferSource() {
      return { buffer: null, connect() {}, start() {} }
    }
  }
  ;(g.AudioContext as unknown as { prototype: { audioWorklet: object } }).prototype.audioWorklet = {}
  g.HTMLElement = class {}
  g.HTMLInputElement = class {}
  g.HTMLButtonElement = class {}
  g.HTMLDialogElement = class {}
  g.Element = class {}
  g.Node = class {}
  g.OfflineAudioContext = class {
    decodeAudioData(_data: ArrayBuffer, ok?: (buf: unknown) => void) {
      const buf = {
        numberOfChannels: 2,
        length: 4410,
        sampleRate: 44100,
        duration: 0.1,
        getChannelData: () => new Float32Array(4410)
      }
      ok?.(buf)
      return Promise.resolve(buf)
    }
  }
  g.fetch = async (url: string) => {
    if (String(url).includes("/api/playlist")) {
      return {
        ok: true,
        json: async () => ({
          tracks: [
            { id: "sip-a", title: "Sip A", url: "/sip-a.mp3", bpm: 90 },
            { id: "sip-b", title: "Sip B", url: "/sip-b.mp3", bpm: 90 }
          ]
        })
      }
    }
    if (holdTrackFetch) await holdTrackFetch
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(32),
      blob: async () => new Blob()
    }
  }

  return { pitchInputs, pitchVals, paletteBtn }
}

let player: typeof import("../src/player.ts")
let cycle: typeof import("../src/color-cycle.ts")
let pitchVals: ReturnType<typeof installDom>["pitchVals"]
let pitchInputs: ReturnType<typeof installDom>["pitchInputs"]
let paletteBtn: ReturnType<typeof installDom>["paletteBtn"]

beforeAll(async () => {
  const dom = installDom()
  pitchVals = dom.pitchVals
  pitchInputs = dom.pitchInputs
  paletteBtn = dom.paletteBtn
  const sound = await import("../src/sound.ts")
  sound.setEngineForTest(engine as never)
  player = await import("../src/player.ts")
  cycle = await import("../src/color-cycle.ts")
  cycle.installColorCycle()
})

afterAll(async () => {
  releaseHeldTrackFetch()
  if (player?.getMode300()) player.setMode300(false)
  const sound = await import("../src/sound.ts")
  sound.setEngineForTest(undefined)
})

const waitFor = async (ok: () => boolean, ms = 1500) => {
  const started = Date.now()
  while (!ok() && Date.now() - started < ms) {
    await new Promise((r) => setTimeout(r, 20))
  }
}

const pauseDecks = () => {
  if (player.isPlaying("a")) player.playDeck("a")
  if (player.isPlaying("b")) player.playDeck("b")
}

const ensurePlaylist = async () => {
  player.installPlayer()
  await waitFor(() => player.playlistReady(), 1000)
  assert.equal(player.playlistReady(), true)
}

test("300 mode writes -22% onto both decks at 0.78x without double-screwing", () => {
  player.setPitch("a", 0.08)
  player.setPitch("b", -0.05)
  player.setKeyLock("a", true)
  player.setKeyLock("b", false)
  player.setMode300(true)
  assert.equal(player.getMode300(), true)
  assert.equal(player.getPitch("a"), MODE300_PITCH)
  assert.equal(player.getPitch("b"), MODE300_PITCH)
  assert.equal(player.getPitch("a"), -0.22)
  assert.equal(player.deckCruise("a"), 1 + MODE300_PITCH)
  assert.equal(player.deckCruise("b"), 1 + MODE300_PITCH)
  assert.ok(Math.abs(player.deckCruise("a") - SCREW_RATE) < 1e-9)
  assert.ok(Math.abs(player.deckCruise("b") - SCREW_RATE) < 1e-9)
  assert.equal(player.getKeyLock("a"), false)
  assert.equal(player.getKeyLock("b"), false)
})

test("turning 300 mode off restores the previous pitches and key lock", () => {
  player.setMode300(false)
  assert.equal(player.getMode300(), false)
  assert.equal(player.getPitch("a"), 0.08)
  assert.equal(player.getPitch("b"), -0.05)
  assert.equal(player.getKeyLock("a"), true)
  assert.equal(player.getKeyLock("b"), false)
  assert.equal(player.deckCruise("a"), 1.08)
  assert.equal(player.deckCruise("b"), 0.95)
})

test("300 mode still sets both pitches when deck A is not ready", () => {
  loaded.a = false
  loaded.b = false
  player.setPitch("a", 0)
  player.setPitch("b", 0)
  assert.equal(player.trackReady("a"), false)
  player.setMode300(true)
  assert.equal(player.getPitch("a"), MODE300_PITCH)
  assert.equal(player.getPitch("b"), MODE300_PITCH)
  assert.ok(Math.abs(player.deckCruise("a") - SCREW_RATE) < 1e-9)
  player.setMode300(false)
})

test("300 mode unlocks dblcup and persists sndsys:dblcup", () => {
  player.setMode300(true)
  assert.equal(readDblcupUnlock(), true)
  assert.equal(localStorage.getItem(DBLCUP_STORE), "1")
  assert.equal(localStorage.getItem("sndsys:palette"), DBLCUP_PALETTE)
  assert.equal(paletteBtn.dataset.name, DBLCUP_PALETTE)
  player.setMode300(false)
})

test("300 mode switches to dblcup even when the palette was already unlocked", () => {
  persistDblcupUnlock()
  localStorage.setItem("sndsys:palette", "neon")
  player.setMode300(true)
  assert.equal(localStorage.getItem(DBLCUP_STORE), "1")
  assert.equal(localStorage.getItem("sndsys:palette"), DBLCUP_PALETTE)
  player.setMode300(false)
})

test("instant doubles A to B fire when deck A is ready", async () => {
  player.installPlayer()
  const started = Date.now()
  while (!player.playlistReady() && Date.now() - started < 1000) {
    await new Promise((r) => setTimeout(r, 20))
  }
  assert.equal(player.playlistReady(), true)
  player.playDeck("a")
  const readyWait = Date.now()
  while (!player.trackReady("a") && Date.now() - readyWait < 1500) {
    await new Promise((r) => setTimeout(r, 20))
  }
  assert.equal(player.trackReady("a"), true)
  doubled.length = 0
  player.setMode300(true)
  assert.deepEqual(doubled.at(-1), ["a", "b"])
  assert.equal(player.currentTrack("b")?.id, player.currentTrack("a")?.id)
  assert.equal(player.getPitch("a"), MODE300_PITCH)
  assert.equal(player.getPitch("b"), MODE300_PITCH)
  assert.ok(Math.abs(player.deckCruise("a") - SCREW_RATE) < 1e-9)
  player.setMode300(false)
})

test("pitch sliders follow 300 mode on both decks", async () => {
  const dj = await import("../src/dj.ts")
  dj.installDj()
  player.setMode300(true)
  assert.equal(pitchVals.a.textContent, "\u221222.0%")
  assert.equal(pitchVals.b.textContent, "\u221222.0%")
  const pos = -Math.sqrt(Math.abs(MODE300_PITCH * 100) / 33)
  assert.equal(Number(pitchInputs.a.value).toFixed(3), pos.toFixed(3))
  assert.equal(Number(pitchInputs.b.value).toFixed(3), pos.toFixed(3))
  player.setMode300(false)
})

test("cold 300 mode starts deck A and doubles onto B once A is ready", async () => {
  const sound = await import("../src/sound.ts")
  await ensurePlaylist()
  pauseDecks()
  player.setMode300(false)
  loaded.a = false
  loaded.b = false
  doubled.length = 0
  sound.setSound(false)
  assert.equal(player.isPlaying(), false)
  assert.equal(player.trackReady("a"), false)
  assert.equal(sound.isSoundOn(), false)

  player.setMode300(true)
  assert.equal(player.getMode300(), true)
  assert.equal(sound.isSoundOn(), true)
  assert.equal(player.getPitch("a"), MODE300_PITCH)
  assert.equal(player.getPitch("b"), MODE300_PITCH)
  assert.equal(readDblcupUnlock(), true)
  assert.equal(localStorage.getItem(DBLCUP_STORE), "1")
  assert.equal(localStorage.getItem("sndsys:palette"), DBLCUP_PALETTE)
  assert.equal(paletteBtn.dataset.name, DBLCUP_PALETTE)

  await waitFor(() => player.trackReady("a") && player.isPlaying("a") && doubled.length > 0)
  assert.equal(player.trackReady("a"), true)
  assert.equal(player.isPlaying("a"), true)
  assert.equal(player.isPlaying("b"), true)
  assert.deepEqual(doubled.at(-1), ["a", "b"])
  assert.equal(player.currentTrack("b")?.id, player.currentTrack("a")?.id)
  assert.equal(player.getPitch("a"), MODE300_PITCH)
  assert.equal(player.getPitch("b"), MODE300_PITCH)
  assert.equal(player.getKeyLock("a"), false)
  assert.equal(player.getKeyLock("b"), false)
  player.setMode300(false)
})

test("turning 300 mode off before deck A loads cancels the pending double", async () => {
  await ensurePlaylist()
  pauseDecks()
  player.setMode300(false)
  loaded.a = false
  loaded.b = false
  doubled.length = 0
  const otherId = player.currentTrack("a")?.id === "sip-a" ? "sip-b" : "sip-a"
  await player.loadTrackOnDeck(otherId, "b")
  loaded.b = false
  armTrackFetchHold()
  const deckBTrack = player.currentTrack("b")?.id
  try {
    assert.equal(player.isPlaying(), false)
    player.setMode300(true)
    assert.equal(player.getMode300(), true)
    assert.equal(player.trackReady("a"), false)
    assert.equal(doubled.length, 0)
    player.setMode300(false)
    assert.equal(player.getMode300(), false)
    releaseHeldTrackFetch()
    await waitFor(() => player.trackReady("a") || player.isPlaying("a"), 1000)
    await new Promise((r) => setTimeout(r, 40))
    assert.equal(doubled.length, 0)
    assert.equal(player.currentTrack("b")?.id, deckBTrack)
    assert.equal(player.isPlaying(), false)
    assert.equal(player.isPlayPending(), false)
  } finally {
    releaseHeldTrackFetch()
    if (player.getMode300()) player.setMode300(false)
  }
})

test("300 mode on while deck A is playing does not pause deck A", async () => {
  await ensurePlaylist()
  pauseDecks()
  player.setMode300(false)
  player.playDeck("a")
  await waitFor(() => player.trackReady("a") && player.isPlaying("a"))
  assert.equal(player.isPlaying("a"), true)
  doubled.length = 0
  player.setMode300(true)
  assert.equal(player.isPlaying("a"), true)
  assert.equal(player.getMode300(), true)
  assert.deepEqual(doubled.at(-1), ["a", "b"])
  assert.equal(player.getPitch("a"), MODE300_PITCH)
  assert.equal(player.getPitch("b"), MODE300_PITCH)
  player.setMode300(false)
})

test("leaving 300 mode restores the previous palette", () => {
  cycle.setPaletteForTest("track")
  player.setMode300(true)
  assert.equal(cycle.currentPaletteChoice(), DBLCUP_PALETTE)
  assert.equal(localStorage.getItem("sndsys:palette"), DBLCUP_PALETTE)
  player.setMode300(false)
  assert.equal(cycle.currentPaletteChoice(), "track")
  assert.equal(localStorage.getItem("sndsys:palette"), "track")
  assert.equal(paletteBtn.dataset.name, "track")
  assert.equal(readDblcupUnlock(), true)
  assert.equal(localStorage.getItem(DBLCUP_STORE), "1")
})

test("leaving 300 mode restores a neon palette chosen before 300", () => {
  persistDblcupUnlock()
  cycle.setPaletteForTest("neon")
  player.setMode300(true)
  assert.equal(cycle.currentPaletteChoice(), DBLCUP_PALETTE)
  player.setMode300(false)
  assert.equal(cycle.currentPaletteChoice(), "neon")
  assert.equal(localStorage.getItem("sndsys:palette"), "neon")
  assert.equal(paletteBtn.dataset.name, "neon")
  assert.equal(readDblcupUnlock(), true)
})

test("leaving 300 mode falls back to track when dblcup was already active", () => {
  persistDblcupUnlock()
  cycle.setPaletteForTest(DBLCUP_PALETTE)
  assert.equal(cycle.currentPaletteChoice(), DBLCUP_PALETTE)
  player.setMode300(true)
  assert.equal(cycle.currentPaletteChoice(), DBLCUP_PALETTE)
  player.setMode300(false)
  assert.equal(cycle.currentPaletteChoice(), "track")
  assert.equal(localStorage.getItem("sndsys:palette"), "track")
  assert.equal(paletteBtn.dataset.name, "track")
  assert.equal(readDblcupUnlock(), true)
  assert.equal(localStorage.getItem(DBLCUP_STORE), "1")
})

test("miniplayer pause during a cold 300-mode load cancels pending play", async () => {
  const sound = await import("../src/sound.ts")
  await ensurePlaylist()
  pauseDecks()
  player.setMode300(false)
  loaded.a = false
  loaded.b = false
  doubled.length = 0
  sound.setSound(false)
  armTrackFetchHold()
  try {
    player.setMode300(true)
    assert.equal(player.getMode300(), true)
    await waitFor(() => player.isDeckLoading("a"), 1000)
    assert.equal(player.isPlaying(), false)
    player.toggleMiniSound()
    assert.equal(player.isPlaying(), false)
    releaseHeldTrackFetch()
    await waitFor(() => player.trackReady("a") || !player.isDeckLoading("a"), 1000)
    await new Promise((r) => setTimeout(r, 40))
    assert.equal(player.isPlaying("a"), false)
    assert.equal(player.isPlaying("b"), false)
    assert.equal(player.isPlaying(), false)
    assert.equal(doubled.length, 0)
    assert.equal(player.getMode300(), true)
  } finally {
    releaseHeldTrackFetch()
    if (player.getMode300()) player.setMode300(false)
  }
})

test("miniplayer pause and resume in 300 mode keeps both doubled decks in step", async () => {
  await ensurePlaylist()
  pauseDecks()
  player.setMode300(false)
  player.playDeck("a")
  await waitFor(() => player.trackReady("a") && player.isPlaying("a"))
  doubled.length = 0
  player.setMode300(true)
  await waitFor(() => player.isPlaying("a") && player.isPlaying("b"))
  assert.equal(player.currentTrack("b")?.id, player.currentTrack("a")?.id)
  player.toggleMiniSound()
  assert.equal(player.isPlaying("a"), false)
  assert.equal(player.isPlaying("b"), false)
  player.toggleMiniSound()
  await waitFor(() => player.isPlaying("a") && player.isPlaying("b"))
  assert.equal(player.isPlaying("a"), true)
  assert.equal(player.isPlaying("b"), true)
  assert.equal(player.currentTrack("b")?.id, player.currentTrack("a")?.id)
  player.setMode300(false)
  assert.equal(player.getMode300(), false)
  assert.equal(player.isPlaying("a"), false)
  assert.equal(player.isPlaying("b"), false)
  assert.equal(player.isPlayPending(), false)
})
