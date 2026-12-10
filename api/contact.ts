// POST /api/contact: emails a message to j@sndsys.co through Resend.
// Used by the soundsys CLI contact form (source "cli"). No site UI: the site
// keeps its mailto link.
//
// Env:
//   RESEND_API_KEY   required. A Resend key with sending access on sndsys.co.
//   CONTACT_TO       optional, default "j@sndsys.co".
//   CONTACT_FROM     optional, default "Sound Systems <contact@sndsys.co>".
//
// Body: JSON { name, email, message, company?, source? }.
// `company` is a honeypot: a filled one gets a fake 200 and no email.
// Replies to the email go to the submitter (reply-to).
//
// Responses: 200 { ok: true } | 400 { error } | 405 | 413 | 415 | 429 | 502
import type { IncomingMessage, ServerResponse } from "node:http"

type Req = IncomingMessage & { body?: unknown }
type Res = ServerResponse & { status(code: number): Res; json(body: unknown): void }

const TO = process.env.CONTACT_TO ?? "j@sndsys.co"
const FROM = process.env.CONTACT_FROM ?? "Sound Systems <contact@sndsys.co>"

const MAX_BODY_BYTES = 16 * 1024
const LIMITS = { name: 100, email: 254, messageMin: 10, messageMax: 4000 }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

// Best effort: 5 messages per IP per 10 minutes and 20 per day, counted in
// this function instance's memory (Vercel may run several instances).
const WINDOWS = [
  { ms: 10 * 60 * 1000, max: 5 },
  { ms: 24 * 60 * 60 * 1000, max: 20 }
]
const hits = new Map<string, { count: number; resetAt: number }>()
const overLimit = (ip: string) => {
  const now = Date.now()
  if (hits.size > 10_000) for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k)
  let over = false
  for (const w of WINDOWS) {
    const id = `${w.ms}:${ip}`
    const e = hits.get(id)
    if (!e || e.resetAt <= now) hits.set(id, { count: 1, resetAt: now + w.ms })
    else if (++e.count > w.max) over = true
  }
  return over
}

const clientIp = (req: Req) => {
  const h = (name: string) => String(req.headers[name] ?? "").split(",")[0].trim()
  return h("x-vercel-forwarded-for") || h("x-forwarded-for") || h("x-real-ip") || req.socket.remoteAddress || "unknown"
}

/** Trims, drops control characters; one-line fields also lose newlines. */
const clean = (value: unknown, oneLine: boolean) => {
  if (typeof value !== "string") return ""
  const s = oneLine
    ? value.replace(/[\u0000-\u001f\u007f]+/g, " ")
    : value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, "")
  return s.trim()
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")

const readBody = async (req: Req): Promise<{ raw: string; tooBig: boolean }> => {
  if (req.body !== undefined && req.body !== null && typeof req.body !== "string" && !Buffer.isBuffer(req.body)) {
    const raw = JSON.stringify(req.body)
    return { raw, tooBig: Buffer.byteLength(raw) > MAX_BODY_BYTES }
  }
  if (typeof req.body === "string" || Buffer.isBuffer(req.body)) {
    const raw = req.body.toString()
    return { raw, tooBig: Buffer.byteLength(raw) > MAX_BODY_BYTES }
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > MAX_BODY_BYTES) return { raw: "", tooBig: true }
    chunks.push(c as Buffer)
  }
  return { raw: Buffer.concat(chunks).toString("utf8"), tooBig: false }
}

export default async function handler(req: Req, res: Res) {
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("X-Robots-Tag", "noindex, nofollow")
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST")
    return res.status(405).json({ error: "POST only" })
  }
  if (!String(req.headers["content-type"] ?? "").includes("application/json")) {
    return res.status(415).json({ error: "send json" })
  }
  const { raw, tooBig } = await readBody(req)
  if (tooBig) return res.status(413).json({ error: "too big" })
  let body: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error()
    body = parsed as Record<string, unknown>
  } catch {
    return res.status(400).json({ error: "invalid json" })
  }

  if (typeof body.company === "string" && body.company.trim() !== "") return res.status(200).json({ ok: true })

  const name = clean(body.name, true)
  const email = clean(body.email, true)
  const message = clean(body.message, false)
  const source = clean(body.source, true).replace(/[^\w -]/g, "").slice(0, 20) || "web"

  if (!name || name.length > LIMITS.name) return res.status(400).json({ error: "name is required (max 100 chars)" })
  if (email.length > LIMITS.email || !EMAIL_RE.test(email)) return res.status(400).json({ error: "a valid email is required" })
  if (message.length < LIMITS.messageMin) return res.status(400).json({ error: "message is too short (min 10 chars)" })
  if (message.length > LIMITS.messageMax) {
    return res.status(400).json({ error: `message is too long (max ${LIMITS.messageMax} chars)` })
  }

  if (overLimit(clientIp(req))) {
    res.setHeader("Retry-After", "600")
    return res.status(429).json({ error: "too many messages, try again later" })
  }

  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    console.error("contact: RESEND_API_KEY is not set")
    return res.status(502).json({ error: "email isn't set up yet" })
  }

  const subject = `sndsys.co contact: ${name}`.slice(0, 150)
  const text = `${message}\n\n--\n${name} <${email}>\nvia ${source}`
  const html =
    `<div style="font-family:ui-monospace,Menlo,monospace;font-size:14px;line-height:1.5">` +
    `<p style="white-space:pre-wrap;margin:0 0 16px">${escapeHtml(message)}</p>` +
    `<p style="margin:0;color:#666">from ${escapeHtml(name)} &lt;<a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a>&gt;` +
    `<br>via ${escapeHtml(source)}</p></div>`

  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [TO], reply_to: email, subject, text, html }),
      signal: AbortSignal.timeout(10_000)
    })
    if (!r.ok) {
      console.error("contact: resend failed", r.status, (await r.text().catch(() => "")).slice(0, 300))
      return res.status(502).json({ error: "couldn't send right now" })
    }
  } catch (e) {
    console.error("contact: resend unreachable", e instanceof Error ? e.message : e)
    return res.status(502).json({ error: "couldn't send right now" })
  }
  return res.status(200).json({ ok: true })
}
