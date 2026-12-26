import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")
const dj = readFileSync(new URL("../src/dj.ts", import.meta.url), "utf8")

const block = (source: string, start: string) => {
  const from = source.indexOf(start)
  assert.ok(from >= 0, `missing ${start}`)
  const open = source.indexOf("{", from)
  let depth = 0
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++
    if (source[i] === "}") {
      depth--
      if (depth === 0) return source.slice(open, i + 1)
    }
  }
  throw new Error(`unclosed ${start}`)
}

test("the mixer surface is not a scroll pane by default", () => {
  const mixer = block(css, "\n.mixer {")
  assert.match(mixer, /overflow:\s*visible/)
  assert.match(mixer, /overscroll-behavior:\s*auto/)
  assert.doesNotMatch(mixer, /overflow-y:\s*auto/)
  assert.doesNotMatch(mixer, /overscroll-behavior:\s*contain/)
})

test("the desktop inline mixer stays overflow visible", () => {
  const wide = css.slice(css.indexOf("@media (min-width: 64rem) {\n  .cd-section:has(.dj)"))
  assert.match(wide, /\.mixer-dialog > \.mixer,\s*\.mixer \{\s*overflow:\s*visible;\s*overscroll-behavior:\s*auto;/)
})

test("phones keep the mixer unscrollable unless a short viewport overflows", () => {
  const phone = css.slice(css.indexOf("/* Phones and tablets (< 64rem): fixed bottom sheet + dimmed backdrop. */"))
  assert.match(phone, /\.mixer-dialog > \.mixer \{\s*overflow:\s*visible;\s*overscroll-behavior:\s*auto;/)
  assert.match(phone, /\.mixer-dialog > \.mixer\.is-pane \{[\s\S]*overflow-y:\s*auto/)
  assert.match(phone, /html\.is-scroll-locked \.mixer\.is-pane/)
  assert.doesNotMatch(phone, /\.mixer-dialog > \.mixer \{\s*overflow-y:\s*auto/)
})

test("dj.ts only pans the mixer when the short sheet actually overflows", () => {
  assert.match(dj, /classList\.toggle\("is-pane"/)
  assert.match(dj, /mixer\.scrollHeight - mixer\.clientHeight > 1/)
  assert.match(dj, /canTakeScroll\(scroller, deltaY\)/)
  assert.match(dj, /mixer-grab/)
})
