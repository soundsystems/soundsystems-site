import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { get } from "node:http"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { LIM_CEIL } from "../src/master-color.ts"
import { TRIM_DB_MAX } from "../src/trim.ts"
import { runTrimPlaybackChecks, type ClickReport } from "./trim-playback-page.ts"

const chromeBin = () => process.env.CHROME_PATH || "google-chrome"

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer()
    s.listen(0, "localhost", () => {
      const addr = s.address()
      s.close(() => {
        if (addr && typeof addr === "object") resolve(addr.port)
        else reject(new Error("no free port"))
      })
    })
    s.on("error", reject)
  })

const getJson = (port: number, path: string) =>
  new Promise<unknown>((resolve, reject) => {
    get({ hostname: "localhost", port, path }, (res) => {
      let body = ""
      res.on("data", (chunk) => {
        body += String(chunk)
      })
      res.on("end", () => {
        try {
          resolve(JSON.parse(body))
        } catch (err) {
          reject(err)
        }
      })
    }).on("error", reject)
  })

const waitFor = async (fn: () => Promise<boolean>, ms: number) => {
  const started = Date.now()
  while (Date.now() - started < ms) {
    if (await fn()) return
    await Bun.sleep(50)
  }
  throw new Error("timed out waiting for chrome")
}

const runInChrome = async (): Promise<ClickReport> => {
  const dir = mkdtempSync(join(tmpdir(), "trim-playback-"))
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "trim-playback-page.ts")],
    outdir: dir,
    target: "browser",
    format: "iife"
  })
  assert.equal(built.success, true, built.logs.map(String).join("\n"))
  const js = await Bun.file(join(dir, "trim-playback-page.js")).text()
  const page = join(dir, "index.html")
  writeFileSync(page, `<!doctype html><pre id="out">pending</pre><script>${js}</script>`)
  const port = await freePort()
  const proc = spawn(
    chromeBin(),
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${join(dir, "chrome")}`,
      "about:blank"
    ],
    { stdio: ["ignore", "ignore", "ignore"] }
  )
  try {
    await waitFor(async () => {
      try {
        const pages = await getJson(port, "/json/list")
        return Array.isArray(pages)
      } catch {
        return false
      }
    }, 8000)
    const pages = (await getJson(port, "/json/list")) as {
      type: string
      webSocketDebuggerUrl: string
    }[]
    const target = pages.find((p) => p.type === "page")
    assert.ok(target, "chrome page target missing")
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener("open", () => resolve())
      ws.addEventListener("error", () => reject(new Error("chrome websocket failed")))
    })
    let nextId = 1
    const pending = new Map<number, (v: unknown) => void>()
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data)) as { id?: number; result?: unknown }
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)!(msg.result)
        pending.delete(msg.id)
      }
    })
    const send = (method: string, params: Record<string, unknown> = {}) =>
      new Promise<unknown>((resolve) => {
        const id = nextId++
        pending.set(id, resolve)
        ws.send(JSON.stringify({ id, method, params }))
      })
    await send("Page.enable")
    await send("Page.navigate", { url: `file://${page}` })
    let text = "pending"
    await waitFor(async () => {
      const result = (await send("Runtime.evaluate", {
        expression: "document.getElementById('out') && document.getElementById('out').textContent",
        returnByValue: true
      })) as { result?: { value?: string } }
      text = result.result?.value ?? "pending"
      return text !== "pending" && text !== ""
    }, 15000)
    ws.close()
    const parsed = JSON.parse(text) as { ok: boolean; report?: ClickReport; err?: string }
    assert.equal(parsed.ok, true, parsed.err ?? text)
    assert.ok(parsed.report)
    return parsed.report
  } finally {
    proc.kill("SIGKILL")
  }
}

const report = async () => {
  // bun test shares globals with other files that stub OfflineAudioContext.
  if (typeof Bun === "undefined" && typeof OfflineAudioContext === "function") {
    return runTrimPlaybackChecks()
  }
  return runInChrome()
}

test("hammered channel trim stays click-free and the master ceiling holds", { timeout: 30000 }, async () => {
  const r = await report()
  const masterDb = 20 * Math.log10(r.masterPeak)
  console.log(
    `trim click test: updates=${r.updates} maxD2=${r.maxD2} sineD2=${r.sineD2} limit=${r.limit} steppedD2=${r.steppedD2} masterPeak=${r.masterPeak} masterDb=${masterDb} ceiling=${r.ceiling}`
  )
  assert.ok(r.updates >= 400, `expected hundreds of trim updates, got ${r.updates}`)
  assert.ok(r.maxD2 <= r.limit, `click detector ${r.maxD2} exceeded ${r.limit} (sine ${r.sineD2})`)
  assert.ok(r.steppedD2 > r.limit, `stepped trim should click, detector ${r.steppedD2} limit ${r.limit}`)
  assert.ok(r.masterPeak <= LIM_CEIL + 2e-4, `master peak ${r.masterPeak} exceeded limiter ceiling ${LIM_CEIL}`)
  assert.ok(masterDb <= -0.49, `master peak ${masterDb} dBFS exceeded the -0.5 dBFS ceiling`)
  assert.equal(r.ceiling, LIM_CEIL)
  assert.equal(TRIM_DB_MAX, 6.66)
})
