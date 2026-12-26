import assert from "node:assert/strict"
import { afterAll, beforeAll, test } from "bun:test"
import { HOLD_MS } from "../src/logo-eggs-gesture.ts"

type Handler = (event: Record<string, unknown>) => void

const loaded = { a: false, b: false }
const engineBase = {
  hasTrack: (d?: "a" | "b") => (d ? loaded[d] : loaded.a || loaded.b),
  setEnabled() {},
  ctx: { resume: async () => {}, currentTime: 0, sampleRate: 44100 }
}
const engine = new Proxy(engineBase, {
  get(target, prop, receiver) {
    if (prop in target) return Reflect.get(target, prop, receiver)
    if (prop === "then") return undefined
    return () => {}
  }
})

const listeners = new Map<string, Handler[]>()
const on = (type: string, fn: Handler) => {
  const list = listeners.get(type) ?? []
  list.push(fn)
  listeners.set(type, list)
}
const fire = (type: string, event: Record<string, unknown>) => {
  for (const fn of listeners.get(type) ?? []) fn(event)
}

const makeEl = (tag = "div") => {
  const attrs = new Map<string, string>()
  const el: Record<string, unknown> = {
    tagName: tag.toUpperCase(),
    style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return "" } },
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false } },
    dataset: {} as Record<string, string>,
    children: [] as unknown[],
    setAttribute(name: string, value: string) { attrs.set(name, String(value)) },
    getAttribute(name: string) { return attrs.has(name) ? attrs.get(name)! : null },
    removeAttribute(name: string) { attrs.delete(name) },
    querySelector() { return null },
    querySelectorAll() { return [] },
    closest() { return null },
    addEventListener() {},
    removeEventListener() {},
    setPointerCapture() {},
    contains() { return false },
    animate() { return { cancel() {} } }
  }
  return el
}

const logo = makeEl("svg")
const link = makeEl("a")
logo.closest = (sel: string) => (sel === ".logo" ? logo : sel === "a.logo-link" ? link : null)
link.closest = (sel: string) => (sel === "a.logo-link" ? link : null)
link.contains = (node: unknown) => node === logo || node === link

const installDom = () => {
  const store = new Map<string, string>()
  const localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { store.set(k, String(v)) },
    removeItem: (k: string) => { store.delete(k) }
  }
  const documentStub = {
    hidden: false,
    body: makeEl("body"),
    documentElement: { style: { setProperty() {} }, classList: { toggle() {} } },
    fonts: { ready: Promise.resolve() },
    createElement: (tag: string) => makeEl(tag),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: (sel: string) => (sel === ".logo" ? [logo] : []),
    addEventListener: (type: string, fn: Handler) => on(type, fn),
    removeEventListener() {}
  }
  const g = globalThis as typeof globalThis & Record<string, unknown>
  g.localStorage = localStorage
  g.document = documentStub
  g.window = g
  g.addEventListener = (type: string, fn: Handler) => on(type, fn)
  g.removeEventListener = () => {}
  g.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {}, removeEventListener() {} })
  g.requestAnimationFrame = (fn: (t: number) => void) => setTimeout(() => fn(0), 0) as unknown as number
  g.cancelAnimationFrame = (id: number) => clearTimeout(id)
  g.getComputedStyle = () => ({ transform: "none" })
  g.MutationObserver = class { observe() {} disconnect() {} }
  g.navigator = { userAgent: "Mozilla/5.0", platform: "Linux", maxTouchPoints: 0 }
  g.location = { pathname: "/" }
  g.AudioContext = class {
    state = "running"
    currentTime = 0
    sampleRate = 44100
    destination = {}
    audioWorklet = {}
    resume() { return Promise.resolve() }
    suspend() { return Promise.resolve() }
  }
  ;(g.AudioContext as unknown as { prototype: { audioWorklet: object } }).prototype.audioWorklet = {}
  g.HTMLElement = class {}
  g.HTMLInputElement = class {}
  g.Element = class {}
  g.Node = class {}
  g.DOMMatrixReadOnly = class {
    a = 1
    b = 0
  }
}

let player: typeof import("../src/player.ts")
let eggs: typeof import("../src/logo-eggs.ts")

beforeAll(async () => {
  installDom()
  const sound = await import("../src/sound.ts")
  sound.setEngineForTest(engine as never)
  player = await import("../src/player.ts")
  eggs = await import("../src/logo-eggs.ts")
  eggs.installLogoEggs()
})

afterAll(async () => {
  if (player?.getLogoBrake()) player.setLogoBrake(false)
  if (player?.getMode300()) player.setMode300(false)
  const sound = await import("../src/sound.ts")
  sound.setEngineForTest(undefined)
})

const pointer = (type: string, extra: Record<string, unknown> = {}) => ({
  type,
  target: logo,
  pointerId: 1,
  pointerType: "touch",
  button: 0,
  preventDefault() {},
  stopPropagation() {},
  ...extra
})

const click = () => ({
  target: logo,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  button: 0,
  preventDefault() {},
  stopPropagation() {}
})

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

const holdUntilBrake = async () => {
  fire("pointerdown", pointer("pointerdown"))
  await wait(HOLD_MS + 30)
  assert.equal(player.getLogoBrake(), true)
}

test("contextmenu during a logo hold releases logoBrake and resets the click burst", async () => {
  fire("click", click())
  fire("click", click())
  await holdUntilBrake()
  let prevented = false
  fire("contextmenu", {
    target: logo,
    preventDefault() { prevented = true }
  })
  assert.equal(prevented, true)
  assert.equal(player.getLogoBrake(), false)
  fire("pointerup", pointer("pointerup"))
  fire("click", click()) // swallow the leftover hold click
  fire("click", click())
  fire("click", click())
  assert.equal(player.getMode300(), false)
  fire("click", click())
  assert.equal(player.getMode300(), true)
  player.setMode300(false)
})

test("pointercancel during a logo hold releases logoBrake", async () => {
  await holdUntilBrake()
  fire("pointercancel", pointer("pointercancel"))
  assert.equal(player.getLogoBrake(), false)
})

test("window blur during a logo hold releases logoBrake and resets clicks", async () => {
  fire("click", click())
  fire("click", click())
  await holdUntilBrake()
  fire("blur", {})
  assert.equal(player.getLogoBrake(), false)
  fire("click", click()) // swallow the leftover hold click
  fire("click", click())
  fire("click", click())
  assert.equal(player.getMode300(), false)
})
