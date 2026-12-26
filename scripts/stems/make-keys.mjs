#!/usr/bin/env node
// Offline key and beat grid for the decks: analyses each playlist track with
// essentia (scripts/stems/analyze.py) and stores, through /api/admin, its key
// as a Camelot code (8A = A minor, 8B = C major) and its beat grid (exact BPM
// and first downbeat in seconds), and its loudness for the decks' auto gain
// (EBU R128 integrated loudness and true peak, with ffmpeg), and its sections
// on the beat grid (sections.py: intro, main, hook, break, drop, outro, with
// energy and drums/vocals from the stems). Nothing runs in the browser.
//
//   node scripts/stems/make-keys.mjs                 # tracks without a key or grid, print only
//   node scripts/stems/make-keys.mjs --upload        # ... and save them on the site
//   node scripts/stems/make-keys.mjs --ids a1b2,c3d4 --force --upload
//
// Needs ffmpeg and a Python with essentia (pip install essentia); point
// KEY_PYTHON at it if it is not python3. --upload reads the admin password
// from ADMIN_PASSWORD; nothing is written to the repo.
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const arg = (name, dflt) => {
  const i = process.argv.indexOf("--" + name)
  return i < 0 ? dflt : (process.argv[i + 1] ?? "")
}
const flag = (name) => process.argv.includes("--" + name)
const SITE = arg("site", "https://sndsys.co").replace(/\/$/, "")
const WORK = arg("work", join(tmpdir(), "sndsys-stems"))
const IDS = arg("ids", "").split(",").filter(Boolean)
const UPLOAD = flag("upload")
const FORCE = flag("force")
const PYTHON = process.env.KEY_PYTHON || "python3"
const ANALYZE_PY = join(dirname(fileURLToPath(import.meta.url)), "analyze.py")
const SECTIONS_PY = join(dirname(fileURLToPath(import.meta.url)), "sections.py")
const GRID_LOOSE = 0.64

// Isolated drums for beat-grid analysis: a local file, or the track's stem URL
// cached next to the mix. Empty when the track has no drums stem.
const drumsFile = async (t, dir) => {
  const ref = t.stems && typeof t.stems.drums === "string" ? t.stems.drums : ""
  if (!ref) return ""
  if (existsSync(ref)) return ref
  const local = join(dir, "drums.audio")
  if (existsSync(local)) return local
  if (!/^https?:\/\//i.test(ref)) return ""
  const res = await fetch(ref)
  if (!res.ok) return ""
  writeFileSync(local, Buffer.from(await res.arrayBuffer()))
  return local
}

let cookie = ""
const admin = async (action, body) => {
  const res = await fetch(SITE + "/api/admin?a=" + action, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", cookie },
    body: body ? JSON.stringify(body) : undefined
  })
  const set = res.headers.get("set-cookie")
  if (set) cookie = set.split(";")[0]
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(action + ": " + res.status + " " + (out.error ?? ""))
  return out
}

let tracks
if (UPLOAD) {
  const password = process.env.ADMIN_PASSWORD
  if (!password) throw new Error("set ADMIN_PASSWORD to upload")
  await admin("login", { password })
  tracks = (await admin("state")).tracks
} else {
  tracks = (await (await fetch(SITE + "/api/playlist")).json()).tracks
}
const todo = tracks.filter((t) => (IDS.length ? IDS.includes(t.id) : FORCE || !t.key || !t.grid || !t.loudness || !t.sections))
console.log(todo.length + " of " + tracks.length + " tracks")

// Loudness of what the decks play (both channels folded to mono, on both
// sides): EBU R128 integrated loudness in LUFS and true peak in dBTP.
const measureLoudness = (file) => {
  const r = spawnSync("ffmpeg", ["-nostats", "-hide_banner", "-i", file, "-af", "pan=stereo|c0=0.5*c0+0.5*c1|c1=0.5*c0+0.5*c1,ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1 << 26 })
  const log = r.stderr.slice(r.stderr.lastIndexOf("Summary:"))
  const lufs = Number(log.match(/I:\s+(-?[\d.]+) LUFS/)?.[1])
  const peak = Number(log.match(/Peak:\s+(-?[\d.]+) dBFS/)?.[1])
  if (!Number.isFinite(lufs) || !Number.isFinite(peak)) throw new Error("no loudness for " + file)
  return { lufs, peak }
}

for (const t of todo) {
  const dir = join(WORK, t.id)
  mkdirSync(dir, { recursive: true })
  const src = join(dir, "source")
  if (!existsSync(src)) writeFileSync(src, Buffer.from(await (await fetch(t.url)).arrayBuffer()))
  const update = { id: t.id }
  if (IDS.length || FORCE || !t.key || !t.grid) {
    const wav = join(dir, t.id + ".wav")
    if (!existsSync(wav)) execFileSync("ffmpeg", ["-v", "error", "-y", "-i", src, "-c:a", "pcm_s16le", wav])
    const drums = await drumsFile(t, dir)
    let drumsWav = ""
    if (drums) {
      drumsWav = join(dir, "drums.wav")
      if (!existsSync(drumsWav)) execFileSync("ffmpeg", ["-v", "error", "-y", "-i", drums, "-c:a", "pcm_s16le", drumsWav])
    }
    const analyzeArgs = drumsWav ? [ANALYZE_PY, wav, drumsWav] : [ANALYZE_PY, wav]
    const r = JSON.parse(execFileSync(PYTHON, analyzeArgs, { stdio: ["ignore", "pipe", "inherit"] }).toString().trim().split("\n").pop())
    const low = r.agree < 0.67 ? "  (low agreement, worth a listen)" : ""
    const others = r.votes.filter((v) => v.camelot !== r.camelot).map((v) => v.profile + " " + v.camelot)
    console.log("  " + t.id + "  " + r.camelot.padStart(3) + "  " + r.key.padEnd(9) + " agree " + r.agree + " conf " + r.confidence + (others.length ? "  [" + others.join(", ") + "]" : "") + "  " + t.title + low)
    const g = r.grid
    const from = g.source ? " from " + g.source : ""
    console.log("        grid " + g.bpm + " BPM, downbeat at " + g.offset + "s, conf " + g.conf + from + (g.conf < GRID_LOOSE ? " (loose, worth a check)" : "") + ", downbeat margin " + g.downbeat)
    update.key = r.camelot
    update.grid = { bpm: g.bpm, offset: g.offset, conf: g.conf }
  }
  // Sections on the beat grid (sections.py), with the stems when the track has them.
  const grid = update.grid ?? t.grid
  if (grid && (IDS.length || FORCE || !t.sections)) {
    const wav = join(dir, t.id + ".wav")
    if (!existsSync(wav)) execFileSync("ffmpeg", ["-v", "error", "-y", "-i", src, "-c:a", "pcm_s16le", wav])
    const args = [SECTIONS_PY, wav, "--bpm", String(grid.bpm), "--offset", String(grid.offset)]
    if (t.stems?.vocals && t.stems?.drums) {
      for (const [k, u] of [["--vocals", t.stems.vocals], ["--drums", t.stems.drums]]) {
        const f = join(dir, k.slice(2) + ".audio")
        if (!existsSync(f)) writeFileSync(f, Buffer.from(await (await fetch(u)).arrayBuffer()))
        args.push(k, f)
      }
    }
    const s = JSON.parse(execFileSync(PYTHON, args, { stdio: ["ignore", "pipe", "inherit"] }).toString().trim().split("\n").pop())
    update.sections = s.sections
    console.log("        sections " + s.sections.map((x) => x.start + "-" + x.end + " " + x.label + " " + x.energy + (x.drums === false ? " nodrums" : "") + (x.vocals ? " voc" : "")).join(" | "))
  }
  const l = measureLoudness(src)
  console.log("  " + t.id + "  loudness " + l.lufs + " LUFS, true peak " + l.peak + " dBTP  " + t.title)
  update.loudness = l
  if (UPLOAD) await admin("update", update)
}
