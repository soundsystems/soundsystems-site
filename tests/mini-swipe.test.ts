import assert from "node:assert/strict"
import { test } from "node:test"
import {
  MINI_SWIPE_COMMIT_PX,
  MINI_SWIPE_EDGE_PX,
  MINI_SWIPE_FLICK_MS,
  MINI_SWIPE_FLICK_PX,
  MINI_SWIPE_SLOP_PX,
  miniSwipeCommitDir,
  miniSwipeDecide,
  miniSwipeFollowX,
  miniSwipeLockMove,
  miniSwipeSkip,
  miniSwipeStartLock
} from "../src/mini-swipe.ts"
import { PREV_DOUBLE_TAP_MS, createPrevTapMemory } from "../src/prev-step.ts"

const WIDTH = 390
const MID = 180

test("left swipe skips forward to the next track", () => {
  const decided = miniSwipeDecide({
    clientX: MID,
    innerWidth: WIDTH,
    dx: -MINI_SWIPE_COMMIT_PX,
    dy: 2,
    elapsedMs: 280
  })
  assert.equal(decided.lock, "horizontal")
  assert.equal(decided.skip, 1)
  assert.equal(decided.suppressClick, true)
  const memory = createPrevTapMemory()
  assert.equal(miniSwipeSkip(1, memory, "a", 1000), "next")
  assert.equal(miniSwipeSkip(1, memory, "b", 1000), "next")
})

test("right swipe once restarts the track; a second right swipe in the window goes previous", () => {
  const first = miniSwipeDecide({
    clientX: MID,
    innerWidth: WIDTH,
    dx: MINI_SWIPE_COMMIT_PX,
    dy: 3,
    elapsedMs: 300
  })
  assert.equal(first.lock, "horizontal")
  assert.equal(first.skip, -1)
  assert.equal(first.suppressClick, true)

  const memory = createPrevTapMemory()
  assert.equal(miniSwipeSkip(-1, memory, "a", 1000), "restart")

  const second = miniSwipeDecide({
    clientX: MID,
    innerWidth: WIDTH,
    dx: MINI_SWIPE_COMMIT_PX + 6,
    dy: 1,
    elapsedMs: 260
  })
  assert.equal(second.skip, -1)
  assert.equal(miniSwipeSkip(-1, memory, "a", 1000 + PREV_DOUBLE_TAP_MS), "previous")
})

test("rubber-band follow still tracks the finger after the skip mapping is reversed", () => {
  assert.ok(miniSwipeFollowX(-MINI_SWIPE_COMMIT_PX) < 0)
  assert.ok(miniSwipeFollowX(MINI_SWIPE_COMMIT_PX) > 0)
  assert.equal(miniSwipeFollowX(0), 0)
})

test("touches starting near the left or right viewport edge are ignored", () => {
  assert.equal(MINI_SWIPE_EDGE_PX, 24)
  assert.equal(miniSwipeStartLock(MINI_SWIPE_EDGE_PX - 1, WIDTH), "ignored")
  assert.equal(miniSwipeStartLock(0, WIDTH), "ignored")
  assert.equal(miniSwipeStartLock(WIDTH - (MINI_SWIPE_EDGE_PX - 1), WIDTH), "ignored")
  assert.equal(miniSwipeStartLock(WIDTH, WIDTH), "ignored")
  assert.equal(miniSwipeStartLock(MINI_SWIPE_EDGE_PX, WIDTH), "pending")
  assert.equal(miniSwipeStartLock(WIDTH - MINI_SWIPE_EDGE_PX, WIDTH), "pending")

  const leftEdge = miniSwipeDecide({
    clientX: 8,
    innerWidth: WIDTH,
    dx: -60,
    dy: 0,
    elapsedMs: 180
  })
  assert.equal(leftEdge.lock, "ignored")
  assert.equal(leftEdge.skip, 0)
  assert.equal(leftEdge.suppressClick, false)

  const rightEdge = miniSwipeDecide({
    clientX: WIDTH - 8,
    innerWidth: WIDTH,
    dx: 60,
    dy: 0,
    elapsedMs: 180
  })
  assert.equal(rightEdge.lock, "ignored")
  assert.equal(rightEdge.skip, 0)
  assert.equal(rightEdge.suppressClick, false)
})

test("vertical drags do not trigger a skip", () => {
  const down = miniSwipeDecide({
    clientX: MID,
    innerWidth: WIDTH,
    dx: 6,
    dy: 48,
    elapsedMs: 240
  })
  assert.equal(down.lock, "vertical")
  assert.equal(down.skip, 0)
  assert.equal(down.suppressClick, false)

  const up = miniSwipeDecide({
    clientX: MID,
    innerWidth: WIDTH,
    dx: -4,
    dy: -52,
    elapsedMs: 200
  })
  assert.equal(up.lock, "vertical")
  assert.equal(up.skip, 0)
  assert.equal(miniSwipeCommitDir("vertical", -52, 200), 0)
})

test("small taps below threshold do not trigger a skip or suppress normal clicks", () => {
  const tap = miniSwipeDecide({
    clientX: MID,
    innerWidth: WIDTH,
    dx: 3,
    dy: 2,
    elapsedMs: 80
  })
  assert.equal(tap.lock, "pending")
  assert.equal(tap.skip, 0)
  assert.equal(tap.suppressClick, false)

  const short = miniSwipeDecide({
    clientX: MID,
    innerWidth: WIDTH,
    dx: MINI_SWIPE_SLOP_PX + 4,
    dy: 1,
    elapsedMs: MINI_SWIPE_FLICK_MS + 40
  })
  assert.equal(short.lock, "horizontal")
  assert.equal(short.skip, 0)
  assert.equal(short.suppressClick, true)
})

test("a fast horizontal flick past the flick travel commits a skip", () => {
  assert.equal(miniSwipeCommitDir("horizontal", MINI_SWIPE_FLICK_PX, MINI_SWIPE_FLICK_MS), -1)
  assert.equal(miniSwipeCommitDir("horizontal", -MINI_SWIPE_FLICK_PX, MINI_SWIPE_FLICK_MS), 1)
  assert.equal(miniSwipeCommitDir("horizontal", MINI_SWIPE_FLICK_PX, MINI_SWIPE_FLICK_MS + 1), 0)
})

test("axis lock waits for slop and prefers the dominant direction", () => {
  assert.equal(miniSwipeLockMove("pending", MINI_SWIPE_SLOP_PX - 1, MINI_SWIPE_SLOP_PX - 1), "pending")
  assert.equal(miniSwipeLockMove("pending", MINI_SWIPE_SLOP_PX + 2, 3), "horizontal")
  assert.equal(miniSwipeLockMove("pending", 3, MINI_SWIPE_SLOP_PX + 2), "vertical")
  assert.equal(miniSwipeLockMove("horizontal", 2, 40), "horizontal")
})
