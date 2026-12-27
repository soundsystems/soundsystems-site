// Playlist dialog (lazy, opened from a deck's now-playing pill by player.ts).
// It shows what is on deck A and deck B, then "up next": the shuffled queue
// for this session. Drag a row by its grip (mouse, pen or touch) or focus the
// grip and press the arrow keys to change what plays next, and load any row
// onto deck A or B with its two small buttons. Built on a native <dialog>
// opened with showModal(): focus is trapped inside, Esc closes it, and the
// page behind is inert.

import type { Deck } from "./cd-drag.ts"
import { syncCoverTint } from "./color-cycle-art.ts"
import { mountCrate, type CrateHandle, type CrateItem } from "./crate.ts"
import { allTracks, getQueue, loadToDeck, loadTrackOnDeck, moveNext, onPlayerChange, trackBpm, type Track } from "./player.ts"

let dialog: HTMLDialogElement | null = null
let opener: HTMLElement | null = null
let dragging = false
let wired = false
let crate: CrateHandle | null = null
let crateOrder: string[] = []

// Current playlist snapshot has no SoundCloud field. These are the public
// pages for the tracks on sndsys.co; a snapshot `link` wins when present.
const SOUNDCLOUD: Record<string, string> = {
  "82773766": "https://soundcloud.com/xantonio/left-alone",
  "2081b6e4": "https://soundcloud.com/xantonio/antonio-bummer-prod-by-woodpecker",
  "7b649227": "https://soundcloud.com/xantonio/constantine-prod-by-snowee-masn",
  cdbf2eff: "https://soundcloud.com/saveher/int0y0u",
  "1000d4f7": "https://soundcloud.com/saveher/dreamland",
  "6cb33142": "https://soundcloud.com/2seat/feelnothing",
  "346f80d3": "https://soundcloud.com/2seat/dontwakemeup",
  "086f270f": "https://soundcloud.com/saveher/still"
}

const trackLink = (t: Track) => {
  const raw = typeof t.link === "string" ? t.link.trim() : ""
  if (/^https:\/\/([a-z0-9-]+\.)?soundcloud\.com\//i.test(raw)) return raw
  return SOUNDCLOUD[t.id] ?? ""
}

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  attrs?: Record<string, string>,
  text?: string
) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  for (const [k, v] of Object.entries(attrs ?? {})) n.setAttribute(k, v)
  if (text !== undefined) n.textContent = text
  return n
}

const GRIP =
  "M9 6.5h.01M15 6.5h.01M9 12h.01M15 12h.01M9 17.5h.01M15 17.5h.01"

const gripIcon = () => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.setAttribute("viewBox", "0 0 24 24")
  svg.setAttribute("class", "queue-grip-icon")
  svg.setAttribute("aria-hidden", "true")
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path")
  path.setAttribute("d", GRIP)
  path.setAttribute("fill", "none")
  path.setAttribute("stroke", "currentColor")
  path.setAttribute("stroke-width", "3")
  path.setAttribute("stroke-linecap", "round")
  svg.appendChild(path)
  return svg
}

const live = () => dialog?.querySelector<HTMLElement>(".queue-live") ?? null
const say = (msg: string) => {
  const l = live()
  if (l) l.textContent = msg
}

const visibleClose = () => {
  const btn = dialog?.querySelector<HTMLElement>(".queue-close")
  return btn && btn.getClientRects().length > 0 ? btn : null
}

const deckRow = (d: Deck) => {
  const row = el("li", "queue-deck", { "data-deck": d })
  row.append(
    el("span", "queue-deck-tag font-mono", { "aria-hidden": "true" }, d),
    el("span", "queue-title"),
    el("span", "queue-state font-mono")
  )
  return row
}

const syncDeckRow = (row: HTMLElement, d: Deck, t: Track | null, state: string) => {
  const title = row.querySelector<HTMLElement>(".queue-title")!
  const label = t?.title ?? "empty"
  if (title.textContent !== label) title.textContent = label
  title.title = t?.title ?? ""
  const badge = row.querySelector<HTMLElement>(".queue-state")!
  if (badge.textContent !== (t ? state : "")) badge.textContent = t ? state : ""
  row.setAttribute("aria-label", `Deck ${d.toUpperCase()}: ${t ? `${t.title}, ${state}` : "empty"}`)
  syncCoverTint(row, t?.art ?? "")
}

const loadButton = (t: Track, i: number, d: Deck) => {
  const b = el(
    "button",
    "queue-load font-mono",
    {
      type: "button",
      "data-deck": d,
      "data-i": String(i),
      "aria-label": `Load ${t.title} onto deck ${d.toUpperCase()}`,
      title: `load onto deck ${d}`
    },
    d
  )
  return b
}

let focusAfter: { sel: string } | null = null

// A selector that finds the same control again after the list is redrawn.
const selectorFor = (n: Element | null) => {
  if (!n || !dialog?.contains(n)) return null
  const row = n.closest<HTMLElement>(".queue-row")
  if (n.classList.contains("queue-grip") && row?.dataset.id) return `.queue-row[data-id="${CSS.escape(row.dataset.id)}"] .queue-grip`
  if (n.classList.contains("crate-load") && n instanceof HTMLElement)
    return `.crate-load[data-deck="${n.dataset.deck}"]`
  if (n.classList.contains("queue-load") && n instanceof HTMLElement)
    return `.queue-load[data-deck="${n.dataset.deck}"][data-i="${n.dataset.i}"]`
  if (n.classList.contains("crate")) return ".crate"
  return null
}

const crateItems = (): CrateItem[] => {
  const q = getQueue()
  const byId = new Map(allTracks().map((t) => [t.id, t]))
  const next = crateOrder.filter((id) => byId.has(id))
  for (const t of allTracks()) if (!next.includes(t.id)) next.push(t.id)
  crateOrder = next
  return next.flatMap((id) => {
    const t = byId.get(id)
    if (!t) return []
    const decks: Array<"a" | "b"> = []
    if (q.a?.id === t.id) decks.push("a")
    if (q.b?.id === t.id) decks.push("b")
    return [{ id: t.id, title: t.title, art: t.art ?? "", bpm: trackBpm(t), link: trackLink(t), decks }]
  })
}

const loadCrate = (id: string, d: Deck) => {
  const q = getQueue()
  if ((d === "a" ? q.a : q.b)?.id === id) return
  const title = allTracks().find((t) => t.id === id)?.title ?? ""
  focusAfter = { sel: `.crate-load[data-deck="${d}"]` }
  if (q.next.some((t) => t.id === id)) loadToDeck(id, d)
  else void loadTrackOnDeck(id, d)
  say(`Loaded ${title} onto deck ${d.toUpperCase()}`)
  render()
}
const render = () => {
  if (!dialog || dragging) return
  const q = getQueue()
  const restore = focusAfter?.sel ?? selectorFor(document.activeElement)
  focusAfter = null
  const decks = dialog.querySelector<HTMLElement>(".queue-decks")!
  syncDeckRow(decks.children[0] as HTMLElement, "a", q.a, q.state.a)
  syncDeckRow(decks.children[1] as HTMLElement, "b", q.b, q.state.b)
  const list = dialog.querySelector<HTMLOListElement>(".queue-list")!
  const keep = list.scrollTop
  list.replaceChildren()
  q.next.forEach((t, i) => {
    const li = el("li", "queue-row", { "data-id": t.id, "data-i": String(i) })
    const grip = el("button", "queue-grip", {
      type: "button",
      "aria-label": `Reorder ${t.title}, position ${i + 1} of ${q.next.length}`,
      "aria-describedby": "queue-hint",
      title: "drag to reorder"
    })
    grip.appendChild(gripIcon())
    const href = trackLink(t)
    const title = href
      ? el("a", "queue-title", { href, target: "_blank", rel: "noopener noreferrer" }, t.title)
      : el("span", "queue-title", undefined, t.title)
    title.title = t.title
    li.append(grip, title, loadButton(t, i, "a"), loadButton(t, i, "b"))
    list.appendChild(li)
  })
  list.scrollTop = keep
  dialog.querySelector<HTMLElement>(".queue-empty")!.hidden = q.next.length > 0
  list.hidden = q.next.length === 0
  crate?.sync(crateItems())
  const crateHead = dialog.querySelector<HTMLElement>("#queue-crate-title")
  if (crateHead) crateHead.hidden = crateItems().length === 0
  if (restore) {
    const n = dialog.querySelector<HTMLElement>(restore) ?? visibleClose() ?? dialog
    n?.focus({ preventScroll: false })
  }
}

// ---- reorder by pointer ------------------------------------------------

type Drag = {
  id: number
  li: HTMLElement
  rows: HTMLElement[]
  from: number
  to: number
  startY: number
  startScroll: number
  h: number
  clientY: number
  raf: number
}
let drag: Drag | null = null

const place = (d: Drag) => {
  const list = d.li.parentElement!
  const dy = d.clientY - d.startY + (list.scrollTop - d.startScroll)
  const n = d.rows.length
  d.to = Math.max(0, Math.min(n - 1, Math.round(d.from + dy / d.h)))
  // The dragged row follows the pointer; rows between slide out of the way.
  d.li.style.transform = `translateY(${Math.max(-d.from * d.h, Math.min((n - 1 - d.from) * d.h, dy))}px)`
  d.rows.forEach((r, i) => {
    if (r === d.li) return
    let shift = 0
    if (d.from < d.to && i > d.from && i <= d.to) shift = -d.h
    else if (d.from > d.to && i >= d.to && i < d.from) shift = d.h
    r.style.transform = shift ? `translateY(${shift}px)` : ""
  })
}

const edgeScroll = (d: Drag) => {
  const list = d.li.parentElement!
  const r = list.getBoundingClientRect()
  const zone = 40
  let v = 0
  if (d.clientY < r.top + zone) v = -Math.ceil((r.top + zone - d.clientY) / 6)
  else if (d.clientY > r.bottom - zone) v = Math.ceil((d.clientY - (r.bottom - zone)) / 6)
  if (v) {
    list.scrollTop += v
    place(d)
  }
  d.raf = requestAnimationFrame(() => edgeScroll(d))
}

const endDrag = (commit: boolean) => {
  const d = drag
  if (!d) return
  drag = null
  cancelAnimationFrame(d.raf)
  d.li.classList.remove("is-dragging")
  d.rows.forEach((r) => (r.style.transform = ""))
  dragging = false
  const t = d.li.dataset.id ?? ""
  if (commit && d.to !== d.from) {
    const title = d.li.querySelector(".queue-title")?.textContent ?? ""
    focusAfter = { sel: `.queue-row[data-id="${CSS.escape(t)}"] .queue-grip` }
    moveNext(d.from, d.to)
    say(`Moved ${title} to position ${d.to + 1} of ${d.rows.length}`)
  }
  render()
}

const wire = (dlg: HTMLDialogElement) => {
  dlg.addEventListener("pointerdown", (e) => {
    const grip = (e.target as Element | null)?.closest<HTMLElement>(".queue-grip")
    if (!grip || drag || (e.pointerType === "mouse" && e.button !== 0)) return
    const li = grip.closest<HTMLElement>(".queue-row")!
    const rows = Array.from(li.parentElement!.querySelectorAll<HTMLElement>(".queue-row"))
    if (rows.length < 2) return
    e.preventDefault()
    try {
      grip.setPointerCapture(e.pointerId)
    } catch {}
    const list = li.parentElement!
    dragging = true
    li.classList.add("is-dragging")
    const from = rows.indexOf(li)
    drag = {
      id: e.pointerId,
      li,
      rows,
      from,
      to: from,
      startY: e.clientY,
      startScroll: list.scrollTop,
      h: rows.length > 1 ? rows[1]!.offsetTop - rows[0]!.offsetTop : li.offsetHeight,
      clientY: e.clientY,
      raf: 0
    }
    drag.raf = requestAnimationFrame(() => drag && edgeScroll(drag))
  })
  dlg.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return
    drag.clientY = e.clientY
    place(drag)
  })
  dlg.addEventListener("pointerup", (e) => {
    if (drag && e.pointerId === drag.id) endDrag(true)
  })
  dlg.addEventListener("pointercancel", (e) => {
    if (drag && e.pointerId === drag.id) endDrag(false)
  })

  dlg.addEventListener("click", (e) => {
    const t = e.target as Element | null
    if (t === dlg) return close() // backdrop
    if (t?.closest(".queue-close")) return close()
    const crateLoad = t?.closest<HTMLElement>(".crate-load")
    if (crateLoad) {
      const id = crateLoad.dataset.id
      if (!id) return
      loadCrate(id, crateLoad.dataset.deck === "b" ? "b" : "a")
      return
    }
    const load = t?.closest<HTMLElement>(".queue-load")
    if (load) {
      const li = load.closest<HTMLElement>(".queue-row")
      const id = li?.dataset.id
      if (!id) return
      const d: Deck = load.dataset.deck === "b" ? "b" : "a"
      const title = li?.querySelector(".queue-title")?.textContent ?? ""
      focusAfter = { sel: `.queue-load[data-deck="${d}"][data-i="${load.dataset.i}"]` }
      loadToDeck(id, d) // redraws through onPlayerChange
      say(`Loaded ${title} onto deck ${d.toUpperCase()}`)
      render()
    }
  })

  dlg.addEventListener("keydown", (e) => {
    if ((e.target as Element | null)?.closest(".crate") && e.key !== "Tab") return
    const grip = (e.target as Element | null)?.closest<HTMLElement>(".queue-grip")
    if (grip && (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "Home" || e.key === "End")) {
      const li = grip.closest<HTMLElement>(".queue-row")!
      const from = Number(li.dataset.i)
      const n = getQueue().next.length
      const to =
        e.key === "ArrowUp" ? from - 1 : e.key === "ArrowDown" ? from + 1 : e.key === "Home" ? 0 : n - 1
      e.preventDefault()
      if (to < 0 || to >= n || to === from) return
      const title = li.querySelector(".queue-title")?.textContent ?? ""
      focusAfter = { sel: `.queue-row[data-id="${CSS.escape(li.dataset.id ?? "")}"] .queue-grip` }
      moveNext(from, to)
      say(`Moved ${title} to position ${to + 1} of ${n}`)
      render()
      return
    }
    if (e.key === "Tab") {
      // Keep focus inside the dialog: loop at both ends.
      const f = Array.from(
        dlg.querySelectorAll<HTMLElement>("button:not([disabled]),[href],[tabindex]:not([tabindex='-1'])")
      ).filter((n) => !n.closest("[hidden]") && n.getClientRects().length > 0)
      if (!f.length) return
      const first = f[0]!
      const last = f[f.length - 1]!
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
  })
  dlg.addEventListener("close", () => {
    endDrag(false)
    if (!dlg.open) dlg.querySelectorAll<HTMLElement>(".queue-deck").forEach((row) => syncCoverTint(row, ""))
    crate?.pause()
    document.documentElement.classList.remove("queue-open")
    if (opener?.isConnected) opener.focus({ preventScroll: true })
    opener = null
  })
  // Esc: let the native close run; make sure a drag in flight is dropped first.
  dlg.addEventListener("cancel", () => endDrag(false))
}

const build = () => {
  const dlg = el("dialog", "queue-dialog", { "aria-labelledby": "queue-title", tabindex: "-1" })
  const panel = el("div", "queue-panel")
  const head = el("div", "queue-head")
  head.appendChild(el("h2", "queue-heading", { id: "queue-title" }, "playlist"))
  const close = el("button", "queue-close", { type: "button", "aria-label": "Close playlist", title: "close" })
  close.innerHTML =
    '<svg viewBox="0 0 24 24" class="queue-close-icon" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'
  head.appendChild(close)
  panel.appendChild(head)
  const decks = el("ol", "queue-decks", { "aria-label": "On the decks" })
  decks.append(deckRow("a"), deckRow("b"))
  panel.appendChild(decks)
  panel.appendChild(el("h3", "queue-sub", { id: "queue-crate-title" }, "the crate"))
  const crateHost = el("div", "crate")
  panel.appendChild(crateHost)
  crate = mountCrate(crateHost, loadCrate)
  crateHost.setAttribute("aria-labelledby", "queue-crate-title")
  crateHost.removeAttribute("aria-label")
  panel.appendChild(el("h3", "queue-sub", undefined, "up next"))
  panel.appendChild(el("p", "queue-empty font-mono", undefined, "nothing else queued"))
  const list = el("ol", "queue-list", { "aria-label": "Up next" })
  panel.appendChild(list)
  panel.appendChild(
    el(
      "p",
      "queue-hint font-mono",
      { id: "queue-hint" },
      "Drag the grip, or focus it and use the arrow keys, to change what plays next. A and B load onto that deck."
    )
  )
  panel.appendChild(el("p", "queue-live", { role: "status", "aria-live": "polite" }))
  dlg.appendChild(panel)
  document.body.appendChild(dlg)
  wire(dlg)
  return dlg
}

const close = () => {
  if (dialog?.open) dialog.close()
}

export const openQueue = (from?: HTMLElement | null) => {
  if (!dialog) dialog = build()
  if (!wired) {
    wired = true
    // Decks and queue change underneath (a track ends, a deck loads): redraw.
    onPlayerChange(() => {
      if (dialog?.open) render()
    })
  }
  opener = from ?? (document.activeElement as HTMLElement | null)
  render()
  if (!dialog.open) dialog.showModal()
  crate?.resume()
  document.documentElement.classList.add("queue-open")
  // First focus: the close button on desktop, so Esc / Enter dismisses without
  // surprises. On narrow screens the close control is hidden, so focus the
  // dialog itself and leave dismiss to backdrop or Esc.
  ;(visibleClose() ?? dialog).focus({ preventScroll: true })
}
