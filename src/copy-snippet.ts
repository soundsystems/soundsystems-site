// Footer `pnpx sndsys` snippet: click, tap, Enter or Space copies the command
// to the clipboard. The button swaps to "copied" for a moment (both labels sit
// in one grid cell, see .copy-snippet in styles.css, so nothing moves) and a
// visually hidden status announces it.

const COPIED_MS = 1500

const fallbackCopy = (text: string): boolean => {
  const area = document.createElement("textarea")
  area.value = text
  area.setAttribute("readonly", "")
  area.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none"
  document.body.appendChild(area)
  area.select()
  let ok = false
  try {
    ok = document.execCommand("copy")
  } catch {
    ok = false
  }
  area.remove()
  return ok
}

const copy = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the legacy path (e.g. clipboard permission denied).
  }
  return fallbackCopy(text)
}

export const installCopySnippet = () => {
  const timers = new WeakMap<HTMLElement, number>()
  document.addEventListener("click", async (e) => {
    const btn = (e.target as Element | null)?.closest<HTMLButtonElement>("button[data-copy]")
    if (!btn) return
    const ok = await copy(btn.dataset.copy ?? "")
    if (!ok) return
    btn.classList.add("is-copied")
    const status = btn.querySelector<HTMLElement>("[data-copy-status]")
    if (status) status.textContent = "copied"
    window.clearTimeout(timers.get(btn))
    timers.set(
      btn,
      window.setTimeout(() => {
        btn.classList.remove("is-copied")
        if (status) status.textContent = ""
      }, COPIED_MS)
    )
  })
}
