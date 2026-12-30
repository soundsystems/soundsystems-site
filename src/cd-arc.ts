// Circular arc paths for the services CD label. Each line sits on its own
// ring around the disc hole. The bottom half uses the same top arc, then the
// whole half is rotated 180deg so it reads like the original label.

export type ArcHalf = "top" | "bottom"

const round = (n: number): string => {
  const t = Math.round(n * 1000) / 1000
  return Object.is(t, -0) ? "0" : String(t)
}

const point = (cx: number, cy: number, r: number, angle: number): readonly [number, number] => [
  cx + r * Math.cos(angle),
  cy + r * Math.sin(angle)
]

/**
 * Circular arc path `d` for a baseline of `radius`, centered at (`cx`, `cy`).
 * The top half runs left to right over the top. A bottom half is the same
 * path, rotated with its group.
 */
export function arcPathD(
  radius: number,
  half: ArcHalf = "top",
  cx = radius,
  cy = radius,
  sweepDeg = 180
): string {
  const r = Math.max(radius, 0)
  const sweep = Math.max(sweepDeg, 1) * Math.PI / 180
  const large = sweepDeg > 180 ? 1 : 0
  if (half === "top") {
    const start = point(cx, cy, r, -Math.PI / 2 - sweep / 2)
    const end = point(cx, cy, r, -Math.PI / 2 + sweep / 2)
    return `M ${round(start[0])} ${round(start[1])} A ${round(r)} ${round(r)} 0 ${large} 1 ${round(end[0])} ${round(end[1])}`
  }
  const start = point(cx, cy, r, Math.PI / 2 + sweep / 2)
  const end = point(cx, cy, r, Math.PI / 2 - sweep / 2)
  return `M ${round(start[0])} ${round(start[1])} A ${round(r)} ${round(r)} 0 ${large} 0 ${round(end[0])} ${round(end[1])}`
}

export type SideClock = "left" | "right"

/**
 * Side-mark arc on the label rim. Right reads top to bottom through 3 o'clock.
 * Left reads bottom to top through 9 o'clock, so both stay upright-ish.
 */
export function sideArcPathD(
  radius: number,
  clock: SideClock,
  cx = radius,
  cy = radius,
  sweepDeg = 48
): string {
  const r = Math.max(radius, 0)
  const half = Math.max(sweepDeg, 1) * Math.PI / 360
  if (clock === "right") {
    const start = point(cx, cy, r, -half)
    const end = point(cx, cy, r, half)
    return `M ${round(start[0])} ${round(start[1])} A ${round(r)} ${round(r)} 0 0 1 ${round(end[0])} ${round(end[1])}`
  }
  const start = point(cx, cy, r, Math.PI - half)
  const end = point(cx, cy, r, Math.PI + half)
  return `M ${round(start[0])} ${round(start[1])} A ${round(r)} ${round(r)} 0 0 1 ${round(end[0])} ${round(end[1])}`
}

/** Sweep in degrees for a line of `width` set on `radius`. */
export function arcSweepDeg(width: number, radius: number): number {
  if (radius <= 0) return 360
  return (width / radius) * 180 / Math.PI
}

/** Radius that keeps `width` within `maxSweepDeg`. */
export function radiusForSweep(width: number, maxSweepDeg = 100): number {
  const sweep = Math.max(maxSweepDeg, 1) * Math.PI / 180
  return width / sweep
}

// Geist widths measured at the label sizes, stored in em so they scale.
const EM_WIDTH: Record<string, number> = {
  "side a": 5.1,
  "side b": 5.1,
  "Product & Design": 8.44,
  "Product strategy": 7.6,
  "UX and UI design": 7.76,
  "Design systems": 7.23,
  "Design advisory": 7.28,
  Engineering: 5.84,
  "Web apps": 4.53,
  "iOS and Android apps": 9.85,
  "APIs and backends": 8.71,
  "Audio engineering": 8.22,
  Commerce: 5.28,
  "Storefront operations": 9.67,
  "Conversion optimization": 10.97,
  "Inventory and fulfillment integrations": 16.8,
  "Inventory and fulfillment": 11.14,
  integrations: 5.41,
  Ongoing: 4.13,
  Retainers: 4.34,
  Maintenance: 5.91,
  "Launch support": 7.17,
  "Tour & Party DJ": 7.06
}

export function estimateEmWidth(text: string, bold = false): number {
  const known = EM_WIDTH[text]
  if (known !== undefined) return known
  return text.length * (bold ? 0.58 : 0.5)
}

/**
 * Keep each service on its own line when the arc can stay modest.
 * The long commerce line is wider than the label, so it breaks on a space
 * and the shorter tail sits on the next ring. Wording stays the same.
 */
export function fitServiceItems(items: ReadonlyArray<string>): ReadonlyArray<string> {
  const lines: string[] = []
  for (const item of items) {
    if (item === "Inventory and fulfillment integrations") {
      lines.push("Inventory and fulfillment", "integrations")
    } else {
      lines.push(item)
    }
  }
  return lines
}

export type ArcLine = {
  readonly text: string
  readonly kind: "side" | "name" | "item"
}

export type Point = readonly [number, number]

const orient = (a: Point, b: Point, c: Point): number =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

const segmentsCross = (a: Point, b: Point, c: Point, d: Point): boolean => {
  const o1 = orient(a, b, c)
  const o2 = orient(a, b, d)
  const o3 = orient(c, d, a)
  const o4 = orient(c, d, b)
  return (o1 > 0) !== (o2 > 0) && (o3 > 0) !== (o4 > 0)
}

const pointInPoly = (p: Point, poly: ReadonlyArray<Point>): boolean => {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]![0]
    const yi = poly[i]![1]
    const xj = poly[j]![0]
    const yj = poly[j]![1]
    const hit = (yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / ((yj - yi) || 1e-9) + xi
    if (hit) inside = !inside
  }
  return inside
}

/** True when two convex glyph quads share area. Touching edges count as clear. */
export function quadsOverlap(a: ReadonlyArray<Point>, b: ReadonlyArray<Point>): boolean {
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (segmentsCross(a[i]!, a[(i + 1) % a.length]!, b[j]!, b[(j + 1) % b.length]!)) return true
    }
  }
  return pointInPoly(a[0]!, b) || pointInPoly(b[0]!, a)
}

/** Outward order, matching the original label: side, name, then items. */
export function halfLines(
  side: string | null,
  name: string,
  items: ReadonlyArray<string>
): ReadonlyArray<ArcLine> {
  const lines: ArcLine[] = []
  if (side) lines.push({ text: side, kind: "side" })
  lines.push({ text: name, kind: "name" })
  for (const item of items) lines.push({ text: item, kind: "item" })
  return lines
}
