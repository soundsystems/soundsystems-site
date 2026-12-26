// Mini CMS API for /admin. One function, dispatched by ?a=<action>:
//   login, logout, state (GET), upload (Vercel Blob client-upload token),
//   add, update, reorder, delete. Stems (vocals and drums, made offline by
//   scripts/stems) are attached with update { id, stems }, the Camelot key
//   (scripts/stems/make-keys.mjs) with update { id, key }.
// Everything except login is checked against a signed, HttpOnly session cookie.
// Files and playlist.json live in Vercel Blob; the browser uploads audio
// straight to Blob (the function body limit is only 4.5MB).
import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { IncomingMessage, ServerResponse } from "node:http"
import { BlobNotFoundError, del, head, list, put } from "@vercel/blob"
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client"

type Req = IncomingMessage & {
  body?: unknown
  query: Record<string, string | string[] | undefined>
}
type Res = ServerResponse & { status(code: number): Res; json(body: unknown): void }

type Track = {
  id: string
  title: string
  url: string
  pathname: string
  size: number
  type: string
  artist?: string | null
  art?: string | null
  artPathname?: string | null
  bpm?: number | null
  /** Camelot key, e.g. 8A (A minor) or 8B (C major). */
  key?: string | null
  /** Beat grid: exact BPM and the first downbeat in seconds (make-keys.mjs). */
  grid?: Grid | null
  /** Integrated loudness (EBU R128) and true peak of the mono fold the decks play (make-keys.mjs). */
  loudness?: Loudness | null
  /** Sections on the beat grid (make-keys.mjs, sections.py). */
  sections?: Section[] | null
  stems?: Stems | null
  addedAt: number
}
type Section = { start: number; end: number; label: string; db: number; energy: number; drums?: boolean; vocals?: boolean }
const SECTION_LABELS = new Set(["intro", "main", "hook", "verse", "break", "drop", "outro"])
type Loudness = { lufs: number; peak: number }
type Stems = { vocals: string; drums: string }
type Grid = { bpm: number; offset: number; conf: number }

const MB = 1024 * 1024
const MAX_AUDIO = 15 * MB
const MAX_ART = 2 * MB
const MAX_STEM = 8 * MB
const MAX_TRACKS = 50
const CAMELOT = /^(?:[1-9]|1[0-2])[AB]$/
const SESSION_SECONDS = 12 * 60 * 60
const COOKIE = "ss_admin"
const PLAYLIST = "playlist.json"
const AUDIO_TYPES = [
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/x-m4a",
  "audio/m4a",
  "audio/aac",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/ogg"
]
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"]
const BLOB_HOST = /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\//i

class HttpError extends Error {
  status: number
  headers: Record<string, string>
  constructor(status: number, message: string, headers: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.headers = headers
  }
}

const sha256 = (s: string) => createHash("sha256").update(s).digest()
const secret = () => {
  const p = process.env.ADMIN_PASSWORD
  if (!p) throw new HttpError(503, "admin is not configured")
  return p
}
const safeEqual = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b)

const sign = (exp: number) =>
  `${exp}.${createHmac("sha256", sha256("ss-admin-session-v1|" + secret())).update(String(exp)).digest("hex")}`

const readCookie = (req: Req, name: string) => {
  const raw = req.headers.cookie ?? ""
  for (const part of raw.split(";")) {
    const i = part.indexOf("=")
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim())
  }
  return null
}

const isAuthed = (req: Req) => {
  const v = readCookie(req, COOKIE)
  if (!v) return false
  const [expStr] = v.split(".")
  const exp = Number(expStr)
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return false
  return safeEqual(Buffer.from(v), Buffer.from(sign(exp)))
}

const requireAuth = (req: Req) => {
  if (!isAuthed(req)) throw new HttpError(401, "unauthorized")
}

// Same-origin JSON only: SameSite=Strict already blocks cross-site cookies;
// this also rejects cross-origin and form-style posts.
const requireSameOrigin = (req: Req) => {
  const origin = req.headers.origin
  if (origin) {
    let host = ""
    try {
      host = new URL(origin).host
    } catch {}
    if (host !== req.headers.host) throw new HttpError(403, "bad origin")
  }
}
const requireJson = (req: Req) => {
  if (!String(req.headers["content-type"] ?? "").includes("application/json")) {
    throw new HttpError(415, "expected json")
  }
}

// ---- login rate limit: 5 failures / 15 min per client, 30 overall ----------

const WINDOW_MS = 15 * 60 * 1000
const LIMIT_CLIENT = 5
const LIMIT_GLOBAL = 30
const memFails = new Map<string, number[]>()

const clientKey = (req: Req) => {
  const fwd = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim()
  const ip = String(req.headers["x-real-ip"] ?? fwd ?? req.socket.remoteAddress ?? "unknown")
  return createHash("sha256").update("rl|" + ip + "|" + secret()).digest("hex").slice(0, 24)
}

const rlRead = async (key: string): Promise<number[]> => {
  const now = Date.now()
  let fails = memFails.get(key) ?? []
  try {
    const h = await head(`_rl/${key}.json`)
    const r = await fetch(`${h.url}?v=${h.uploadedAt.getTime()}`, { cache: "no-store" })
    const stored = ((await r.json()) as { fails?: number[] }).fails ?? []
    fails = stored.length > fails.length ? stored : fails
  } catch {}
  return fails.filter((t) => now - t < WINDOW_MS)
}
const rlWrite = async (key: string, fails: number[]) => {
  memFails.set(key, fails)
  try {
    await put(`_rl/${key}.json`, JSON.stringify({ fails }), {
      access: "public",
      allowOverwrite: true,
      addRandomSuffix: false,
      contentType: "application/json",
      cacheControlMaxAge: 60
    })
  } catch {}
}

const login = async (req: Req, res: Res) => {
  const body = (req.body ?? {}) as { password?: unknown }
  const pass = secret()
  const ck = clientKey(req)
  const [mine, all] = await Promise.all([rlRead(ck), rlRead("global")])
  if (mine.length >= LIMIT_CLIENT || all.length >= LIMIT_GLOBAL) {
    const oldest = Math.min(...(mine.length >= LIMIT_CLIENT ? mine : all))
    const wait = Math.max(1, Math.ceil((oldest + WINDOW_MS - Date.now()) / 1000))
    throw new HttpError(429, "too many attempts, try again later", { "Retry-After": String(wait) })
  }
  const given = typeof body.password === "string" ? body.password.slice(0, 200) : ""
  if (!safeEqual(sha256(given), sha256(pass))) {
    const now = Date.now()
    await Promise.all([rlWrite(ck, [...mine, now]), rlWrite("global", [...all, now])])
    await new Promise((r) => setTimeout(r, 400))
    throw new HttpError(401, "wrong password")
  }
  const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS
  res.setHeader(
    "Set-Cookie",
    `${COOKIE}=${sign(exp)}; Max-Age=${SESSION_SECONDS}; Path=/; HttpOnly; Secure; SameSite=Strict`
  )
  return { ok: true }
}

// ---- playlist storage -------------------------------------------------------

// Each save writes a new immutable snapshot (playlists/<time>-<rand>.json) and
// readers pick the newest one from list(). Overwriting one fixed pathname is
// eventually consistent (head/CDN can serve the previous copy for a while), which
// made quick edits in a row lose each other's changes.
const SNAP_PREFIX = "playlists/"
const KEEP_SNAPSHOTS = 5

const listSnapshots = async () => {
  const out: { pathname: string; url: string }[] = []
  let cursor: string | undefined
  do {
    const page = await list({ prefix: SNAP_PREFIX, limit: 1000, ...(cursor ? { cursor } : {}) })
    out.push(...page.blobs.map((b) => ({ pathname: b.pathname, url: b.url })))
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
  return out.sort((a, b) => (a.pathname < b.pathname ? 1 : -1))
}

const readTracks = async (): Promise<Track[]> => {
  try {
    const [latest] = await listSnapshots()
    let url: string
    if (latest) url = latest.url
    else {
      const h = await head(PLAYLIST) // legacy single-file playlist
      url = `${h.url}?v=${h.uploadedAt.getTime()}`
    }
    const r = await fetch(url, { cache: "no-store" })
    if (!r.ok) throw new Error("read failed")
    const data = (await r.json()) as { tracks?: Track[] }
    return Array.isArray(data.tracks) ? data.tracks : []
  } catch (e) {
    if (e instanceof BlobNotFoundError) return []
    throw new HttpError(502, "could not read the playlist")
  }
}

const writeTracks = async (tracks: Track[]) => {
  const stamp = String(Date.now()).padStart(15, "0")
  const rand = Math.random().toString(36).slice(2, 8)
  await put(`${SNAP_PREFIX}${stamp}-${rand}.json`, JSON.stringify({ version: 1, updatedAt: Date.now(), tracks }), {
    access: "public",
    addRandomSuffix: false,
    contentType: "application/json",
    cacheControlMaxAge: 31536000
  })
  // prune old snapshots and the legacy file; failures here are harmless
  try {
    const old = (await listSnapshots()).slice(KEEP_SNAPSHOTS).map((b) => b.url)
    if (old.length) await del(old)
    await del(PLAYLIST).catch(() => {})
  } catch {}
}

export const publicView = (t: Track) => ({
  id: t.id,
  title: t.title,
  url: t.url,
  artist: cleanArtist(t.artist),
  art: t.art ?? null,
  bpm: t.bpm ?? null,
  key: t.key ?? null,
  grid: t.grid ?? null,
  loudness: t.loudness ?? null,
  sections: t.sections ?? null,
  stems: t.stems ?? null,
  size: t.size,
  type: t.type,
  addedAt: t.addedAt
})

const cleanTitle = (v: unknown, fallback: string) => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 120) : ""
  return s || fallback
}

/** Optional per-track artist. Empty / missing stays unset (backwards compatible). */
const cleanArtist = (v: unknown): string | null => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 120) : ""
  return s || null
}

const checkBlob = async (url: unknown, kind: "audio" | "art" | "stem") => {
  if (typeof url !== "string" || !BLOB_HOST.test(url)) throw new HttpError(400, "bad file url")
  const meta = await head(url).catch(() => null)
  if (!meta) throw new HttpError(400, "file not found")
  const okType = (kind === "art" ? IMAGE_TYPES : AUDIO_TYPES).includes(meta.contentType.split(";")[0])
  const max = kind === "audio" ? MAX_AUDIO : kind === "stem" ? MAX_STEM : MAX_ART
  const okPath = kind !== "stem" || meta.pathname.startsWith("stems/")
  if (!okType || !okPath || meta.size > max || meta.size === 0) {
    await del(url).catch(() => {})
    throw new HttpError(
      400,
      kind === "audio" ? "audio only, 15MB max" : kind === "stem" ? "stems: audio under stems/, 8MB max" : "image only (jpg, png, webp), 2MB max"
    )
  }
  return meta
}
const stemUrls = (t: Track) => (t.stems ? [t.stems.vocals, t.stems.drums] : [])

const delQuiet = (urls: Array<string | null | undefined>) => {
  const list = urls.filter((u): u is string => !!u && BLOB_HOST.test(u))
  return list.length ? del(list).catch(() => {}) : Promise.resolve()
}

const baseName = (pathname: string) =>
  decodeURIComponent(pathname.split("/").pop() ?? "")
    .replace(/\.[a-z0-9]{2,4}$/i, "")
    .replace(/-[A-Za-z0-9]{20,}$/, "")
    .replace(/[_-]+/g, " ")

// ---- operator changelog -----------------------------------------------------

// CMS_CHANGELOG.json is the operator history (see .agents/skills/simple-changelogs-web-cms).
// It is deliberately NOT bundled into any client file: it is read here, after
// the session check, and shipped with this function via vercel.json includeFiles.
type CmsEntry = {
  id: string
  date: string
  version?: string
  kind: "release" | "backfill"
  title: string
  summary: string
  changes: string[]
}

const readCmsChangelog = (): { title: string; entries: CmsEntry[] } => {
  let data: unknown
  try {
    data = JSON.parse(readFileSync(join(process.cwd(), "CMS_CHANGELOG.json"), "utf8"))
  } catch {
    throw new HttpError(500, "changelog unavailable")
  }
  const d = data as { schemaVersion?: unknown; title?: unknown; entries?: unknown }
  if (d.schemaVersion !== 1 || typeof d.title !== "string" || !Array.isArray(d.entries)) {
    throw new HttpError(500, "changelog is malformed")
  }
  const entries: CmsEntry[] = []
  for (const raw of d.entries as Record<string, unknown>[]) {
    const ok =
      typeof raw?.id === "string" &&
      typeof raw.date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(raw.date) &&
      (raw.kind === "release" || raw.kind === "backfill") &&
      typeof raw.title === "string" &&
      typeof raw.summary === "string" &&
      Array.isArray(raw.changes) &&
      raw.changes.every((c) => typeof c === "string")
    if (!ok) throw new HttpError(500, "changelog is malformed")
    entries.push(raw as unknown as CmsEntry)
  }
  return { title: d.title, entries }
}

// ---- handler ---------------------------------------------------------------

export default async function handler(req: Req, res: Res) {
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("X-Robots-Tag", "noindex, nofollow")
  try {
    const action = String(req.query.a ?? "")
    const method = req.method ?? "GET"
    if (method === "GET" && action === "changelog") {
      requireAuth(req)
      return res.status(200).json(readCmsChangelog())
    }
    if (method === "GET" && action === "state") {
      requireAuth(req)
      return res.status(200).json({ tracks: (await readTracks()).map(publicView) })
    }
    if (method !== "POST") throw new HttpError(405, "method not allowed")
    requireSameOrigin(req)
    requireJson(req)

    if (action === "login") return res.status(200).json(await login(req, res))
    if (action === "logout") {
      res.setHeader("Set-Cookie", `${COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict`)
      return res.status(200).json({ ok: true })
    }

    requireAuth(req)
    const body = (req.body ?? {}) as Record<string, unknown>

    if (action === "upload") {
      const out = await handleUpload({
        body: body as unknown as HandleUploadBody,
        request: req,
        onBeforeGenerateToken: async (pathname, clientPayload) => {
          const kind = clientPayload === "art" ? "art" : clientPayload === "stem" ? "stems" : "audio"
          if (!pathname.startsWith(kind + "/") || pathname.includes("..") || pathname.length > 200) {
            throw new Error("bad path")
          }
          return {
            allowedContentTypes: kind === "art" ? IMAGE_TYPES : AUDIO_TYPES,
            maximumSizeInBytes: kind === "art" ? MAX_ART : kind === "stems" ? MAX_STEM : MAX_AUDIO,
            addRandomSuffix: true,
            validUntil: Date.now() + 10 * 60 * 1000
          }
        }
      })
      return res.status(200).json(out)
    }

    const tracks = await readTracks()

    if (action === "add") {
      if (tracks.length >= MAX_TRACKS) throw new HttpError(400, "playlist is full")
      const meta = await checkBlob(body.url, "audio")
      const artist = cleanArtist(body.artist)
      const track: Track = {
        id: Math.random().toString(16).slice(2, 10),
        title: cleanTitle(body.title, baseName(meta.pathname) || "untitled"),
        url: meta.url,
        pathname: meta.pathname,
        size: meta.size,
        type: meta.contentType,
        art: null,
        artPathname: null,
        addedAt: Date.now()
      }
      if (artist) track.artist = artist
      tracks.push(track)
      await writeTracks(tracks)
    } else if (action === "update") {
      const t = tracks.find((x) => x.id === body.id)
      if (!t) throw new HttpError(404, "no such track")
      if ("title" in body) t.title = cleanTitle(body.title, t.title)
      if ("artist" in body) t.artist = cleanArtist(body.artist)
      if ("bpm" in body) {
        const v = body.bpm
        if (v === null || v === "") t.bpm = null
        else {
          const n = Math.round(Number(v) * 100) / 100
          if (!Number.isFinite(n) || n < 40 || n > 250) throw new HttpError(400, "bpm must be 40 to 250")
          t.bpm = n
        }
      }
      if ("key" in body) {
        const v = body.key
        if (v === null || v === "") t.key = null
        else {
          const k = String(v).trim().toUpperCase()
          if (!CAMELOT.test(k)) throw new HttpError(400, "key must be a Camelot code, 1A to 12B")
          t.key = k
        }
      }
      if ("grid" in body) {
        const v = body.grid as Partial<Grid> | null
        if (v === null) t.grid = null
        else {
          const bpm = Number(v?.bpm)
          const offset = Number(v?.offset)
          const conf = v?.conf === undefined ? 1 : Number(v.conf)
          if (!Number.isFinite(bpm) || bpm < 40 || bpm > 250) throw new HttpError(400, "grid bpm must be 40 to 250")
          if (!Number.isFinite(offset) || offset < 0 || offset > (4 * 60) / bpm) throw new HttpError(400, "grid offset must be within the first bar")
          if (!Number.isFinite(conf) || conf < 0 || conf > 1) throw new HttpError(400, "grid conf must be 0 to 1")
          t.grid = { bpm: Math.round(bpm * 1000) / 1000, offset: Math.round(offset * 10000) / 10000, conf: Math.round(conf * 100) / 100 }
        }
      }
      if ("loudness" in body) {
        const v = body.loudness as Partial<Loudness> | null
        if (v === null) t.loudness = null
        else {
          const lufs = Number(v?.lufs)
          const peak = Number(v?.peak)
          if (!Number.isFinite(lufs) || lufs < -60 || lufs > 0) throw new HttpError(400, "loudness lufs must be -60 to 0")
          if (!Number.isFinite(peak) || peak < -60 || peak > 6) throw new HttpError(400, "loudness peak must be -60 to 6 dBTP")
          t.loudness = { lufs: Math.round(lufs * 10) / 10, peak: Math.round(peak * 10) / 10 }
        }
      }
      if ("sections" in body) {
        const v = body.sections as Partial<Section>[] | null
        if (v === null) t.sections = null
        else {
          if (!Array.isArray(v) || v.length > 64) throw new HttpError(400, "sections must be a list of up to 64")
          let prev = 0
          t.sections = v.map((s) => {
            const start = Number(s?.start)
            const end = Number(s?.end)
            const label = String(s?.label ?? "")
            const db = Number(s?.db)
            const energy = Number(s?.energy)
            if (!Number.isInteger(start) || !Number.isInteger(end) || start < prev || end <= start || end > 2000) throw new HttpError(400, "section bars must be whole, in order, start < end")
            if (!SECTION_LABELS.has(label)) throw new HttpError(400, "section label must be intro, main, hook, verse, break, drop or outro")
            if (!Number.isFinite(db) || db < -80 || db > 12) throw new HttpError(400, "section db must be -80 to 12")
            if (!Number.isFinite(energy) || energy < 0 || energy > 1) throw new HttpError(400, "section energy must be 0 to 1")
            prev = end
            const out: Section = { start, end, label, db: Math.round(db * 10) / 10, energy: Math.round(energy * 100) / 100 }
            if (typeof s?.drums === "boolean") out.drums = s.drums
            if (typeof s?.vocals === "boolean") out.vocals = s.vocals
            return out
          })
        }
      }
      if ("stems" in body) {
        const old = stemUrls(t)
        const v = body.stems as Partial<Stems> | null
        if (v === null) t.stems = null
        else {
          const [vocals, drums] = await Promise.all([checkBlob(v?.vocals, "stem"), checkBlob(v?.drums, "stem")])
          t.stems = { vocals: vocals.url, drums: drums.url }
        }
        await delQuiet(old.filter((u) => u !== t.stems?.vocals && u !== t.stems?.drums))
      }
      if ("art" in body) {
        const old = t.art
        if (body.art === null) {
          t.art = null
          t.artPathname = null
          await delQuiet([old])
        } else {
          const meta = await checkBlob(body.art, "art")
          t.art = meta.url
          t.artPathname = meta.pathname
          if (old && old !== meta.url) await delQuiet([old])
        }
      }
      await writeTracks(tracks)
    } else if (action === "reorder") {
      const ids = Array.isArray(body.ids) ? (body.ids as unknown[]) : []
      const byId = new Map(tracks.map((t) => [t.id, t]))
      if (ids.length !== tracks.length || !ids.every((i) => typeof i === "string" && byId.has(i))) {
        throw new HttpError(400, "bad order")
      }
      const next = (ids as string[]).map((i) => byId.get(i)!)
      if (new Set(ids).size !== ids.length) throw new HttpError(400, "bad order")
      tracks.splice(0, tracks.length, ...next)
      await writeTracks(tracks)
    } else if (action === "gc") {
      // Remove uploaded files no track points at (failed or abandoned uploads).
      // Files younger than an hour are left alone in case an upload is mid-flight.
      const used = new Set(tracks.flatMap((t) => [t.url, t.art ?? "", ...stemUrls(t)]).filter(Boolean))
      const cutoff = Date.now() - 60 * 60 * 1000
      const orphans: string[] = []
      for (const prefix of ["audio/", "art/", "stems/"]) {
        let cursor: string | undefined
        do {
          const page = await list({ prefix, limit: 1000, ...(cursor ? { cursor } : {}) })
          for (const b of page.blobs) {
            if (!used.has(b.url) && b.uploadedAt.getTime() < cutoff) orphans.push(b.url)
          }
          cursor = page.hasMore ? page.cursor : undefined
        } while (cursor)
      }
      if (orphans.length) await del(orphans)
      return res.status(200).json({ tracks: tracks.map(publicView), removed: orphans.length })
    } else if (action === "delete") {
      const i = tracks.findIndex((x) => x.id === body.id)
      if (i < 0) throw new HttpError(404, "no such track")
      const [gone] = tracks.splice(i, 1)
      await writeTracks(tracks)
      await delQuiet([gone.url, gone.art, ...stemUrls(gone)])
    } else {
      throw new HttpError(404, "unknown action")
    }
    return res.status(200).json({ tracks: tracks.map(publicView) })
  } catch (e) {
    if (e instanceof HttpError) {
      for (const [k, v] of Object.entries(e.headers)) res.setHeader(k, v)
      return res.status(e.status).json({ error: e.message })
    }
    return res.status(400).json({ error: e instanceof Error ? e.message : "request failed" })
  }
}
