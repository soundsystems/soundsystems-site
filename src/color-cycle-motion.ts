import { DEG_PER_SEC_AT_1X } from "./sound-engine-consts.ts"

/** Map the signed audio/platter velocity to the sweep, and its magnitude at
 * this deck's pitched cruising speed to opacity. Reverse scratches stay
 * bright, but drive the sweep backward. The mixer gain remains independent.
 */
export const deckMotion = (active: boolean, omega: number, pitch: number, gain: number) => {
  if (!active) return { speed: 0, color: 0 }
  const speed = omega / DEG_PER_SEC_AT_1X
  const motor = Math.min(1, Math.abs(speed) / Math.max(0.01, 1 + pitch))
  return { speed, color: motor * Math.min(1, Math.max(0, gain)) }
}

/** Title lights start on the play press. Cold decode and platter wind-up
 * still report a resting omega, so the wordmark uses cruise until the
 * platter is actually being held or has reached speed. Pause and scratch
 * keep the live platter. */
export const titlePlayOmega = (
  playing: boolean,
  pending: boolean,
  spinningUp: boolean,
  held: boolean,
  omega: number,
  cruiseOmega: number
) => {
  if (held) return omega
  if (pending || (playing && spinningUp)) return cruiseOmega
  return omega
}

/** Rise toward the play target immediately; falls stay locked to the platter. */
export const TITLE_PLAY_ATTACK = 0.08

export const stepTitleColor = (current: number, target: number, dt: number, still = false) => {
  const from = Number.isFinite(current) ? Math.max(0, current) : 0
  const to = Number.isFinite(target) ? Math.max(0, target) : 0
  if (still || to <= from) return to
  const next = from + (to - from) * (1 - Math.exp(-Math.max(0, dt) / TITLE_PLAY_ATTACK))
  return next > to - 0.002 ? to : next
}

/** The visual layers follow the physical fader position linearly. The audio
 * mixer keeps its existing equal-power curve.
 */
export const crossfadeWordmark = (position: number) => {
  const b = Number.isFinite(position) ? Math.max(0, Math.min(1, position)) : 0.5
  return { a: 1 - b, b }
}

export const WORDMARK_MOBILE_STRETCH = 0.88
export const WORDMARK_DESKTOP_STRETCH = 1.33

/** Play-state zoom of the resting wordmark. Rest stays 1. */
export const WORDMARK_MOBILE_PLAY_SCALE = 1.66
export const WORDMARK_MID_PLAY_SCALE = 2.22
export const WORDMARK_DESKTOP_PLAY_SCALE = 3.33
export const WORDMARK_PLAY_SCALE_PAD = 24
export const WORDMARK_PLAY_CLEARANCE = 11
/** Extra lift, in CSS px, that opens with the play zoom on phones so the
 * bottom pixel rows keep a little more air above the colors select.
 * Desktop and wide stay on the unrested main gap. Phone layout is below 48rem. */
export const WORDMARK_PLAY_COLORS_GAP = 6.66
export const WORDMARK_PLAY_MID_MIN = 768
/** 3.33 starts above MacBook Air / 14-inch laptop CSS widths (1440–1512)
 * and the 15-inch Air at 1710. 1728 is 108rem, below iMac 1920. */
export const WORDMARK_PLAY_XL_MIN = 1728

export type PlayScaleBox = {
  left: number
  top: number
  right: number
  bottom: number
}

/** Phone stacks stay at 1.66. Tablets, laptops and MacBook Air use 2.22.
 * iMac and other large desktops from 1728px keep the one-line 3.33 zoom. */
export const maxPlayScaleForLayout = (stacked: boolean, viewport: number) => {
  if (stacked || !(viewport >= WORDMARK_PLAY_MID_MIN)) return WORDMARK_MOBILE_PLAY_SCALE
  if (viewport < WORDMARK_PLAY_XL_MIN) return WORDMARK_MID_PLAY_SCALE
  return WORDMARK_DESKTOP_PLAY_SCALE
}

export const unionPlayScaleBox = (a: PlayScaleBox, b: PlayScaleBox | null | undefined): PlayScaleBox => {
  if (!b) return a
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom)
  }
}

/** Map a rest box through the same center scale and shift the wordmark uses. */
export const scalePlayBox = (
  box: PlayScaleBox,
  originX: number,
  originY: number,
  scale: number,
  shiftX = 0,
  shiftY = 0
): PlayScaleBox => {
  const mapX = (x: number) => originX + (x - originX) * scale + shiftX
  const mapY = (y: number) => originY + (y - originY) * scale + shiftY
  return {
    left: mapX(box.left),
    top: mapY(box.top),
    right: mapX(box.right),
    bottom: mapY(box.bottom)
  }
}

/** Largest center-scale that keeps a rest box between minTop and maxBottom.
 * Play zoom stays inside the resting hero gap so the page does not grow. */
export const clampPlayScaleY = (
  scale: number,
  originY: number,
  top: number,
  bottom: number,
  minTop: number,
  maxBottom: number
) => {
  if (!(scale > 1)) return scale
  let max = scale
  const up = originY - top
  const down = bottom - originY
  if (up > 0 && originY > minTop) max = Math.min(max, (originY - minTop) / up)
  if (down > 0 && maxBottom > originY) max = Math.min(max, (maxBottom - originY) / down)
  return Math.max(1, max)
}

/** Height follows the same mixed motor envelope as the colors. */
export const stretchWordmark = (a: number, b: number, position: number, still: boolean, maxStretch: number) => {
  if (still) return 1
  const w = crossfadeWordmark(position)
  return 1 + maxStretch * (w.a * a + w.b * b)
}

/** Uniform play zoom follows the stronger deck's motor envelope, so pressing
 * play reaches the full size even with the crossfader in the centre. */
export const playScaleWordmark = (a: number, b: number, still: boolean, maxScale: number) => {
  if (still) return 1
  const mix = Math.min(1, Math.max(0, a, b))
  return 1 + (maxScale - 1) * mix
}

/** Keep the scaled mark inside the viewport. Never shrink below rest. */
export const clampPlayScale = (scale: number, width: number, viewport: number, pad = WORDMARK_PLAY_SCALE_PAD) => {
  if (!(scale > 1) || !(width > 0) || !(viewport > 0)) return scale
  const maxFit = Math.max(1, (viewport - 2 * pad) / width)
  return Math.min(scale, maxFit)
}

/** Horizontal shift that eases a center-scaled box toward the viewport
 * center as it grows, then keeps it inside the padded edges. Rest stays put. */
export const playScaleShiftX = (
  left: number,
  width: number,
  scale: number,
  viewport: number,
  maxScale = scale,
  originX = left + width / 2,
  pad = WORDMARK_PLAY_SCALE_PAD
) => {
  if (!(scale > 1) || !(width > 0) || !(viewport > 0)) return 0
  const restCenter = left + width / 2
  const top = Math.max(scale, maxScale)
  const progress = top > 1 ? Math.min(1, Math.max(0, (scale - 1) / (top - 1))) : 1
  const scaledCenter = originX + (restCenter - originX) * scale
  const targetCenter = restCenter + progress * (viewport / 2 - restCenter)
  let shift = targetCenter - scaledCenter
  const scaled = width * scale
  let visualLeft = scaledCenter - scaled / 2 + shift
  if (visualLeft < pad) shift += pad - visualLeft
  visualLeft = scaledCenter - scaled / 2 + shift
  const visualRight = visualLeft + scaled
  if (visualRight > viewport - pad) shift += viewport - pad - visualRight
  return shift
}

/** Lift the scaled mark as play zoom opens. Rest stays 0; full open lifts
 * by WORDMARK_PLAY_COLORS_GAP so the extra space eases with the zoom.
 * Only the phone layout (below 48rem / 768px) takes the lift. */
export const playScaleColorsLift = (scale: number, maxScale: number, gap = WORDMARK_PLAY_COLORS_GAP, viewport = 0) => {
  if (!(viewport > 0) || !(viewport < WORDMARK_PLAY_MID_MIN)) return 0
  if (!(maxScale > 1) || !(scale > 1) || !(gap > 0)) return 0
  const open = Math.min(1, Math.max(0, (scale - 1) / (maxScale - 1)))
  return gap * open
}
