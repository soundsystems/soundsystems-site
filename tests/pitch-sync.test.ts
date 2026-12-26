import assert from "node:assert/strict"
import { test } from "node:test"
import { readFileSync } from "node:fs"
import {
  clampPitchPct,
  easeOutQuint,
  otherDeck,
  PITCH_GLIDE_MS,
  pitchGlideValue,
  pitchSyncRange,
  pitchSyncTap,
  startPitchGlide
} from "../src/pitch-sync.ts"

test("tapping a deck syncs that deck to the other and locks", () => {
  assert.deepEqual(pitchSyncTap("a", false), { action: "lock", follow: "a", lead: "b" })
  assert.deepEqual(pitchSyncTap("b", false), { action: "lock", follow: "b", lead: "a" })
  assert.equal(otherDeck("a"), "b")
  assert.equal(otherDeck("b"), "a")
})

test("tapping either sync while locked unlocks both decks", () => {
  assert.deepEqual(pitchSyncTap("a", true), { action: "unlock" })
  assert.deepEqual(pitchSyncTap("b", true), { action: "unlock" })
})

test("sync expands the follower to 66 when the lead sits outside 33", () => {
  assert.equal(pitchSyncRange(33, 8.4), 33)
  assert.equal(pitchSyncRange(33, -33), 33)
  assert.equal(pitchSyncRange(33, 33.1), 66)
  assert.equal(pitchSyncRange(33, -40), 66)
  assert.equal(pitchSyncRange(66, -40), 66)
  assert.equal(clampPitchPct(66, -40), -40)
  assert.equal(clampPitchPct(33, -40), -33)
})

test("pitch glide eases out and lands on the target", () => {
  assert.equal(PITCH_GLIDE_MS, 280)
  assert.equal(easeOutQuint(0), 0)
  assert.equal(easeOutQuint(1), 1)
  assert.ok(easeOutQuint(0.5) > 0.5)
  assert.equal(pitchGlideValue(-8, 16, 0), -8)
  assert.equal(pitchGlideValue(-8, 16, PITCH_GLIDE_MS), 16)
  const mid = pitchGlideValue(0, 22, PITCH_GLIDE_MS / 2)
  assert.ok(mid > 11 && mid < 22)
})

test("reduced motion jumps straight to the matched pitch", () => {
  const frames: number[] = []
  startPitchGlide({
    from: -6,
    to: 9,
    reduced: true,
    clock: {
      now: () => 0,
      raf: () => 1,
      caf: () => {}
    },
    onFrame: (pct) => frames.push(pct)
  })
  assert.deepEqual(frames, [9])
})

test("glide writes eased frames and cancel keeps the last value", () => {
  let now = 0
  const queued: Array<(t: number) => void> = []
  const frames: number[] = []
  const cancel = startPitchGlide({
    from: 0,
    to: 20,
    duration: 280,
    clock: {
      now: () => now,
      raf: (fn) => {
        queued.push(fn)
        return queued.length
      },
      caf: () => {
        queued.length = 0
      }
    },
    onFrame: (pct) => frames.push(pct)
  })
  assert.equal(queued.length, 1)
  now = 70
  queued.shift()?.(now)
  assert.equal(frames.length, 1)
  assert.ok(frames[0]! > 0 && frames[0]! < 20)
  const held = frames[0]!
  cancel()
  now = 280
  queued.shift()?.(now)
  assert.equal(frames.at(-1), held)
})

test("mixer tools put play beside rec, and desktop channels stack sync under 33/66", () => {
  const app = readFileSync(new URL("../src/App.ts", import.meta.url), "utf8")
  const rec = app.indexOf('class: "dj-tool dj-rec"')
  const play = app.indexOf('class: "dj-tool dj-play"')
  const link = app.indexOf('class: "dj-tool dj-link"')
  assert.ok(rec >= 0 && play > rec && link > play)
  assert.match(app, /mixer-outer-tools/)
  assert.match(app, /dj-sync-deck/)
  assert.match(app, /mixer-chan-head/)
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")
  assert.match(css, /\.mixer-tools \.dj-link \{\s*display: none;/)
  assert.match(css, /\.mixer-chan\[data-deck="a"\] \.mixer-chan-head/)
  assert.match(css, /\.mixer-chan\[data-deck="b"\] \.mixer-chan-head/)
})

test("glide finishes on the lead pitch for both 33 and 66 ranges", () => {
  for (const to of [16.5, -33, 40, -66]) {
    let now = 0
    const queued: Array<(t: number) => void> = []
    let last = 0
    startPitchGlide({
      from: 0,
      to,
      duration: 280,
      clock: {
        now: () => now,
        raf: (fn) => {
          queued.push(fn)
          return queued.length
        },
        caf: () => {}
      },
      onFrame: (pct) => {
        last = pct
      }
    })
    now = 280
    queued.shift()?.(now)
    assert.equal(last, to)
  }
})
