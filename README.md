# Sound Systems

Skeleton portfolio for soundsys.co. TypeScript, Effect + Effect UI (stock `@effect/ui-kit`), Tailwind v4 for layout and a centered contact dialog. Prerendered to static HTML by `@effect/ui/html/HtmlServerVite`, then hydrated.

- `pnpm dev`, `pnpm build`, `pnpm typecheck`
- Effect UI is installed from pkg.pr.new snapshots, pinned to commit `9a74c8278e18ceea2ef0aa153d1b78fb69a8694a` (Effect-TS/ui main, 2026-11-30). The lockfile's integrity hashes for those two tarballs were added by hand, because pnpm omits them for URL deps and `--frozen-lockfile` then refuses to install.
- Placeholder tracklist and project pages are build-time gated on `VERCEL_ENV`. They are hidden when `VERCEL_ENV=production`, and shown on preview and local builds. Contact is `j@soundsys.co`.
