// Volume fader travel after the clip LEDs take a band at the top of the track.
// Native range, keyboard, MIDI and WebMCP all share this 0..1 mapping: 100%
// sits at the new top stop, below the LED band.

/** Mixer volume track height in CSS pixels at a 16px root (8.5rem). */
export const VOL_TRACK_PX = 136
/** Reserved band above the cap travel so the clip LEDs stay uncovered. */
export const VOL_CLIP_BAND_PX = 13

export const volTravelPx = (trackPx = VOL_TRACK_PX, bandPx = VOL_CLIP_BAND_PX) =>
  Math.max(1, trackPx - bandPx)

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

/** Pointer Y measured down from the track top. Values in the LED band clamp to 1. */
export const volFromTrackY = (y: number, trackPx = VOL_TRACK_PX, bandPx = VOL_CLIP_BAND_PX) => {
  const travel = volTravelPx(trackPx, bandPx)
  if (!Number.isFinite(y) || !(travel > 0)) return 0
  if (y <= bandPx) return 1
  const bot = bandPx + travel
  if (y >= bot) return 0
  return (bot - y) / travel
}

/** Track Y of the cap centre for a 0..1 volume, with 100% at the new top stop. */
export const volToTrackY = (vol: number, trackPx = VOL_TRACK_PX, bandPx = VOL_CLIP_BAND_PX) => {
  const travel = volTravelPx(trackPx, bandPx)
  return bandPx + (1 - clamp01(vol)) * travel
}
