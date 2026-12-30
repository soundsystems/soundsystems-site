// Shared vinyl-brake curve for the two decks. Logo hold uses one AudioContext
// clock and one velocity so A and B stay phase-locked through spin-down,
// mid-brake release, and spin-up.

export type SharedBrake = {
  velocity: number
  target: number
  rate: number
  decel: number
}

/** Same ease as the platter motor: exponential follow, with a linear floor. */
export const stepSharedBrake = (state: SharedBrake, dt: number): SharedBrake => {
  if (!(dt > 0)) return state
  const diff = state.target - state.velocity
  let dv = diff * (1 - Math.exp(-state.rate * dt))
  if (state.decel) {
    const lin = Math.sign(diff) * Math.min(Math.abs(diff), state.decel * dt)
    if (Math.abs(lin) > Math.abs(dv)) dv = lin
  }
  let velocity = state.velocity + dv
  if (Math.abs(velocity - state.target) < 0.05) velocity = state.target
  return { ...state, velocity }
}

export const brakeCurve = (stopSeconds: number, spinningUp: boolean) => {
  if (stopSeconds === 0) return { rate: 400, decel: spinningUp ? 0 : 1e5 }
  return spinningUp ? { rate: 5.5 / stopSeconds, decel: 0 } : { rate: 2.2 / stopSeconds, decel: 170 / stopSeconds }
}
