// /admin: a small playlist editor. Vanilla DOM, no framework. Everything here
// is a convenience: the API (api/admin.ts) checks the session on every call.
import { upload } from "@vercel/blob/client"
import { readAudioTags } from "../audio-tags.ts"
import { splitEmphasis } from "../emphasis.ts"

type Track = { id: string; title: string; url: string; artist?: string | null; art: string | null; bpm?: number | null; size: number; type: string }

const MB = 1024 * 1024
const MAX_AUDIO = 15 * MB
const MAX_ART = 2 * MB
const AUDIO_EXT: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg"
}
const IMAGE_EXT: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" }

const root = document.getElementById("root")!


const inline = (text: string): Array<Node | string> =>
  splitEmphasis(text).map((part) => (part.strong ? el("strong", { class: "kw" }, part.text) : part.text))

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, string | boolean | number | ((e: Event) => void) | undefined> = {},
  ...kids: Array<Node | string>
) => {
  const n = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue
    if (typeof v === "function") n.addEventListener(k.replace(/^on/, ""), v)
    else if (k === "class") n.className = String(v)
    else if (v === true) n.setAttribute(k, "")
    else n.setAttribute(k, String(v))
  }
  for (const kid of kids) n.append(kid)
  return n
}

let tracks: Track[] = []
let busy = false
let statusEl: HTMLElement
let barEl: HTMLProgressElement

const say = (msg: string, bad = false) => {
  if (!statusEl) return
  statusEl.textContent = msg
  statusEl.classList.toggle("bad", bad)
}

class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const api = async <T>(action: string, body?: unknown): Promise<T> => {
  const init: RequestInit = {
    method: action === "state" || action === "changelog" ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    credentials: "same-origin"
  }
  if (init.method === "POST") init.body = JSON.stringify(body ?? {})
  const res = await fetch(`/api/admin?a=${action}`, init)
  const data = (await res.json().catch(() => ({}))) as { error?: string }
  if (!res.ok) throw new ApiError(res.status, data.error ?? `error ${res.status}`)
  return data as T
}

const extOf = (name: string) => (name.split(".").pop() ?? "").toLowerCase()
const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "file"

const mb = (n: number) => `${(n / MB).toFixed(1)}mb`

// ---- login -----------------------------------------------------------------

const showLogin = (note = "") => {
  const input = el("input", {
    type: "password",
    autocomplete: "current-password",
    "aria-label": "password",
    placeholder: "password",
    required: true,
    class: "field"
  })
  const err = el("p", { class: "status bad", role: "alert" }, note)
  const form = el(
    "form",
    {
      class: "login",
      onsubmit: async (e) => {
        e.preventDefault()
        err.textContent = ""
        btn.disabled = true
        try {
          await api("login", { password: input.value })
          input.value = ""
          await showView()
        } catch (x) {
          err.textContent = x instanceof Error ? x.message : "sign in failed"
          btn.disabled = false
          input.select()
        }
      }
    },
    input
  )
  const btn = el("button", { type: "submit", class: "btn primary" }, "sign in")
  form.append(btn)
  root.replaceChildren(el("h1", { class: "h" }, "admin"), form, err)
  input.focus()
}

// ---- app -------------------------------------------------------------------

const move = async (i: number, d: number) => {
  const j = i + d
  if (j < 0 || j >= tracks.length) return
  const ids = tracks.map((t) => t.id)
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  await run(async () => {
    tracks = (await api<{ tracks: Track[] }>("reorder", { ids })).tracks
    say("order saved")
  })
}

const run = async (fn: () => Promise<void>) => {
  if (busy) return
  busy = true
  root.classList.add("busy")
  try {
    await fn()
  } catch (x) {
    if (x instanceof ApiError && x.status === 401) return showLogin("session expired, sign in again")
    say(x instanceof Error ? x.message : "something went wrong", true)
  } finally {
    busy = false
    root.classList.remove("busy")
    if (document.getElementById("list")) renderList()
  }
}

const uploadFile = async (file: File, kind: "audio" | "art") => {
  const exts = kind === "audio" ? AUDIO_EXT : IMAGE_EXT
  const type = (file.type && Object.values(exts).includes(file.type) ? file.type : exts[extOf(file.name)]) ?? ""
  if (!type) throw new Error(kind === "audio" ? "audio files only (mp3, m4a, aac, wav, ogg)" : "images only (jpg, png, webp)")
  const max = kind === "audio" ? MAX_AUDIO : MAX_ART
  if (file.size > max) throw new Error(`too big: ${mb(file.size)} (max ${mb(max)})`)
  barEl.hidden = false
  barEl.value = 0
  try {
    const blob = await upload(`${kind}/${slug(file.name)}`, file, {
      access: "public",
      handleUploadUrl: "/api/admin?a=upload",
      clientPayload: kind,
      contentType: type,
      multipart: file.size > 4 * MB,
      onUploadProgress: (p) => {
        barEl.value = p.percentage
      }
    })
    return blob.url
  } finally {
    barEl.hidden = true
  }
}

const renderList = () => {
  const list = document.getElementById("list")!
  if (!tracks.length) {
    list.replaceChildren(el("p", { class: "empty" }, "no tracks yet. the player stays hidden on the site until there is one."))
    return
  }
  list.replaceChildren(
    ...tracks.map((t, i) => {
      const title = el("input", {
        class: "field title",
        value: t.title,
        maxlength: 120,
        "aria-label": `title of track ${i + 1}`,
        onchange: (e) => {
          const v = (e.target as HTMLInputElement).value
          void run(async () => {
            tracks = (await api<{ tracks: Track[] }>("update", { id: t.id, title: v })).tracks
            say("title saved")
          })
        }
      })
      const artist = el("input", {
        class: "field artist",
        value: t.artist ?? "",
        maxlength: 120,
        placeholder: "artist",
        "aria-label": `artist of track ${i + 1}`,
        onchange: (e) => {
          const v = (e.target as HTMLInputElement).value
          void run(async () => {
            tracks = (await api<{ tracks: Track[] }>("update", { id: t.id, artist: v })).tracks
            say("artist saved")
          })
        }
      })
      const bpm = el("input", {
        class: "field bpm",
        type: "number",
        inputmode: "decimal",
        min: 40,
        max: 250,
        step: 0.01,
        placeholder: "auto",
        value: t.bpm ?? "",
        "aria-label": `bpm of track ${i + 1} (blank = auto detect)`,
        onchange: (e) => {
          const raw = (e.target as HTMLInputElement).value.trim()
          void run(async () => {
            tracks = (await api<{ tracks: Track[] }>("update", { id: t.id, bpm: raw === "" ? null : Number(raw) })).tracks
            say(raw === "" ? "bpm set to auto" : "bpm saved")
          })
        }
      })
      const artInput = el("input", {
        type: "file",
        accept: "image/jpeg,image/png,image/webp",
        hidden: true,
        onchange: (e) => {
          const f = (e.target as HTMLInputElement).files?.[0]
          if (!f) return
          void run(async () => {
            say("uploading art…")
            const url = await uploadFile(f, "art")
            tracks = (await api<{ tracks: Track[] }>("update", { id: t.id, art: url })).tracks
            say("art saved")
          })
        }
      })
      const thumb = t.art
        ? el("img", { class: "art", src: t.art, alt: "", width: 56, height: 56 })
        : el("div", { class: "art none", "aria-hidden": "true" }, "no art")
      const btn = (label: string, fn: () => void, extra = "") =>
        el("button", { type: "button", class: `btn ${extra}`, onclick: fn }, label)
      return el(
        "li",
        { class: "row" },
        el("div", { class: "n" }, String(i + 1).padStart(2, "0")),
        thumb,
        el(
          "div",
          { class: "main" },
          title,
          artist,
          el("label", { class: "bpm-row" }, el("span", {}, "bpm"), bpm, el("span", { class: "hint" }, "blank = auto")),
          el("p", { class: "meta" }, `${mb(t.size)} · ${t.type.replace("audio/", "")}`),
          el("audio", { controls: true, preload: "none", src: t.url }),
          el(
            "div",
            { class: "actions" },
            btn("up", () => void move(i, -1)),
            btn("down", () => void move(i, 1)),
            btn(t.art ? "change art" : "add art", () => artInput.click()),
            t.art
              ? btn("remove art", () =>
                  void run(async () => {
                    tracks = (await api<{ tracks: Track[] }>("update", { id: t.id, art: null })).tracks
                    say("art removed")
                  })
                )
              : "",
            btn(
              "delete",
              () => {
                if (!confirm(`delete "${t.title}"? this removes the file.`)) return
                void run(async () => {
                  tracks = (await api<{ tracks: Track[] }>("delete", { id: t.id })).tracks
                  say("deleted")
                })
              },
              "danger"
            ),
            artInput
          )
        )
      )
    })
  )
}

// ---- navigation + changelog ----------------------------------------------------

const onChangelog = () => location.pathname.replace(/\/+$/, "") === "/admin/changelog"

const nav = () =>
  el(
    "nav",
    { class: "tabs", "aria-label": "admin sections" },
    el("a", { href: "/admin", ...(onChangelog() ? {} : { "aria-current": "page" }) }, "playlist"),
    el("a", { href: "/admin/changelog", ...(onChangelog() ? { "aria-current": "page" } : {}) }, "changelog")
  )

type CmsEntry = { id: string; date: string; version?: string; kind: "release" | "backfill"; title: string; summary: string; changes: string[] }

const showChangelog = async () => {
  const out = el("button", {
    type: "button",
    class: "btn",
    onclick: async () => {
      await api("logout").catch(() => {})
      showLogin()
    }
  }, "sign out")
  const status = el("p", { class: "status", role: "status", "aria-live": "polite" }, "loading…")
  root.replaceChildren(el("div", { class: "top" }, el("h1", { class: "h" }, "admin"), out), nav(), status)
  try {
    const log = await api<{ title: string; entries: CmsEntry[] }>("changelog")
    status.remove()
    root.append(
      el("h2", { class: "sub" }, "changelog"),
      el("p", { class: "hint" }, "what changed on the site and in this admin, newest first. read-only: it is updated in the repository."),
      el(
        "ol",
        { class: "log", "aria-label": "changelog entries" },
        ...log.entries.map((e) =>
          el(
            "li",
            { class: "entry", id: e.id },
            el(
              "div",
              { class: "entry-meta" },
              e.version ? el("span", { class: "ver" }, e.version) : "",
              el("time", { datetime: e.date }, e.date),
              e.kind === "backfill" ? el("span", { class: "tag" }, "backfilled") : ""
            ),
            el("h3", { class: "entry-title" }, e.title),
            el("p", { class: "entry-summary" }, ...inline(e.summary)),
            el("ul", { class: "entry-changes" }, ...e.changes.map((c) => el("li", {}, ...inline(c))))
          )
        )
      )
    )
  } catch (x) {
    if (x instanceof ApiError && x.status === 401) return showLogin("session expired, sign in again")
    status.textContent = x instanceof Error ? x.message : "could not load"
    status.classList.add("bad")
  }
}

const showView = () => (onChangelog() ? showChangelog() : showApp())

const showApp = async () => {
  const fileInput = el("input", {
    type: "file",
    accept: "audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/ogg,.mp3,.m4a,.aac,.wav,.ogg",
    "aria-label": "audio file",
    class: "field"
  })
  const titleInput = el("input", {
    type: "text",
    class: "field",
    placeholder: "title (optional)",
    maxlength: 120,
    "aria-label": "title"
  })
  const artistInput = el("input", {
    type: "text",
    class: "field",
    placeholder: "artist (optional)",
    maxlength: 120,
    "aria-label": "artist"
  })
  fileInput.addEventListener("change", () => {
    const f = fileInput.files?.[0]
    if (!f) return
    void readAudioTags(f).then((tags) => {
      if (tags.title && !titleInput.value.trim()) titleInput.value = tags.title
      if (tags.artist && !artistInput.value.trim()) artistInput.value = tags.artist
    }).catch(() => {})
  })
  statusEl = el("p", { class: "status", role: "status", "aria-live": "polite" })
  barEl = el("progress", { max: 100, value: 0, hidden: true, "aria-label": "upload progress" })
  const addBtn = el(
    "button",
    {
      type: "submit",
      class: "btn primary"
    },
    "upload"
  )
  const form = el(
    "form",
    {
      class: "add",
      onsubmit: (e) => {
        e.preventDefault()
        const f = fileInput.files?.[0]
        if (!f) return say("choose an audio file first", true)
        void run(async () => {
          say(`uploading ${f.name}…`)
          const tags = await readAudioTags(f).catch(() => ({} as { title?: string; artist?: string }))
          const url = await uploadFile(f, "audio")
          tracks = (await api<{ tracks: Track[] }>("add", {
            url,
            title: titleInput.value.trim() || tags.title || "",
            artist: artistInput.value.trim() || tags.artist || ""
          })).tracks
          fileInput.value = ""
          titleInput.value = ""
          artistInput.value = ""
          say("added")
        })
      }
    },
    fileInput,
    titleInput,
    artistInput,
    addBtn,
    el("p", { class: "hint" }, "mp3, m4a, aac, wav or ogg, up to 15mb. art: jpg, png or webp, up to 2mb.")
  )
  const out = el("button", {
    type: "button",
    class: "btn",
    onclick: async () => {
      await api("logout").catch(() => {})
      showLogin()
    }
  }, "sign out")

  root.replaceChildren(
    el("div", { class: "top" }, el("h1", { class: "h" }, "admin"), out),
    nav(),
    el("h2", { class: "sub" }, "add a track"),
    form,
    barEl,
    statusEl,
    el("h2", { class: "sub" }, "playlist"),
    el("ol", { id: "list", class: "list" }),
    el(
      "p",
      { class: "hint" },
      el(
        "button",
        {
          type: "button",
          class: "btn gc",
          onclick: () =>
            void run(async () => {
              const r = await api<{ tracks: Track[]; removed: number }>("gc", {})
              tracks = r.tracks
              say(r.removed ? `removed ${r.removed} unused file${r.removed === 1 ? "" : "s"}` : "no unused files")
            })
        },
        "clean up unused files"
      ),
      " deletes uploads no track uses (older than an hour)."
    )
  )
  try {
    tracks = (await api<{ tracks: Track[] }>("state")).tracks
    renderList()
  } catch (x) {
    if (x instanceof ApiError && x.status === 401) return showLogin()
    say(x instanceof Error ? x.message : "could not load", true)
  }
}

const boot = async () => {
  try {
    await api("state")
    await showView()
  } catch (x) {
    if (x instanceof ApiError && x.status === 401) showLogin()
    else if (x instanceof ApiError && x.status === 503) root.replaceChildren(el("p", { class: "status bad" }, "admin is not configured"))
    else showLogin()
  }
}

void boot()
