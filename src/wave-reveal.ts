/** Session latch for the stacked waveforms. They stay tucked until either
 * deck starts playing, then stay open through pause, cue, scratch and
 * track changes so the lanes do not flap mid-set. */
export const nextWavesOpen = (open: boolean, playingA: boolean, playingB: boolean) =>
  open || playingA || playingB
