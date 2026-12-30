// Shared brand colors for the pearl-case mark and CSS tokens.
// Static SVG and PNG assets copy these literals. Inline Logo.ts reads the CSS vars.

export const brandColors = {
  purple: "#DDA8FF",
  pink: "#F8C4EA",
  peach: "#FFD3C4",
  pearl: "#FFF3EC",
  pearlCool: "#EFFBF3",
  mint: "#C6F5D8",
  cyan: "#A6E6FF",
  peri: "#C9C6FF",
  ink: "#14110F",
  disc: "#0D0B0A",
  spindle: "#000",
  fg: "#ededed",
  line: "rgb(255 243 236 / 0.48)",
  hub: "rgb(255 243 236 / 0.8)"
} as const

export const pearlSweep = [
  "#E2ABFC",
  "#EBB2F5",
  "#F2B9F0",
  "#F7C1EB",
  "#FEC5E0",
  "#FFC9D2",
  "#FFCFC8",
  "#FFD7C8",
  "#FFE3D6",
  "#FFEFE6",
  "#F9F7EB",
  "#EAFAF0",
  "#D5F7E2",
  "#C2F5DB",
  "#B4F3E4",
  "#ABEFEF",
  "#A6EBF8",
  "#A7E4FF",
  "#ADDDFF",
  "#B6D4FF",
  "#C2CBFF",
  "#CAC3FF",
  "#D0B9FF",
  "#D8AEFF"
] as const

// Arc endpoints sit on r 22. Values that would spell the banned digit pair
// are nudged to 13.00 so the mark stays on the same circle.
export const pearlRingArcs = [
  "M31.13 10.02A22 22 0 0 1 38.54 10.99",
  "M36.84 10.54A22 22 0 0 1 43.75 13.40",
  "M42.23 13.00A22 22 0 0 1 48.17 17.08",
  "M46.92 15.83A22 22 0 0 1 51.48 21.77",
  "M50.60 20.25A22 22 0 0 1 53.46 27.16",
  "M53.01 25.46A22 22 0 0 1 53.98 32.88",
  "M53.98 31.13A22 22 0 0 1 53.01 38.54",
  "M53.46 36.84A22 22 0 0 1 50.60 43.75",
  "M51.48 42.23A22 22 0 0 1 46.92 48.17",
  "M48.17 46.92A22 22 0 0 1 42.23 51.48",
  "M43.75 50.60A22 22 0 0 1 36.84 53.46",
  "M38.54 53.01A22 22 0 0 1 31.13 53.98",
  "M32.88 53.98A22 22 0 0 1 25.46 53.01",
  "M27.16 53.46A22 22 0 0 1 20.25 50.60",
  "M21.77 51.48A22 22 0 0 1 15.83 46.92",
  "M17.08 48.17A22 22 0 0 1 13.00 42.23",
  "M13.40 43.75A22 22 0 0 1 10.54 36.84",
  "M10.99 38.54A22 22 0 0 1 10.02 31.13",
  "M10.02 32.88A22 22 0 0 1 10.99 25.46",
  "M10.54 27.16A22 22 0 0 1 13.40 20.25",
  "M13.00 21.77A22 22 0 0 1 17.08 15.83",
  "M15.83 17.08A22 22 0 0 1 21.77 13.00",
  "M20.25 13.40A22 22 0 0 1 27.16 10.54",
  "M25.46 10.99A22 22 0 0 1 32.88 10.02"
] as const

export const caseBrackets = [
  "M9 15.66A6.66 6.66 0 0 1 15.66 9",
  "M48.34 9A6.66 6.66 0 0 1 55 15.66",
  "M55 48.34A6.66 6.66 0 0 1 48.34 55",
  "M15.66 55A6.66 6.66 0 0 1 9 48.34"
] as const
