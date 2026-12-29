import assert from "node:assert/strict"
import { test } from "node:test"
import {
  MINI_SWIPE_COMMIT_BOUNCE,
  MINI_SWIPE_COMMIT_PX,
  MINI_SWIPE_DETENT_OPACITY,
  MINI_SWIPE_DETENT_PX,
  MINI_SWIPE_DETENT_SCALE,
  MINI_SWIPE_DIM_FALLBACK_PX,
  MINI_SWIPE_EDGE_PX,
  MINI_SWIPE_FLICK_MS,
  MINI_SWIPE_FLICK_PX,
  MINI_SWIPE_FREE_PX,
  MINI_SWIPE_PREV_DISARM_PX,
  MINI_SWIPE_PREV_PX,
  MINI_SWIPE_PROJECTION_D,
  MINI_SWIPE_RUBBER_C,
  MINI_SWIPE_SLOP_PX,
  MINI_SWIPE_SNAP_RESPONSE_S,
  miniSwipeBackCommit,
  miniSwipeCommitDir,
  miniSwipeDecide,
  miniSwipeDetentArmed,
  miniSwipeFollowInverse,
  miniSwipeFollowX,
  miniSwipeLockMove,
  miniSwipeProject,
  miniSwipeReleaseVelocity,
  miniSwipeRubberBand,
  miniSwipeSkip,
  miniSwipeSpringSettled,
  miniSwipeSpringStep,
  miniSwipeStartLock,
  miniSwipeVisual
} from "../src/mini-swipe.ts"
import { PREV_DOUBLE_TAP_MS, createPrevTapMemory } from "../src/prev-step.ts"

const WIDTH = 390
const MID = 180
const DIM = MINI_SWIPE_DIM_FALLBACK_PX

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
  assert.equal(decided.action, "next")
  assert.equal(decided.suppressClick, true)
  const memory = createPrevTapMemory()
  assert.equal(miniSwipeSkip(1, memory, "a", 1000), "next")
  assert.equal(miniSwipeSkip(1, memory, "b", 1000), "next")
})

test("a short back pull past the commit threshold restarts the current track", () => {
  const decided = miniSwipeDecide({
    clientX: MID,
    innerWidth: WIDTH,
    dx: MINI_SWIPE_COMMIT_PX,
    dy: 3,
    elapsedMs: 300
  })
  assert.equal(decided.lock, "horizontal")
  assert.equal(decided.skip, -1)
  assert.equal(decided.action, "restart")
  assert.equal(decided.suppressClick, true)
  assert.equal(miniSwipeBackCommit(MINI_SWIPE_COMMIT_PX, 300), "restart")
  assert.equal(miniSwipeBackCommit(MINI_SWIPE_PREV_PX - 1, 400), "restart")

  const memory = createPrevTapMemory()
  assert.equal(miniSwipeSkip(-1, memory, "a", 1000), "restart")
})

test("a second short back pull inside the window still goes previous", () => {
  const memory = createPrevTapMemory()
  assert.equal(miniSwipeSkip(-1, memory, "a", 1000), "restart")
  const second = miniSwipeDecide({
    clientX: MID,
    innerWidth: WIDTH,
    dx: MINI_SWIPE_COMMIT_PX + 6,
    dy: 1,
    elapsedMs: 260
  })
  assert.equal(second.action, "restart")
  assert.equal(miniSwipeSkip(-1, memory, "a", 1000 + PREV_DOUBLE_TAP_MS), "previous")
})

test("a long back pull past the second threshold goes previous in one gesture", () => {
  const decided = miniSwipeDecide({
    clientX: MID,
    innerWidth: WIDTH,
    dx: MINI_SWIPE_PREV_PX,
    dy: 2,
    elapsedMs: 360
  })
  assert.equal(decided.lock, "horizontal")
  assert.equal(decided.skip, -1)
  assert.equal(decided.action, "previous")
  assert.equal(miniSwipeBackCommit(MINI_SWIPE_PREV_PX, 360), "previous")
  assert.equal(miniSwipeBackCommit(MINI_SWIPE_PREV_PX + 20, 500), "previous")

  const memory = createPrevTapMemory()
  assert.equal(miniSwipeSkip(-1, memory, "a", 1000), "restart")
  assert.equal(miniSwipeSkip(-1, memory, "a", 1100, true), "previous")
  assert.equal(memory.a, null)
  assert.equal(miniSwipeSkip(-1, memory, "a", 1140), "restart")
})

test("rubber-band follow still tracks the finger after the skip mapping is reversed", () => {
  assert.ok(miniSwipeFollowX(-MINI_SWIPE_COMMIT_PX, DIM) < 0)
  assert.ok(miniSwipeFollowX(MINI_SWIPE_COMMIT_PX, DIM) > 0)
  assert.equal(miniSwipeFollowX(0, DIM), 0)
})

test("tracking stays 1:1 through the free zone, then Apple rubber-band resistance grows", () => {
  assert.equal(miniSwipeFollowX(MINI_SWIPE_FREE_PX, DIM), MINI_SWIPE_FREE_PX)
  assert.equal(miniSwipeFollowX(10, DIM), 10)
  assert.equal(miniSwipeFollowX(-10, DIM), -10)
  const atCommit = miniSwipeFollowX(MINI_SWIPE_COMMIT_PX, DIM)
  const atPrev = miniSwipeFollowX(MINI_SWIPE_PREV_PX, DIM)
  const pastPrev = miniSwipeFollowX(MINI_SWIPE_PREV_PX + 40, DIM)
  assert.ok(atCommit < MINI_SWIPE_COMMIT_PX)
  assert.ok(atPrev - atCommit < MINI_SWIPE_PREV_PX - MINI_SWIPE_COMMIT_PX)
  assert.ok(pastPrev - atPrev < 40)
  assert.ok(pastPrev < DIM)
  const stepEarly = miniSwipeFollowX(MINI_SWIPE_FREE_PX + 8, DIM) - miniSwipeFollowX(MINI_SWIPE_FREE_PX, DIM)
  const stepLate = miniSwipeFollowX(MINI_SWIPE_PREV_PX + 8, DIM) - miniSwipeFollowX(MINI_SWIPE_PREV_PX, DIM)
  assert.ok(stepLate < stepEarly)
  const band = miniSwipeRubberBand(40, DIM, MINI_SWIPE_RUBBER_C)
  assert.equal(band, (40 * DIM * MINI_SWIPE_RUBBER_C) / (DIM + MINI_SWIPE_RUBBER_C * 40))
  assert.equal(MINI_SWIPE_RUBBER_C, 0.55)
})

test("thresholds stay on raw finger distance even after tension changes the follow", () => {
  assert.ok(miniSwipeFollowX(MINI_SWIPE_PREV_PX, DIM) < MINI_SWIPE_PREV_PX)
  assert.equal(miniSwipeBackCommit(MINI_SWIPE_PREV_PX, 400), "previous")
  assert.equal(miniSwipeBackCommit(MINI_SWIPE_PREV_PX - 1, 400), "restart")
})

test("the previous detent arms at the long threshold and disarms a few px below it", () => {
  assert.equal(miniSwipeDetentArmed(MINI_SWIPE_PREV_PX - 1, false), false)
  assert.equal(miniSwipeDetentArmed(MINI_SWIPE_PREV_PX, false), true)
  assert.equal(miniSwipeDetentArmed(MINI_SWIPE_PREV_DISARM_PX, true), true)
  assert.equal(miniSwipeDetentArmed(MINI_SWIPE_PREV_DISARM_PX - 1, true), false)
  const before = miniSwipeVisual(MINI_SWIPE_PREV_PX - 1, false, DIM)
  const armed = miniSwipeVisual(MINI_SWIPE_PREV_PX, true, DIM)
  assert.equal(before.prev, false)
  assert.equal(before.scale, 1)
  assert.equal(armed.prev, true)
  assert.equal(armed.scale, MINI_SWIPE_DETENT_SCALE)
  assert.equal(armed.opacity, MINI_SWIPE_DETENT_OPACITY)
  assert.equal(armed.x, miniSwipeFollowX(MINI_SWIPE_PREV_PX, DIM) + MINI_SWIPE_DETENT_PX)
})

test("reduced motion keeps direct tracking and drops the lean and scale detent", () => {
  const tracked = miniSwipeVisual(MINI_SWIPE_COMMIT_PX, false, DIM, true)
  assert.equal(tracked.x, miniSwipeFollowX(MINI_SWIPE_COMMIT_PX, DIM))
  const armed = miniSwipeVisual(MINI_SWIPE_PREV_PX, true, DIM, true)
  assert.equal(armed.prev, false)
  assert.equal(armed.scale, 1)
  assert.equal(armed.opacity, 1)
  assert.equal(armed.x, miniSwipeFollowX(MINI_SWIPE_PREV_PX, DIM))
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
  assert.equal(leftEdge.action, null)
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
  assert.equal(rightEdge.action, null)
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
  assert.equal(down.action, null)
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
  assert.equal(tap.action, null)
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
  assert.equal(short.action, null)
  assert.equal(short.suppressClick, true)
})

test("a fast horizontal flick past the flick travel commits a skip", () => {
  assert.equal(miniSwipeCommitDir("horizontal", MINI_SWIPE_FLICK_PX, MINI_SWIPE_FLICK_MS), -1)
  assert.equal(miniSwipeCommitDir("horizontal", -MINI_SWIPE_FLICK_PX, MINI_SWIPE_FLICK_MS), 1)
  assert.equal(miniSwipeCommitDir("horizontal", MINI_SWIPE_FLICK_PX, MINI_SWIPE_FLICK_MS + 1), 0)
})

test("a fast back flick restarts, and only becomes previous when the long-pull distance is met", () => {
  const flickRestart = miniSwipeDecide({
    clientX: MID,
    innerWidth: WIDTH,
    dx: MINI_SWIPE_FLICK_PX,
    dy: 1,
    elapsedMs: MINI_SWIPE_FLICK_MS
  })
  assert.equal(flickRestart.action, "restart")
  assert.equal(miniSwipeBackCommit(MINI_SWIPE_FLICK_PX, MINI_SWIPE_FLICK_MS), "restart")

  const fastButShortOfPrev = miniSwipeDecide({
    clientX: MID,
    innerWidth: WIDTH,
    dx: MINI_SWIPE_PREV_PX - 8,
    dy: 0,
    elapsedMs: 90,
    velocity: 2400
  })
  assert.equal(fastButShortOfPrev.skip, -1)
  assert.equal(fastButShortOfPrev.action, "restart")
  assert.equal(miniSwipeBackCommit(MINI_SWIPE_PREV_PX - 8, 90, 2400), "restart")
  assert.ok(miniSwipeProject(MINI_SWIPE_PREV_PX - 8, 2400) > MINI_SWIPE_PREV_PX)

  const fastAndLong = miniSwipeDecide({
    clientX: MID,
    innerWidth: WIDTH,
    dx: MINI_SWIPE_PREV_PX,
    dy: 0,
    elapsedMs: 90
  })
  assert.equal(fastAndLong.action, "previous")
  assert.equal(miniSwipeBackCommit(MINI_SWIPE_PREV_PX, 90), "previous")
})

test("release velocity comes from a short pointer history and seeds the settle spring", () => {
  const velocity = miniSwipeReleaseVelocity([
    { x: 0, t: 0 },
    { x: 10, t: 20 },
    { x: 30, t: 50 }
  ])
  assert.equal(velocity, 600)
  const handed = miniSwipeSpringStep({ x: 24, v: velocity }, 0, 0.016, MINI_SWIPE_SNAP_RESPONSE_S, 0)
  assert.ok(handed.x > 24)
  assert.equal(MINI_SWIPE_PROJECTION_D, 0.998)
})

test("snap-back is critically damped and a momentum commit may bounce only a little", () => {
  let snap = { x: 30, v: 0 }
  let crossed = false
  for (let i = 0; i < 80; i++) {
    snap = miniSwipeSpringStep(snap, 0, 0.016, MINI_SWIPE_SNAP_RESPONSE_S, 0)
    if (snap.x < 0) crossed = true
  }
  assert.equal(crossed, false)
  assert.ok(miniSwipeSpringSettled(snap, 0))

  let bounced = { x: 30, v: 0 }
  let bounceCross = false
  for (let i = 0; i < 80; i++) {
    bounced = miniSwipeSpringStep(bounced, 0, 0.016, MINI_SWIPE_SNAP_RESPONSE_S, MINI_SWIPE_COMMIT_BOUNCE)
    if (bounced.x < -0.2) bounceCross = true
  }
  assert.equal(bounceCross, true)
  assert.ok(MINI_SWIPE_COMMIT_BOUNCE >= 0.1 && MINI_SWIPE_COMMIT_BOUNCE <= 0.2)
})

test("grabbing mid-settle resumes from the live presentation value with no jump", () => {
  const live = miniSwipeFollowX(70, DIM)
  const resumeDx = miniSwipeFollowInverse(live, DIM)
  assert.ok(Math.abs(resumeDx - 70) < 0.05)
  assert.ok(Math.abs(miniSwipeFollowX(resumeDx, DIM) - live) < 0.05)
  const continued = miniSwipeFollowX(resumeDx + 6, DIM)
  assert.ok(continued > live)
})

test("axis lock waits for slop and prefers the dominant direction", () => {
  assert.equal(miniSwipeLockMove("pending", MINI_SWIPE_SLOP_PX - 1, MINI_SWIPE_SLOP_PX - 1), "pending")
  assert.equal(miniSwipeLockMove("pending", MINI_SWIPE_SLOP_PX + 2, 3), "horizontal")
  assert.equal(miniSwipeLockMove("pending", 3, MINI_SWIPE_SLOP_PX + 2), "vertical")
  assert.equal(miniSwipeLockMove("horizontal", 2, 40), "horizontal")
})
