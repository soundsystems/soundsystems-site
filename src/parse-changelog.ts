export type Release = { version: string; date: string; changes: readonly string[] }

export const RELEASE_HEADING = /^##\s+(\d+\.\d+\.\d+)\s+-\s+(\d{4}-\d{2}-\d{2})\s*$/
export const RELEASE_BULLET = /^\s*-\s+(.+?)\s*$/

export const changelogLines = (markdown: string): string[] =>
  markdown.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/)

export const parseChangelog = (markdown: string): readonly Release[] => {
  const releases: { version: string; date: string; changes: string[] }[] = []
  let current: (typeof releases)[number] | undefined
  // HTML comments carry signature metadata; they are never copy.
  for (const line of changelogLines(markdown)) {
    const heading = RELEASE_HEADING.exec(line.trim())
    if (heading) {
      current = { version: heading[1]!, date: heading[2]!, changes: [] }
      releases.push(current)
    } else if (line.startsWith("## ")) {
      current = undefined // Unreleased or another section
    } else if (current) {
      const bullet = RELEASE_BULLET.exec(line)
      if (bullet) current.changes.push(bullet[1]!)
    }
  }
  return releases
}
