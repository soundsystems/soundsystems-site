// Decode profile for the decks. Desktop browsers keep full stereo at 44.1 kHz
// so L/R imaging survives. Phones and other constrained devices stay on the
// compact mono 22.05 kHz path that keeps peak RAM under iOS Jetsam limits.

export type DecodeProfile = {
  channels: 1 | 2
  sampleRate: number
  stereo: boolean
}

export type DecodeEnv = {
  ua?: string
  platform?: string
  maxTouchPoints?: number
  coarsePointer?: boolean
  hoverNone?: boolean
  deviceMemory?: number
}

export const MOBILE_DECODE_RATE = 22050
export const DESKTOP_DECODE_RATE = 44100

const MOBILE: DecodeProfile = { channels: 1, sampleRate: MOBILE_DECODE_RATE, stereo: false }
const DESKTOP: DecodeProfile = { channels: 2, sampleRate: DESKTOP_DECODE_RATE, stereo: true }

const iosLike = (ua: string, platform: string, maxTouchPoints: number) =>
  /iP(hone|ad|od)/.test(ua) || (platform === "MacIntel" && maxTouchPoints > 1)

const androidPhone = (ua: string) => /Android/i.test(ua) && /Mobile/i.test(ua)

/** Pure picker so tests can cover every device class without a browser. */
export const pickDecodeProfile = (env: DecodeEnv = {}): DecodeProfile => {
  const ua = env.ua ?? ""
  const platform = env.platform ?? ""
  const maxTouchPoints = env.maxTouchPoints ?? 0
  const coarse = !!env.coarsePointer
  const hoverNone = !!env.hoverNone
  const mem = env.deviceMemory
  if (iosLike(ua, platform, maxTouchPoints)) return MOBILE
  if (androidPhone(ua) || /Android/i.test(ua)) return MOBILE
  if (coarse && hoverNone) return MOBILE
  if (typeof mem === "number" && Number.isFinite(mem) && mem > 0 && mem <= 4) return MOBILE
  return DESKTOP
}

export const readDecodeEnv = (): DecodeEnv => {
  if (typeof navigator === "undefined") return {}
  const nav = navigator as Navigator & { deviceMemory?: number }
  let coarsePointer = false
  let hoverNone = false
  try {
    coarsePointer = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches
    hoverNone = typeof matchMedia === "function" && matchMedia("(hover: none)").matches
  } catch {}
  const env: DecodeEnv = {
    ua: nav.userAgent ?? "",
    platform: nav.platform ?? "",
    maxTouchPoints: nav.maxTouchPoints ?? 0,
    coarsePointer,
    hoverNone
  }
  if (typeof nav.deviceMemory === "number") env.deviceMemory = nav.deviceMemory
  return env
}

let cached: DecodeProfile | null = null

/** Session profile: a track and its stems always share one decode shape. */
export const currentDecodeProfile = (): DecodeProfile => {
  if (!cached) cached = pickDecodeProfile(readDecodeEnv())
  return cached
}
