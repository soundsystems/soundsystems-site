import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8")

test("track pills wash cover tint across the art and title", () => {
  const css = read("../src/styles.css")
  assert.match(
    css,
    /button\.cd-track-btn:not\(\.is-skel\),\s*button\.dj-track-btn:not\(\.is-skel\) \{[\s\S]*?color-mix\(in srgb, var\(--album-tint\) 40%, transparent\)[\s\S]*?color-mix\(in srgb, var\(--album-tint\) 16%, transparent\) 44%/
  )
  assert.match(
    css,
    /\.cd-section:has\(\.dj\) button\.cd-track-btn:not\(\.is-skel\) \{[\s\S]*?color-mix\(in srgb, var\(--album-tint\) 40%, transparent\)/
  )
  assert.doesNotMatch(css, /color-mix\(in srgb, var\(--album-tint\) 22%, transparent\), transparent 98%/)
})

test("track pills keep a hairline keyboard ring and hide pointer focus outlines", () => {
  const css = read("../src/styles.css")
  const client = read("../src/entry.client.ts")
  const modality = read("../src/input-modality.ts")
  assert.match(css, /button\.cd-track-btn:focus-visible,\s*button\.dj-track-btn:focus-visible \{[\s\S]*?outline: 1px solid rgb\(255 255 255 \/ 0\.6\);/)
  assert.doesNotMatch(css, /button\.dj-track-btn:focus-visible \{\s*outline: 2px solid currentColor;/)
  assert.match(css, /html\[data-input="pointer"\] :focus,\s*html\[data-input="pointer"\] :focus-visible \{\s*outline: none;/)
  assert.match(client, /installInputModality\(\)/)
  assert.match(modality, /root\.dataset\.input = mode/)
  assert.match(modality, /set\("pointer"\)/)
  assert.match(modality, /KEYBOARD_KEYS\.has\(e\.key\)/)
})

test("playlist close still returns focus to the opening track pill", () => {
  const queue = read("../src/queue.ts")
  assert.match(queue, /if \(opener\?\.isConnected\) opener\.focus\(\{ preventScroll: true \}\)/)
})
