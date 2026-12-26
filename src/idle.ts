// Run work off the first-play critical path. requestIdleCallback when the
// browser has it; otherwise a short timeout. Never creates audio resources.

export const IDLE_FALLBACK_MS = 400
export const IDLE_TIMEOUT_MS = 800

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
}

export const scheduleIdle = (fn: () => void, timeout = IDLE_TIMEOUT_MS) => {
  const w = (typeof window === "undefined" ? undefined : window) as IdleWindow | undefined
  if (w && typeof w.requestIdleCallback === "function") {
    w.requestIdleCallback(() => fn(), { timeout })
    return
  }
  const delay = typeof setTimeout === "function" ? setTimeout : null
  if (delay) delay(fn, IDLE_FALLBACK_MS)
  else fn()
}
