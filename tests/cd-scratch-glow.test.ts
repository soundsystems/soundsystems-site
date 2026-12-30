import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8")

test("scratch veil is its own opacity layer and the ring no longer paints the veil", () => {
  const css = read("../src/styles.css")
  const app = read("../src/App.ts")
  const drag = read("../src/cd-drag.ts")
  assert.match(app, /h\.div\.class\("cd-smoke"\)/)
  assert.match(css, /\.cd-smoke \{[\s\S]*opacity: var\(--cd-smoke, 0\.6666\)/)
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*\.cd-smoke \{[\s\S]*opacity: 0\.6666/)
  const before = css.split(".cd-face::before")[1]?.split("@supports")[0] ?? ""
  assert.doesNotMatch(before, /0\.6666/)
  assert.match(drag, /setProperty\("--cd-smoke"/)
  assert.match(drag, /SMOKE_REST = 0\.6666/)
  assert.match(drag, /SMOKE_LIT = 0\.33/)
  assert.match(drag, /if \(reducedMotion\(\) \|\| dt <= 0\) return/)
})
