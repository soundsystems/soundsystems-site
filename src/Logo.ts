import type { Html } from "@effect/ui/html"
import { caseBrackets, pearlRingArcs, pearlSweep } from "./brand-colors.ts"

// Pearl-case CD logo, inline SVG. Header mark. Favicon uses the small variant.
export const Logo = <M>(h: Html.H<M>) =>
  h.svg
    .class("logo")
    .attrs({
      viewBox: "0 0 64 64",
      role: "img",
      "aria-label": "sound systems"
    })
    .children(
      h.rect.attrs({
        x: "1",
        y: "1",
        width: "62",
        height: "62",
        rx: "13",
        fill: "var(--sndsys-ink)",
        stroke: "var(--sndsys-line)",
        "stroke-width": "1.5"
      }),
      h.g.attrs({
        stroke: "var(--sndsys-line)",
        "stroke-width": "1.5",
        "stroke-linecap": "round",
        fill: "none"
      }).children(
        ...caseBrackets.map((d) => h.path.attr("d", d))
      ),
      h.circle.attrs({ cx: "32", cy: "32", r: "22", fill: "var(--sndsys-disc)" }),
      ...pearlRingArcs.map((d, i) =>
        h.path.attrs({
          d,
          stroke: pearlSweep[i],
          "stroke-width": "3.3",
          fill: "none"
        })
      ),
      h.circle.attrs({
        cx: "32",
        cy: "32",
        r: "6.66",
        fill: "none",
        stroke: "var(--sndsys-pearl)",
        "stroke-width": "1.5",
        "stroke-opacity": "0.8"
      }),
      h.circle.attrs({ cx: "32", cy: "32", r: "3.3", fill: "var(--sndsys-spindle)" })
    )
