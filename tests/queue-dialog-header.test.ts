import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8")

test("playlist dialog titles use Geist Pixel Circle and keep up next smaller", () => {
  const css = read("../src/styles.css")
  const queue = read("../src/queue.ts")
  assert.match(queue, /el\("h2", "queue-heading"/)
  assert.match(queue, /el\("h3", "queue-sub", \{ id: "queue-crate-title" \}, "the crate"\)/)
  assert.match(queue, /el\("h3", "queue-sub", undefined, "up next"\)/)
  assert.match(css, /\.queue-heading \{[\s\S]*?font-family: "Geist Pixel Circle"/)
  assert.match(css, /\.queue-heading \{[\s\S]*?font-size: 1rem;/)
  assert.match(css, /\.queue-sub \{[\s\S]*?font-family: "Geist Pixel Circle"/)
  assert.match(css, /\.queue-sub \{[\s\S]*?font-size: 0\.8rem;/)
})

test("playlist close is desktop-only, smaller, and free of a circular ring", () => {
  const css = read("../src/styles.css")
  assert.match(css, /\.queue-close \{[\s\S]*?width: 28px;[\s\S]*?border-radius: 0;/)
  assert.match(css, /\.queue-close-icon \{[\s\S]*?width: 16px;/)
  assert.match(css, /@media \(max-width: 63\.999rem\) \{[\s\S]*?\.queue-close \{[\s\S]*?display: none;/)
  assert.match(css, /\.queue-close:focus-visible \{[\s\S]*?outline-offset: 2px;/)
  assert.doesNotMatch(css, /\.queue-close,\s*\n\.queue-grip \{/)
})
