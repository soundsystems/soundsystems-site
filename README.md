# Sound Systems

Skeleton portfolio for soundsys.co. TypeScript, Effect + Effect UI (stock `@effect/ui-kit`), Tailwind v4 for layout and a centered contact dialog. Prerendered to static HTML by `@effect/ui/html/HtmlServerVite`, then hydrated.

- `pnpm dev`, `pnpm build`, `pnpm typecheck`
- Effect UI is installed from pkg.pr.new snapshots, pinned to commit `9a74c8278e18ceea2ef0aa153d1b78fb69a8694a` (Effect-TS/ui main, 2026-11-30). The lockfile's integrity hashes for those two tarballs were added by hand, because pnpm omits them for URL deps and `--frozen-lockfile` then refuses to install.
- Placeholder tracklist and project pages are build-time gated on `VERCEL_ENV`. They are hidden when `VERCEL_ENV=production`, and shown on preview and local builds. Contact is `j@soundsys.co`.

## Sound, player and /admin

- Speaker toggle under each disc (off by default, remembered in localStorage). Lazy Web Audio engine in `src/sound-engine.ts`: an AudioWorklet "deck" scrubs a sample at the platter's signed speed (one revolution = 1.8s, 33 1/3 rpm). The scratch sample is synthesized in code (formant "ahh"/"ohh" stabs over a quiet bed).
- Home disc player (`src/player.ts`): `/api/playlist` returns the tracks; with none, the player UI stays hidden. One track at a time is decoded to mono 22.05kHz Int16 and played by the same deck, so the disc angle drives the playhead.
- `/admin` (`public/admin.html`, client bundled from `src/admin/main.ts` to `public/admin-app.js` by `vite.admin.config.ts`) edits the playlist: upload audio/art straight to Vercel Blob, titles, order, delete. API in `api/admin.ts` (signed HttpOnly session cookie, rate-limited login, 15MB audio / 2MB art, type checks). The playlist is stored as immutable snapshots `playlists/<time>-<rand>.json` (newest wins, last 5 kept), because overwriting one Blob pathname is eventually consistent and lost quick edits. Optional per-track BPM overrides detection; "clean up unused files" deletes orphaned uploads.
- Decks (`src/dj.ts`, lazy; markup in `DjPanel` in `src/App.ts`): deck A is the big disc, deck B the small disc, an instant double of the same track (one decoded buffer, two playheads in one AudioWorklet node). Each deck has its own platter (`src/cd-drag.ts`, `data-platter="b"`), a vertical pitch fader (+/-33% or +/-66% via the shared 33/66 range button; non-linear, pct = range x position^2 in 0.1% steps; centre detent, double-tap resets; changes platter speed so tempo and pitch move together), an equal-power crossfader, and a tool row: beat jump back/forward by 1/8, 1/4 or 1/2 beat (60/BPM x interval) on the last touched deck, and resync (deck B snaps to deck A's playhead, speed and pitch). Link (chain button, on by default): both pitch faders move together and grabbing/scratching either disc drives both platters; re-linking gives B A's pitch and keeps the playhead offset. FX (master bus after the crossfader): type button rev/flg, a dry/wet dial (0% = bypass) and a beat dial (1/8..8 beats x 60 / (BPM x rate)) setting the reverb decay (impulse generated in code) or the flanger LFO period. Background: a playing track keeps playing when the page is hidden (rates are driven on the audio clock; Media Session metadata and play/pause/prev/next; on iOS the output goes through a MediaStream into a hidden <audio> while hidden). BPM: manual value from /admin, else detected in the browser (`src/bpm.ts`) and cached per track URL in localStorage.
- Env: `ADMIN_PASSWORD` (Preview + Production), `BLOB_READ_WRITE_TOKEN` (from the connected Blob store `soundsystems-media`).

## Changelogs

Managed with the Simple Changelogs web + CMS skill (`.agents/skills/simple-changelogs-web-cms`, policy in `.simple-changelogs.json` and `.simple-changelogs-cms.json`). Run `pnpm changelog:check` (needs Bun) after editing any of them.

- `CHANGELOG.md`: customer-facing, short, lowercase voice. Rendered at `/changelog` in every environment (local, preview and production). The page is prerendered, indexable (canonical `https://sndsys.co/changelog`, no robots `noindex`, no `X-Robots-Tag`), listed in `sitemap.xml`, and linked from the site footer. Above the releases it carries a promo block for the [simple changelogs](https://github.com/soundsystems/simple-changelogs) skill (with the install command `pnpx skills add https://github.com/soundsystems/simple-changelogs`) and a link to [simple changes](https://github.com/soundsystems/simple-changes).
- Versions: never use the number 12 in a version. After 0.11.0 the next version is 0.13.0.
- `DEVELOPER_CHANGELOG.md`: technical history.
- `CMS_CHANGELOG.json`: operator history, shown at `/admin/changelog` behind the admin password. It is read by `api/admin.ts` (`GET /api/admin?a=changelog`, session required) and shipped with that function through `vercel.json` `includeFiles`; it is not bundled into any public file.

