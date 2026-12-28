import { DEG_PER_SEC_AT_1X } from "./sound-engine-consts.ts"

/** Spin-up is half the deck stop time, matching player wind-up. */
export const WAVE_SPIN_UP_RATIO = 0.5
/** Default wind-up slew, 1/s, from player windUp at a 1 s stop. */
export const WAVE_SPIN_UP_RATE = 5.5
/** Default wind-down slew, 1/s, from player windDown at a 1 s stop. */
export const WAVE_BRAKE_RATE = 2.2
/** Default linear brake, deg/s^2, from player windDown at a 1 s stop. */
export const WAVE_BRAKE_DECEL = 170
const REVEAL_STEP = 1 / 60
const REVEAL_SNAP = 0.05

export const wavesWantOpen = (playingA: boolean, playingB: boolean) => playingA || playingB

export const waveRevealSeconds = (opening: boolean, stopSeconds: number) => {
  if (!(stopSeconds > 0)) return 0
  return opening ? stopSeconds * WAVE_SPIN_UP_RATIO : stopSeconds
}

const windRate = (opening: boolean, stopSeconds: number) =>
  (opening ? WAVE_SPIN_UP_RATE : WAVE_BRAKE_RATE) / stopSeconds

const windDecel = (opening: boolean, stopSeconds: number) =>
  opening ? 0 : WAVE_BRAKE_DECEL / stopSeconds

/** Platter speed fraction after `elapsed` seconds of spin-up or brake. */
export const platterRevealSpeed = (opening: boolean, stopSeconds: number, elapsed: number) => {
  if (!(stopSeconds > 0) || elapsed >= waveRevealSeconds(opening, stopSeconds)) return opening ? 1 : 0
  if (elapsed <= 0) return opening ? 0 : 1
  const rate = windRate(opening, stopSeconds)
  const decel = windDecel(opening, stopSeconds)
  const target = opening ? DEG_PER_SEC_AT_1X : 0
  let velocity = opening ? 0 : DEG_PER_SEC_AT_1X
  let t = 0
  while (t < elapsed) {
    const dt = Math.min(REVEAL_STEP, elapsed - t)
    const diff = target - velocity
    let dv = diff * (1 - Math.exp(-rate * dt))
    if (decel) {
      const lin = Math.sign(diff) * Math.min(Math.abs(diff), decel * dt)
      if (Math.abs(lin) > Math.abs(dv)) dv = lin
    }
    velocity += dv
    if (Math.abs(velocity - target) < REVEAL_SNAP) velocity = target
    t += dt
  }
  const speed = velocity / DEG_PER_SEC_AT_1X
  return speed < 0 ? 0 : speed > 1 ? 1 : speed
}

/** 0..1 completion of the platter wind, used as the reveal ease. */
export const waveRevealEase = (opening: boolean, stopSeconds: number, u: number) => {
  const p = u < 0 ? 0 : u > 1 ? 1 : u
  if (!(stopSeconds > 0) || p === 0) return p === 0 ? 0 : 1
  if (p === 1) return 1
  const speed = platterRevealSpeed(opening, stopSeconds, p * waveRevealSeconds(opening, stopSeconds))
  return opening ? speed : 1 - speed
}

/** Interruptible reveal: ease from the current progress toward the new target. */
export const waveRevealAt = (
  from: number,
  target: number,
  elapsed: number,
  stopSeconds: number
) => {
  const opening = target > from
  const duration = waveRevealSeconds(opening, stopSeconds)
  if (duration <= 0 || elapsed >= duration) return target
  const eased = waveRevealEase(opening, stopSeconds, elapsed / duration)
  return from + (target - from) * eased
}
