import type { Html } from "@effect/ui/html"

// Jewel-case CD logo, inline SVG. Same artwork as /favicon.svg.
export const Logo = <M>(h: Html.H<M>) =>
  h.svg
    .class("logo")
    .attrs({
      viewBox: "0 0 64 64",
      role: "img",
      "aria-label": "sound systems"
    })
    .children(
      h.rect.attrs({ x: "3", y: "2", width: "58", height: "60", rx: "3", fill: "#ffffff", "fill-opacity": "0.06", stroke: "#ededed", "stroke-width": "2" }),
      h.rect.attrs({ x: "7", y: "6", width: "50", height: "52", rx: "1.5", fill: "none", stroke: "#ededed", "stroke-width": "1", "stroke-opacity": "0.35" }),
      h.g.attrs({ stroke: "#ededed", "stroke-width": "1.4", fill: "none", opacity: "0.8" }).children(
        h.path.attr("d", "M9 12v4M9 12h4"),
        h.path.attr("d", "M55 12v4M55 12h-4"),
        h.path.attr("d", "M9 52v-4M9 52h4"),
        h.path.attr("d", "M55 52v-4M55 52h-4")
      ),
      h.circle.attrs({ cx: "32", cy: "32", r: "21", fill: "#111", stroke: "#ededed", "stroke-width": "1.6" }),
      h.circle.attrs({ cx: "32", cy: "32", r: "20", fill: "none", stroke: "#ffffff", "stroke-opacity": "0.12", "stroke-width": "1" }),
      h.path.attrs({ d: "M32 11a21 21 0 0 1 21 21", stroke: "#9fe8ff", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M53 32a21 21 0 0 1-21 21", stroke: "#e0a8ff", "stroke-width": "2", "stroke-opacity": "0.5", fill: "none" }),
      h.path.attrs({ d: "M32 53a21 21 0 0 1-21-21", stroke: "#ffe39a", "stroke-width": "2", "stroke-opacity": "0.45", fill: "none" }),
      h.circle.attrs({ cx: "32", cy: "32", r: "9", fill: "none", stroke: "#ededed", "stroke-width": "1.2", "stroke-opacity": "0.8" }),
      h.circle.attrs({ cx: "32", cy: "32", r: "4.2", fill: "#000", stroke: "#ededed", "stroke-width": "1.2" })
    )
