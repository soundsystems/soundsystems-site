/** Optional per-track artist. Empty / missing stays unset (backwards compatible). */
export const ARTIST_MAX = 120

export const cleanArtist = (v: unknown): string | null => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, ARTIST_MAX) : ""
  return s || null
}
