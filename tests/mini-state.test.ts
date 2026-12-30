import assert from "node:assert/strict"
import { test } from "node:test"
import { miniHiddenByMixerSheet, miniHomeScrollsOnClick, miniPlayerMode } from "../src/mini-state.ts"
import { miniSwipeEnabled } from "../src/mini-swipe.ts"

test("no track keeps the mini player off", () => {
  assert.equal(
    miniPlayerMode({
      hasTrack: false,
      home: true,
      decksInView: true,
      playing: false,
      loadingTap: false
    }),
    "off"
  )
})

test("home folds the mini player while the decks are in view, even while playing", () => {
  assert.equal(
    miniPlayerMode({
      hasTrack: true,
      home: true,
      decksInView: true,
      playing: true,
      loadingTap: false
    }),
    "fold"
  )
  assert.equal(
    miniPlayerMode({
      hasTrack: true,
      home: true,
      decksInView: true,
      playing: false,
      loadingTap: true
    }),
    "fold"
  )
})

test("home unfolds to the full pill after the decks scroll out of view while playing", () => {
  assert.equal(
    miniPlayerMode({
      hasTrack: true,
      home: true,
      decksInView: false,
      playing: true,
      loadingTap: false
    }),
    "full"
  )
  assert.equal(
    miniPlayerMode({
      hasTrack: true,
      home: true,
      decksInView: false,
      playing: false,
      loadingTap: false
    }),
    "fold"
  )
})

test("other pages use the full pill while playing and fold while paused", () => {
  assert.equal(
    miniPlayerMode({
      hasTrack: true,
      home: false,
      decksInView: false,
      playing: true,
      loadingTap: false
    }),
    "full"
  )
  assert.equal(
    miniPlayerMode({
      hasTrack: true,
      home: false,
      decksInView: true,
      playing: false,
      loadingTap: false
    }),
    "fold"
  )
})

test("the mobile mixer sheet hides the mini player; the wide inline mixer does not", () => {
  assert.equal(miniHiddenByMixerSheet(true, false), true)
  assert.equal(miniHiddenByMixerSheet(true, true), false)
  assert.equal(miniHiddenByMixerSheet(false, false), false)
})

test("a delayed click after a sound press does not scroll home to the decks", () => {
  assert.equal(
    miniHomeScrollsOnClick({ onHomePage: true, clickOnHome: true, gestureStartedOnSound: false }),
    true
  )
  assert.equal(
    miniHomeScrollsOnClick({ onHomePage: true, clickOnHome: true, gestureStartedOnSound: true }),
    false
  )
  assert.equal(
    miniHomeScrollsOnClick({ onHomePage: false, clickOnHome: true, gestureStartedOnSound: false }),
    false
  )
})

test("swipe-to-skip is live on the full pill and inert while folded", () => {
  assert.equal(miniSwipeEnabled("full"), true)
  assert.equal(miniSwipeEnabled("fold"), false)
  assert.equal(miniSwipeEnabled("off"), false)
  assert.equal(miniSwipeEnabled(undefined), false)
})
