// Public playlist for the home disc. Reads the newest playlist snapshot from Vercel Blob and
// returns only what the player needs. Returns an empty list when the store has
// no playlist yet (or no Blob token), so the site just hides the player.
import type { IncomingMessage, ServerResponse } from "node:http"
import { BlobNotFoundError, head, list } from "@vercel/blob"

type Res = ServerResponse & { status(code: number): Res; json(body: unknown): void }

export type Track = {
  id: string
  title: string
  url: string
  artist?: string | null
  art?: string | null
  link?: string | null
  bpm?: number | null
  key?: string | null
  grid?: { bpm: number; offset: number; conf?: number } | null
  loudness?: { lufs: number; peak: number } | null
  sections?: unknown[] | null
  stems?: { vocals: string; drums: string } | null
}

/** Optional per-track artist. Empty / missing stays unset (backwards compatible). */
export const cleanArtist = (v: unknown): string | null => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 120) : ""
  return s || null
}

/** Public playlist row. Missing artist stays null so older snapshots still play. */
export const toPublicPlaylistTrack = (t: Track) => ({
  id: t.id,
  title: t.title,
  url: t.url,
  artist: cleanArtist(t.artist),
  art: t.art ?? null,
  link: typeof t.link === "string" && /^https:\/\/([a-z0-9-]+\.)?soundcloud\.com\//i.test(t.link) ? t.link : null,
  bpm: typeof t.bpm === "number" ? t.bpm : null,
  grid:
    t.grid && typeof t.grid.bpm === "number" && typeof t.grid.offset === "number"
      ? { bpm: t.grid.bpm, offset: t.grid.offset, conf: typeof t.grid.conf === "number" ? t.grid.conf : 1 }
      : null,
  loudness:
    t.loudness && Number.isFinite(t.loudness.lufs) && Number.isFinite(t.loudness.peak)
      ? { lufs: t.loudness.lufs, peak: t.loudness.peak }
      : null,
  sections: Array.isArray(t.sections) ? t.sections : null,
  key: typeof t.key === "string" && /^(?:[1-9]|1[0-2])[AB]$/.test(t.key) ? t.key : null,
  stems:
    t.stems && typeof t.stems.vocals === "string" && typeof t.stems.drums === "string"
      ? { vocals: t.stems.vocals, drums: t.stems.drums }
      : null
})

export default async function handler(_req: IncomingMessage, res: Res) {
  res.setHeader("Cache-Control", "public, s-maxage=10, stale-while-revalidate=20")
  res.setHeader("X-Robots-Tag", "noindex")
  try {
    if (!process.env.BLOB_READ_WRITE_TOKEN) return res.status(200).json({ tracks: [] })
    // newest immutable snapshot written by /api/admin (see writeTracks there)
    const snaps = await list({ prefix: "playlists/", limit: 1000 })
    const latest = snaps.blobs.sort((a, b) => (a.pathname < b.pathname ? 1 : -1))[0]
    let url: string
    if (latest) url = latest.url
    else {
      const h = await head("playlist.json")
      url = `${h.url}?v=${h.uploadedAt.getTime()}`
    }
    const r = await fetch(url, { cache: "no-store" })
    const data = (await r.json()) as { tracks?: Track[] }
    const tracks = (Array.isArray(data.tracks) ? data.tracks : []).map(toPublicPlaylistTrack)
    res.status(200).json({ tracks })
  } catch (e) {
    if (e instanceof BlobNotFoundError) return res.status(200).json({ tracks: [] })
    res.setHeader("Cache-Control", "no-store")
    res.status(200).json({ tracks: [] })
  }
}
