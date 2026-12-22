// How fine the lake is drawn: fine pixels to a picture pixel, each way. 3 is
// nine times the pixels, 4 is sixteen.
export const DETAIL = 3
export const DETAIL_RETINA = 4 // where a CSS pixel is two screen pixels or more

// The step for this screen. `cell` is how many screen pixels one picture pixel
// takes, `most` the finest the drawing keeps up at, `evens` whether it can lay
// out a size that isn't a whole number of screen pixels, and `limit` what this
// device has been found to manage. 1 is the plain picture.
export const fit = (cell: number, dpr: number, { most, evens, limit }: { most: number; evens: boolean; limit: number }): number => {
  const cap = Math.min(most, limit)
  const want = Math.min(dpr >= 2 ? DETAIL_RETINA : DETAIL, cap)
  // No finer than the screen itself, and all of it when that is one step away.
  if (cell <= Math.min(want + 1, cap)) return Math.max(1, cell)
  if (evens) return Math.max(1, want)
  let k = want
  while (k > 1 && cell % k) k--
  return Math.max(1, k)
}
