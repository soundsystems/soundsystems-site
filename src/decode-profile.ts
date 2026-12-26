// Decode profile for the decks. Desktop browsers use native decodeAudioData
// at stereo 44.1 kHz. Phones and other constrained devices take the streamed
// WASM path so they get the same 44.1 kHz stereo tracks (and 44.1 kHz mono
// stems) without a full-track Float32 AudioBuffer spike.

export type DecodeProfile = {
  channels: 1 | 2
  sampleRate: number
  stereo: boolean
  /** Mobile / low-memory: lazy-load the WASM worker instead of native decode. */
  streamedWasm: boolean
}

export type DecodeEnv = {
  ua?: string
  platform?: string
  maxTouchPoints?: number
  coarsePointer?: boolean
  hoverNone?: boolean
  deviceMemory?: number
}

export const DECODE_RATE = 44100
export const DESKTOP_DECODE_RATE = DECODE_RATE
export const MOBILE_DECODE_RATE = DECODE_RATE

const STEREO_441: Omit<DecodeProfile, "streamedWasm"> = { channels: 2, sampleRate: DECODE_RATE, stereo: true }
const MOBILE: DecodeProfile = { ...STEREO_441, streamedWasm: true }
const DESKTOP: DecodeProfile = { ...STEREO_441, streamedWasm: false }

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
