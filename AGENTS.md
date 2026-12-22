# Repository guidance

## Public releases

- Use the repo's Simple Changelogs Web + CMS workflow. Document every customer-visible change in `CHANGELOG.md`; pending notes belong in `Unreleased` during development and preview. The public `/changelog` only renders dated, numbered releases.
- Before any customer-visible production deployment, get approval for the exact version. Move only changes that will ship into its dated release, and sync the package version and CMS release version/date. Keep public copy, operator copy and developer history separate. Do not roll over `Unreleased` automatically, bump a version without approval, or present previews as shipped.
- Run `pnpm changelog:check` and `pnpm changelog:lint-release` on the production candidate. The release lint runs automatically for Vercel production builds when Vercel exposes its system environment variables. Ordinary PR and preview builds don't apply the release rule. CI or a manual release using another build path should run the explicit command against the exact candidate; keep system variables exposed. A preview promoted without rebuilding must pass the explicit check first.
- Internal-only work can use `release:none`, keep the last synchronized public release version, and skip adding public notes. It cannot use this to deploy pending customer notes. The lint checks notes already present and their alignment; it cannot infer that a feature was missing a note. Review the release diff for completeness.
- After deployment, open the live `/changelog` and verify the expected version and notes are visible before calling the release shipped.
