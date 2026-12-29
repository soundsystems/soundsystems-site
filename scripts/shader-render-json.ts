// Pixel dump for bun test, which cannot acquire the Dawn adapter here.
// Writes raw frames under /tmp; nothing is stored in the repo.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { renderScenes } from "./shader-render.ts"

const SIZE = 160
const OUT = process.env.SHADER_OUT ?? "/tmp/sndsys-visualizer"
mkdirSync(OUT, { recursive: true })
const { frames, errors, width, height } = await renderScenes(SIZE, SIZE)
for (const [id, px] of Object.entries(frames)) writeFileSync(join(OUT, `${id}.rgba`), px)
writeFileSync(join(OUT, "manifest.json"), JSON.stringify({ width, height, errors, frames: Object.keys(frames) }))
console.log(JSON.stringify({ ok: errors.length === 0, out: OUT, frames: Object.keys(frames) }))
