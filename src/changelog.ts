// Public changelog: parsed from CHANGELOG.md (the canonical customer source,
// see .agents/skills/simple-changelogs-web-cms). Only used by /changelog,
// which exists on preview and local builds. In a production build the
// VERCEL_ENV define makes the condition below constant, so the markdown and
// this parser are removed from the client bundle.
import raw from "../CHANGELOG.md?raw"

export type Release = { version: string; date: string; changes: readonly string[] }

const HEADING = /^##\s+(\d+\.\d+\.\d+)\s+-\s+(\d{4}-\d{2}-\d{2})\s*$/
const BULLET = /^\s*-\s+(.+?)\s*$/

export const parseChangelog = (markdown: string): readonly Release[] => {
  const releases: { version: string; date: string; changes: string[] }[] = []
  let current: (typeof releases)[number] | undefined
  // HTML comments carry signature metadata; they are never copy.
  for (const line of markdown.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/)) {
    const heading = HEADING.exec(line.trim())
    if (heading) {
      current = { version: heading[1]!, date: heading[2]!, changes: [] }
      releases.push(current)
    } else if (line.startsWith("## ")) {
      current = undefined // Unreleased or another section
    } else if (current) {
      const bullet = BULLET.exec(line)
      if (bullet) current.changes.push(bullet[1]!)
    }
  }
  return releases
}

export const releases: readonly Release[] =
  import.meta.env.VERCEL_ENV !== "production" ? parseChangelog(raw) : []
