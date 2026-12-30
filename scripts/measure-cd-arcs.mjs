// Measure the services CD arcs in a browser. Checks rendered font size against
// the expected main sizes, radial steps, rim and hole clearance, whether
// rotated ink boxes from different lines intersect, and whether the curved
// side marks clear every arc, the hole, and the rim.
//
//   node scripts/measure-cd-arcs.mjs http://localhost:5173/
//
// Needs Playwright and a Chrome channel install.

import { chromium } from "playwright"

function orient(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

function quadsOverlap(a, b) {
  const cross = (p, q, r, s) => {
    const o1 = orient(p, q, r)
    const o2 = orient(p, q, s)
    const o3 = orient(r, s, p)
    const o4 = orient(r, s, q)
    return (o1 > 0) !== (o2 > 0) && (o3 > 0) !== (o4 > 0)
  }
  const inside = (p, poly) => {
    let hit = false
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const yi = poly[i][1]
      const yj = poly[j][1]
      if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((poly[j][0] - poly[i][0]) * (p[1] - yi)) / ((yj - yi) || 1e-9) + poly[i][0]) {
        hit = !hit
      }
    }
    return hit
  }
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (cross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true
    }
  }
  return inside(a[0], b) || inside(b[0], a)
}

const url = process.argv[2] ?? "http://localhost:5173/"

const viewports = [
  { name: "desktop", width: 1440, height: 900, item: 14.4, side: 11.52 },
  { name: "phone", width: 390, height: 844, item: 10.64, side: 8.7 },
  { name: "mid", width: 1100, height: 900, item: 9.67, side: 11.52 }
]

async function readFace(page, faceSel) {
  return page.evaluate((sel) => {
    const face = document.querySelector(sel)
    const label = face.querySelector(".cd-label")
    const hole = face.querySelector(".cd-hole")
    const lr = label.getBoundingClientRect()
    const hr = hole.getBoundingClientRect()
    const cx = lr.left + lr.width / 2
    const cy = lr.top + lr.height / 2
    const canvas = document.createElement("canvas")
    const ctx = canvas.getContext("2d")
    const lines = [...face.querySelectorAll(".cd-arc")].map((svg) => {
      const text = svg.querySelector("text")
      const cs = getComputedStyle(text)
      const scale = svg.getBoundingClientRect().width / 100
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
      const ctm = text.getScreenCTM()
      const glyphs = []
      const n = text.getNumberOfChars()
      let minR = Infinity
      let maxR = 0
      for (let i = 0; i < n; i++) {
        const ch = text.textContent[i]
        if (ch === " ") continue
        const start = text.getStartPositionOfChar(i)
        const rot = (text.getRotationOfChar(i) * Math.PI) / 180
        const metrics = ctx.measureText(ch)
        const local = [
          [-metrics.actualBoundingBoxLeft, -metrics.actualBoundingBoxAscent],
          [metrics.actualBoundingBoxRight, -metrics.actualBoundingBoxAscent],
          [metrics.actualBoundingBoxRight, metrics.actualBoundingBoxDescent],
          [-metrics.actualBoundingBoxLeft, metrics.actualBoundingBoxDescent]
        ]
        const corners = local.map(([x, y]) => {
          const lx = start.x + x * Math.cos(rot) - y * Math.sin(rot)
          const ly = start.y + x * Math.sin(rot) + y * Math.cos(rot)
          const p = new DOMPoint(lx, ly).matrixTransform(ctm)
          const r = Math.hypot(p.x - cx, p.y - cy)
          minR = Math.min(minR, r)
          maxR = Math.max(maxR, r)
          return [p.x, p.y]
        })
        glyphs.push(corners)
      }
      const start = text.getStartPositionOfChar(0)
      const end = text.getEndPositionOfChar(n - 1)
      const s = new DOMPoint(start.x, start.y).matrixTransform(ctm)
      const e = new DOMPoint(end.x, end.y).matrixTransform(ctm)
      let sweep = Math.abs(Math.atan2(e.y - cy, e.x - cx) - Math.atan2(s.y - cy, s.x - cx)) * 180 / Math.PI
      if (sweep > 180) sweep = 360 - sweep
      const first = glyphs[0]?.[0]
      const last = glyphs[glyphs.length - 1]?.[0]
      return {
        text: text.textContent,
        half: svg.classList.contains("cd-arc-side") ? "mark" : svg.closest(".cd-rot") ? "bottom" : "top",
        kind: svg.classList.contains("cd-arc-name") ? "name" : svg.classList.contains("cd-arc-side") ? "side" : "item",
        hidden: svg.getAttribute("aria-hidden") === "true",
        clock: svg.classList.contains("cd-arc-side")
          ? ((first?.[0] ?? cx) >= cx ? "right" : "left")
          : null,
        startY: first?.[1] ?? 0,
        endY: last?.[1] ?? 0,
        font: +(parseFloat(cs.fontSize) * scale).toFixed(2),
        radius: svg.getBoundingClientRect().width / 2,
        glyphs,
        minR,
        maxR,
        sweep
      }
    })
    return {
      labelR: lr.width / 2,
      holeR: hr.width / 2,
      itemLh: parseFloat(getComputedStyle(face).getPropertyValue("--cd-item-lh")),
      lines
    }
  }, faceSel)
}

function audit(label, face, expect) {
  const problems = []
  const marks = face.lines.filter((line) => line.kind === "side")
  if (marks.length !== 2) problems.push(`${label} expected 2 side marks, got ${marks.length}`)
  if (marks.filter((line) => line.hidden).length !== 1) {
    problems.push(`${label} expected one decorative side mark`)
  }
  const right = marks.find((line) => line.clock === "right")
  const left = marks.find((line) => line.clock === "left")
  if (!right || right.startY >= right.endY) problems.push(`${label} right side mark should read top to bottom`)
  if (!left || left.startY <= left.endY) problems.push(`${label} left side mark should read bottom to top`)
  const topName = face.lines.find((line) => line.kind === "name" && line.half === "top")
  const bottomName = face.lines.find((line) => line.kind === "name" && line.half === "bottom")
  if (!topName || !bottomName) problems.push(`${label} missing a group heading`)
  else if (Math.abs(topName.radius - bottomName.radius) > 0.6) {
    problems.push(`${label} heading radii ${topName.radius.toFixed(2)} vs ${bottomName.radius.toFixed(2)}`)
  }
  for (const line of face.lines) {
    const want = line.kind === "side" ? expect.side : expect.item
    if (Math.abs(line.font - want) > 0.05) {
      problems.push(`${label} "${line.text}" font ${line.font} != ${want}`)
    }
    if (line.minR < face.holeR + 1) problems.push(`${label} "${line.text}" hits the hole`)
    if (line.maxR > face.labelR - 0.4) problems.push(`${label} "${line.text}" hits the rim`)
  }
  for (const half of ["top", "bottom"]) {
    const group = face.lines.filter((line) => line.half === half)
    for (let i = 1; i < group.length; i++) {
      const step = group[i - 1].radius - group[i].radius
      if (step + 0.05 < face.itemLh && group[i].kind !== "side") {
        // Side labels use their own line box; item rings must clear one item line.
        if (group[i - 1].kind !== "side") {
          problems.push(`${label} step ${step.toFixed(2)} < line ${face.itemLh.toFixed(2)}`)
        }
      }
    }
  }
  for (let i = 0; i < face.lines.length; i++) {
    for (let j = i + 1; j < face.lines.length; j++) {
      let hit = false
      for (const g of face.lines[i].glyphs) {
        for (const h of face.lines[j].glyphs) {
          if (quadsOverlap(g, h)) {
            hit = true
            break
          }
        }
        if (hit) break
      }
      if (hit) problems.push(`${label} overlap "${face.lines[i].text}" / "${face.lines[j].text}"`)
    }
  }
  return problems
}

const browser = await chromium.launch({ channel: "chrome", args: ["--disable-gpu"] })
const problems = []
const radii = []
for (const vp of viewports) {
  const page = await browser.newPage({
    viewport: { width: vp.width, height: vp.height },
    reducedMotion: "reduce"
  })
  await page.goto(url, { waitUntil: "networkidle" })
  await page.evaluate(() => document.fonts.ready)
  await page.locator(".cd-scene").scrollIntoViewIfNeeded()
  await page.waitForTimeout(200)
  const faceA = await readFace(page, ".cd-face:not(.cd-back)")
  problems.push(...audit(`${vp.name} A`, faceA, vp))
  await page.locator(".cd-scene").click()
  await page.waitForTimeout(900)
  const faceB = await readFace(page, ".cd-face.cd-back")
  problems.push(...audit(`${vp.name} B`, faceB, vp))
  for (const [side, face] of [["A", faceA], ["B", faceB]]) {
    const topName = face.lines.find((line) => line.kind === "name" && line.half === "top")
    const bottomName = face.lines.find((line) => line.kind === "name" && line.half === "bottom")
    radii.push({
      view: vp.name,
      side,
      top: topName ? +topName.radius.toFixed(2) : null,
      bottom: bottomName ? +bottomName.radius.toFixed(2) : null,
      topMaxR: topName ? +topName.maxR.toFixed(2) : null,
      bottomMaxR: bottomName ? +bottomName.maxR.toFixed(2) : null,
      labelR: +face.labelR.toFixed(2)
    })
  }
  await page.close()
}
await browser.close()

if (problems.length) {
  console.error(problems.join("\n"))
  process.exit(1)
}
console.log(JSON.stringify(radii, null, 2))
console.log("PASS arcs: fonts, steps, clearance, markers, and rotated ink boxes")
