import assert from "node:assert/strict"
import { afterAll, beforeAll, test } from "bun:test"

type DeckId = "a" | "b"

const loaded = { a: false, b: false }
const fetched: string[] = []
const idleQ: Array<() => void> = []
let stemFetchOk = true
let holdStemFetch: Promise<void> | null = null
let releaseStemFetch: (() => void) | null = null
const stems = { vocals: "/stems/vocals.mp3", drums: "/stems/drums.mp3" }

const armStemHold = () => {
  holdStemFetch = new Promise((resolve) => {
    releaseStemFetch = resolve
  })
}
const releaseHeldStems = () => {
  releaseStemFetch?.()
  holdStemFetch = null
  releaseStemFetch = null
}

const engineBase = {
  hasTrack: (d?: DeckId) => (d ? loaded[d] : loaded.a || loaded.b),
  double(from: DeckId, to: DeckId) {
    loaded[to] = loaded[from]
  },
  loadTrack(d: DeckId) {
    loaded[d] = true
  },
  loadStems() {
    return Promise.resolve(true)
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
  trackTime: () => 0,
  timelineTime: () => 0,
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
      style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return "" } },
      classList: { toggle() {}, add() {}, remove() {}, contains() { return false } },
      dataset: {} as Record<string, string>,
      children: [] as unknown[],
      hidden: false,
      value: "0",
      textContent: "",
      innerHTML: "",
      disabled: false,
      isConnected: true,
      setAttribute(name: string, value: string) { attrs.set(name, String(value)) },
      getAttribute(name: string) { return attrs.has(name) ? attrs.get(name)! : null },
      removeAttribute(name: string) { attrs.delete(name) },
      toggleAttribute() {},
      hasAttribute(name: string) { return attrs.has(name) },
      appendChild(child: unknown) { (el.children as unknown[]).push(child); return child },
      replaceChildren() {},
      remove() {},
      querySelector() { return null },
      querySelectorAll() { return [] },
      closest() { return null },
      addEventListener() {},
      removeEventListener() {},
      getBoundingClientRect() { return { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 } },
      getClientRects() { return [] },
      getContext() { return null },
      matches() { return false }
    }
    return el
  }

  const documentStub = {
    hidden: false,
    activeElement: null,
    body: makeEl("body"),
    documentElement: { style: { setProperty() {} } },
    fonts: { ready: Promise.resolve() },
    createElement: (tag: string) => makeEl(tag),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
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
  g.requestIdleCallback = (cb: () => void) => {
    idleQ.push(cb)
    return idleQ.length
  }
  g.getComputedStyle = () => ({
    fontStyle: "", fontWeight: "", fontSize: "16px", lineHeight: "16px",
    fontFamily: "sans-serif", letterSpacing: "0", paddingLeft: "0", paddingRight: "0", transform: "none"
  })
  g.MutationObserver = class { observe() {} disconnect() {} }
  g.IntersectionObserver = class { observe() {} disconnect() {} }
  g.navigator = { userAgent: "Mozilla/5.0", platform: "Linux", maxTouchPoints: 0 }
  g.AudioContext = class {
    state = "running"
    currentTime = 0
    sampleRate = 44100
    destination = {}
    audioWorklet = {}
    resume() { return Promise.resolve() }
    suspend() { return Promise.resolve() }
    createBuffer() { return {} }
    createBufferSource() { return { buffer: null, connect() {}, start() {} } }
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
  g.fetch = async (url: string, init?: { signal?: AbortSignal }) => {
    fetched.push(String(url))
    if (String(url).includes("/api/playlist")) {
      return {
        ok: true,
        json: async () => ({
          tracks: [
            { id: "sip-a", title: "Sip A", url: "/sip-a.mp3", bpm: 90, stems },
            { id: "sip-b", title: "Sip B", url: "/sip-b.mp3", bpm: 90, stems },
            { id: "sip-c", title: "Sip C", url: "/sip-c.mp3", bpm: 90, stems }
          ]
        })
      }
    }
    if (String(url).includes("/stems/")) {
      if (holdStemFetch) await holdStemFetch
      if (init?.signal?.aborted) throw new DOMException("aborted", "AbortError")
      if (!stemFetchOk) return { ok: false, status: 500, arrayBuffer: async () => new ArrayBuffer(0) }
    }
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(32),
      blob: async () => new Blob()
    }
  }
}

const flushIdle = () => {
  const q = idleQ.splice(0)
  for (const cb of q) cb()
}

const waitFor = async (ok: () => boolean, ms = 1500) => {
  const started = Date.now()
  while (!ok() && Date.now() - started < ms) {
    await new Promise((r) => setTimeout(r, 20))
  }
}

let player: typeof import("../src/player.ts")

beforeAll(async () => {
  installDom()
  const sound = await import("../src/sound.ts")
  sound.setEngineForTest(engine as never)
  player = await import("../src/player.ts")
})

afterAll(async () => {
  const sound = await import("../src/sound.ts")
  sound.setEngineForTest(undefined)
})

test("playlist land idle-prefetches deck A and does not decode deck B yet", async () => {
  player.installPlayer()
  await waitFor(() => player.playlistReady())
  assert.equal(player.playlistReady(), true)
  const a = player.currentTrack("a")
  assert.ok(a)
  await waitFor(() => fetched.includes(a!.url))
  assert.ok(fetched.includes(a!.url))
  assert.equal(player.trackReady("a"), false)
  assert.equal(player.trackReady("b"), false)
})

test("playing deck A defers the inactive deck B load until idle", async () => {
  loaded.a = false
  loaded.b = false
  idleQ.length = 0
  player.playDeck("a")
  await waitFor(() => player.trackReady("a") && player.isPlaying("a"))
  assert.equal(player.trackReady("a"), true)
  assert.equal(player.trackReady("b"), false)
  flushIdle()
  await waitFor(() => player.trackReady("b"))
  assert.equal(player.trackReady("b"), true)
})

test("explicit deck B play loads immediately without waiting for idle", async () => {
  if (player.isPlaying("a")) player.playDeck("a")
  if (player.isPlaying("b")) player.playDeck("b")
  loaded.a = true
  loaded.b = false
  idleQ.length = 0
  const b = player.currentTrack("b")
  assert.ok(b)
  player.playDeck("b")
  await waitFor(() => player.trackReady("b") && player.isPlaying("b"))
  assert.equal(player.trackReady("b"), true)
  assert.equal(player.isPlaying("b"), true)
})

const otherTrack = (d: DeckId) => {
  const here = player.currentTrack(d)?.id
  return player.allTracks().find((t) => t.id !== here) ?? null
}

const resetStems = () => {
  stemFetchOk = true
  releaseHeldStems()
  for (const d of ["a", "b"] as const) {
    const view = player.stemView(d)
    if (view.v !== "on") player.stemTap(d, "v")
    if (view.d !== "on") player.stemTap(d, "d")
  }
}

const reloadDeck = async (d: DeckId) => {
  const spare = player.allTracks().find((t) => t.id !== player.currentTrack("a")?.id && t.id !== player.currentTrack("b")?.id)
  assert.ok(spare)
  player.loadToDeck(spare!.id, d)
  assert.equal(await player.loadTrackOnDeck(spare!.id, d), null)
  await waitFor(() => player.trackReady(d) && !player.stemView(d).ready, 4000)
}

const loadBoth = async () => {
  if (player.isPlaying("a")) player.playDeck("a")
  if (player.isPlaying("b")) player.playDeck("b")
  const a = player.currentTrack("a")
  const b = player.currentTrack("b")
  assert.ok(a && b)
  assert.equal(await player.loadTrackOnDeck(a!.id, "a"), null)
  if (b!.id === a!.id) {
    const alt = otherTrack("a")
    assert.ok(alt)
    player.loadToDeck(alt!.id, "b")
  }
  const bid = player.currentTrack("b")!.id
  assert.equal(await player.loadTrackOnDeck(bid, "b"), null)
  await waitFor(() => player.trackReady("a") && player.trackReady("b"), 4000)
  assert.equal(player.trackReady("a"), true)
  assert.equal(player.trackReady("b"), true)
}

test("syncDeck mirrors same-track stem state when the source has no stems", async () => {
  await loadBoth()
  resetStems()
  player.doubleDeck("a", "b")
  player.stemTap("b", "v")
  await waitFor(() => player.stemView("b").ready, 4000)
  assert.equal(player.stemView("b").ready, true)
  assert.equal(player.stemView("a").ready, false)
  assert.equal(player.syncDeck("a", "b"), true)
  assert.equal(player.stemView("b").ready, false)
  assert.equal(player.stemView("b").v, "on")
  assert.equal(player.stemView("b").loading, false)
})

test("syncDeck mirrors same-track mute and solo onto the target deck", async () => {
  await loadBoth()
  resetStems()
  player.doubleDeck("a", "b")
  player.stemTap("a", "v")
  await waitFor(() => player.stemView("a").ready, 4000)
  player.stemSolo("a", "d")
  assert.equal(player.stemView("a").v, "mute")
  assert.equal(player.stemView("a").d, "solo")
  assert.equal(player.stemView("b").v, "on")
  assert.equal(player.syncDeck("a", "b"), true)
  assert.equal(player.stemView("b").ready, true)
  assert.equal(player.stemView("b").v, "mute")
  assert.equal(player.stemView("b").d, "solo")
})

test("doubleDeck does not share AbortController between source and target", async () => {
  await loadBoth()
  resetStems()
  await reloadDeck("a")
  armStemHold()
  player.stemTap("a", "v")
  await waitFor(() => player.stemView("a").loading, 4000)
  player.doubleDeck("a", "b")
  const other = otherTrack("b")
  assert.ok(other)
  player.loadToDeck(other!.id, "b")
  assert.equal(await player.loadTrackOnDeck(other!.id, "b"), null)
  releaseHeldStems()
  await waitFor(() => player.stemView("a").ready, 4000)
  assert.equal(player.stemView("a").ready, true)
  assert.equal(player.stemView("a").v, "mute")
})

test("failed stem load clears loading and retries on the next tap", async () => {
  await loadBoth()
  resetStems()
  await reloadDeck("a")
  stemFetchOk = false
  player.stemTap("a", "v")
  await waitFor(() => !player.stemView("a").loading && player.stemView("a").v === "mute", 4000)
  assert.equal(player.stemView("a").ready, false)
  assert.equal(player.stemView("a").loading, false)
  stemFetchOk = true
  player.stemTap("a", "v")
  player.stemTap("a", "v")
  await waitFor(() => player.stemView("a").ready, 4000)
  assert.equal(player.stemView("a").ready, true)
  assert.equal(player.stemView("a").loading, false)
  assert.equal(player.stemView("a").v, "mute")
})
