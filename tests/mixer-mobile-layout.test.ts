import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const app = readFileSync(new URL("../src/App.ts", import.meta.url), "utf8")
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")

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

const phoneMixer = () => {
  const start = css.indexOf("/* Phones: park each deck's key dial and pitch sync")
  assert.ok(start >= 0, "missing phone key+sync layout comment")
  return css.slice(start)
}

test("each mixer channel wraps key shift and the phone sync copy together", () => {
  const mixer = app.slice(app.indexOf("const MixerChannel"), app.indexOf("const SlipButton"))
  const side = mixer.indexOf('h.div.class("mixer-side")')
  const key = mixer.indexOf('h.div.class("mixer-key")')
  const sync = mixer.indexOf('h.div.class("mixer-sync-mobile")')
  const stems = mixer.indexOf("StemButtons(h, deck)")
  assert.ok(side >= 0 && key > side && sync > key && stems > sync)
  assert.match(mixer, /KeyDial\(h, deck\)/)
  assert.match(mixer, /PitchSyncButton\(h, deck\)/)
})

test("phones place the key and sync stack beside the outer A/B chip", () => {
  const phone = phoneMixer()
  assert.match(phone, /@media \(max-width: 63\.999rem\)/)
  assert.match(phone, /column-gap:\s*0\.5rem/)
  assert.match(phone, /\.mixer-chan\[data-deck="a"\] \{\s*grid-template-columns:\s*auto minmax\(0, 1fr\);/)
  assert.match(phone, /\.mixer-chan\[data-deck="b"\] \{\s*grid-template-columns:\s*minmax\(0, 1fr\) auto;/)
  assert.match(phone, /"side head"/)
  assert.match(phone, /"head side"/)
  assert.match(phone, /\.mixer-side \{\s*grid-area:\s*side;/)
  assert.match(phone, /\.mixer-chan-head \{\s*grid-area:\s*head;/)
  assert.match(phone, /\.mixer-chan \{\s*display:\s*grid;[\s\S]*container-type:\s*inline-size;/)
  assert.match(phone, /\.mixer-chan\[data-deck="a"\] \.mixer-chan-head \{\s*justify-content:\s*flex-end;\s*padding-right:\s*calc\(\(100cqw - 88px - 0\.25rem\) \/ 2\);/)
  assert.match(phone, /\.mixer-chan\[data-deck="b"\] \.mixer-chan-head \{\s*justify-content:\s*flex-start;\s*padding-left:\s*calc\(\(100cqw - 88px - 0\.25rem\) \/ 2\);/)
  assert.match(phone, /\.mixer-chan\[data-deck="a"\] \.mixer-side \{\s*justify-self:\s*start;/)
  assert.match(phone, /\.mixer-chan\[data-deck="b"\] \.mixer-side \{\s*justify-self:\s*end;/)
  assert.match(phone, /\.mixer-faders \{\s*grid-area:\s*faders;/)
  assert.match(phone, /\.mixer-knobs \{\s*grid-area:\s*knobs;/)
  assert.match(phone, /\.mixer-chan \.dj-stems \{\s*grid-area:\s*stems;/)
  assert.match(phone, /\.mixer-pills \{\s*grid-area:\s*pills;/)
})

test("desktop keeps the key dial under the knobs and hides the phone sync copy", () => {
  const side = block(css, "\n.mixer-side {")
  assert.match(side, /display:\s*contents/)
  assert.match(css, /@media \(min-width: 64rem\) \{[\s\S]*\.mixer-side \{\s*display:\s*contents;/)
  assert.match(css, /@media \(min-width: 64rem\) \{[\s\S]*\.mixer-sync-mobile \{\s*display:\s*none;/)
  assert.match(css, /@media \(min-width: 64rem\) \{[\s\S]*\.mixer-outer-tools \{\s*display:\s*flex;/)
  assert.match(css, /@media \(min-width: 64rem\) \{[\s\S]*\.mixer-head-sync \{\s*display:\s*flex;/)
  assert.match(
    css,
    /\.mixer-chan\[data-deck="a"\] \.mixer-knobs,[\s\S]*?\.mixer-chan\[data-deck="a"\] \.mixer-key \{\s*padding-left:\s*calc\(44px \+ 0\.25rem\);/
  )
  assert.match(
    css,
    /\.mixer-chan\[data-deck="b"\] \.mixer-knobs,[\s\S]*?\.mixer-chan\[data-deck="b"\] \.mixer-key \{\s*padding-right:\s*calc\(44px \+ 0\.25rem\);/
  )
})

test("phone chip and pitch sync share one row, with 6.66px extra below", () => {
  const phone = phoneMixer()
  assert.match(phone, /\.mixer-chan-head \{\s*grid-area:\s*head;[\s\S]*align-self:\s*end;[\s\S]*margin-bottom:\s*6\.66px;/)
  assert.match(phone, /\.mixer-head-vol \{\s*min-height:\s*44px;\s*align-items:\s*center;/)
  assert.match(phone, /\.mixer-side \{[\s\S]*margin-bottom:\s*6\.66px;/)
})

test("desktop pitch sync sits on the chip row with 6.66px extra below", () => {
  assert.match(css, /\.mixer-head-sync \{\s*display:\s*none;/)
  assert.match(
    css,
    /@media \(min-width: 64rem\) \{[\s\S]*\.mixer-head-sync \{\s*display:\s*flex;\s*\/\* 44px sync vs 30px chip: drop the sync so both centres share one line\. \*\/\s*margin-bottom:\s*calc\(\(30px - 44px\) \/ 2\);/
  )
  assert.match(css, /@media \(min-width: 64rem\) \{[\s\S]*\.mixer-chan-head \{\s*margin-bottom:\s*6\.66px;/)
})

test("phone mixer channels keep the faders, knobs, stems and pills spanning the strip", () => {
  const phone = phoneMixer()
  const deckA = phone.slice(phone.indexOf('.mixer-chan[data-deck="a"] {'), phone.indexOf('.mixer-chan[data-deck="b"] {'))
  const deckB = phone.slice(phone.indexOf('.mixer-chan[data-deck="b"] {'), phone.indexOf(".mixer-side {"))
  for (const area of ["faders faders", "knobs knobs", "stems stems", "pills pills"]) {
    assert.match(deckA, new RegExp(`"${area}"`))
    assert.match(deckB, new RegExp(`"${area}"`))
  }
})
