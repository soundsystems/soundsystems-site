import assert from "node:assert/strict"
import { test } from "node:test"
import { artRamp, artTint, makeCoverTint, makePlatterTint, stopsFromPixels } from "../src/color-cycle-art.ts"
import type { RGB } from "../src/color-cycle-word.ts"

test("the ramp and tint share one decode and sample per URL, including neutral covers", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "Image")
  const doc = Object.getOwnPropertyDescriptor(globalThis, "document")
  let reads = 0
  let loads = 0
  const warm = new Uint8ClampedArray([220, 105, 25, 255, 220, 105, 25, 255, 40, 50, 170, 255])
  const gray = new Uint8ClampedArray([120, 120, 120, 255])
  class ImageStub {
    srcValue = ""
    onload?: () => void
    onerror?: () => void
    set src(v: string) {
      loads++
      this.srcValue = v
      queueMicrotask(() => v === "broken" ? this.onerror?.() : this.onload?.())
    }
  }
  Object.defineProperty(globalThis, "Image", { value: ImageStub, configurable: true })
  Object.defineProperty(globalThis, "document", { configurable: true, value: { createElement: () => ({
    getContext: () => {
      let src = ""
      return {
        drawImage: (i: ImageStub) => { src = i.srcValue },
        getImageData: () => {
          reads++
          if (src === "tainted") throw Error("Denied")
          return { data: src === "gray" ? gray : src === "white" ? [252, 252, 252, 255] : src === "black" ? [0, 0, 0, 255] : src === "transparent" ? [255, 255, 255, 0] : warm }
        }
      }
    }
  }) } })
  try {
    const [ramp, tint, same] = await Promise.all([artRamp("warm"), artTint("warm"), artRamp("warm")])
    assert.ok(ramp?.length)
    assert.equal(ramp, same)
    assert.ok(tint && tint[0] > tint[1] && tint[1] > tint[2])
    assert.equal(loads, 1)
    assert.equal(reads, 1)
    assert.equal(stopsFromPixels(gray), null)
    assert.deepEqual(await Promise.all([artTint("gray"), artRamp("gray")]), [[135, 135, 135], null])
    assert.deepEqual(await artTint("white"), [191, 191, 191])
    assert.deepEqual(await artTint("black"), [84, 84, 84])
    for (const neutral of ["transparent", "tainted", "broken"]) {
      assert.deepEqual(await Promise.all([artTint(neutral), artRamp(neutral)]), [null, null])
    }
    assert.equal(loads, 7)
    assert.equal(reads, 6)
  } finally {
    if (previous) Object.defineProperty(globalThis, "Image", previous)
    else Reflect.deleteProperty(globalThis, "Image")
    if (doc) Object.defineProperty(globalThis, "document", doc)
    else Reflect.deleteProperty(globalThis, "document")
  }
})

test("tint ignores out-of-order samples, folds and detached surfaces", async () => {
  const pending: ((tint: RGB | null) => void)[] = []
  const sync = makeCoverTint(() => new Promise(resolve => pending.push(resolve)))
  let value = ""
  const node = { isConnected: true, style: {
    removeProperty: () => { value = "" },
    setProperty: (_: string, v: string) => { value = v }
  } }
  const set = (src: string) => sync(node as unknown as HTMLElement, src)
  set("a")
  set("b")
  set("a")
  set("a")
  assert.equal(pending.length, 3)
  pending[0]!([1, 2, 3])
  pending[1]!([4, 5, 6])
  await Promise.resolve()
  assert.equal(value, "")
  pending[2]!([7, 8, 9])
  await Promise.resolve()
  assert.equal(value, "rgb(7 8 9)")
  set("gray")
  assert.equal(value, "")
  set("")
  pending[3]!([1, 1, 1])
  await Promise.resolve()
  assert.equal(value, "")
  set("b")
  node.isConnected = false
  pending[4]!([5, 6, 7])
  await Promise.resolve()
  assert.equal(value, "")
})

test("platter colors stay stable until the latest cover settles, with neutral reset", async () => {
  const pending = new Map<string, (tint: RGB | null) => void>()
  const sync = makePlatterTint(src => new Promise(resolve => pending.set(src, resolve)))
  const styles = new Map<string, string>()
  const node = { isConnected: true, style: {
    removeProperty: (key: string) => { styles.delete(key) },
    setProperty: (key: string, value: string) => { styles.set(key, value) }
  } } as unknown as HTMLElement
  sync(node, "warm")
  pending.get("warm")?.([220, 151, 68])
  await Promise.resolve()
  assert.equal(styles.get("--platter-tint"), "rgb(220 151 68)")
  assert.equal(styles.get("--platter-cover"), "100%")
  sync(node, "slow")
  sync(node, "cold")
  assert.equal(styles.get("--platter-tint"), "rgb(220 151 68)")
  pending.get("cold")?.([53, 106, 216])
  pending.get("slow")?.([194, 50, 85])
  await Promise.resolve()
  assert.equal(styles.get("--platter-tint"), "rgb(53 106 216)")
  sync(node, "gray")
  pending.get("gray")?.([170, 170, 170])
  await Promise.resolve()
  assert.equal(styles.get("--platter-cover"), "100%")
  assert.equal(styles.get("--platter-achromatic"), "1")
  assert.equal(styles.get("--platter-tint"), "rgb(170 170 170)")
  sync(node, "warm")
  pending.get("warm")?.([220, 151, 68])
  await Promise.resolve()
  assert.equal(styles.has("--platter-achromatic"), false)
  assert.equal(styles.get("--platter-tint"), "rgb(220 151 68)")
  sync(node, "broken")
  pending.get("broken")?.(null)
  await Promise.resolve()
  assert.equal(styles.has("--platter-achromatic"), false)
  assert.equal(styles.has("--platter-cover"), false)
  sync(node, "late")
  sync(node, "")
  pending.get("late")?.([1, 2, 3])
  await Promise.resolve()
  assert.equal(styles.has("--platter-cover"), false)
})


test("cover marker is only present for a currently usable selected surface", async () => {
  const pending: ((tint: RGB | null) => void)[] = []
  const sync = makeCoverTint(() => new Promise(resolve => pending.push(resolve)))
  const attrs = new Set<string>()
  const node = { isConnected: true, style: { removeProperty() {}, setProperty() {} },
    removeAttribute: (k: string) => attrs.delete(k), setAttribute: (k: string) => attrs.add(k)
  } as unknown as HTMLElement
  const marker = "data-cover-tint"
  sync(node, "a", marker)
  assert.equal(attrs.has(marker), false)
  sync(node, "", marker)
  pending[0]!([200, 90, 75])
  await Promise.resolve()
  assert.equal(attrs.has(marker), false)
  sync(node, "b", marker)
  pending[1]!([70, 140, 200])
  await Promise.resolve()
  assert.equal(attrs.has(marker), true)
  sync(node, "gray", marker)
  assert.equal(attrs.has(marker), false)
  pending[2]!(null)
  await Promise.resolve()
  assert.equal(attrs.has(marker), false)
})
