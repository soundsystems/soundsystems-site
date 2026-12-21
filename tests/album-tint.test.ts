import assert from "node:assert/strict"
import { test } from "node:test"
import { artRamp, artTint, makeCoverTint, stopsFromPixels } from "../src/color-cycle-art.ts"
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
          return { data: src === "gray" ? gray : warm }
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
    for (const neutral of ["gray", "tainted", "broken"]) {
      assert.deepEqual(await Promise.all([artTint(neutral), artRamp(neutral)]), [null, null])
    }
    assert.equal(loads, 4)
    assert.equal(reads, 3)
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
