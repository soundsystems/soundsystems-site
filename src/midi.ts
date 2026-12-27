// Web MIDI core: lazy permission, hot-plug, parse, 14-bit CC, relative
// encoders, preset routing, MIDI Learn, localStorage maps, LED feedback.
// Browsers without Web MIDI (Safari / iOS) no-op and never throw.

import {
  Cc14Bank,
  detectPreset,
  ledFor,
  rel64,
  relTwos,
  routePreset,
  type BindMode,
  type Binding,
  type DeckId,
  type MsgKind,
  type ParsedMidi,
  type PresetId,
  type Routed
} from "./midi-presets.ts"

export type { Binding, ParsedMidi, PresetId, Routed }
export { detectPreset, rel64, relTwos }

export type MidiHost = {
  play: (d: DeckId) => void
  prev: (d: DeckId) => void
  cueDown: (d: DeckId) => boolean
  cueUp: (d: DeckId) => void
  sync: (d: DeckId) => void
  setPitchPos: (d: DeckId, pos01: number) => void
  setVolume: (d: DeckId, v: number) => void
  setCrossfader: (v: number) => void
  setFilter: (d: DeckId, bipolar: number) => void
  setBrake: (d: DeckId, v: number) => void
  setKey: (d: DeckId, semis: number) => void
  setTrim: (d: DeckId, v: number) => void
  jogTouch: (d: DeckId, down: boolean) => void
  jog: (d: DeckId, ticks: number, scratch: boolean) => void
  padDown: (d: DeckId, pad: number) => void
  padUp: (d: DeckId, pad: number) => void
  stem: (d: DeckId, kind: "v" | "d") => void
  fxOn: () => void
  setFxWet: (v: number) => void
  nudgeFxWet: (ticks: number) => void
  nudgeFxBeat: (ticks: number) => void
  nudgeFxPos: (ticks: number) => void
  setFxType: (type: string) => void
  cycleFxDeck: () => void
  rec: () => void
  keyLock: (d: DeckId) => void
  slip: (d: DeckId) => void
  active: () => DeckId
  ledState: () => {
    play: Record<DeckId, boolean>
    cue: Record<DeckId, boolean>
    sync: Record<DeckId, boolean>
    pads: Record<DeckId, boolean[]>
    stems: Record<DeckId, { v: boolean; d: boolean }>
    fx: boolean
    rec: boolean
  }
}

type MidiPortLike = {
  id: string
  name?: string | null
  type?: string
  state?: string
  onmidimessage?: ((ev: { data: Uint8Array | null }) => void) | null
  send?: (data: number[] | Uint8Array) => void
}

type MidiAccessLike = {
  inputs: { forEach: (fn: (port: MidiPortLike) => void) => void; values?: () => Iterable<MidiPortLike> }
  outputs: { forEach: (fn: (port: MidiPortLike) => void) => void; values?: () => Iterable<MidiPortLike> }
  onstatechange: ((ev: unknown) => void) | null
}

type NavLike = {
  requestMIDIAccess?: (opts?: { sysex: boolean }) => Promise<MidiAccessLike>
  permissions?: { query: (desc: { name: string }) => Promise<{ state: string }> }
}

const STORE = "ss.midi."
const MAP_SEL =
  ".dj-play,.dj-prev,.deck-play,.cd-play,.cd-prev,.cd-cue,.dj-sync-deck,.dj-resync,.dj-pitch,.dj-vol,.dj-xfade,.dj-knob,.dj-key-dial,.dj-pad,.dj-stem,.dj-fx-on,.dj-fx-type,.dj-fx-deck,.dj-rec,.dj-slip,.dj-midi"

let storageOverride: Storage | null = null
export const setMidiStorage = (s: Storage | null) => {
  storageOverride = s
}

const store = (): Storage | null => {
  if (storageOverride) return storageOverride
  try {
    return globalThis.localStorage
  } catch {
    return null
  }
}

const asNav = (nav: unknown): NavLike | undefined => (nav ? (nav as NavLike) : undefined)

export const midiSupported = (nav: unknown = globalThis.navigator) => {
  const n = asNav(nav)
  return !!n && typeof n.requestMIDIAccess === "function"
}

export const parseMidi = (data: ArrayLike<number> | null | undefined): ParsedMidi | null => {
  if (!data || data.length < 2) return null
  const status = data[0]! & 0xff
  const type = status & 0xf0
  const channel = status & 0x0f
  const data1 = data[1]! & 0x7f
  const data2 = (data.length > 2 ? data[2]! : 0) & 0x7f
  if (type === 0x90) {
    if (data2 === 0) return { kind: "noteoff", channel, data1, data2 }
    return { kind: "noteon", channel, data1, data2 }
  }
  if (type === 0x80) return { kind: "noteoff", channel, data1, data2 }
  if (type === 0xb0) return { kind: "cc", channel, data1, data2 }
  return null
}

export const loadLearnMap = (device: string): Record<string, Binding> => {
  const raw = store()?.getItem(STORE + device)
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as Record<string, Binding>
    return parsed && typeof parsed === "object" ? parsed : {}
  } catch {
    return {}
  }
}

export const saveLearnMap = (device: string, map: Record<string, Binding>) => {
  try {
    store()?.setItem(STORE + device, JSON.stringify(map))
  } catch {
    // Private mode or quota: keep the in-memory map only.
  }
}

export const bindLearn = (device: string, control: string, binding: Binding) => {
  const map = loadLearnMap(device)
  for (const [id, prev] of Object.entries(map)) {
    if (prev.kind === binding.kind && prev.channel === binding.channel && prev.id === binding.id) {
      delete map[id]
    }
  }
  map[control] = binding
  saveLearnMap(device, map)
  return map
}

export const clearLearn = (device: string, control: string) => {
  const map = loadLearnMap(device)
  delete map[control]
  saveLearnMap(device, map)
  return map
}

export const resetLearn = (device: string) => {
  try {
    store()?.removeItem(STORE + device)
  } catch {}
  return {} as Record<string, Binding>
}

const msgKind = (msg: ParsedMidi): MsgKind => (msg.kind === "cc" ? "cc" : "note")

const modeFor = (control: string, kind: MsgKind): BindMode => {
  if (kind === "note") {
    if (control.startsWith("cue-") || control.startsWith("pad-") || control.startsWith("jogtouch-")) return "hold"
    return "button"
  }
  if (control.startsWith("jog-") || control.startsWith("enc-")) return "rel64"
  if (
    control.startsWith("pitch-") ||
    control.startsWith("vol-") ||
    control.startsWith("filter-") ||
    control.startsWith("trim-") ||
    control.startsWith("eq") ||
    control === "xfade" ||
    control.startsWith("fx-") ||
    control.startsWith("brake-") ||
    control.startsWith("key-")
  ) {
    return "abs"
  }
  return "button"
}

export const routeLearned = (
  map: Record<string, Binding>,
  msg: ParsedMidi,
  bank: Cc14Bank
): Routed | null => {
  const kind = msgKind(msg)
  for (const binding of Object.values(map)) {
    if (binding.kind !== kind) continue
    const lsbHit = binding.lsb !== undefined && msg.kind === "cc" && msg.data1 === binding.lsb && msg.channel === binding.channel
    const idHit = binding.channel === msg.channel && binding.id === msg.data1
    if (!idHit && !lsbHit) continue
    if (binding.mode === "hold" || binding.mode === "button") {
      const down = msg.kind === "noteon" || (msg.kind === "cc" && msg.data2 > 0)
      return { control: binding.control, mode: binding.mode, value: down ? 1 : 0, phase: down ? "down" : "up" }
    }
    if (binding.mode === "rel64") {
      return { control: binding.control, mode: "rel64", value: rel64(msg.data2), phase: "rel" }
    }
    if (binding.mode === "reltwos") {
      return { control: binding.control, mode: "reltwos", value: relTwos(msg.data2), phase: "rel" }
    }
    if (binding.mode === "cc14" || binding.lsb !== undefined) {
      const pair = bank.push(msg.channel, msg.data1, msg.data2)
      const v = pair ? (pair.ready ? pair.value14 / 0x3fff : (msg.data1 >= 0x20 ? pair.value14 : msg.data2) / 0x7f) : msg.data2 / 0x7f
      return { control: binding.control, mode: "cc14", value: v, phase: "abs" }
    }
    return { control: binding.control, mode: "abs", value: msg.data2 / 0x7f, phase: "abs" }
  }
  return null
}

const controlOverridden = (map: Record<string, Binding>, control: string) => control in map

const messageStolen = (map: Record<string, Binding>, msg: ParsedMidi) => {
  const kind = msgKind(msg)
  return Object.values(map).some(
    (b) => b.kind === kind && b.channel === msg.channel && (b.id === msg.data1 || b.lsb === msg.data1)
  )
}

export const routeWithLearn = (
  preset: PresetId | null,
  map: Record<string, Binding>,
  msg: ParsedMidi,
  bank: Cc14Bank
): Routed | null => {
  const learned = routeLearned(map, msg, bank)
  if (learned) return learned
  if (messageStolen(map, msg)) return null
  if (!preset) return null
  const routed = routePreset(preset, msg, bank)
  if (routed && controlOverridden(map, routed.control)) return null
  return routed
}

const bipolar = (v: number) => v * 2 - 1

const applyRouted = (host: MidiHost, routed: Routed, jogTouch: Record<DeckId, boolean>) => {
  const { control, phase, value } = routed
  const active = host.active()
  const deckOf = (id: string): DeckId => (id.endsWith("-b") || id.includes("-b-") ? "b" : "a")

  if (control === "play-active") {
    if (phase === "down") host.play(active)
    return
  }
  if (control === "prev-active") {
    if (phase === "down") host.prev(active)
    return
  }
  if (control === "cue-active") {
    if (phase === "down") host.cueDown(active)
    else if (phase === "up") host.cueUp(active)
    return
  }
  if (control === "sync-active") {
    if (phase === "down") host.sync(active)
    return
  }
  if (control === "rec") {
    if (phase === "down") host.rec()
    return
  }
  if (control === "fx-on") {
    if (phase === "down") host.fxOn()
    return
  }
  if (control === "xfade" && phase === "abs") {
    host.setCrossfader(value)
    return
  }
  if (control === "fx-wet") {
    if (phase === "abs") host.setFxWet(value)
    else if (phase === "rel") host.nudgeFxWet(value)
    return
  }
  if (control === "fx-beat" && phase === "rel") {
    host.nudgeFxBeat(value)
    return
  }
  if (control === "fx-pos") {
    if (phase === "rel") host.nudgeFxPos(value)
    else if (phase === "abs") host.nudgeFxPos(Math.round(bipolar(value) * 8))
    return
  }
  if (control.startsWith("fx-type-") && phase === "down") {
    host.setFxType(control.slice(8))
    return
  }

  const play = /^play-([ab])$/.exec(control)
  if (play && phase === "down") {
    host.play(play[1] as DeckId)
    return
  }
  const prev = /^prev-([ab])$/.exec(control)
  if (prev && phase === "down") {
    host.prev(prev[1] as DeckId)
    return
  }
  const cue = /^cue-([ab])$/.exec(control)
  if (cue) {
    if (phase === "down") host.cueDown(cue[1] as DeckId)
    else if (phase === "up") host.cueUp(cue[1] as DeckId)
    return
  }
  const sync = /^sync-([ab])$/.exec(control)
  if (sync && phase === "down") {
    host.sync(sync[1] as DeckId)
    return
  }
  const keylock = /^keylock-([ab])$/.exec(control)
  if (keylock && phase === "down") {
    host.keyLock(keylock[1] as DeckId)
    return
  }
  const slip = /^slip-([ab])$/.exec(control)
  if (slip && phase === "down") {
    host.slip(slip[1] as DeckId)
    return
  }
  const touch = /^jogtouch-([ab])$/.exec(control)
  if (touch) {
    const d = touch[1] as DeckId
    jogTouch[d] = phase === "down"
    host.jogTouch(d, phase === "down")
    return
  }
  const jog = /^jog-([ab])$/.exec(control)
  if (jog && phase === "rel") {
    const d = jog[1] as DeckId
    host.jog(d, value, jogTouch[d] === true)
    return
  }
  const pad = /^pad-([ab])-(\d+)$/.exec(control)
  if (pad) {
    const d = pad[1] as DeckId
    const i = Number(pad[2])
    if (phase === "down") host.padDown(d, i)
    else if (phase === "up") host.padUp(d, i)
    return
  }
  const stem = /^stem-([ab])-([vd])$/.exec(control)
  if (stem && phase === "down") {
    host.stem(stem[1] as DeckId, stem[2] as "v" | "d")
    return
  }

  const d = deckOf(control)
  if (phase === "abs") {
    if (control.startsWith("pitch-")) host.setPitchPos(d, value)
    else if (control.startsWith("vol-") || control.startsWith("trim-")) {
      if (control.startsWith("trim-")) host.setTrim(d, value)
      else host.setVolume(d, value)
    } else if (control.startsWith("filter-") || control.startsWith("eqhi-")) host.setFilter(d, bipolar(value))
    else if (control.startsWith("brake-") || control.startsWith("eqmid-")) host.setBrake(d, value)
    else if (control.startsWith("key-") || control.startsWith("eqlow-")) {
      host.setKey(d, Math.round(bipolar(value) * 11))
    }
  }
}

// Relative encoder apply needs current values. The host methods for filter /
// brake / key are absolute, so the session keeps a shadow of the last MIDI
// absolute write and nudges that. Mouse moves are not read back; a relative
// encoder still walks the same setter the knobs use.
const shadow: Record<string, number> = {}

const applyRelative = (host: MidiHost, routed: Routed) => {
  const { control, value } = routed
  const step = value
  const cur = (key: string, fallback: number) => (shadow[key] ?? fallback)
  const put = (key: string, next: number) => {
    shadow[key] = next
    return next
  }
  const d: DeckId = control.endsWith("-b") ? "b" : "a"
  if (control.startsWith("filter-")) {
    const next = Math.max(-1, Math.min(1, cur(control, 0) + step * 0.03))
    host.setFilter(d, put(control, next))
    return true
  }
  if (control.startsWith("brake-")) {
    const next = Math.max(0, Math.min(1, cur(control, 0.53) + step * 0.03))
    host.setBrake(d, put(control, next))
    return true
  }
  if (control.startsWith("key-")) {
    const next = Math.max(-11, Math.min(11, cur(control, 0) + step))
    host.setKey(d, put(control, next))
    return true
  }
  if (control === "fx-wet") {
    host.nudgeFxWet(step)
    return true
  }
  if (control === "fx-beat") {
    host.nudgeFxBeat(step)
    return true
  }
  if (control === "fx-pos") {
    host.nudgeFxPos(step)
    return true
  }
  return false
}

export const applyMidiRoute = (host: MidiHost, routed: Routed, jogTouch: Record<DeckId, boolean>) => {
  if (routed.phase === "rel" && applyRelative(host, routed)) return
  applyRouted(host, routed, jogTouch)
}

// ---- live session --------------------------------------------------------

let access: MidiAccessLike | null = null
let hostRef: MidiHost | null = null
let learnOn = false
let armed: string | null = null
let lastDevice = ""
const banks = new Map<string, Cc14Bank>()
const jogTouch: Record<DeckId, boolean> = { a: false, b: false }
const heldCue = new Set<string>()
let uiBound = false

const bankFor = (device: string) => {
  let b = banks.get(device)
  if (!b) {
    b = new Cc14Bank()
    banks.set(device, b)
  }
  return b
}

const ports = (list: MidiAccessLike["inputs"] | MidiAccessLike["outputs"]) => {
  const out: MidiPortLike[] = []
  if (typeof list.forEach === "function") list.forEach((p) => out.push(p))
  return out
}

const ensureMidiButton = () => {
  if (typeof document === "undefined" || !midiSupported()) return
  document.querySelectorAll<HTMLElement>(".mixer-tools-row").forEach((row) => {
    if (row.querySelector(".dj-midi")) return
    const btn = document.createElement("button")
    btn.type = "button"
    btn.className = "dj-tool dj-midi font-mono"
    btn.hidden = true
    btn.setAttribute("aria-pressed", "false")
    btn.setAttribute("aria-label", "MIDI")
    btn.title = "midi"
    btn.textContent = "midi"
    row.appendChild(btn)
  })
}

const paintButton = () => {
  ensureMidiButton()
  const supported = midiSupported()
  document.querySelectorAll<HTMLButtonElement>(".dj-midi").forEach((btn) => {
    btn.hidden = !supported
    btn.setAttribute("aria-pressed", learnOn ? "true" : "false")
    btn.classList.toggle("is-learn", learnOn)
    btn.classList.toggle("is-live", !!access)
    btn.title = learnOn ? "midi learn" : "midi"
  })
  document.documentElement.classList.toggle("is-midi-learn", learnOn)
  document.querySelectorAll(".is-midi-arm").forEach((el) => {
    if (!armed) el.classList.remove("is-midi-arm")
  })
}

const armControl = (id: string | null) => {
  armed = id
  document.querySelectorAll(".is-midi-arm").forEach((el) => el.classList.remove("is-midi-arm"))
  if (!id) return
  document.querySelectorAll<HTMLElement>(MAP_SEL).forEach((el) => {
    if (controlFromEl(el) === id) el.classList.add("is-midi-arm")
  })
}

export const controlFromEl = (el: Element | null): string | null => {
  if (!el) return null
  const node = (el as HTMLElement).closest?.(MAP_SEL) as HTMLElement | null
  if (!node) return null
  if (node.classList.contains("dj-midi")) return null
  const deck = (node.dataset.deck === "b" ? "b" : "a") as DeckId
  if (node.classList.contains("dj-play") || node.classList.contains("deck-play") || node.classList.contains("cd-play")) {
    if (node.classList.contains("dj-play")) return "play-active"
    return `play-${deck}`
  }
  if (node.classList.contains("dj-prev") || node.classList.contains("cd-prev")) {
    if (node.classList.contains("dj-prev")) return "prev-active"
    return `prev-${deck}`
  }
  if (node.classList.contains("cd-cue")) return `cue-${deck}`
  if (node.classList.contains("dj-sync-deck") || node.classList.contains("dj-resync")) return `sync-${deck}`
  if (node.classList.contains("dj-pitch")) return `pitch-${deck}`
  if (node.classList.contains("dj-vol")) return `vol-${deck}`
  if (node.classList.contains("dj-xfade")) return "xfade"
  if (node.classList.contains("dj-key-dial")) return `key-${deck}`
  if (node.classList.contains("dj-rec")) return "rec"
  if (node.classList.contains("dj-fx-on")) return "fx-on"
  if (node.classList.contains("dj-fx-deck")) return "fx-deck"
  if (node.classList.contains("dj-fx-type")) return `fx-type-${node.dataset.type ?? "reverb"}`
  if (node.classList.contains("dj-stem")) return `stem-${deck}-${node.dataset.stem === "d" ? "d" : "v"}`
  if (node.classList.contains("dj-pad")) return `pad-${hostRef?.active() ?? "a"}-${Number(node.dataset.pad) || 0}`
  if (node.classList.contains("dj-slip")) {
    return node.classList.contains("dj-keylock") ? `keylock-${deck}` : `slip-${deck}`
  }
  if (node.classList.contains("dj-knob")) {
    const k = node.dataset.knob ?? ""
    if (k.startsWith("filter-") || k.startsWith("brake-") || k === "wet" || k === "beat" || k === "pos") {
      if (k === "wet") return "fx-wet"
      if (k === "beat") return "fx-beat"
      if (k === "pos") return "fx-pos"
      return k
    }
  }
  return null
}

const sendLed = (preset: PresetId | null, control: string, on: boolean) => {
  if (!access || !preset) return
  const led = ledFor(preset, control)
  if (!led) return
  const status = (led.kind === "cc" ? 0xb0 : 0x90) | led.channel
  const payload = [status, led.note, on ? 0x7f : 0x00]
  for (const out of ports(access.outputs)) {
    try {
      out.send?.(payload)
    } catch {
      // LED feedback is best-effort and must never block audio or UI.
    }
  }
}

const refreshLeds = () => {
  if (!hostRef || !access) return
  const st = hostRef.ledState()
  for (const input of ports(access.inputs)) {
    const preset = detectPreset(input.name)
    if (!preset) continue
    sendLed(preset, "play-a", st.play.a)
    sendLed(preset, "play-b", st.play.b)
    sendLed(preset, "cue-a", st.cue.a)
    sendLed(preset, "cue-b", st.cue.b)
    sendLed(preset, "sync-a", st.sync.a)
    sendLed(preset, "sync-b", st.sync.b)
    sendLed(preset, "fx-on", st.fx)
    sendLed(preset, "play-active", st.play.a || st.play.b)
    sendLed(preset, "rec", st.rec)
    for (const d of ["a", "b"] as const) {
      st.pads[d].forEach((on, i) => sendLed(preset, `pad-${d}-${i}`, on))
      sendLed(preset, `stem-${d}-v`, st.stems[d].v)
      sendLed(preset, `stem-${d}-d`, st.stems[d].d)
    }
  }
}

const onMessage = (device: string, data: Uint8Array | null) => {
  if (!hostRef || !data) return
  const msg = parseMidi(data)
  if (!msg) return
  lastDevice = device
  const map = loadLearnMap(device)
  if (learnOn && armed && (msg.kind === "noteon" || msg.kind === "cc")) {
    const kind = msgKind(msg)
    const binding: Binding = {
      control: armed,
      kind,
      channel: msg.channel,
      id: msg.data1,
      mode: modeFor(armed, kind)
    }
    if (kind === "cc" && msg.data1 <= 0x1f) binding.lsb = msg.data1 + 0x20
    bindLearn(device, armed, binding)
    armControl(null)
    paintButton()
    return
  }
  const preset = detectPreset(device)
  const routed = routeWithLearn(preset, map, msg, bankFor(device))
  if (!routed) return
  if (routed.mode === "hold" && routed.control.startsWith("cue-")) {
    const key = routed.control
    if (routed.phase === "down") {
      if (heldCue.has(key)) return
      heldCue.add(key)
    } else heldCue.delete(key)
  }
  applyMidiRoute(hostRef, routed, jogTouch)
  refreshLeds()
}

const attachPorts = () => {
  if (!access) return
  for (const input of ports(access.inputs)) {
    const name = input.name || input.id
    input.onmidimessage = (ev) => onMessage(name, ev.data)
  }
}

const detachPorts = () => {
  if (!access) return
  for (const input of ports(access.inputs)) input.onmidimessage = null
}

export const connectMidi = async (nav: unknown = globalThis.navigator): Promise<MidiAccessLike | null> => {
  const n = asNav(nav)
  if (!midiSupported(n) || !n?.requestMIDIAccess) return null
  try {
    const next = await n.requestMIDIAccess({ sysex: false })
    access = next
    next.onstatechange = () => attachPorts()
    attachPorts()
    paintButton()
    refreshLeds()
    return next
  } catch {
    return null
  }
}

const maybeAutoAttach = async () => {
  if (!midiSupported()) return
  try {
    const perm = await asNav(globalThis.navigator)?.permissions?.query({ name: "midi" })
    if (perm?.state === "granted") await connectMidi()
  } catch {
    // Permission query is optional. A missing API is not an error.
  }
}

const onMidiClick = async (e: Event) => {
  const btn = (e.target as Element | null)?.closest?.(".dj-midi")
  if (!btn) return
  e.preventDefault()
  e.stopPropagation()
  const mouse = e as MouseEvent
  if (mouse.shiftKey || mouse.button === 2) {
    if (lastDevice) resetLearn(lastDevice)
    armControl(null)
    paintButton()
    return
  }
  if (!access) await connectMidi()
  learnOn = !learnOn
  if (!learnOn) armControl(null)
  paintButton()
}

const onLearnPointer = (e: Event) => {
  if (!learnOn) return
  const mouse = e as MouseEvent
  const midiBtn = (e.target as Element | null)?.closest?.(".dj-midi")
  if (midiBtn) return
  const id = controlFromEl(e.target as Element | null)
  if (!id) return
  e.preventDefault()
  e.stopPropagation()
  if (mouse.shiftKey || mouse.button === 2) {
    if (lastDevice) clearLearn(lastDevice, id)
    armControl(null)
    return
  }
  armControl(armed === id ? null : id)
}

const onLearnKey = (e: KeyboardEvent) => {
  if (!learnOn || !armed) return
  if (e.key !== "Backspace" && e.key !== "Delete") return
  e.preventDefault()
  if (lastDevice) clearLearn(lastDevice, armed)
  armControl(null)
}

const bindUi = () => {
  if (uiBound || typeof document === "undefined") return
  uiBound = true
  document.addEventListener("click", (e) => {
    if ((e.target as Element | null)?.closest?.(".dj-midi")) {
      void onMidiClick(e)
      return
    }
    if (!learnOn) return
    if (!controlFromEl(e.target as Element | null)) return
    e.preventDefault()
    e.stopPropagation()
  }, true)
  document.addEventListener("pointerdown", onLearnPointer, true)
  document.addEventListener("contextmenu", (e) => {
    const midiBtn = (e.target as Element | null)?.closest?.(".dj-midi")
    if (midiBtn && learnOn) {
      e.preventDefault()
      if (lastDevice) resetLearn(lastDevice)
      armControl(null)
      return
    }
    if (learnOn && controlFromEl(e.target as Element | null)) {
      e.preventDefault()
      onLearnPointer(e)
    }
  }, true)
  document.addEventListener("keydown", onLearnKey)
  const root = document.getElementById("app")
  if (root) {
    new MutationObserver(() => paintButton()).observe(root, { childList: true, subtree: true })
  }
}

export const installMidi = (host: MidiHost) => {
  hostRef = host
  if (typeof document === "undefined") return
  bindUi()
  paintButton()
  void maybeAutoAttach()
}

export const disposeMidi = () => {
  detachPorts()
  if (access) access.onstatechange = null
  access = null
  hostRef = null
  learnOn = false
  armed = null
  banks.clear()
  heldCue.clear()
}

export const midiLearnState = () => ({ learnOn, armed, lastDevice, connected: !!access })
