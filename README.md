# Sound Systems

Skeleton portfolio for soundsys.co. TypeScript, Effect + Effect UI (stock `@effect/ui-kit`), Tailwind v4 for layout and a centered contact dialog. Prerendered to static HTML by `@effect/ui/html/HtmlServerVite`, then hydrated.

- `pnpm dev`, `pnpm build`, `pnpm typecheck`
- Effect UI is installed from pkg.pr.new snapshots, pinned to commit `9a74c8278e18ceea2ef0aa153d1b78fb69a8694a` (Effect-TS/ui main, 2026-11-30). The lockfile's integrity hashes for those two tarballs were added by hand, because pnpm omits them for URL deps and `--frozen-lockfile` then refuses to install.
- Placeholder tracklist and project pages are build-time gated on `VERCEL_ENV`. They are hidden when `VERCEL_ENV=production`, and shown on preview and local builds. Contact is `j@soundsys.co`.

## Sound, player and /admin

- Speaker toggle under each disc (off by default, remembered in localStorage). Lazy Web Audio engine in `src/sound-engine.ts`: an AudioWorklet "deck" scrubs a sample at the platter's signed speed (one revolution = 1.8s, 33 1/3 rpm). The scratch sample is synthesized in code (formant "ahh"/"ohh" stabs over a quiet bed).
- Home disc player (`src/player.ts`): `/api/playlist` returns the tracks; with none, the player UI stays hidden. One track at a time is decoded to mono 22.05kHz Int16 and played by the same deck, so the disc angle drives the playhead.
- `/admin` (`public/admin.html`, client bundled from `src/admin/main.ts` to `public/admin-app.js` by `vite.admin.config.ts`) edits the playlist: upload audio/art straight to Vercel Blob, titles, order, delete. API in `api/admin.ts` (signed HttpOnly session cookie, rate-limited login, 15MB audio / 2MB art, type checks). The playlist is stored as immutable snapshots `playlists/<time>-<rand>.json` (newest wins, last 5 kept), because overwriting one Blob pathname is eventually consistent and lost quick edits. Optional per-track BPM overrides detection; "clean up unused files" deletes orphaned uploads.
- Decks (`src/dj.ts`, lazy; markup in `DjPanel` in `src/App.ts`): deck A is the big disc, deck B the small disc, an instant double of the same track (one decoded buffer, two playheads in one AudioWorklet node). Each deck has its own platter (`src/cd-drag.ts`, `data-platter="b"`), a vertical pitch fader (+/-8%, centre detent, double-tap resets; changes platter speed so tempo and pitch move together), an equal-power crossfader, and a tool row: beat jump back/forward by 1/8, 1/4 or 1/2 beat (60/BPM x interval) on the last touched deck, and resync (deck B snaps to deck A's playhead, speed and pitch). BPM: manual value from /admin, else detected in the browser (`src/bpm.ts`) and cached per track URL in localStorage.
- Env: `ADMIN_PASSWORD` (Preview + Production), `BLOB_READ_WRITE_TOKEN` (from the connected Blob store `soundsystems-media`).
