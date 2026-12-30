// Circular arc paths for the services CD label. Each line sits on its own
// semicircle around the disc hole: the top half runs left to right over the
// top, and the bottom half runs right to left under the bottom so the type
// stays oriented the way the rotated half already reads.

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
 * `sweepDeg` is the covered angle; 180 is the usual semicircle. A wider sweep
 * is only for a line that cannot fit its semicircle.
 */
export function arcPathD(
  radius: number,
  half: ArcHalf,
  cx = radius,
  cy = radius,
  sweepDeg = 180
): string {
  const r = Math.max(radius, 0)
  const sweep = Math.max(sweepDeg, 1) * Math.PI / 180
  const large = sweepDeg > 180 ? 1 : 0
  if (half === "top") {
    // Clockwise from the left side of the arc, over the top, to the right.
    const start = point(cx, cy, r, -Math.PI / 2 - sweep / 2)
    const end = point(cx, cy, r, -Math.PI / 2 + sweep / 2)
    return `M ${round(start[0])} ${round(start[1])} A ${round(r)} ${round(r)} 0 ${large} 1 ${round(end[0])} ${round(end[1])}`
  }
  // Counter-clockwise from the left side, under the bottom, to the right.
  // Glyphs sit with their feet toward the hole, so the line reads upright
  // once the disc has turned this half to the top.
  const start = point(cx, cy, r, Math.PI / 2 + sweep / 2)
  const end = point(cx, cy, r, Math.PI / 2 - sweep / 2)
  return `M ${round(start[0])} ${round(start[1])} A ${round(r)} ${round(r)} 0 ${large} 0 ${round(end[0])} ${round(end[1])}`
}

/** Sweep that can hold `widthEm` on a conservative inner radius, capped so ends stay near the half. */
export function arcSweepDeg(widthEm: number, radiusEm: number): number {
  const needed = (widthEm / Math.max(radiusEm, 0.5)) * 180 / Math.PI
  if (needed <= 170) return 180
  return Math.min(250, Math.ceil(needed + 8))
}

/** Length of the semicircle a line is set on. */
export function arcLength(radius: number): number {
  return Math.PI * Math.max(radius, 0)
}

// Generous em widths so a line wraps before it can run off its arc.
const EM_REGULAR = 0.46
const EM_BOLD = 0.55

export function estimateEmWidth(text: string, bold = false): number {
  return text.length * (bold ? EM_BOLD : EM_REGULAR)
}

/**
 * Split a line on spaces when it cannot fit `maxEm` without crowding.
 * Wording stays the same; only the break points change.
 */
export function wrapArcLine(text: string, maxEm: number, bold = false): ReadonlyArray<string> {
  if (estimateEmWidth(text, bold) <= maxEm) return [text]
  const words = text.split(" ")
  if (words.length < 2) return [text]
  const lines: string[] = []
  let current = words[0]!
  for (let i = 1; i < words.length; i++) {
    const next = `${current} ${words[i]!}`
    if (estimateEmWidth(next, bold) <= maxEm) current = next
    else {
      lines.push(current)
      current = words[i]!
    }
  }
  lines.push(current)
  return lines
}

/** Usable arc length in em, with a small inset so end glyphs stay on the label. */
export function arcCapacityEm(radiusEm: number): number {
  return arcLength(radiusEm) * 0.9
}

/**
 * How far the ends of a centered line drop below the crown of its arc.
 * A long line on a small radius drops into the next ring.
 */
export function arcDropEm(widthEm: number, radiusEm: number): number {
  const radius = Math.max(radiusEm, 0.4)
  const half = widthEm / (2 * radius)
  if (half >= Math.PI / 2) return Number.POSITIVE_INFINITY
  return radius * (1 - Math.cos(half))
}

// Side A lines that already read cleanly drop by about this much. Past it,
// the ends land in the neighboring ring.
const MAX_DROP_EM = 1.85

/** Conservative desktop radii, in em, matching the label rhythm in CSS. */
const HUB_EM = 3
const BASE_EM = 0.28
const SIDE_LH_EM = 1.08
const NAME_LH_EM = 1.35
const NAME_MB_EM = 0.15
const ITEM_LH_EM = 1.35

export function topItemRadiusEm(itemCount: number, index: number, nameCount = 1): number {
  const outer = HUB_EM + SIDE_LH_EM + nameCount * (NAME_LH_EM + NAME_MB_EM) + itemCount * ITEM_LH_EM
  return outer - SIDE_LH_EM - nameCount * (NAME_LH_EM + NAME_MB_EM) - index * ITEM_LH_EM - ITEM_LH_EM / 2 - BASE_EM
}

export function lineFitsArc(text: string, radiusEm: number, bold = false): boolean {
  const width = estimateEmWidth(text, bold)
  if (width > arcCapacityEm(radiusEm)) return false
  return arcDropEm(width, radiusEm) <= MAX_DROP_EM
}

/**
 * Keep each service on one arc when it fits. A group may gain one extra
 * line so a long phrase can break on a space, and no more: another line
 * would push the side label through the label edge. Wording stays the same.
 */
export function fitServiceItems(items: ReadonlyArray<string>): ReadonlyArray<string> {
  const maxLines = Math.max(items.length, Math.min(4, items.length + 1))
  const lines = [...items]
  while (lines.length < maxLines) {
    const ranked = lines
      .map((line, i) => ({ line, i, radius: topItemRadiusEm(Math.max(lines.length, 4), i) }))
      .filter(({ line, radius }) => line.includes(" ") && !lineFitsArc(line, radius))
      .sort((a, b) => estimateEmWidth(b.line) / b.radius - estimateEmWidth(a.line) / a.radius)
    const index = ranked[0]?.i ?? -1
    if (index < 0) break
    const line = lines[index]!
    const words = line.split(" ")
    // Leave the shortest suffix on the inner ring, where the radius is smallest.
    let splitAt = words.length - 1
    for (let i = words.length - 1; i >= 1; i--) {
      const head = words.slice(0, i).join(" ")
      const tail = words.slice(i).join(" ")
      splitAt = i
      if (estimateEmWidth(head) <= estimateEmWidth(line) * 0.72 && tail.includes(" ") === false) break
      if (estimateEmWidth(tail) >= estimateEmWidth(line) * 0.28) break
    }
    const head = words.slice(0, splitAt).join(" ")
    const tail = words.slice(splitAt).join(" ")
    if (!head || !tail) break
    lines.splice(index, 1, head, tail)
  }
  return lines
}
