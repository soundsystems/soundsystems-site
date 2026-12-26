import assert from "node:assert/strict"
import { test } from "node:test"
import { publicView } from "../api/admin.ts"
import { toPublicPlaylistTrack } from "../api/playlist.ts"
import { cleanArtist } from "../api/track-artist.ts"
import { parseAudioTags } from "../src/audio-tags.ts"
import { mediaSessionMeta } from "../src/media-session-meta.ts"

const SITE = "sound systems"

test("mediaSessionMeta uses an explicit track artist", () => {
  const meta = mediaSessionMeta({ title: "Night Drive", artist: "  Ada Lovelace  " })
  assert.equal(meta.artist, "Ada Lovelace")
  assert.equal(meta.title, "Night Drive")
  assert.equal(meta.album, "sndsys.co")
  assert.notEqual(meta.artist, SITE)
})

test("mediaSessionMeta falls back to an Artist - Title prefix", () => {
  const meta = mediaSessionMeta({ title: "Burial - Archangel" })
  assert.equal(meta.artist, "Burial")
  assert.equal(meta.title, "Archangel")
  assert.equal(meta.album, "sndsys.co")
  assert.notEqual(meta.artist, SITE)
})

test("mediaSessionMeta splits Artist - Title only once", () => {
  const meta = mediaSessionMeta({ title: "Artist - Track - Remix" })
  assert.equal(meta.artist, "Artist")
  assert.equal(meta.title, "Track - Remix")
})

test("mediaSessionMeta with no artist never returns the site name", () => {
  const meta = mediaSessionMeta({ title: "Untitled Demo" })
  assert.equal(meta.artist, "")
  assert.equal(meta.title, "Untitled Demo")
  assert.notEqual(meta.artist, SITE)
  assert.equal(JSON.stringify(meta).includes(SITE), false)
})

test("mediaSessionMeta ignores a blank artist and still avoids the site name", () => {
  const meta = mediaSessionMeta({ title: "Plain Title", artist: "   " })
  assert.equal(meta.artist, "")
  assert.notEqual(meta.artist, SITE)
})

test("explicit artist wins over an Artist - Title prefix", () => {
  const meta = mediaSessionMeta({ title: "Wrong - Name", artist: "Real Artist" })
  assert.equal(meta.artist, "Real Artist")
  assert.equal(meta.title, "Wrong - Name")
})

test("cleanArtist trims and drops empty values", () => {
  assert.equal(cleanArtist("  Four Tet  "), "Four Tet")
  assert.equal(cleanArtist(""), null)
  assert.equal(cleanArtist("   "), null)
  assert.equal(cleanArtist(undefined), null)
  assert.equal(cleanArtist(null), null)
})

test("playlist API serialization keeps a track artist and stays compatible without one", () => {
  const withArtist = toPublicPlaylistTrack({
    id: "a1",
    title: "Roygbiv",
    url: "https://example.public.blob.vercel-storage.com/audio/a.mp3",
    artist: "  Boards of Canada  "
  })
  assert.equal(withArtist.artist, "Boards of Canada")
  assert.equal(withArtist.title, "Roygbiv")

  const missing = toPublicPlaylistTrack({
    id: "a2",
    title: "Old Track",
    url: "https://example.public.blob.vercel-storage.com/audio/b.mp3"
  })
  assert.equal(missing.artist, null)
  assert.equal(missing.title, "Old Track")
})

test("admin publicView serializes artist and leaves older tracks unset", () => {
  const base = {
    id: "t1",
    title: "Xtal",
    url: "https://example.public.blob.vercel-storage.com/audio/x.mp3",
    pathname: "audio/x.mp3",
    size: 1000,
    type: "audio/mpeg",
    addedAt: 1
  }
  assert.equal(publicView({ ...base, artist: " Aphex Twin " }).artist, "Aphex Twin")
  assert.equal(publicView(base).artist, null)
  assert.equal(publicView({ ...base, artist: "" }).artist, null)
})

const synchsafe = (n: number) => [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]

const id3v23 = (title: string, artist: string) => {
  const frame = (id: string, text: string) => {
    const body = Buffer.concat([Buffer.from([0]), Buffer.from(text, "latin1")])
    const head = Buffer.alloc(10)
    head.write(id, 0, 4, "ascii")
    head.writeUInt32BE(body.length, 4)
    return Buffer.concat([head, body])
  }
  const frames = Buffer.concat([frame("TIT2", title), frame("TPE1", artist)])
  const header = Buffer.alloc(10)
  header.write("ID3", 0, 3, "ascii")
  header[3] = 3
  header[4] = 0
  header[5] = 0
  const size = synchsafe(frames.length)
  header[6] = size[0]!
  header[7] = size[1]!
  header[8] = size[2]!
  header[9] = size[3]!
  return new Uint8Array(Buffer.concat([header, frames]))
}

test("parseAudioTags reads ID3v2 title and artist", () => {
  const tags = parseAudioTags(id3v23("Windowlicker", "Aphex Twin"))
  assert.equal(tags.title, "Windowlicker")
  assert.equal(tags.artist, "Aphex Twin")
})
