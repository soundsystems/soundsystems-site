# sound systems

the source for [sndsys.co](https://sndsys.co), the sound systems studio site.
a jewel-case logo, a flip-able services cd, and a two-deck dj setup built on
the browser's web audio engine.

## what's inside

### web audio + audioworklet scrub engine

- `src/sound-engine.ts` runs the decks inside one audioworklet processor. a deck
  reads a mono sample at a signed, smoothly slewed rate with cubic
  interpolation, so it can play forward, backward or stand still like a record
  under a needle.
- one revolution is 1.8s, the same as 33 1/3 rpm, so platter degrees map
  straight onto the playhead: rate = degrees per second / 200.
- tracks decode to stereo 44.1 kHz int16. desktop uses native `decodeAudioData`;
  phones stream MP3 through a WASM worker so iOS never holds a full-track
  float buffer. mono stems stay one int16 plane.
- the scratch sound is synthesized in code: formant "ahh" and "ohh" stabs over a
  quiet bed, one turn of "record", plus surface noise. no audio samples are
  committed.
- the engine loads lazily, only after a visitor turns sound on. the audio
  context is created inside the tap so ios unlocks it.

### scratch physics

- `src/cd-drag.ts` models each disc as a platter with an angle and a velocity.
  dragging follows the pointer angle. on release, the velocity from the last
  100ms of movement carries on (capped at 1440 deg/s) and eases back to the
  idle spin, an exponential return plus a linear brake so a stop finishes
  instead of trailing off.
- play and pause wind the platter up and down like a turntable. holding the
  disc holds the track.
- two platters, one per deck, and both can be dragged at once with multi-touch.
- reduced motion: the platter still has a speed and drives the audio, but the
  disc stays still.

### two-deck dj setup

- `src/dj.ts`: deck a is the big disc (top record), deck b the small one (bottom
  record). two independent decks, each with its own track, platter, play
  button and pitch fader, so you can scratch or hold one while the other plays.
- on load, deck a gets the first track of the shuffled queue and deck b the
  next, cued. each deck has its own play button with the turntable wind up and
  down.
- two **instant doubles** buttons, a to b and b to a: track, playhead, speed
  and pitch are copied to the other deck. both decks share one audioworklet
  node with a voice each, and the copy happens inside the audio thread, so it
  is sample exact and the decoded track is held once.
- a **mixer drawer** (`MixerDrawer` in `src/App.ts`, a native `<dialog>` bottom
  sheet) holds the heavier controls: per deck an up-fader (volume before the
  crossfader), the pitch fader, a filter knob (low-pass left, high-pass right)
  and a brake knob (how long play and pause wind down, instant to 3.5 s, saved
  in localStorage); the shared fx; link, 33/66 and sync; and a slip toggle per
  deck. the crossfader sits on the page under the beat tools. the sheet has no
  x: it closes on a tap outside, a swipe down, esc or the mixer button, with a
  short slide and fade. on wide screens (1024px and up) the mixer is inline
  between the decks and always visible. the jump buttons and instant doubles
  stay on the page.
- vertical pitch faders, ±33% or ±66% with a shared range toggle. the curve is
  non-linear (pct = range × position²), so the middle is fine and the ends are
  fast. centre detent, double-tap to reset. pitch link (off by default) moves
  both pitch faders together; it doesn't link scratching.
- equal-power crossfader, centred with both decks open. beat jump back and
  forward by 1/4, 1/2 or 1 beat on the last touched deck, to nudge tracks
  into line for beat matching. sync snaps the other deck onto the same spot
  when both have the same track, or matches its tempo by pitch when they
  differ (half or double time if that fits the range). space, the jump
  buttons, sync and the media keys act on the last touched deck.
- a playlist dialog (`src/queue.ts`) on a native `<dialog>`: shows what's on
  each deck and what's up next. drag a row by its grip, or use the arrow keys,
  to reorder the queue, and load any track onto deck a or b. when a track
  ends, that deck plays the next one in the queue.
- beat fx on the master bus after the crossfader: reverb, flanger, trans (a
  beat synced gate), roll (a slip style beat loop) and filter (band-pass in the
  middle opening to low-pass left and high-pass right, with a beat synced
  wobble), a dry/wet dial, and a beat dial from 1/32 to 32 beats that follows
  the track's tempo. an fx on/off button latches on tap and is momentary when
  held (f on a keyboard). the reverb impulse is generated in code.
- touch: hover styles only apply where hover exists, focus styles are
  `:focus-visible`, and `src/tap.ts` plays a short press animation on every
  button and knob; on states use `aria-pressed`.
- tempo: detected in the browser (`src/bpm.ts`, onset strength plus
  autocorrelation with a log-normal prior around 120 bpm), or set by hand in
  /admin.
- background playback: the music keeps going when the page is hidden. rates run
  on the audio clock, media session gives lock-screen controls, and on ios the
  output goes through a mediastream into a hidden `<audio>` while hidden.
- the playlist shuffles on every page load (fisher-yates).

### playlist and /admin

- `/api/playlist` reads the newest playlist snapshot from vercel blob. with no
  tracks the player stays hidden.
- `/admin` is a small cms (`api/admin.ts`, `src/admin/`) for uploading audio and
  art straight to blob, editing titles and bpm, reordering and cleaning up
  unused files. it sits behind a signed httponly session cookie and a
  rate-limited login. each save writes a new immutable snapshot, because
  overwriting one blob path is eventually consistent.

### changelogs

releases are tracked with [simple changelogs](https://github.com/soundsystems/simple-changelogs),
our skill for agents, which pairs with [simple changes](https://github.com/soundsystems/simple-changes).
the skill lives in `.agents/skills/simple-changelogs-web-cms`.

- `CHANGELOG.md`: the public release notes, rendered at [/changelog](https://sndsys.co/changelog)
- `DEVELOPER_CHANGELOG.md`: technical history
- `CMS_CHANGELOG.json`: operator history, shown to signed-in admins at
  /admin/changelog

install the skill:

```sh
pnpx skills add https://github.com/soundsystems/simple-changelogs
```

## stack

- [effect ui](https://github.com/Effect-TS/ui) (pkg.pr.new snapshot) for the ui
  and prerendered html
- vite, tailwind css 4, typescript
- pnpm, node 24
- vercel: static pages plus serverless functions, and vercel blob for the
  playlist

## develop

```sh
pnpm install
pnpm dev
pnpm build
pnpm typecheck
```

env (only needed for /admin and the playlist):

- `ADMIN_PASSWORD`
- `BLOB_READ_WRITE_TOKEN`

## notes for maintainers

- effect ui is installed from pkg.pr.new snapshots, pinned to commit `9a74c8278e18ceea2ef0aa153d1b78fb69a8694a` (Effect-TS/ui main, 2026-11-30). The lockfile's integrity hashes for those two tarballs were added by hand, because pnpm omits them for URL deps and `--frozen-lockfile` then refuses to install.
- placeholder tracklist and project pages are build-time gated on `VERCEL_ENV`. They are hidden when `VERCEL_ENV=production`, and shown on preview and local builds. Contact is `j@sndsys.co`.
- `/admin` (`public/admin.html`, client bundled from `src/admin/main.ts` to `public/admin-app.js` by `vite.admin.config.ts`) edits the playlist: upload audio/art straight to Vercel Blob, titles, order, delete. API in `api/admin.ts` (signed HttpOnly session cookie, rate-limited login, 15MB audio / 2MB art, type checks). The playlist is stored as immutable snapshots `playlists/<time>-<rand>.json` (newest wins, last 5 kept), because overwriting one Blob pathname is eventually consistent and lost quick edits. Optional per-track BPM overrides detection; "clean up unused files" deletes orphaned uploads.
- versions: never use the number 12 in a version. after 0.11.0 the next version is 0.13.0.

## license

code is [MIT](LICENSE). the sound systems name, logo, artwork and music are not.
see [ASSETS.md](ASSETS.md).
