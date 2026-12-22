// Public changelog: parsed from CHANGELOG.md (the canonical customer source,
// see .agents/skills/simple-changelogs-web-cms). Rendered at /changelog in
// every environment: local, preview and production.
import raw from "../CHANGELOG.md?raw"

import { parseChangelog, type Release } from "./parse-changelog.ts"

export { parseChangelog, type Release }

export const releases: readonly Release[] = parseChangelog(raw)
