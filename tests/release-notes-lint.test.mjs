import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const cmd = fileURLToPath(new URL("../scripts/lint-release-notes.mjs", import.meta.url))
const clean = "# Changelog\n\n## Unreleased\n\n## 1.2.3 - 2026-12-21\n\n- Already released.\n"
const cmsEntry = {
  kind: "release",
  version: "1.2.3",
  date: "2026-12-21",
  id: "test-release",
  title: "Test release",
  summary: "Operator-only summary",
  changes: ["Already released."],
}

const lint = (t, { markdown = clean, cms = cmsEntry, history = [], version = "1.2.3", args = [], env = {} } = {}) => {
  const cwd = mkdtempSync(join(tmpdir(), "sndsys-release-lint-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  writeFileSync(join(cwd, "CHANGELOG.md"), markdown)
  writeFileSync(join(cwd, "CMS_CHANGELOG.json"), JSON.stringify({
    schemaVersion: 1,
    title: "Operator history",
    entries: [cms, ...history],
  }))
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ version }))
  return spawnSync(process.execPath, [cmd, ...args], {
    cwd,
    env: { ...process.env, VERCEL_ENV: "", VERCEL_TARGET_ENV: "", ...env },
    encoding: "utf8",
  })
}

const pending = clean.replace("## Unreleased", "## Unreleased\n\n### Mixer\n\n- A new control.")

test("a synchronized repository with no customer changes can release without a new version", (t) => {
  const result = lint(t, {
    markdown: clean.replace("## Unreleased", "## Unreleased\n\n<!-- Metadata -->\n\n### Mixer\n\n- No changes yet."),
  })
  assert.equal(result.status, 0, result.stderr)
})

test("pending public notes do not block a Vercel preview build", (t) => {
  const result = lint(t, { markdown: pending, args: ["--vercel-build"], env: { VERCEL_ENV: "preview" } })
  assert.equal(result.status, 0, result.stderr)
})

test("pending notes block explicit CI lint and both production environment signals", (t) => {
  for (const config of [
    {},
    { args: ["--vercel-build"], env: { VERCEL_ENV: "production" } },
    { args: ["--vercel-build"], env: { VERCEL_TARGET_ENV: "production" } },
  ]) {
    const result = lint(t, { markdown: pending, ...config })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /public notes under Unreleased/)
  }
})

test("malformed release headings and notes ignored by the public renderer fail", (t) => {
  const badDate = lint(t, { markdown: clean.replace("2026-12-21", "2026-02-30") })
  assert.equal(badDate.status, 1)
  assert.match(badDate.stderr, /malformed release heading/)
  const hidden = lint(t, { markdown: clean.replace("- Already released.", "- Already released.\n* Ignored note.") })
  assert.equal(hidden.status, 1)
  assert.match(hidden.stderr, /renderer ignores/)
})

test("a mismatched latest package version, CMS version or CMS date fails", (t) => {
  const packageVersion = lint(t, { version: "1.2.4" })
  assert.equal(packageVersion.status, 1)
  assert.match(packageVersion.stderr, /package.json version/)
  for (const cms of [{ ...cmsEntry, version: "1.2.4" }, { ...cmsEntry, date: "2026-12-20" }]) {
    const result = lint(t, { cms })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /must match the newest public release version and date/)
  }
})

test("malformed latest CMS note fails even if its declared version and date match", (t) => {
  const result = lint(t, { cms: { ...cmsEntry, changes: [" "] } })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /needs a valid newest release/)
})

test("a malformed older CMS row would break the operator page and blocks release", (t) => {
  const result = lint(t, {
    history: [{ ...cmsEntry, version: "1.2.2", date: "2026-12-20", title: null }],
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /entries\[1\] is malformed/)
})

test("an out-of-order higher release fails even when the newest-looking headers agree", (t) => {
  const publicRelease = lint(t, { markdown: clean + "\n## 9.0.0 - 2026-12-21\n- Hidden below.\n" })
  const cmsRelease = lint(t, {
    history: [{ ...cmsEntry, id: "higher-release", version: "9.0.0" }],
  })
  assert.equal(publicRelease.status, 1)
  assert.match(publicRelease.stderr, /newer release below/)
  assert.equal(cmsRelease.status, 1)
  assert.match(cmsRelease.stderr, /newer release than/)
})
