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
      h.path.attrs({ d: "M32 11A21 21 0 0 1 37.44 11.72", stroke: "#E2ABFC", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M37.44 11.72A21 21 0 0 1 42.5 13.81", stroke: "#EBB2F5", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M42.5 13.81A21 21 0 0 1 46.85 17.15", stroke: "#F2B9F0", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M46.85 17.15A21 21 0 0 1 50.19 21.5", stroke: "#F7C1EB", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M50.19 21.5A21 21 0 0 1 52.28 26.56", stroke: "#FEC5E0", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M52.28 26.56A21 21 0 0 1 53 32", stroke: "#FFC9D2", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M53 32A21 21 0 0 1 52.28 37.44", stroke: "#FFCFC8", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M52.28 37.44A21 21 0 0 1 50.19 42.5", stroke: "#FFD7C8", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M50.19 42.5A21 21 0 0 1 46.85 46.85", stroke: "#FFE3D6", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M46.85 46.85A21 21 0 0 1 42.5 50.19", stroke: "#FFEFE6", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M42.5 50.19A21 21 0 0 1 37.44 52.28", stroke: "#F9F7EB", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M37.44 52.28A21 21 0 0 1 32 53", stroke: "#EAFAF0", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M32 53A21 21 0 0 1 26.56 52.28", stroke: "#D5F7E2", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M26.56 52.28A21 21 0 0 1 21.5 50.19", stroke: "#C2F5DB", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M21.5 50.19A21 21 0 0 1 17.15 46.85", stroke: "#B4F3E4", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M17.15 46.85A21 21 0 0 1 13.81 42.5", stroke: "#ABEFEF", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M13.81 42.5A21 21 0 0 1 11.72 37.44", stroke: "#A6EBF8", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M11.72 37.44A21 21 0 0 1 11 32", stroke: "#A7E4FF", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M11 32A21 21 0 0 1 11.72 26.56", stroke: "#ADDDFF", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M11.72 26.56A21 21 0 0 1 13.81 21.5", stroke: "#B6D4FF", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M13.81 21.5A21 21 0 0 1 17.15 17.15", stroke: "#C2CBFF", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M17.15 17.15A21 21 0 0 1 21.5 13.81", stroke: "#CAC3FF", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M21.5 13.81A21 21 0 0 1 26.56 11.72", stroke: "#D0B9FF", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.path.attrs({ d: "M26.56 11.72A21 21 0 0 1 32 11", stroke: "#D8AEFF", "stroke-width": "2", "stroke-opacity": "0.55", fill: "none" }),
      h.circle.attrs({ cx: "32", cy: "32", r: "9", fill: "none", stroke: "#ededed", "stroke-width": "1.2", "stroke-opacity": "0.8" }),
      h.circle.attrs({ cx: "32", cy: "32", r: "4.2", fill: "#000", stroke: "#ededed", "stroke-width": "1.2" })
    )
