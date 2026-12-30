import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { applyDeckARing, ringBootScript, ringConic, ringThemes, syncDeckARingLayers } from "../src/deck-a-ring.ts"
import { PALETTES, type PaletteName } from "../src/color-cycle-word.ts"

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")
const face = readFileSync(new URL("../src/App.ts", import.meta.url), "utf8")
const cycle = readFileSync(new URL("../src/color-cycle.ts", import.meta.url), "utf8")
const vite = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8")

test("named ring sweeps loop each PALETTES stop in oklch with no seam", () => {
  for (const name of Object.keys(PALETTES) as PaletteName[]) {
    const stops = PALETTES[name]
    const sweep = ringConic(stops)
    assert.match(sweep, /^conic-gradient\(from 200deg in oklch, /)
    for (const stop of stops) assert.ok(sweep.includes(stop), `${name} includes ${stop}`)
    assert.ok(sweep.endsWith(`${stops[0]} 100%)`), `${name} loops back to the first stop`)
    assert.equal(sweep.split(stops[0]!).length - 1, 2)
  }
  assert.deepEqual(Object.keys(ringThemes()), Object.keys(PALETTES))
})

test("srgb ring sweeps keep the same stops when oklch interpolation is off", () => {
  for (const name of Object.keys(PALETTES) as PaletteName[]) {
    const stops = PALETTES[name]
    const sweep = ringConic(stops, "srgb")
    assert.match(sweep, /^conic-gradient\(from 200deg, /)
    assert.equal(sweep.includes("in oklch"), false)
    for (const stop of stops) assert.ok(sweep.includes(stop), `${name} includes ${stop}`)
    assert.ok(sweep.endsWith(`${stops[0]} 100%)`), `${name} loops back to the first stop`)
  }
  assert.deepEqual(Object.keys(ringThemes("srgb")), Object.keys(PALETTES))
})

test("the boot script restores a stored named theme from PALETTES", () => {
  const boot = ringBootScript()
  assert.ok(boot.includes("sndsys:palette"))
  assert.ok(boot.includes("data-cd-ring"))
  assert.ok(boot.includes("CSS.supports"))
  for (const name of Object.keys(PALETTES) as PaletteName[]) {
    assert.ok(boot.includes(ringConic(PALETTES[name])), `boot carries ${name} oklch`)
    assert.ok(boot.includes(ringConic(PALETTES[name], "srgb")), `boot carries ${name} srgb`)
  }
  assert.ok(vite.includes("ringBootScript"))
})

test("Deck A ring layers keep the veil, crossfade, and leave pearl ::before alone", () => {
  assert.ok(face.includes("cd-ring-swap-a"))
  assert.ok(face.includes("cd-ring-swap-b"))
  assert.ok(cycle.includes("applyDeckARing(palette)"))
  assert.ok(cycle.includes("applyDeckARing(DBLCUP_PALETTE)"))
  assert.ok(cycle.includes("syncDeckARingLayers()"))
  assert.ok(css.includes(".cd-ring-swap"))
  assert.ok(css.includes("opacity 0.66s ease"))
  assert.ok(css.includes("prefers-reduced-motion: reduce"))
  assert.ok(css.includes("@property --cd-ring-op-a"))
  const swap = css.slice(css.indexOf(".cd-ring-swap {"), css.indexOf(".cd-ring-swap-a"))
  assert.ok(swap.includes("0.6666"))
  const pearl = css.slice(css.indexOf(".cd-face::before {"), css.indexOf("/* Named colors themes"))
  assert.ok(pearl.includes("#DDA8FF"))
  assert.ok(css.includes("--platter-cover"))
  assert.ok(css.includes("color-mix(in oklab, var(--platter-tint, white)"))
})

test("applyDeckARing writes PALETTES stops onto the stacked layers", () => {
  const props = new Map<string, string>()
  const attrs = new Map<string, string>()
  const layerA = { style: { opacity: "", backgroundImage: "", setProperty(name: string, value: string) { this[name === "opacity" ? "opacity" : "backgroundImage"] = value } } }
  const layerB = { style: { opacity: "", backgroundImage: "", setProperty(name: string, value: string) { this[name === "opacity" ? "opacity" : "backgroundImage"] = value } } }
  const documentElement = {
    style: {
      setProperty: (name: string, value: string) => {
        props.set(name, value)
      },
      getPropertyValue: (name: string) => props.get(name) ?? ""
    },
    getAttribute: (name: string) => attrs.get(name) ?? null,
    setAttribute: (name: string, value: string) => {
      attrs.set(name, value)
    },
    removeAttribute: (name: string) => {
      attrs.delete(name)
    },
    classList: { add() {}, remove() {} }
  }
  const previous = globalThis.document
  // @ts-expect-error test stub
  globalThis.document = {
    documentElement,
    querySelectorAll: (sel: string) => {
      if (sel.includes("cd-ring-swap-a")) return [layerA]
      if (sel.includes("cd-ring-swap-b")) return [layerB]
      return []
    }
  }
  try {
    applyDeckARing("neon", true)
    assert.equal(attrs.get("data-cd-ring"), "neon")
    const neonOnA = props.get("--cd-ring-a") === ringConic(PALETTES.neon)
    const neonOnB = props.get("--cd-ring-b") === ringConic(PALETTES.neon)
    assert.ok(neonOnA || neonOnB)
    assert.ok(layerA.style.backgroundImage.includes("#ff2bd6") || layerB.style.backgroundImage.includes("#ff2bd6"))
    assert.ok(layerA.style.opacity === "1" || layerB.style.opacity === "1")
    applyDeckARing("sunset", true)
    assert.equal(attrs.get("data-cd-ring"), "sunset")
    assert.ok(
      props.get("--cd-ring-a") === ringConic(PALETTES.sunset) ||
        props.get("--cd-ring-b") === ringConic(PALETTES.sunset)
    )
    applyDeckARing("dblcup", true)
    assert.equal(attrs.get("data-cd-ring"), "dblcup")
    assert.ok(
      props.get("--cd-ring-a") === ringConic(PALETTES.dblcup) ||
        props.get("--cd-ring-b") === ringConic(PALETTES.dblcup)
    )
    applyDeckARing("track", true)
    assert.equal(attrs.has("data-cd-ring"), false)
    assert.equal(props.get("--cd-ring-op-a"), "0")
    assert.equal(props.get("--cd-ring-op-b"), "0")
    assert.equal(layerA.style.opacity, "0")
    assert.equal(layerB.style.opacity, "0")
    syncDeckARingLayers()
    assert.equal(layerA.style.opacity, "0")
  } finally {
    globalThis.document = previous
  }
})
