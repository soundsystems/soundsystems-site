import { readFileSync } from "node:fs"
import {
  changelogLines,
  parseChangelog,
  RELEASE_BULLET,
  RELEASE_HEADING,
} from "../src/parse-changelog.ts"

const UNRELEASED = /^##\s+Unreleased$/
const SECTION = /^##(?:\s|$)/
const GROUP = /^#{3,6}\s+\S/
const EMPTY_NOTE = /^(?:none|none yet|nothing yet|no changes|no changes yet)[.!]?$/i
const VERSION = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/

const hasText = (value) => typeof value === "string" && value.trim().length > 0
// Compare the numeric components, not lexical order ("0.15.9" < "0.15.10").
const newerVersion = (version, previous) => {
  const left = version.split(".").map(BigInt)
  const right = previous.split(".").map(BigInt)
  const index = left.findIndex((component, i) => component !== right[i])
  return index >= 0 && left[index] > right[index]
}
const validDate = (date) => {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const day = new Date(date + "T00:00:00Z")
  return !Number.isNaN(day.valueOf()) && day.toISOString().slice(0, 10) === date
}
const isPlaceholder = (line) =>
  !line || GROUP.test(line) || EMPTY_NOTE.test(RELEASE_BULLET.exec(line)?.[1] ?? line)

// The authenticated operator route rejects a malformed row anywhere in the
// file. Keep this at least as strict as readCmsChangelog in api/admin.ts.
const validCmsEntry = (entry) =>
  hasText(entry?.id) && validDate(entry.date) &&
  (entry.kind === "release" || entry.kind === "backfill") &&
  hasText(entry.title) && hasText(entry.summary) &&
  Array.isArray(entry.changes) && entry.changes.every(hasText) &&
  (entry.version === undefined || (typeof entry.version === "string" && VERSION.test(entry.version)))

const check = () => {
  const errors = []
  const markdown = readFileSync("CHANGELOG.md", "utf8")
  const { version } = JSON.parse(readFileSync("package.json", "utf8"))
  const cms = JSON.parse(readFileSync("CMS_CHANGELOG.json", "utf8"))
  const lines = changelogLines(markdown).map((line) => line.trim())
  const headings = lines.flatMap((line, index) => SECTION.test(line) ? [{ line, index }] : [])
  const unreleased = headings.filter(({ line }) => UNRELEASED.test(line))
  if (unreleased.length !== 1 || headings[0] !== unreleased[0]) {
    errors.push("CHANGELOG.md must start its release sections with one Unreleased heading.")
  }
  for (const { line, index } of unreleased) {
    const end = headings.find((heading) => heading.index > index)?.index ?? lines.length
    if (!lines.slice(index + 1, end).every(isPlaceholder)) {
      errors.push("CHANGELOG.md has public notes under Unreleased. Move shipped notes into an approved, dated release before deploying.")
      break
    }
  }
  for (const { line } of headings) {
    if (UNRELEASED.test(line)) continue
    const heading = RELEASE_HEADING.exec(line)
    if (!heading || !VERSION.test(heading[1]) || !validDate(heading[2])) {
      errors.push("CHANGELOG.md has a malformed release heading: " + line + ". Use ## X.Y.Z - YYYY-MM-DD.")
    }
  }

  const releases = parseChangelog(markdown)
  const latest = releases[0]
  if (!latest || !latest.changes.some((note) => !EMPTY_NOTE.test(note))) {
    errors.push("CHANGELOG.md needs a dated release with at least one rendered public change.")
  } else {
    const versions = releases.map((release) => release.version)
    if (new Set(versions).size !== versions.length) {
      errors.push("CHANGELOG.md has duplicate release versions.")
    }
    if (releases.slice(1).some((release) =>
      release.date > latest.date || newerVersion(release.version, latest.version)
    )) {
      errors.push("CHANGELOG.md lists a newer release below the first dated release.")
    }
    const headingIndex = headings.findIndex(({ line }) => RELEASE_HEADING.test(line))
    for (const line of lines.slice(headings[headingIndex].index + 1, headings[headingIndex + 1]?.index)) {
      if (line && !GROUP.test(line) && !RELEASE_BULLET.test(line)) {
        errors.push("The newest public release has a line the changelog renderer ignores. Use a - change bullet or a group heading.")
        break
      }
    }
  }
  if (typeof version !== "string" || !VERSION.test(version) || latest?.version !== version) {
    errors.push(`package.json version (${version}) must match the newest public release (${latest?.version ?? "missing"}).`)
  }

  if (cms?.schemaVersion !== 1 || !hasText(cms.title) || !Array.isArray(cms.entries)) {
    errors.push("CMS_CHANGELOG.json needs a valid schema version, title and entries.")
  } else {
    for (const [index, entry] of cms.entries.entries()) {
      if (!validCmsEntry(entry)) {
        errors.push(`CMS_CHANGELOG.json entries[${index}] is malformed.`)
      }
    }
    const cmsReleases = cms.entries.filter((entry) => entry?.kind === "release")
    const cmsLatest = cmsReleases[0]
    if (!cmsLatest || !validCmsEntry(cmsLatest) || !cmsLatest.version || !cmsLatest.changes.length) {
      errors.push("CMS_CHANGELOG.json needs a valid newest release with a version, date, title, summary and changes.")
    } else {
      if (cmsLatest.version !== latest?.version || cmsLatest.date !== latest.date) {
        errors.push(`CMS release ${cmsLatest.version} (${cmsLatest.date}) must match the newest public release version and date.`)
      }
      if (cmsReleases.slice(1).some((entry) =>
        validCmsEntry(entry) && (entry.date > cmsLatest.date ||
          (entry.version !== undefined && newerVersion(entry.version, cmsLatest.version)))
      )) {
        errors.push("CMS_CHANGELOG.json lists a newer release than its first release.")
      }
    }
  }
  return errors
}

const [mode, ...extra] = process.argv.slice(2)
if (extra.length || (mode !== undefined && mode !== "--vercel-build")) {
  console.error("Usage: node scripts/lint-release-notes.mjs [--vercel-build]")
  process.exitCode = 1
} else if (
  mode !== "--vercel-build" ||
  process.env.VERCEL_ENV === "production" ||
  process.env.VERCEL_TARGET_ENV === "production"
) {
  try {
    const errors = check()
    if (errors.length) {
      for (const error of errors) console.error("Release notes: " + error)
      process.exitCode = 1
    } else {
      console.log("Release notes: public and CMS release metadata match package.json; no pending public notes.")
    }
  } catch (error) {
    console.error("Release notes: could not read release sources:", error.message)
    process.exitCode = 1
  }
}
