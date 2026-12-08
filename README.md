# Sound Systems

Skeleton portfolio for soundsys.co. TypeScript, Effect + Effect UI (stock `@effect/ui-kit`), Tailwind v4 for layout and a centered contact dialog. Prerendered to static HTML by `@effect/ui/html/HtmlServerVite`, then hydrated.

- `pnpm dev`, `pnpm build`, `pnpm typecheck`
- Effect UI is installed from pkg.pr.new snapshots, pinned to commit `9a74c8278e18ceea2ef0aa153d1b78fb69a8694a` (Effect-TS/ui main, 2026-11-30). The lockfile's integrity hashes for those two tarballs were added by hand, because pnpm omits them for URL deps and `--frozen-lockfile` then refuses to install.
- Placeholder tracklist and project pages are build-time gated on `VERCEL_ENV`. They are hidden when `VERCEL_ENV=production`, and shown on preview and local builds. Contact is `j@soundsys.co`.

## Sound, player and /admin

- Speaker toggle under each disc (off by default, remembered in localStorage). Lazy Web Audio engine in `src/sound-engine.ts`: an AudioWorklet "deck" scrubs a sample at the platter's signed speed (one revolution = 1.8s, 33 1/3 rpm). The scratch sample is synthesized in code (formant "ahh"/"ohh" stabs over a quiet bed).
- Home disc player (`src/player.ts`): `/api/playlist` returns the tracks; with none, the player UI stays hidden. One track at a time is decoded to mono 22.05kHz Int16 and played by the same deck, so the disc angle drives the playhead.
- `/admin` (`public/admin.html`, client bundled from `src/admin/main.ts` to `public/admin-app.js` by `vite.admin.config.ts`) edits the playlist: upload audio/art straight to Vercel Blob, titles, order, delete. API in `api/admin.ts` (signed HttpOnly session cookie, rate-limited login, 15MB audio / 2MB art, type checks).
- Env: `ADMIN_PASSWORD` (Preview + Production), `BLOB_READ_WRITE_TOKEN` (from the connected Blob store `soundsystems-media`).
