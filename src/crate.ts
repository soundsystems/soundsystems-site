// Record crate for the playlist dialog. Fixed hit bands pick a sleeve from
// pointer x, so a standing record never slides out from under the pointer.
// Springs run on rAF and write transform only. Sleeves sit in a recessed tray
// and the active record pulls out above the front lip. queue.ts owns load,
// links and metadata.

export type CrateDeck = "a" | "b"

export type CrateItem = {
  id: string
  title: string
  art: string
  bpm: number | null
  link: string
  decks: readonly CrateDeck[]
}

export type CratePose = {
  lift: number
  lean: number
  shift: number
}

export type Spring = { x: number; v: number }

export const STAGGER_MS = 40
export const SPRING_K = 210
export const SPRING_D = 26
const SETTLE = 0.004
const PAD_X = 18
const TAP_SLOP = 8

export const hitBand = (x: number, width: number, n: number): number => {
  if (n <= 0 || width <= 0) return -1
  if (x < 0 || x > width) return -1
  return Math.max(0, Math.min(n - 1, Math.floor((x / width) * n)))
}

/** Resting records lean together, like sleeves packed in a bin. */
export const REST_LEAN = -8

export const restPose = (): CratePose => ({ lift: 0, lean: REST_LEAN, shift: 0 })

/** Active sleeve pulls out of the crate. Loaded sleeves sit a little proud. Neighbours lean outward. */
export const poseFor = (i: number, active: number, loaded = false): CratePose => {
  if (active < 0) return loaded ? { lift: 0.22, lean: REST_LEAN, shift: 0 } : restPose()
  if (i === active) return { lift: 1, lean: 0, shift: 0 }
  const d = i - active
  const fall = 1 / Math.abs(d)
  return {
    lift: (loaded ? 0.22 : 0) + 0.08 * fall,
    lean: REST_LEAN + Math.sign(d) * (14 * fall + 2),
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
  const inner = Math.max(0, width - PAD_X * 2)
  const size = Math.max(52, Math.min(74, inner * 0.28))
  const step = n <= 1 ? 0 : Math.min(size * 0.46, Math.max(18, (inner - size) / (n - 1)))
  const span = size + step * Math.max(0, n - 1)
  const origin = PAD_X + Math.max(0, (inner - span) / 2)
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
  pause: () => void
  resume: () => void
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
  host.dataset.crateRaf = "0"

  const tray = document.createElement("div")
  tray.className = "crate-tray"
  const well = document.createElement("div")
  well.className = "crate-well"
  const sleevesEl = document.createElement("div")
  sleevesEl.className = "crate-sleeves"
  const hits = document.createElement("div")
  hits.className = "crate-hits"
  hits.setAttribute("aria-hidden", "true")
  well.append(sleevesEl, hits)
  const lip = document.createElement("div")
  lip.className = "crate-lip"
  lip.setAttribute("aria-hidden", "true")
  tray.append(well, lip)

  const meta = document.createElement("div")
  meta.className = "crate-meta"
  const title = document.createElement("a")
  title.className = "crate-title"
  title.target = "_blank"
  title.rel = "noopener noreferrer"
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
  let layout = sleeveLayout(0, 0)
  let active = -1
  let raf = 0
  let last = 0
  let live = false
  let dragging = false
  let pointerId = -1
  let tapX = 0
  let tapY = 0
  let dragged = false

  const selected = () => (active >= 0 ? items[active] ?? null : null)

  const stopRaf = () => {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    last = 0
    host.dataset.crateRaf = "0"
  }

  const paintMeta = () => {
    const t = selected()
    title.textContent = t?.title ?? ""
    title.title = t?.title ?? ""
    if (t?.link) {
      title.href = t.link
      title.removeAttribute("aria-disabled")
    } else {
      title.removeAttribute("href")
      title.setAttribute("aria-disabled", "true")
    }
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

  const paintStack = () => {
    sleeves.forEach((s, i) => {
      s.el.style.zIndex = String(i === active ? 71 : 1 + i)
    })
  }

  const paintTransform = (s: Sleeve, i: number) => {
    const x = layout.origin + i * layout.step + s.shift.x
    const y = -s.lift.x * 34
    const scale = 1 + s.lift.x * 0.06
    s.el.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${s.lean.x}deg) scale(${scale})`
  }

  const paintAllTransforms = () => {
    sleeves.forEach((s, i) => paintTransform(s, i))
  }

  const measure = () => {
    layout = sleeveLayout(well.clientWidth, sleeves.length)
    const size = `${layout.size}px`
    sleeves.forEach((s) => {
      s.el.style.width = size
      s.el.style.height = size
    })
    paintAllTransforms()
  }

  const tick = (now: number) => {
    raf = 0
    if (!live) return
    const dt = last ? (now - last) / 1000 : 0.016
    last = now
    const reduced = reduceMotion()
    let moving = false
    sleeves.forEach((s, i) => {
      if (now < s.applyAt && !reduced) {
        moving = true
        return
      }
      const a = stepSpring(s.lift, s.goal.lift, dt, reduced)
      const b = stepSpring(s.lean, s.goal.lean, dt, reduced)
      const c = stepSpring(s.shift, s.goal.shift, dt, reduced)
      if (a || b || c) moving = true
      paintTransform(s, i)
    })
    if (moving) raf = requestAnimationFrame(tick)
    else {
      last = 0
      host.dataset.crateRaf = "0"
    }
  }

  const wake = () => {
    if (!live || raf) return
    last = 0
    host.dataset.crateRaf = "1"
    raf = requestAnimationFrame(tick)
  }

  const setActive = (next: number, fromPointer: boolean) => {
    if (next === active) return
    const prev = active
    active = next
    const now = performance.now()
    const reduced = reduceMotion()
    const origin = next >= 0 ? next : prev
    sleeves.forEach((s, i) => {
      s.goal = poseFor(i, active, (items[i]?.decks.length ?? 0) > 0)
      s.applyAt = reduced ? now : now + Math.abs(i - origin) * STAGGER_MS
    })
    paintStack()
    paintMeta()
    if (reduced) {
      sleeves.forEach((s) => {
        s.lift.x = s.goal.lift
        s.lean.x = s.goal.lean
        s.shift.x = s.goal.shift
        s.lift.v = s.lean.v = s.shift.v = 0
      })
      paintAllTransforms()
    } else wake()
    if (!fromPointer && next >= 0) host.focus({ preventScroll: true })
  }

  const bandAt = (clientX: number) => {
    const r = well.getBoundingClientRect()
    return hitBand(clientX - r.left, r.width, sleeves.length)
  }

  const openSelected = () => {
    const href = selected()?.link
    if (href) window.open(href, "_blank", "noopener,noreferrer")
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
      art.loading = "lazy"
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
        lean: { x: REST_LEAN, v: 0 },
        shift: { x: 0, v: 0 },
        goal: restPose(),
        applyAt: 0
      }
    })
    rebuildHits()
    measure()
    paintStack()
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
      s.el.classList.toggle("is-loaded", decks.length > 0)
    })
  }

  const refreshGoals = () => {
    const now = performance.now()
    const reduced = reduceMotion()
    sleeves.forEach((s, i) => {
      s.goal = poseFor(i, active, (items[i]?.decks.length ?? 0) > 0)
      s.applyAt = now
    })
    if (reduced) {
      sleeves.forEach((s) => {
        s.lift.x = s.goal.lift
        s.lean.x = s.goal.lean
        s.shift.x = s.goal.shift
        s.lift.v = s.lean.v = s.shift.v = 0
      })
      paintAllTransforms()
    } else wake()
  }

  const sync = (next: readonly CrateItem[]) => {
    const same =
      next.length === items.length && next.every((t, i) => t.id === items[i]?.id)
    const prevLoaded = items.map((t) => t.decks.join("")).join("|")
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
      if (items.map((t) => t.decks.join("")).join("|") !== prevLoaded) refreshGoals()
    }
    paintBadges()
  }

  const onPointerDown = (e: PointerEvent) => {
    if (!live) return
    if (e.pointerType === "mouse" && e.button !== 0) return
    if ((e.target as Element | null)?.closest(".crate-load")) return
    const i = bandAt(e.clientX)
    if (i < 0) return
    dragging = true
    dragged = false
    tapX = e.clientX
    tapY = e.clientY
    pointerId = e.pointerId
    try {
      well.setPointerCapture(e.pointerId)
    } catch {}
    setActive(i, true)
    e.preventDefault()
  }

  const onPointerMove = (e: PointerEvent) => {
    if (!live) return
    if (!dragging || e.pointerId !== pointerId) {
      if (e.pointerType === "mouse" && !dragging) {
        const i = bandAt(e.clientX)
        if (i >= 0) setActive(i, true)
      }
      return
    }
    if (Math.hypot(e.clientX - tapX, e.clientY - tapY) > TAP_SLOP) dragged = true
    const i = bandAt(e.clientX)
    if (i >= 0) setActive(i, true)
  }

  const endPointer = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return
    const open = dragging && !dragged
    dragging = false
    pointerId = -1
    if (open) openSelected()
  }

  const onKey = (e: KeyboardEvent) => {
    if (!items.length) return
    if (e.key === "Enter") {
      e.preventDefault()
      openSelected()
      return
    }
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

  well.addEventListener("pointerdown", onPointerDown)
  well.addEventListener("pointermove", onPointerMove)
  well.addEventListener("pointerup", endPointer)
  well.addEventListener("pointercancel", endPointer)
  host.addEventListener("keydown", onKey)
  meta.addEventListener("click", onLoadClick)

  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
    if (live) measure()
  }) : null

  const pause = () => {
    live = false
    dragging = false
    pointerId = -1
    stopRaf()
    ro?.disconnect()
  }

  const resume = () => {
    live = true
    ro?.observe(well)
    measure()
    const reduced = reduceMotion()
    if (reduced) {
      sleeves.forEach((s) => {
        s.lift.x = s.goal.lift
        s.lean.x = s.goal.lean
        s.shift.x = s.goal.shift
        s.lift.v = s.lean.v = s.shift.v = 0
      })
      paintAllTransforms()
    } else wake()
  }

  return {
    sync,
    pause,
    resume,
    destroy: () => {
      pause()
      host.replaceChildren()
    }
  }
}
