// Record crate for the playlist dialog. Fixed hit bands pick a sleeve from
// pointer x, so a standing record never slides out from under the pointer.
// Springs run on rAF; reduced motion snaps. queue.ts owns load and metadata.

export type CrateDeck = "a" | "b"

export type CrateItem = {
  id: string
  title: string
  art: string
  bpm: number | null
  decks: readonly CrateDeck[]
}

export type CratePose = {
  lift: number
  lean: number
  shift: number
}

export type Spring = { x: number; v: number }

export const STAGGER_MS = 40
export const SPRING_K = 190
export const SPRING_D = 24
const SETTLE = 0.0015

export const hitBand = (x: number, width: number, n: number): number => {
  if (n <= 0 || width <= 0) return -1
  if (x < 0 || x > width) return -1
  return Math.max(0, Math.min(n - 1, Math.floor((x / width) * n)))
}

export const restPose = (): CratePose => ({ lift: 0, lean: 0, shift: 0 })

/** Active sleeve stands up. Neighbours lean and shift outward, farther less. */
export const poseFor = (i: number, active: number): CratePose => {
  if (active < 0) return restPose()
  if (i === active) return { lift: 1, lean: 0, shift: 0 }
  const d = i - active
  const fall = 1 / Math.abs(d)
  return {
    lift: 0.1 * fall,
    lean: Math.sign(d) * (16 * fall + 3),
    shift: Math.sign(d) * (11 * fall)
  }
}

export const stepSpring = (s: Spring, target: number, dt: number, reduced: boolean): boolean => {
  if (reduced) {
    const moved = s.x !== target || s.v !== 0
    s.x = target
    s.v = 0
    return moved
  }
  const t = Math.min(0.032, Math.max(0, dt))
  const a = (target - s.x) * SPRING_K - s.v * SPRING_D
  s.v += a * t
  s.x += s.v * t
  if (Math.abs(target - s.x) < SETTLE && Math.abs(s.v) < SETTLE) {
    s.x = target
    s.v = 0
    return false
  }
  return true
}

export const sleeveLayout = (width: number, n: number) => {
  const size = Math.max(52, Math.min(78, width * 0.3))
  const step = n <= 1 ? 0 : Math.min(size * 0.46, Math.max(18, (width - size) / (n - 1)))
  const span = size + step * Math.max(0, n - 1)
  const origin = Math.max(0, (width - span) / 2)
  return { size, step, origin }
}

const reduceMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

const fmtBpm = (bpm: number | null) => (bpm && bpm > 0 ? bpm.toFixed(1) : "")

type Sleeve = {
  id: string
  el: HTMLElement
  art: HTMLImageElement
  vinyl: HTMLElement
  badge: HTMLElement
  lift: Spring
  lean: Spring
  shift: Spring
  goal: CratePose
  applyAt: number
}

export type CrateHandle = {
  sync: (items: readonly CrateItem[]) => void
  destroy: () => void
}

export const mountCrate = (
  host: HTMLElement,
  onLoad: (id: string, deck: CrateDeck) => void
): CrateHandle => {
  host.classList.add("crate")
  host.tabIndex = 0
  host.setAttribute("role", "listbox")
  host.setAttribute("aria-label", "Records")
  host.setAttribute("aria-orientation", "horizontal")

  const tray = document.createElement("div")
  tray.className = "crate-tray"
  const sleevesEl = document.createElement("div")
  sleevesEl.className = "crate-sleeves"
  const hits = document.createElement("div")
  hits.className = "crate-hits"
  hits.setAttribute("aria-hidden", "true")
  tray.append(sleevesEl, hits)

  const meta = document.createElement("div")
  meta.className = "crate-meta"
  const title = document.createElement("span")
  title.className = "crate-title"
  const bpm = document.createElement("span")
  bpm.className = "crate-bpm font-mono"
  const loads = document.createElement("div")
  loads.className = "crate-loads"
  const loadBtn = (d: CrateDeck) => {
    const b = document.createElement("button")
    b.type = "button"
    b.className = "queue-load crate-load font-mono"
    b.dataset.deck = d
    b.textContent = d
    b.setAttribute("aria-label", `Load onto deck ${d.toUpperCase()}`)
    b.title = `load onto deck ${d}`
    return b
  }
  const loadA = loadBtn("a")
  const loadB = loadBtn("b")
  loads.append(loadA, loadB)
  meta.append(title, bpm, loads)
  host.append(tray, meta)

  let items: CrateItem[] = []
  let sleeves: Sleeve[] = []
  let active = -1
  let raf = 0
  let last = 0
  let dragging = false
  let pointerId = -1

  const selected = () => (active >= 0 ? items[active] ?? null : null)

  const paintMeta = () => {
    const t = selected()
    title.textContent = t?.title ?? ""
    title.title = t?.title ?? ""
    bpm.textContent = fmtBpm(t?.bpm ?? null)
    const id = t?.id ?? ""
    loadA.dataset.id = id
    loadB.dataset.id = id
    loadA.disabled = !t
    loadB.disabled = !t
    if (t) {
      loadA.setAttribute("aria-label", `Load ${t.title} onto deck A`)
      loadB.setAttribute("aria-label", `Load ${t.title} onto deck B`)
    } else {
      loadA.setAttribute("aria-label", "Load onto deck A")
      loadB.setAttribute("aria-label", "Load onto deck B")
    }
    host.setAttribute("aria-activedescendant", t ? `crate-opt-${t.id}` : "")
    sleeves.forEach((s, i) => {
      s.el.setAttribute("aria-selected", i === active ? "true" : "false")
    })
  }

  const applySleeve = (s: Sleeve, i: number, layout: ReturnType<typeof sleeveLayout>) => {
    const x = layout.origin + i * layout.step + s.shift.x
    const y = -s.lift.x * 26
    const scale = 1 + s.lift.x * 0.07
    s.el.style.width = `${layout.size}px`
    s.el.style.height = `${layout.size}px`
    s.el.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${s.lean.x}deg) scale(${scale})`
    s.el.style.zIndex = String(10 + Math.round(s.lift.x * 40) + i)
    s.vinyl.style.transform = `translate3d(${6 + s.lift.x * 10}px, ${-8 - s.lift.x * 10}px, 0)`
  }

  const layoutNow = () => {
    const layout = sleeveLayout(tray.clientWidth, sleeves.length)
    sleeves.forEach((s, i) => applySleeve(s, i, layout))
  }

  const tick = (now: number) => {
    raf = 0
    const dt = last ? (now - last) / 1000 : 0.016
    last = now
    const reduced = reduceMotion()
    let moving = false
    sleeves.forEach((s) => {
      if (now < s.applyAt && !reduced) {
        moving = true
        return
      }
      if (stepSpring(s.lift, s.goal.lift, dt, reduced)) moving = true
      if (stepSpring(s.lean, s.goal.lean, dt, reduced)) moving = true
      if (stepSpring(s.shift, s.goal.shift, dt, reduced)) moving = true
    })
    layoutNow()
    if (moving) raf = requestAnimationFrame(tick)
    else last = 0
  }

  const wake = () => {
    if (!raf) {
      last = 0
      raf = requestAnimationFrame(tick)
    }
  }

  const setActive = (next: number, fromPointer: boolean) => {
    if (next === active) return
    const prev = active
    active = next
    const now = performance.now()
    const reduced = reduceMotion()
    const origin = next >= 0 ? next : prev
    sleeves.forEach((s, i) => {
      s.goal = poseFor(i, active)
      s.applyAt = reduced ? now : now + Math.abs(i - origin) * STAGGER_MS
    })
    paintMeta()
    wake()
    if (!fromPointer && next >= 0) host.focus({ preventScroll: true })
  }

  const bandAt = (clientX: number) => {
    const r = tray.getBoundingClientRect()
    return hitBand(clientX - r.left, r.width, sleeves.length)
  }

  const rebuildHits = () => {
    hits.replaceChildren()
    sleeves.forEach((_, i) => {
      const band = document.createElement("div")
      band.className = "crate-hit"
      band.dataset.i = String(i)
      hits.appendChild(band)
    })
  }

  const rebuildSleeves = () => {
    sleevesEl.replaceChildren()
    sleeves = items.map((t) => {
      const el = document.createElement("div")
      el.className = "crate-sleeve"
      el.id = `crate-opt-${t.id}`
      el.dataset.id = t.id
      el.setAttribute("role", "option")
      el.setAttribute("aria-label", t.title)
      const vinyl = document.createElement("span")
      vinyl.className = "crate-vinyl"
      vinyl.setAttribute("aria-hidden", "true")
      const art = document.createElement("img")
      art.className = "crate-art"
      art.alt = ""
      art.decoding = "async"
      art.draggable = false
      if (t.art) art.src = t.art
      else art.hidden = true
      const badge = document.createElement("span")
      badge.className = "crate-badge font-mono"
      badge.setAttribute("aria-hidden", "true")
      el.append(vinyl, art, badge)
      sleevesEl.appendChild(el)
      return {
        id: t.id,
        el,
        art,
        vinyl,
        badge,
        lift: { x: 0, v: 0 },
        lean: { x: 0, v: 0 },
        shift: { x: 0, v: 0 },
        goal: restPose(),
        applyAt: 0
      }
    })
    rebuildHits()
  }

  const paintBadges = () => {
    sleeves.forEach((s, i) => {
      const decks = items[i]?.decks ?? []
      const label = decks.map((d) => d.toUpperCase()).join("")
      if (s.badge.textContent !== label) s.badge.textContent = label
      s.badge.hidden = !label
      const art = items[i]?.art ?? ""
      if (art && s.art.getAttribute("src") !== art) {
        s.art.hidden = false
        s.art.src = art
      }
      if (!art) s.art.hidden = true
      const name = items[i]?.title ?? ""
      if (s.el.getAttribute("aria-label") !== name) s.el.setAttribute("aria-label", name)
    })
  }

  const sync = (next: readonly CrateItem[]) => {
    const same =
      next.length === items.length && next.every((t, i) => t.id === items[i]?.id)
    items = next.map((t) => ({ ...t, decks: t.decks.slice() }))
    host.hidden = items.length === 0
    if (!same) {
      const keep = selected()?.id
      rebuildSleeves()
      const idx = keep ? items.findIndex((t) => t.id === keep) : 0
      active = -1
      setActive(items.length ? Math.max(0, idx) : -1, true)
    } else {
      paintBadges()
      paintMeta()
      layoutNow()
    }
    paintBadges()
  }

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return
    if ((e.target as Element | null)?.closest(".crate-load")) return
    const i = bandAt(e.clientX)
    if (i < 0) return
    dragging = true
    pointerId = e.pointerId
    try {
      tray.setPointerCapture(e.pointerId)
    } catch {}
    setActive(i, true)
    e.preventDefault()
  }

  const onPointerMove = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== pointerId) {
      if (e.pointerType === "mouse" && !dragging) {
        const i = bandAt(e.clientX)
        if (i >= 0) setActive(i, true)
      }
      return
    }
    const i = bandAt(e.clientX)
    if (i >= 0) setActive(i, true)
  }

  const endPointer = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return
    dragging = false
    pointerId = -1
  }

  const onKey = (e: KeyboardEvent) => {
    if (!items.length) return
    let next = active
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = Math.min(items.length - 1, Math.max(0, active) + (active < 0 ? 0 : 1))
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = Math.max(0, (active < 0 ? 0 : active) - 1)
    else if (e.key === "Home") next = 0
    else if (e.key === "End") next = items.length - 1
    else return
    e.preventDefault()
    e.stopPropagation()
    setActive(next, false)
  }

  const onLoadClick = (e: Event) => {
    const btn = (e.target as Element | null)?.closest<HTMLButtonElement>(".crate-load")
    if (!btn || btn.disabled) return
    const id = btn.dataset.id
    const d: CrateDeck = btn.dataset.deck === "b" ? "b" : "a"
    if (id) onLoad(id, d)
  }

  tray.addEventListener("pointerdown", onPointerDown)
  tray.addEventListener("pointermove", onPointerMove)
  tray.addEventListener("pointerup", endPointer)
  tray.addEventListener("pointercancel", endPointer)
  host.addEventListener("keydown", onKey)
  meta.addEventListener("click", onLoadClick)

  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => layoutNow()) : null
  ro?.observe(tray)

  return {
    sync,
    destroy: () => {
      if (raf) cancelAnimationFrame(raf)
      ro?.disconnect()
      host.replaceChildren()
    }
  }
}
