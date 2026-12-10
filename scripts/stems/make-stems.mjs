#!/usr/bin/env node
// Offline stems for the decks: separates each playlist track with Demucs
// (htdemucs) and encodes mono vocals and drums MP3s that line up with the
// track sample for sample in every browser. Optionally uploads them to Blob
// through /api/admin and attaches them to the track (stems/<id>/...).
//
//   node scripts/stems/make-stems.mjs                  # tracks without stems, files only
//   node scripts/stems/make-stems.mjs --upload         # ... and attach them on the site
//   node scripts/stems/make-stems.mjs --ids a1b2,c3d4 --upload
//
// Needs ffmpeg/ffprobe and demucs on PATH (or DEMUCS=/path/to/demucs).
// --upload reads the admin password from ADMIN_PASSWORD; nothing is written to the repo.
// Why MP3 at the track's own rate: WebKit's decodeAudioData keeps the MP3
// encoder delay (Chromium trims it), so stems must carry the same delay as the
// track. A LAME MP3 at the same sample rate does; Opus, AAC or a different
// rate drift by ~25 ms in one browser or the other.
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { upload } from "@vercel/blob/client"

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`)
  return i < 0 ? dflt : (process.argv[i + 1] ?? "")
}
const flag = (name) => process.argv.includes(`--${name}`)
const SITE = arg("site", "https://sndsys.co").replace(/\/$/, "")
const WORK = arg("work", join(tmpdir(), "sndsys-stems"))
const IDS = arg("ids", "").split(",").filter(Boolean)
const UPLOAD = flag("upload")
const FORCE = flag("force")
const BITRATE = arg("bitrate", "64k")
const DEMUCS = process.env.DEMUCS || "demucs"

const run = (cmd, args) => execFileSync(cmd, args, { stdio: ["ignore", "pipe", "inherit"] }).toString()

let cookie = ""
const admin = async (action, body) => {
  const res = await fetch(`${SITE}/api/admin?a=${action}`, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", cookie },
    body: body ? JSON.stringify(body) : undefined
  })
  const set = res.headers.get("set-cookie")
  if (set) cookie = set.split(";")[0]
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`${action}: ${res.status} ${out.error ?? ""}`)
  return out
}

let tracks
if (UPLOAD) {
  const password = process.env.ADMIN_PASSWORD
  if (!password) throw new Error("set ADMIN_PASSWORD to upload")
  await admin("login", { password })
  tracks = (await admin("state")).tracks
} else {
  tracks = (await (await fetch(`${SITE}/api/playlist`)).json()).tracks
}
const todo = tracks.filter((t) => (IDS.length ? IDS.includes(t.id) : FORCE || !t.stems))
console.log(`${todo.length} of ${tracks.length} tracks`)

for (const t of todo) {
  const dir = join(WORK, t.id)
  mkdirSync(dir, { recursive: true })
  const src = join(dir, "source")
  if (!existsSync(src)) writeFileSync(src, Buffer.from(await (await fetch(t.url)).arrayBuffer()))
  const probe = run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,sample_rate", "-of", "csv=p=0", src]).trim()
  const [codec, rate] = probe.split("\n")[0].split(",")
  if (codec !== "mp3") console.warn(`  ${t.id}: source is ${codec}, stems may be offset in WebKit (re-upload the track as MP3)`)
  const wav = join(dir, `${t.id}.wav`)
  if (!existsSync(wav)) run("ffmpeg", ["-v", "error", "-y", "-i", src, "-c:a", "pcm_s16le", wav])
  const sep = join(WORK, "sep", "htdemucs", t.id)
  if (!existsSync(join(sep, "drums.wav"))) {
    console.log(`  ${t.id}: separating "${t.title}"`)
    execFileSync(DEMUCS, ["-n", "htdemucs", "-o", join(WORK, "sep"), wav], { stdio: "inherit" })
  }
  const files = {}
  for (const stem of ["vocals", "drums"]) {
    const out = join(dir, `${stem}.mp3`)
    run("ffmpeg", ["-v", "error", "-y", "-i", join(sep, `${stem}.wav`), "-ac", "1", "-ar", rate, "-c:a", "libmp3lame", "-b:a", BITRATE, out])
    files[stem] = out
  }
  console.log(`  ${t.id}: ${dir}/{vocals,drums}.mp3`)
  if (!UPLOAD) continue
  const urls = {}
  for (const [stem, file] of Object.entries(files)) {
    const blob = await upload(`stems/${t.id}/${stem}.mp3`, readFileSync(file), {
      access: "public",
      contentType: "audio/mpeg",
      handleUploadUrl: `${SITE}/api/admin?a=upload`,
      clientPayload: "stem",
      headers: { cookie }
    })
    urls[stem] = blob.url
  }
  await admin("update", { id: t.id, stems: urls })
  console.log(`  ${t.id}: attached`)
}
