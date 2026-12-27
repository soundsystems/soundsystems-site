// Track whether the last input was a pointer or the keyboard. Safari marks
// dialog-close focus restoration as :focus-visible, which paints the native
// blue ring after a tap. Pointer modality keeps that ring off; Tab and other
// keyboard focus still get the site hairline.

const KEYBOARD_KEYS = new Set([
  "Tab",
  "Escape",
  "Enter",
  " ",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown"
])

export const installInputModality = () => {
  const root = document.documentElement
  const set = (mode: "pointer" | "keyboard") => {
    root.dataset.input = mode
  }
  set("pointer")
  document.addEventListener("pointerdown", () => set("pointer"), true)
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (KEYBOARD_KEYS.has(e.key)) set("keyboard")
    },
    true
  )
}
