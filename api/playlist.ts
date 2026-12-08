// Public playlist for the home disc. Reads playlist.json from Vercel Blob and
// returns only what the player needs. Returns an empty list when the store has
// no playlist yet (or no Blob token), so the site just hides the player.
import type { IncomingMessage, ServerResponse } from "node:http"
import { BlobNotFoundError, head } from "@vercel/blob"

type Res = ServerResponse & { status(code: number): Res; json(body: unknown): void }

type Track = { id: string; title: string; url: string; art?: string | null }

export default async function handler(_req: IncomingMessage, res: Res) {
  res.setHeader("Cache-Control", "public, s-maxage=20, stale-while-revalidate=120")
  res.setHeader("X-Robots-Tag", "noindex")
  try {
    if (!process.env.BLOB_READ_WRITE_TOKEN) return res.status(200).json({ tracks: [] })
    const h = await head("playlist.json")
    const r = await fetch(`${h.url}?v=${h.uploadedAt.getTime()}`, { cache: "no-store" })
    const data = (await r.json()) as { tracks?: Track[] }
    const tracks = (Array.isArray(data.tracks) ? data.tracks : []).map((t) => ({
      id: t.id,
      title: t.title,
      url: t.url,
      art: t.art ?? null
    }))
    res.status(200).json({ tracks })
  } catch (e) {
    if (e instanceof BlobNotFoundError) return res.status(200).json({ tracks: [] })
    res.setHeader("Cache-Control", "no-store")
    res.status(200).json({ tracks: [] })
  }
}
