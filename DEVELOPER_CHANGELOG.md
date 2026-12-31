# Developer Changelog

## Unreleased

## 0.15.85 - 2026-12-31
<!-- simple-changelogs-signature agent="OpenAI Codex" at="2026-12-31T19:35:26+00:00" -->

### playback

- Drive title tint from deck intensity and cancel active and pending deck playback on 300-mode exit.

## 0.15.84 - 2026-12-30
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-30T09:50:00+00:00" -->

- Pearl-case ring arcs now keep every endpoint on r 22 within 0.01u. The four endpoints that had been nudged inward are restored, and the neighboring segments were resplit so the ring still overlaps without a step. `src/brand-colors.ts`, `public/jewel-case.svg` and the inline header mark share those paths. The favicon ring stays on r 22 and only thickens to 6.66u; the small-variant hub is unchanged. `icon-192.png`, the large app icon and `favicon.ico` are regenerated with transparent rounded corners. The `.ico` uses the favicon variant at 16 and 32 and the full mark at 48. `apple-touch-icon.png` stays opaque with `#14110F` corners. `og-image.png` is redrawn from the corrected mark with the same lockup. Header `.logo` stays 2.5rem.

## 0.15.83 - 2026-12-30
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-30T09:45:00+00:00" -->

- Deck A's services ring now paints opacity and background onto the live `.cd-ring-swap` layers as well as the html custom properties. iOS Safari can keep a cached composited bitmap while the disc spins under `will-change: transform`, so inherited variable updates alone may not redraw the ring. Named themes still default to `conic-gradient(... in oklch ...)`. When `CSS.supports` rejects that interpolation, the boot script and `ringConic` use an srgb conic with the same PALETTES stops. `--cd-ring-op-a` and `--cd-ring-op-b` are registered as numbers. Reduced motion still swaps instantly. 300 mode calls `applyDeckARing("dblcup")` after the palette switch, and leaving 300 mode paints the restored theme. Deck B, the header jewel-case mark, the mini-player art disc, and the favicon stay unchanged.

## 0.15.82 - 2026-12-30
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-30T09:23:00+00:00" -->

- The header mark, jewel-case SVG, favicon, apple touch icon, manifest icons and OG mark now use the pearl-case geometry. The tile is a 64 square at rect 1,1,62,62 with rx 13, ink fill `#14110F` and a 1.5u outline in `--sndsys-line` (`rgb(255 243 236 / 0.48)`). Quarter-arc brackets use r 6.66, inset 9 and round caps. The inner rect, faint inner ring and r9 hub ring are gone. The disc fill is `#0D0B0A`, the warm pearl sweep sits on r 22 at 3.3u and full opacity, the hub is a 1.5u pearl ring at r 6.66 and 80%, and the spindle is `#000` at r 3.3. Favicon 16/32 uses a small variant: same tile and outline, no brackets, ring stroke 6.66u on r 20.32 so the thicker ring stays inside the tile, and a filled pearl hub disc r 6.66 with an `#0D0B0A` hole at r 3.3. `src/brand-colors.ts` holds the shared literals. `src/Logo.ts` reads `--sndsys-ink`, `--sndsys-line`, `--sndsys-disc`, `--sndsys-pearl` and `--sndsys-spindle`. Header `.logo` stays 2.5rem. Reduced motion still freezes logo rotation. Arc endpoints that would spell the banned digit pair were nudged to 13.00.

## 0.15.81 - 2026-12-30
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-30T09:20:00+00:00" -->

- Deck A's services ring follows the colors palette. Named themes paint a looping oklch conic from `PALETTES` stops on two stacked `.cd-ring-swap` layers and crossfade opacity over 0.66s. Track leaves the existing warm pearl `::before` ring, including platter color-mix. Theme layers keep the 66.66% veil. A blocking head script restores a stored theme before first paint, and prerender stays warm pearl when no theme is stored. Reduced motion swaps instantly. Deck B, the logo and the favicon are unchanged.
- The home titlemark paints the 300-mode `dblcup` ramp at full color on every frame, including rest. `src/color-cycle.ts` builds `TITLEMARK_RAMP` once and passes it to `frameWord` with color 1, so the still mark, the open play zoom and the cycling sweep all stay in that purple syrup palette. Play still drives stretch, zoom, sweep, volume rows and hits from the existing motor envelope. Reduced motion keeps the still dblcup frame and skips sweep, hits, stretch and zoom. The colors select, `sndsys:palette`, track-art ramps and `--cc-light` still follow the chosen theme. 300 mode still writes dblcup into that stored theme and restores it on exit. The titlemark look does not call `setMode300`, and tempo, pitch and brake stay unchanged.
- Services disc side marks leave the top arc and curve along the label rim at the left and right. The right mark reads top to bottom; the left mark reads bottom to top. The right mark is the accessible copy; the left mark is `aria-hidden` so the side is announced once. Top and bottom group headings share the outer ring, shifted so that ring sits at the rim. `scripts/measure-cd-arcs.mjs` now measures the curved side marks with the arcs.
- `.cd-face::before` stacks a flat `linear-gradient(rgb(0 0 0 / 0.6666), rgb(0 0 0 / 0.6666))` over the conic ring, under the existing hole mask, on both the fallback and oklab backgrounds. Opacity is 66.66%. The label, hole, rim highlights, and text stay as they were. The veil is a static background layer on the already composited ring, so spin and flip stay transform-only and reduced motion is unaffected.
- The brand sweep is now warm pearl: purple `#DDA8FF`, pink `#F8C4EA`, peach `#FFD3C4`, warm pearl `#FFF3EC`, cool pearl `#EFFBF3`, mint `#C6F5D8`, cyan `#A6E6FF`, periwinkle `#C9C6FF`, then purple again. `.cd-face::before` keeps the 66.66% veil and paints that sweep with `conic-gradient(from 200deg in oklch, ...)` on both the fallback and the platter-tint copy, and the first and last stops match so the ring has no wrap seam. `src/Logo.ts`, `public/favicon.svg` and `public/jewel-case.svg` approximate the same oklch sweep with short arc segments. Raster icons and the OG image were redrawn from that artwork. The colors-select themes in `src/color-cycle-word.ts` are unchanged.
- `PALETTES.syst` is now cyan `#00e5ff`, purple `#c04dff`, pink `#ff4fa3`, then warm pearl `#ffd4c2`. Yellow `#ffc400` is gone. The pearl is a saturated warm highlight for the pixel titlemark on black: bright enough to keep the old lift, chromatic enough that the white-hot sweep still reads on top. `--cc-light` still averages the live ramp, so the playlist rim follows the new stop. Sunset, rust, and the other themes are unchanged.

## 0.15.80 - 2026-12-26
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-26T05:26:00+00:00" -->

- Play-state clearance is 11px above the header and below the tagline and selected works. `WORDMARK_PLAY_CLEARANCE` is the shared gap used by `playScaleClearancePads` and the extra bottom pad after a vertical shift.
- While a deck plays, the wordmark y-axis follows the post-limiter master bus. `masterAnalyser` RMS feeds a fast-attack, musical-release envelope, normalized against a running average peak seeded for a typical mix. Quiet passages keep only the lower rows bright; a level near that average peak fills the top rows. Unlit upper dots stay at a dim floor so the letters remain readable. Rest, pause, and `prefers-reduced-motion` keep the full still wordmark. Play-scale tiers, document-coordinate pads, centering, and overflow clamps are unchanged.

## 0.15.79 - 2026-12-26
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-26T05:12:55+00:00" -->

- Play zoom now eases the painted canvas toward the horizontal viewport center as the mark grows, then keeps that centered box inside the padded edges. Rest size and position stay the same, and `prefers-reduced-motion` still skips the zoom. The shift uses the canvas rest bounds and the text transform origin, still measured in document coordinates so scroll does not fight the zoom. Play-scale tiers stay 1.66 below 768px, 2.22 from 768px to 1727px, and 3.33 from 1728px, still clamped to the padded viewport width. Header, tagline and selected works keep the 12px clearance.

## 0.15.78 - 2026-12-26
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-26T03:42:04+00:00" -->

- Play-scale clearance now measures the header, wordmark, tagline and selected works in document coordinates, and recovers rest layout by subtracting the current `--cc-play-pad-top` and `--cc-play-pad-bottom` instead of collapsing those pads every frame. Viewport `getBoundingClientRect` tops made `playScaleClearancePads` and `shiftY` grow with `scrollY`, so the hero kept expanding under the gesture and desktop scrolling fought the zoomed mark. Pads are rounded to 0.01px and rewritten only when they change. The 3.33 tier now starts at 1728px (108rem), so 1440 and 1512 stay at 2.22, still clamped to the padded viewport width. Phone 1.66 below 768px is unchanged.

## 0.15.77 - 2026-12-26
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-26T03:10:00+00:00" -->

- Play zoom now uses 1.66 below 768px, 2.22 from 768px to 1279px, and 3.33 from 1280px, still clamped to the padded viewport width. While the mark is scaled, `.wordmark-hero` adds `--cc-play-pad-top` and `--cc-play-pad-bottom` from the painted canvas bounds, including the y descender, so the zoom clears the header, the tagline and selected works. Rest size, `user-select: none`, the default cursor and `prefers-reduced-motion` stay the same. `maxPlayScale` updates on resize even when the font size does not change.

## 0.15.76 - 2026-12-26
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-26T02:30:00+00:00" -->

- From 64rem, the home `.cd-section` grid places `.dj-disc-col` on row 5 and the inline mixer on row 6, so the stacked order is deck A, waveforms and BPM, deck B, then the mixer. `.dj-disc-col` uses `flex-direction: column-reverse` at that breakpoint so deck B's cue, play and next sit above the platter and mirror deck A. Below 64rem the phone and tablet sheet layout is unchanged, including deck B platter then controls and the docked speaker.
- Hide `.mixer-tools .dj-play` from 64rem up with `display: none`. Rec, link, range and sync keep the existing flex gap and stay centered. The mixer sheet still shows the play button below 64rem, where it covers the deck transports. Morphicons still bind the hidden button; it stays available in the sheet.

## 0.15.75 - 2026-12-26
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-26T02:35:00+00:00" -->

- Keep the home wordmark at its resting size and zoom it with a composite `transform` on `.cc-word-text` while a deck is playing. The zoom follows the stronger deck's motor envelope, so pressing play reaches the full size even with the crossfader centred: rest stays 1, cruise reaches 1.66 below 48rem and 3.33 from 48rem, then clamps and shifts so the scaled mark stays inside the padded viewport. `prefers-reduced-motion` keeps the zoom at rest. The h1 and its letters use `user-select: none` and a default cursor, with pointer only while the palette tap target is active.
- Add a listen-only `AnalyserNode` on the post-limiter master bus (`Engine.masterAnalyser`). The tap has no downstream connection, so speakers, `tapMaster` recording, `connectMasterTap`, and the iOS background media-element route stay on the same limiter output.
- Remove the 35 px meter from the BPM strip and restore that readout to its centered layout. A single `.dj-phase` canvas stays in the strip and draws two ticks from each deck's track time, BPM and grid offset.
- Add a 3-by-9 green/amber/red peak meter above each mixer channel chip. `Engine.channelAnalyser` taps each deck after the up-fader and before the crossfader, so a cut deck still meters. Peaks come from `getFloatTimeDomainData` and map through a -36 dB to 0 dB scale. The previous BPM meter felt dull because it read the post-crossfader scope tap and then multiplied the linear peak by 6.5, which either sat low or slammed full. Peak-hold falls slowly, and the top row holds red for 700 ms after a clip. Meters go dark when the deck is paused or sound is muted.
- Put a dedicated 7.5 rem XY master-filter pad at the top of `.mixer-fx`, between the two channels. X sweeps low-pass to high-pass around a center bypass, Y sets resonance. Pointer capture keeps the drag alive outside the pad. Unlatched release snaps back to bypass; the `l` latch holds the last point, and a center tap or unlatch resets it. The engine inserts wide-open high-pass then low-pass after master gain and before the limiter, and glides cutoff and Q with `setTargetAtTime`. Idle is a dim still grid. The animation frame loop stops once the mix is silent, trails have faded, both decks are not playing, and the filter is bypassed. `prefers-reduced-motion` snaps a still or 480 ms meter with no flash. The phase mark travels with the tempo readout into the phone mixer sheet.

## 0.15.74 - 2026-12-26
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-26T02:14:51+00:00" -->

- Add `morphicons` 2.0.2 and lazy-load `src/morph-icons.ts` after hydrate. Bind `morphicons/dom` `createMorph` to deck A/B and mixer play/pause, the speaker mute overlays (including the mini player), and the playlist/mixer triggers so they morph to close while those sheets are open. Keep the original 24×24 SVG boxes, `currentColor`, and CSS display-swap as the pre-JS fallback. `reducedMotion: "user"` jumps; the shared spring is `smooth`. Filled play/pause and mixed playlist/mixer icons load the region chunk on idle.

## 0.15.73 - 2026-12-26
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-26T01:27:17+00:00" -->

- Playlist record crate in `src/crate.ts`, mounted from the lazy `src/queue.ts` dialog. Fixed hit bands map pointer x to a sleeve so a standing record cannot slide out from under the pointer. Each sleeve runs lift, lean and shift springs on rAF, staggered 40ms outward from the active index; `prefers-reduced-motion` snaps. The rAF loop writes transform only: width and height are set on mount and resize, z-index only when the active index changes, and the loop, ResizeObserver and pointer work pause while the dialog is closed. Crate order stays stable for the session. A/B buttons reuse the existing deck load path, and `loadTrackOnDeck` covers a record already sitting on the other deck. A tap that is not a scrub, or the metadata title, opens the track SoundCloud page in a new tab. `/api/playlist` passes through a snapshot `link` when it is a SoundCloud URL; the current eight tracks fall back to their public pages. The crate lives in the queue chunk, so first paint is unchanged.

## 0.15.72 - 2026-12-23
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-23T17:24:00+00:00" -->

- Pin `packageManager` to `pnpm@11.29.1` (from `10.34.6`) so local installs and Vercel builds use a release patched for GHSA-288g-9q44-phgg. The only repo pin was `package.json`; `vercel.json` still runs `pnpm install --frozen-lockfile` and `pnpm build`. pnpm 11.29.1 accepted the existing `lockfileVersion: 9.0` lockfile with no rewrite, including the hand-added integrity hashes for the pkg.pr.new Effect UI tarballs. Typecheck, production build, and tests passed on Node 24. Vercel's current production log already selects pnpm from `package.json#packageManager`.

## 0.15.71 - 2026-12-23
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-23T06:52:05+00:00" -->

- Lazy-load `@pipiu/core` 0.1.1 UI cues on a dedicated player. `createSoundPlayer` cannot take an external `AudioContext`, so Pipiu keeps its own context and never joins the DJ worklet graph. Map `tap`, `select`, `toggle-on`/`toggle-off`, and `open`/`close` to transport, cue, mixer toggles, and mixer/playlist sheets. Pan deck A left and deck B right with stereo spatialization. Follow the existing `ss-sound` / `.cd-sound` mute, skip disabled controls, keep first paint free of the library, and leave faders, knobs, pads, and scratching silent.
- Raise UI cue gain to master `1` and per-cue `0.92` to `1`. Offline renders at those gains peak around `-12` to `-19` dBFS, versus about `-34` to `-45` dBFS with the previous stacked `0.18` master. Unlock Pipiu on `pointerup`, `touchend`, `click`, and key gestures: set `audioSession.type` to `playback`, resume, and play a silent one-sample buffer. Preload the chunk on install so the first speaker tap can play `toggle-on` during that same gesture.

## 0.15.70 - 2026-12-21
<!-- simple-changelogs-signature agent="ChatGPT Dot" at="2026-12-22T02:04:55+00:00" -->

- Suppress text selection and touch callouts only inside gesture-control surfaces, including inline and rehomed waveforms. Preserve ordinary copy, editing, pointer handling and scrolling.

## 0.15.69 - 2026-12-21
<!-- simple-changelogs-signature agent="ChatGPT Dot" at="2026-12-22T01:55:23+00:00" -->

- Route waveform drags through the same signed platter frames and audio worklet as disc scratches. Settle the selected deck’s rate and landing atomically on release. Preserve Slip, keyboard seeking and the other deck; cancel the outgoing scratch before an Instant Double or same-track sync. Defer automatic advance while scratching at the tail.

## 0.15.68 - 2026-12-21
<!-- simple-changelogs-signature agent="ChatGPT Dot" at="2026-12-22T01:44:37+00:00" -->

- Reduce only the selected Mixer chip’s cover underlay from 24–46% to 10–24%. Preserve its 56% rim, accessible white label and selected semantics, fallbacks, and transition.
- Keep readable achromatic covers separate from failed samples. Use bounded luminance for the shared UI tint and desaturate the CD ring as its cover transition settles, and limit Deck B’s achromatic groove reflection to a soft directional glint; preserve colored sampling and the wordmark’s existing fallback.

- The mixer styles only its pressed A/B chip with a cover-sampled ring and underlay; same shared cache, neutral on missing art, white text immediately on tint, reduced motion respected.

- Reuse the shared album sample for independent platter lighting. Typed color and blend strength settle over 625ms; while a replacement loads the last valid light stays, stale replies are ignored, and unavailable covers restore the stock lighting. Reduced motion updates immediately.

- Keep the playlist’s loaded A/B rows mounted across state redraws and reuse the shared album sample for their background only. Clear pending tint on dialog close. Up-next rows, deck badges and queue controls keep their existing styling.

- Share one cached cover sample between the wordmark and the album-tint surfaces. Tint only the full mini player and each ready deck title strip; generation checks ignore stale cover reads, and reduced motion removes the tint transition.

- Color-cycling wordmark on the home page. `src/color-cycle-word.ts` holds "sound systems" as the dot grid read out of Geist Pixel Grid (30 unit dots on a 38 unit pitch, 177 x 23 dots) and animates it only by rotating one 48-step palette range with fractional blending (a saturated ramp with a white-hot band). Seven ramps: neon, sunset, ice, syst, earth, rain, rust, plus the track art. No DOM, so frames render in Node. `src/color-cycle.ts` scales the grid to device pixels from the h1's font size (dots and gaps rounded per dot; below 5 device pixels a dot it draws at a whole multiple and scales down smoothly), lays the canvas over the text at the font's grid origin (0.004em, 0.137em with line-height 1) and hides the glyphs with `[data-cc-ready]`, which the view never sets. The h1 text stays for screen readers and no-JS.
- Behaviour: with nothing playing the word is the h1's own color and the loop is stopped. While a deck plays or a platter is worked, per frame: color opacity follows the magnitude of each platter’s signed audio velocity, normalized at pitched cruise and multiplied by its channel up-fader gain. The adjustable per-deck Brake control (Off to 3.5 s, 1 s default) drives both startup and stop with no independent fade timer; the sweep speed is per-deck `STEPS x bpm / 60 x platterOmega / 200`, so pitch, holds and signed scratch reversals move it without a second smoothing delay; the meter is transient-only (peak of both `scopeAnalyser` taps above 1.05x its 0.3 s average, against a 3 s decaying reference, 120 ms release) drawn as a white `source-atop` gradient from the baseline; the channel filters (`mixState().filter`, weighted) darken from the top (low-pass) or the bottom (high-pass); `fxState()` adds reverb (longer meter release), flanger (sine wobble on the sweep), trans (gate, dims on the off half of each step), roll (sweep loops over one step) and filter fx (filter swings on its step), scaled by dry/wet. `dj.ts` is imported lazily (it is already a lazy chunk of the player). `cd-drag.ts` now exports `platterOmega(deck)`, the same signed speed the sound engine hears. Reduced motion: no sweep, meter or fx, a still colored frame while playing that redraws when a channel fader or the crossfader changes. The loop stops off screen and while hidden, waits for `document.fonts.ready`, re-lays out on resize, and re-binds after client-side navigation.
- Per deck: each 48-step palette now paints the full wordmark, with its own sweep, color, hits, filter and flashes. The raw crossfader position linearly weights the two full layers using premultiplied compositing; channel gain and platter/brake motion remain independent of that weight. The audio crossfader curve is unchanged. Hits are per deck in three bands of the `scopeAnalyser` spectrum (kick 40 to 140 Hz, snare 1.5 to 5 kHz, hat 7 to 16 kHz), each an onset tracker (above 1.15x its 0.3 s average, against a 3 s reference): kick lights from the baseline up, snare a band through the x-height middle, hat sparks random stroke-top dots for 180 ms. Replaces the single whole-signal meter.
- Height: space whole rows up to 88% farther apart below the 48rem hero breakpoint or 133% above it, anchored at the original visual center and composited at integer canvas coordinates. Height is weighted by the same raw crossfader, channel gain and signed platter-speed envelope as the color layers (speed magnitude for height). Mobile splits the painted composite at the original interword gap and places it on two left-aligned lines, with the same layout in the text fallback. The gap is reserved before playback and both sides of the breakpoint keep fixed widths, dot dimensions and heading layout during playback; reduced motion keeps the original row spacing.
- Track palette: `src/color-cycle-art.ts` reads each deck's `currentTrack(d).art` (crossOrigin anonymous) at 24 x 24, buckets vivid pixels by hue, lifts the strongest few to read on black, and goes round the wheel between far-apart hues. In the Track wordmark palette only, grayscale or unreadable covers still use neon; this does not affect grayscale reflections. New tracks blend in over 0.5 s. "track" is the new default and first in the switch list; stored picks are kept.
- Deck moves: `src/deck-moves.ts` is a listen-only event bus (`deckMoved` / `onDeckMove`). `player.ts` announces cue (park and preview) and instant double; `dj.ts` announces beat jumps (buttons and `jumpBeats`), roll pads and `setRoll`. The wordmark flashes on cue and snaps to rest, whirls through a jump in 60 ms, repeats a held roll's stretch with a flash each pass (dimmer under a quarter beat), and copies ramp and sweep onto a doubled deck's layer. Counted bar loops flash from real repeat telemetry in the worklet's existing position message, without a wall-clock timer that can clear a later roll.
- Palette switch: a `.cc-palette` button at the end of the tagline, and a click on the wordmark, step to the next ramp; kept in localStorage (`sndsys:palette`). The name shows through `data-name` and `::after`, set by the script so re-renders keep them; the button stays disabled and hidden until the canvas is ready and a loaded deck plays. It fades/slides in without moving the tagline and disables immediately on stop before fading out. Wordmark clicks use the same gate, and reduced motion shows or hides instantly.

## 0.15.67 - 2026-12-18
<!-- simple-changelogs-signature agent="ChatGPT Dot" at="2026-12-18T23:59:28+00:00" -->

- Render short beat ticks above each spectrum using the same per-deck clock as scrub preview. Suppress BPM-only and low-confidence grids (below the existing 0.70 analyzer review threshold), clamp ticks to the decoded audio length, and paint the center playhead last. Do not infer bar-one provenance or change the seek path.

## 0.15.66 - 2026-12-18
<!-- simple-changelogs-signature agent="ChatGPT Dot" at="2026-12-18T23:32:06+00:00" -->

- Add independent drag-to-seek controls over the stacked waveform lanes. Each lane previews horizontal motion under the fixed playhead and commits one clamped seek on release. Vertical phone gestures, taps, and cancellation do not seek. Keyboard arrows seek one second (five with Shift); Home and End use the track bounds. Transport, cue points, and the other deck are not changed.
- Restore the Services disc’s first-class tap and keyboard activation, with the hint back to informational text. A per-platter click guard distinguishes short taps from actual scratches and stationary holds; a gesture on deck B cannot suppress activation on deck A.

## 0.15.65 - 2026-12-18
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-16T06:00:47+00:00" -->

- Stacked waveforms, one lane per deck (A on top, B below), playhead fixed in the middle. Each track is measured once, on the main thread, into lows, mids and highs (one-pole split at 180 Hz and 2.2 kHz, peak per column, about 90 columns a second) before `loadTrack` transfers the samples. The canvas scrolls those columns. It is not the live scope: a scope only shows what is playing now, and this view has to show the audio ahead of the playhead. `src/waveform.ts` is its own chunk, loaded with the mixer, so the entry does not grow.
- Colours follow the deck. The channel filter uses the same cutoff maps as `setChannelFilter` and fades each band by a 2-pole magnitude at 90 Hz, 800 Hz and 5.5 kHz, so a low-pass takes the blue out and a high-pass takes the red out. Stem gains approximate that mix from independently measured band peaks; the plot is not a phase-accurate rendering of the engine output. Channel volume and the crossfader dim the lane (the cut deck stays visible). No 3-band EQ.
- Fixed box, 4.5rem by up to 26rem, so loading, seeking, filtering and stem toggles do not move anything around it. Wide screens (64rem and up): it sits in the readout above the BPM and key, and the tiny scopes are hidden. Phones, mixer closed: the waveform takes no space and the tempo readout (BPM, key, tiny scopes) is unchanged. Putting it on the closed phone page would add a row and push the disc. Phones, mixer open: the same node is parked in a fixed-height slot above the mixer controls. The tempo readout still glides into its slot, and the page scroll lock is untouched. Reduced motion: the playhead steps instead of coasting, and the loop stops with no decoded waveform, off screen, or while the tab is hidden.

- Deck B’s track title is a native button for the existing song chooser. The dialog restores focus to the title after close. The optional waveform chunk and analysis don't gate audio or stem loading, and relocating the same canvas preserves its visibility observation.

## 0.15.63 - 2026-12-16
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-16T05:55:12+00:00" -->

- Deck A platter tap. The services disc is both the flip button and the scratch surface. `cd-drag.ts` treats a press that moves less than 8px as a tap and lets the click through, so a tap, or a scratch that never cleared that distance, flipped the services side mid-mix. Once `decks.a.track` is set (the playlist has put a track on the deck, or a later load), that pointer tap is swallowed the same way a finished drag already was. Pointer handling is otherwise the same: pointerdown still grabs the platter, which is hold-to-pause, and a drag still scratches and flings. Enter or Space on the focused disc still flips (a click with no pointer), which matches the disc's existing accessible name. With no track on deck A, a tap still flips.
- The line under the disc is now the button that flips it. The words are unchanged ("Tap to Flip for Side A/B" and "Click to Flip for Side A/B"), and the pointer media query still shows one of them. It is a real button, so it is in the tab order and its accessible name is that visible line. The focus ring is an outline, so the line does not move, and it is left out of the press animation so it does not scale or flash. The button's box, alignment and spacing match the line it replaced (text-align start, no padding). Checked in headless Chrome at 390px with touch and 1440px with a mouse against main: same width, height, centering and gaps. A tap or click on the disc with a track on deck A does not flip and the page height stays put, a scratch and a hold do not flip (while a track is playing the disc stops for the hold and starts again on release), a tap with no track flips, and the line flips from pointer, Enter and Space. Reduced motion still skips the flip transition.

## 0.15.62 - 2026-12-16
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-16T05:49:20+00:00" -->

- Each deck has a cue button, directly left of play. Below 64rem, deck A is playlist, prev, cue, play, next, mixer. From 64rem up the mixer button is gone, so that row is playlist, prev, cue, play, next, then the divider and the speaker. Deck B is cue, play, next. The control is 44px, a lowercase mono "cue", the same grey as prev and next. It lights (aria-pressed, and the play button's inset ring) while that deck is paused on its cue point. Colour and the ring only: the box does not change.

- CDJ behavior, per deck. While the deck is playing, cue jumps to that deck's cue point and pauses. The platter speed is cut immediately, and the playhead is put back for a few frames, so the brake does not coast past the point. While paused somewhere else, cue stores the point at the current position. While paused on the point, holding cue previews from it at full speed (not the brake wind-up), and releasing returns to it and pauses. Play during the hold, the play button or Space, keeps playback going after the release. The play icon stays on play for the hold, so that press does not pause. Loading a track sets the cue to the start: `loadTrack` always begins at 0, and the engine has no separate start cue to restore. Instant doubles copy the cue point with the playhead.

- On phones the speaker leaves deck A's row so cue still fits at 44px, including at 360px wide (the row is about 274px, the column about 312px). It is not inside the mixer sheet. A second `.cd-sound` is positioned in the empty gutter to the right of deck B's platter, 8px off the disc and centered on it. It is out of flow, so the row, the disc and the tools do not move, and the spot exists at every phone width this layout already fits (flush with the panel edge at 320px, room to spare above that). It stays put when the cue light changes, when sound is toggled, and when the sheet opens. The sheet covers it along with deck B while it is open. From 64rem up the original button stays in the row. The 404 page has no decks, so its speaker stays in the controls row, unchanged. Both buttons use `.cd-sound`, and `src/sound.ts` still owns the pressed state across re-renders. If the playlist comes back empty the decks hide, as before, and the speaker returns to the controls row.

- C cues the last touched deck, hold included, with the same guards as the effect key: not while typing, no modifiers. Space still plays. Arrow keys stay on the faders and knobs. No new gesture on the platter. The mixer scroll lock from 0.15.60 is untouched.

## 0.15.61 - 2026-12-16
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-16T05:43:57+00:00" -->

- Jump buttons (`.dj-skip-back`, `.dj-skip-fwd`) and instant doubles (`.dj-double`), while disabled. They shared `.dj-tool:disabled` at opacity 0.3 on `#9a9a9a`, which composites to about `#2e2e2e` on black, about 1.5:1, so the 1.8px strokes looked broken. Those four buttons now use a solid `#747474` at full opacity, about 4.5:1, dimmer than the enabled `#9a9a9a` (about 7.5:1). Same icons, size and hit area. Phone and desktop share the rule. Play, sync and the other deck controls stay at opacity 0.3.

## 0.15.60 - 2026-12-16
<!-- simple-changelogs-signature agent="Grok 4.7" at="2026-12-16T05:17:17+00:00" -->

- Phone mixer sheet. It opens with `dialog.show()` (non-modal), so the document scrolled underneath: a drag on the dimmed page, a wheel, a scrolling key, or a drag on the sheet once it had nowhere left to scroll, including the iOS rubber-band chaining into the page. `overflow: hidden` on the document would drop the scroll offset and, where a scrollbar takes space, widen the page. `position: fixed` on the body would become the containing block for the fixed sheet, the backdrop and the floating crossfader, so they would jump by the scroll offset. Neither is used. While the dialog is open, and while it slides closed, touch, wheel and scrolling keys are cancelled unless the sheet's own scroller can take them. Faders, knobs, the pull-to-close handle and the pads are left alone, since they already use `touch-action: none` and a cancelled touch would swallow the gesture. `overscroll-behavior: none` is set on the root and the sheet for that time. The scroll position is never moved and the scrollbar stays, so nothing shifts. The lock comes off when the dialog closes, or when the layout becomes the inline mixer. The playlist dialog is a modal (`showModal()`, plus `overflow: hidden` on `html`), a different mechanism. Open, it already keeps the page still, so it was left as it is.

## 0.15.59 - 2026-12-15
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-15T23:00:00-06:00" -->

- Stems on phones (iOS). A stem tapped before the first play, or while a new track was still decoding, never loaded: `loadDeck` ran the stems check before marking the track loaded, so `loadStems` bailed and the button sat dim on mute with the full mix still playing, and the next tap just turned it back on. The track is now marked loaded first, so a pending stem loads as soon as the track is in. Slow phone decodes made this the common case on iOS.
- Stems line up with the mix to the sample. The engine plays mix - vocals - drums to mute, so a decoder that starts the stems a few samples off the mix (MP3 priming, resampling) leaves a phasey double instead of a mute. `src/stem-align.ts` keeps three 1.5 s windows of the track at load (at 30, 50 and 70%), cross-correlates vocals + drums against them when the stems arrive (a coarse pass at 1/4 rate over +/-100 ms, then every sample) and shifts the stems by the lag the windows agree on (0 when they don't). About 35 ms per load; on all 8 tracks it recovers test shifts from 7 to 2100 samples exactly.
- Stem files download together but decode one at a time, so a phone isn't running two decodes at once; the retry refetches.
- Instant doubles no longer copy a deck's in-flight stem load (which left the copy stuck loading); stems still loading load again on the double.

## 0.15.58 - 2026-12-15
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-15T22:40:00-06:00" -->

- Section cues per track, for agents. `scripts/stems/sections.py` finds them offline on the track's beat grid: every 2 bars gets its loudness and, from the vocal and drum stems, whether drums and vocals are there. A block is quiet (more than 16 dB under the track's loud level, the 90th percentile of 2-bar loudness), drumless (drums more than 13 dB under their loud level) or full. Runs of one kind are sections; a lone full block between others is folded in, a lone drumless or quiet block is kept as a short break. Labels: intro (the start until the drums and the main level are in), break (quiet or drumless), drop (full again after a break), hook (a full section clearly louder than the rest, only when there is contrast), main, outro (the tail once it drops away for good). Each section has start and end bar (end exclusive), label, dB from the loud level, energy 0 to 1, and drums/vocals present.
- Stored like keys, grids and loudness: `make-keys.mjs` now also computes sections (tracks that lack them are included) and saves them with `update { id, sections }` through /api/admin, which validates them; /api/playlist serves them. New uploads get sections the same way keys do, the next time make-keys runs. All 8 tracks were analysed and saved.
- WebMCP: `list_tracks` returns `sections` compactly as [startBar, endBar, label, energy, flags], flags d/D drums in/out and v/V vocals in/out. `get_state` per deck adds `sections`: the current bar, the section it is in, and the next section with `inBars` until it. No UI change.

## 0.15.57 - 2026-12-15
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-15T21:30:00-06:00" -->

- Full quality recordings: while recording, a small AudioWorklet tap on the post-limiter master bus (the same point as the MediaRecorder tap) copies the raw stereo PCM into pooled buffers that the main thread supplies and gets back by transfer, so the audio thread does not allocate while recording. The main thread converts each chunk to 16-bit and keeps it as its own Blob, so the take is a list of Blobs rather than one growing array. 16-bit rather than 24-bit: half the size (about 11.5 MB a minute at 48 kHz versus 17.3), plays everywhere, and the master is already limited to -0.5 dBFS. Sample rate is the AudioContext rate. Plain 44-byte RIFF/WAVE header; 4 GB is about 6 hours, far past the memory cap.
- Memory cap for the raw capture: 900 MB on desktop, 420 MB on phones (coarse pointer, short side under 820 px). Past the cap the raw capture stops and the compressed recording keeps going. If the buffer pool ever runs dry, silence is written for the missed frames so the timeline stays aligned.
- Stop no longer downloads right away. The time readout's slot in the rec control shows two tiny choices, wav and small, in the same fixed-width slot, so nothing moves. Both stay available until the next take starts. Tapping rec while a take waits starts a new one.
- WebMCP stop_recording takes optional format "wav" | "small" (default "small", unchanged behaviour) and returns format alongside mime, bytes, duration, name and url. Unknown formats are rejected without stopping the take.

## 0.15.56 - 2026-12-15
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-15T21:40:00-06:00" -->

- WebMCP `set_stems` {deck, vocals, drums, other}: each 0 to 1 (or on/off); omitted ones keep their level. "other" is the track minus the vocal and drum stems, so drums only is vocals 0 and other 0. It goes through the same stem path as the buttons (`player.ts` `setStemLevels`; the engine plays mix * other + vocals * (v - other) + drums * (d - other), glided on the audio thread, so changes are click free). The buttons follow: a stem at 0 shows muted, a lone stem with other at 0 shows solo; a tap goes back to plain modes. The first call loads the stems and waits for them. `get_state` per deck: `stems` {available, ready, loading, vocals, drums, other}.
- `set_echo` {deck, mix, beats, feedback}: a per-deck echo sent after the channel fader and returned after the crossfader, so the repeats ring on when that deck is cut (a real echo out instead of master reverb on both decks). The repeats are high-passed at 250 Hz so they carry no kick or bass. Delay time is in beats at the deck's current tempo. `get_state` per deck: `echo`.
- Timing for agents, so moves land on the grid instead of on agent latency: `onBar` (true for the next bar, or 2, 4, 8 or 16 for the next line of that many bars) on `set_stems`, `set_filter`, `set_volume`, `set_crossfader`, `set_fx`, `set_echo`, `set_roll`, `loop_bars` and `pause`. `beats` on `set_stems`, `set_filter` and `set_volume` glides there over that many beats (a filter sweep or a stem fade) and returns right away.
- `crossfade`: `position` stops the fader short (0.5 brings the target in under the playing deck and holds both), `bars` 0 is a cut, and `onBar` 2 to 16 starts it on a phrase line. A stopped target is started just before the line and comes in from its cue point (measured: target on beat 0.07 as the outgoing deck crossed beat 16).
- FX assign: the effect (reverb, flanger, filter, and the in-deck trans and roll) can sit on deck a, deck b or both. Engine: each deck's post-crossfader signal goes into the FX bus or, when not assigned, around it through its own copy of the speed low-pass, switched with 10 ms gain glides (no clicks; at wet 0 both paths are the plain dry signal). UI: a chip in the free slot after the effect types cycles a+b (default), a, b; all three labels are in the DOM so its width never changes. It is a button with an aria-label naming the current and next setting, works with Enter and Space, has no motion, and was checked at 320, 360, 375, 390 and 430 px wide and on desktop (no element moves while cycling). WebMCP: `set_fx` `deck` ("a", "b" or "both"), `get_state.fx.deck`.
- The beat grid reads the timeline during a roll (the hidden playhead it rejoins on release), so a roll on the outgoing deck no longer shifts a pending crossfade or an onBar wait off the bar. Before, a cut scheduled under a 1-beat roll landed a beat off.
- Auto-mix skill (outside the repo) uses these for bass swaps, stem swaps, drums bridges, echo outs, loop or roll outs and cuts on the one.

## 0.15.55 - 2026-12-15
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-15T21:20:00-06:00" -->

- Auto gain: `make-keys.mjs` now also measures each track's EBU R128 integrated loudness and true peak with ffmpeg `ebur128`, on the mono fold the decks actually play, and stores `loudness { lufs, peak }` through `/api/admin` (validated: lufs -60 to 0, peak -60 to +6 d`P, null clears); `/api/playlist` passes it through. Tracks that already have a key and grid only get the loudness pass (no essentia needed).
- Each deck channel has a static trim before its up-fader: target -13 LUFS, cut up to 12 dB, boost up to 3 dB only while the true peak stays under +1 d`P, 0 dB with no data. It glides in over about 50 ms on load, stems ride along (they are inside the deck), and instant doubles copy it. No knob. `get_state` has `gainDb` per deck. The master limiter stays as the safety net. -13 rather than -14 because the quietest track (constantine, -12.4) then plays at unity and the site keeps most of its level; the loud masters come down 3.4 to 7.4 dB.
- Measured on all 8 tracks with the site's recorder (10 s from 45% in, deck A only), normalised by each window's own loudness in the source: before, the tracks played 7.9 LU apart (-13.3 to -5.4 LUFS integrated-equivalent); after, 0.8 LU apart (-13.9 to -13.1), with recorded true peaks at -0.6 dBFS or lower.

## 0.15.54 - 2026-12-15
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-15T21:30:00-06:00" -->

- Phone mixer sheet: the docked tempo readout (a/b BPM, key and each deck's scope line) is 120px wide between the knob columns, but its rows asked for about 142px (fixed 3.75rem scopes), so the scope lines ran out of the box into the right-hand knobs, the top one touching the knob ring and the bottom one stopping short of it. Docked rows are now capped to the slot (less 0.5rem), and the scope takes what is left, up to 3.75rem (about 30px at 320 to 430px wide). Checked at 320, 360, 390 and 430px: both lines end the same distance before the knobs. Wide screens and the readout on the page are unchanged, with no layout shift.

## 0.15.53 - 2026-12-15
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-15T21:10:00-06:00" -->

- Pitch crackles and pops: moving the pitch fader eased the platter at the brake knob's wind-up rate (about 0.5 s) and counted that ease as the platter being "worked", so the surface-noise layer (hiss with sparse crackle pops) faded in on every pitch move. `cd-drag.ts`: a transport speed change while the deck cruises is now a pitch glide, about 60 ms, never "worked". Hooked on the noise gain during a scripted fader sweep on Left Alone: before, 136 of 591 frames had noise up to 0.028 gain; after, 0 of 588.
- Key lock spikes: the WSOLA similarity search ran about 50k at() calls in one 128-frame quantum every grain hop. It now copies both stretches into flat arrays once and correlates on them. Offline worklet bench (two decks, stems on, key lock on, a realistic fader sweep to -44%, +25% and back across 0): audio-thread time per quantum, p99 before 359 to 587 us and max 0.7 to 2.5 ms (budget 2.67 ms), after 156 to 167 us and max about 0.3 ms. Same picture on Left Alone, feelnothing, constantine and a test tone. On a phone that is the difference between underruns (crackle, stutter) and headroom.
- Key lock at 0%: the stretch used to let go at 0% while its grains sat up to 12 ms off the playhead, so the 8 ms blend to the plain signal comb-filtered. Near 1x the grains now start on the playhead with no search, and it lets go after three such hops, when the two are sample for sample the same. Steady tone through the sweep: 3 clicks before and 0 after, and the lowest 5 ms level went from 38% to 59% of the median (59 to 60% is the tone's own beating with key lock off). Key lock now holds down to 0.45x.
- Main thread on a fader drag: the mini player re-measured itself (getBoundingClientRect, getComputedStyle and innerWidth, each forcing a layout) on every sync, and the scopes read clientWidth and computed colour every frame. The mini player now relies on its IntersectionObserver and skips its fit when the title and state are unchanged, and the scopes keep their size from a ResizeObserver. Pitch input redraws the readouts once a frame. Chrome at 4x CPU throttle, phone viewport, scripted sweep: JS forced-layout time went from about 5 s to 0 per run.
- Stems: a stem decoded at another sample rate than its track is resampled onto the track's timeline instead of dropped, each stem file gets one retry, and the worklet fits stems a few samples off the track's length instead of ignoring them. Before, any of those failed silently and the stem button snapped back. Every stemmed track was checked in Chrome with the site's recorder (vocals solo, then drums solo, at each stem's loudest part): all 8 decode at the track's rate and length, vocals correlate 0.96 to 1.00 with the vocal stem and drums 0.89 to 0.92 with the drum stem. The stem files themselves are fine: same length, aligned at 10% and 80% of each track.
- Master safety limiter: a zero-latency soft clip (WaveShaper, no oversampling) after the master gain, exactly linear to -2.5 dBFS with a tanh knee to a -0.5 dBFS ceiling. Speakers, the iOS background route and the recorder all take it. Recording the same loud track on both decks with the flanger: before, peak +0.48 dBFS with 1,412 samples over full scale; after, -0.12 dBFS after opus with none over.

## 0.15.52 - 2026-12-15
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-15T20:30:00-06:00" -->

- Record a mix: a rec pill in the mixer tools row taps the master output (after the crossfader, FX and master gain) into MediaRecorder, loaded on first use. Stop downloads the file (webm/opus, or mp4 on Safari). The time readout has a fixed width so starting a take does not shift the tools.
- WebMCP: start_recording, stop_recording, and get_state.recording / recordingElapsed.
- Screw range: set_pitch past the current fader range widens that deck to +/-66 (the existing 33/66 button, two digits either way, no layout shift). set_pitch_range sets 33 or 66. -44% is reachable; the default stays +/-33 for fine control.
- Same track on both decks: load_track on the other deck instant-doubles instead of refusing.
- get_state.beatOffset is deck b beat position minus deck a, in beats, so a 1/4 or 1/2 beat chop offset can be checked. sync on the same track snaps the playheads together, so nudge after sync.
- Chop tools: nudge (and jump_beats), set_roll, loop_bars (counted bar loop that exits forward, not slip), set_fx (reverb/flanger, mix, seconds for rate or decay, flanger amount), set_brake.
- Key lock WSOLA grains lengthened from 60 ms to 120 ms. On Left Alone, key lock held pitch at 0.0 semitones at 0.67x and 0.56x. Pre-onset smear fell from 0.72 to 0.69 at 0.67x and from 0.74 to 0.69 at 0.56x versus the 60 ms grain, and normal rates (0.9x, 1.11x) stayed held.

## 0.15.51 - 2026-12-15
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-16T00:20:00-06:00" -->

- From the first Grok WebMCP agent run of "mix smoothly downstream starting from the highest bpm" on prod: the mix itself passed (feelnothing 5A → constantine 6A → bummer 5A, keys held mid-blend, flam 1 to 7 ms), but three tool gaps were real.
- `list_tracks` description now says compatible keys share the Camelot number (same key or the relative major/minor A↔B), or differ by one with the same letter. The old wording ("share the number") was easy to read as same letter only.
- `crossfade`: `get_state.crossfading` is set as `pending` as soon as the fade is scheduled (during wind-up and the wait for the next bar), then `running` while the fader moves. Before, it stayed null until the bar line, so a `wait: false` caller could think the schedule had failed. `lastCrossfade` keeps the most recent result (including `beatOffset`) so a `wait: false` caller can still read the offset after the fade.
- `get_state` per deck now includes `beat` (`beats` from the first downbeat, `phase` within the beat, `bar` within the bar) so an agent can check alignment without waiting on `crossfade`.

## 0.15.50 - 2026-12-15
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-15T23:30:00-06:00" -->

- Key lock (master tempo), per deck, on by default and remembered (`ss.keylock`): the pitch fader and sync change the tempo and keep the key. Engine (`sound-engine.ts` worklet): a WSOLA time stretch that reads the deck's buffer directly. Two 60 ms Hann grains overlap by half and play at the track's own speed. Every 30 ms a new grain starts where the playhead will be at its middle, nudged up to 12 ms by normalized cross-correlation so it continues the last grain. Because it reads the buffer instead of a stream it has no look-ahead and no latency: what you hear stays on the playhead, so sync, beat alignment and the bar-aligned crossfade need no compensation. Every read goes through the stem mix, so vocals and drums stay sample-synced. It runs only while the deck cruises between 0.5x and 2x off its own speed; at 0%, and for scratches, brakes, rolls and slices, it blends (8 ms) back to the plain signal.
- Why not a library: signalsmith-stretch (MIT) sounds best but is 114 kB (48 kB gzip) of wasm in its own AudioWorkletNode that stretches a live stream, so every deck would pick up its block latency, scratches would lag behind the platter and alignment would need compensating. SoundTouchJS is LGPL-2.1 (its worklet package is MPL-2.0) and runs the same WSOLA family as a stream. Rubber Band wasm is GPL, which doesn't fit this repo's license. This version adds 3.3 kB raw (1.2 kB gzip) to the lazy `sound-engine` chunk, which only loads once sound is on, and 0.7 kB (0.2 kB gzip) to the entry. It is plain JS in the existing worklet, so it runs wherever the decks already run, mobile Safari included (AudioWorklet since iOS 14.5).
- Measured by running the worklet offline in Node: pitch held exactly (time-averaged chroma 0.0 semitones from the original, correlation 0.999 to 1.000) at +11%, +14.3% and -10%, where plain playback moves 1.8 and 2.3 semitones. Transients land within 6 to 12 ms of the plain playback. CPU is about 0.8% of one core per stretched deck on the build box (about 0.13% without), so a few percent on a slower laptop.
- UI: a `key` pill beside `slip` in each mixer channel (under the pitch fader side), same style, lit when on. WebMCP: `set_key_lock`; `get_state` returns `keyLock`, and `keyNow` is the track's own key while key lock is on.

## 0.15.49 - 2026-12-15
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-15T22:40:00-06:00" -->

- Beat grids, analysed offline: `scripts/stems/analyze.py` (replaces `key.py`, key unchanged) also fits each track's constant tempo and phase to all of essentia's tracked beats (peak of the beat-phase coherence near the tracker's estimate, so slipped beats don't pull it off) and picks the downbeat from the bar pattern (kick on 1 and 3, snare or clap on 2 and 4). `make-keys.mjs` stores `grid { bpm, offset, conf }` (offset = first downbeat in seconds) with the key. Median distance from the tracker's beats to the fitted grid is 2 to 13 ms per track. The fitted tempos: still 83.485, dreamland 104.002, bummer 118.978, dontwakemeup 135.991 (68 shown, the admin BPM's half time), feelnothing 150.999, constantine 136.029, Left Alone 144.957, int0 y0u 87.982.
- `api/admin.ts`: `update { id, grid }` validated (bpm 40 to 250, offset within the first bar, conf 0 to 1; null clears); `api/playlist.ts` passes it through.
- `player.ts`: `trackBpm` / `currentBpm` use the grid's exact BPM (at the half or double time of the admin BPM when one is set), then the admin BPM, then the detected one; tracks with a grid skip client BPM detection. `gridOffset(deck)`. The readout still shows one decimal; all math uses the exact value.
- Engine (`sound-engine.ts`): `loadTrack` takes the first downbeat; roll pad snapping, slice cells and bars, and the trans gate count from it (also kept on instant doubles). `dj.ts`: the slicer light, `alignBeat` (beats, and bars when both decks have a grid) and the crossfade's bar line use it; the crossfade aligns once more on the bar line it starts on. WebMCP: `list_tracks` / `get_state` return the exact BPM and `gridOffset`; `cue` by beat counts from the first downbeat.
- Measured with the scripted WebMCP check (151 to 136 to 119, 8-bar blends): before, the real beats were 54 ms and 50 ms apart after the blend and the second blend was two beats off the bar; after, 0.5 to 2 ms apart with bars lined up. Drift over the next 8 bars was 1 to 10 ms both before and after.

## 0.15.48 - 2026-12-15
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-15T21:30:00-06:00" -->

- WebMCP: `src/webmcp.ts` (new) registers twelve tools with `document.modelContext.registerTool({ name, description, inputSchema, execute, annotations })` (`navigator.modelContext` is deprecated since Chromium 150 and not used). `player.ts` imports it only when `"modelContext" in document`, so visitors without WebMCP download nothing; it is a lazy chunk and calls `waitForToolsUntil` when present (Chrome 160+). Verified on Chrome 157 with `--enable-features=WebMCP` through `getTools()` / `executeTool()`.
- Tools: `list_tracks` (id, title, BPM, Camelot key, length, deck; `analyze` decodes tracks whose BPM or length is not known yet), `get_state` (both decks: track, BPM, tempo after pitch, pitch, key and `keyNow` = the key heard after the pitch change, transport, playhead, length, volume, filter; crossfader), `load_track`, `play`, `pause`, `set_pitch`, `sync`, `cue` (seconds or beat), `set_volume`, `set_filter`, `set_crossfader`, `crossfade` (to, bars, release, wait). Inputs are validated in `execute` and errors come back as `{ error }`. There is no 3-band EQ in the engine, so there is no `set_eq`; `set_filter` drives the channel filter knob.
- `dj.ts`: agent controls over the mixer's own state, so the UI follows (`mixState`, `setCrossfader`, `setVolumeLevel`, `setFilterLevel`, `setPitchPercent`, `syncTo` = the sync button, `seekDeck` = the beat jump path, `alignBeat`, `autoCrossfade`). `autoCrossfade` starts the incoming deck if needed, waits out its wind up, lines its beat up with the playing deck on the shared grid (beats from the track start, like the slice and roll pads), starts on the outgoing deck's next bar line and ramps over N bars; it reports the beat offset at the end of the fade. With `release` the incoming deck's pitch then glides back to 0 over the same time, so a mix downstream really comes down in tempo and ends in the track's own key.
- `player.ts`: `allTracks`, `trackBpm`, `trackLength`, `analyzeTrack` (same decode and BPM detection as a deck load), `loadTrackOnDeck` (waits for the decode), `deckInfo`, `playlistReady`.

## 0.15.47 - 2026-12-15
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-15T19:40:00-06:00" -->

- Musical keys, detected offline and shown as Camelot codes next to the BPM on both deck lines (`.dj-key` in `src/App.ts`, set in `src/dj.ts` `sync` through `setText`, so a new key rolls on track load like the BPM; plain swap under reduced motion). Fixed 1.4rem column in `.dj-tempo-row` (fits 12A in tabular mono), `--` until a track has a key, so nothing shifts. No client analysis and no wasm: the browser only reads the stored code.
- `scripts/stems/make-keys.mjs` (new) + `scripts/stems/key.py` (new): essentia 2.1b6 `KeyExtractor` with six profiles (edma, bgate, krumhansl, temperley, shaath, edmm), strength-weighted vote on the Camelot code; prints agreement and confidence per track and with `--upload` saves `update { id, key }`.
- `api/admin.ts`: tracks get `key` (Camelot, validated 1A to 12B, null clears), included in the state view. `api/playlist.ts` passes it through (validated). `src/player.ts`: `Track.key`, `currentKey(deck)`.
- First run (all eight tracks): Left Alone 8A, bummer 5A, constantine 6A, int0 y0u 7B, dreamland 12A, feelnothing 5A, dontwakemeup 3A, still 8A. Five of six profiles or better on every track; the dissenters were relative keys (bummer temperley 5B, int0 y0u edmm 7A) or a neighbour (constantine edmm 5A).

## 0.15.46 - 2026-12-15
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-15T18:10:00-06:00" -->

- `package.json`: `slot-text` 0.3.4 (Daniel Belyi, MIT, zero dependencies; the vanilla core only, no React/Vue/Solid/Svelte adapters). `src/roll.ts` (new) wraps it: `setText` / `setTitle` / `readText` / `loadRoll`. The library and `slot-text/style.css` load on demand 2s after the player installs (or on the first change), so the entry bundle only grows by the small wrapper (+1.5 kB raw, +0.6 kB gzip) and the library itself is a lazy chunk (about 8.7 kB, 3.4 kB gzip, plus 0.4 kB css).
- Rolls: the BPM readouts (`.dj-bpm`) and pitch readouts (`.dj-pitch-val`) in `src/dj.ts`, character by character; the deck A and deck B track titles (`.cd-track-title`, `.dj-track-title`) and the mini player title (`.mini-title`) in `src/player.ts`, word by word. Word mode keeps kerning, so the text is exactly as wide mid-roll as at rest (character mode measured 2 to 5 px wider on titles). Nothing else rolls: elapsed time and other ticking values are untouched, the stem buttons are icons with no changing text, and there is no musical key or artist readout on the site (the mini player shows only the title). The next-track peek and the other control labels are unchanged.
- At rest every element holds plain text, so ellipsis, the mini player fit measurement and copying work as before; a roll swaps in the library's cells and puts the plain text back when it ends. Because the cells double `textContent` while rolling, code that needs a title reads it through `readText`. The track change ghost (`addGhost`) hides its title clone, since the live title now rolls itself.
- Values that are being dragged do not roll: a change less than 300 ms after the previous one on the same element swaps instantly (and ends any roll in progress), so pitch drags stay smooth while a track load, a reset or a sync rolls. Reduced motion, hidden elements and an unloaded library all swap instantly.
- Default timings are slightly quicker than the library's (BPM 260 ms, stagger 38 ms, bounce 0.35; titles 280 ms, stagger 70 ms). While rolling the element is marked `role="img"` with an `aria-label` of the new text, removed afterwards.
- `ASSETS.md`: slot-text added to the dependency licenses.
## 0.15.45 - 2026-12-11
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-11T17:05:00-06:00" -->

- `src/content.ts`: in `stack`, `SwiftUI` moved to directly after `Expo` (React Native, Expo, SwiftUI, Effect, ...). Icons are keyed by name, so they follow. Public `CHANGELOG.md` gets one general entry for this version covering the stack and selected works changes since 0.15.40.

## 0.15.44 - 2026-12-11
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-11T17:00:00-06:00" -->

- `CHANGELOG.md`: removed the public entries for 0.15.41 (Framer added to the stack), 0.15.42 (Framer and Shopify moved under Vercel) and 0.15.43 (selected works newest first). Minor content tweaks like stack additions and list reorders get no public entry of their own; this batch gets one general public entry on 0.15.45. Their detailed entries stay here. Convention matches 0.11.0, which is dev-only.

## 0.15.43 - 2026-12-11
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-11T16:55:00-06:00" -->

- `src/content.ts`: `projects` reordered newest first by `year`; the four 2026 entries keep their relative recency by reversing the previous order (06 hashi.sh, 05 celebs.rip, 04 nickhamblenfood.com, 03 abrupt.film, 02 cinghialefilm.com, 01 wadadlijerk.com). Each entry keeps its own number.

## 0.15.42 - 2026-12-11
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-11T16:50:00-06:00" -->

- `src/content.ts`: in `stack`, `Framer` and `Shopify` moved to directly after `Vercel` (order: Vercel, Framer, Shopify). Icons are keyed by name, so they follow.

## 0.15.41 - 2026-12-11
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-11T16:40:00-06:00" -->

- `src/content.ts`: `Framer` added at the end of `stack`. `src/stack-icons.ts`: its mark from simple icons `framer` (v16.40.0, cc0), viewBox `0 0 24 24`; row added to `ASSETS.md`.

## 0.15.40 - 2026-12-10
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-10T15:55:00-06:00" -->

- `src/App.ts`: `CopySnippet` button in the footer, between the contact email and the links. The footer (`site-footer`) is now a CSS grid instead of flex: one row on wide screens (contact, snippet, links; same positions as before for contact and links), two rows on phones (contact, then snippet left + links right) down to 24rem, and three rows below 24rem (snippet on its own row) since it can't fit beside the links there. `src/copy-snippet.ts` (new, installed from `entry.client.ts`) copies `data-copy` via `navigator.clipboard`, with an `execCommand` fallback, and toggles `.is-copied` for 1.5s. Both labels share one grid cell (`.copy-snippet` in `styles.css`), so the swap has zero layout shift; the opacity fade is off under reduced motion. A visually hidden `role=status` announces "copied".

## 0.15.39 - 2026-12-10
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-10T12:30:00-06:00" -->

- `api/contact.ts` (new): `POST /api/contact`, JSON `{ name, email, message, company?, source? }` (the CLI sends `company: ""`, `source: "cli"`). Validates name (1-100), email (<=254, simple regex) and message (10-4000 chars); strips control characters. `company` is a honeypot: filled -> fake 200, no email. Best-effort in-memory per-IP limit (5 / 10 min, 20 / day) -> 429. Sends via Resend REST from `CONTACT_FROM` (default `Sound Systems <contact@sndsys.co>`) to `CONTACT_TO` (default `j@sndsys.co`), reply-to = submitter, subject `sndsys.co contact: <name>`, text + simple HTML, all user input escaped. Statuses: 200/400/405/413/415/429/502. No CORS (the CLI is a Node client). Needs `RESEND_API_KEY` in the Vercel project env (production + preview).

## 0.15.38 - 2026-12-10
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-10T12:00:00-06:00" -->

- `src/content.ts`: `contactEmail` is `j@sndsys.co` (used by the footer, connect mailto and JSON-LD `email`). `ASSETS.md` and `README.md` updated to match. Older changelog entries that mention the previous address are left as history.

## 0.15.37 - 2026-12-10
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-10T12:40:00-06:00" -->

- `scripts/stems/make-stems.mjs` (+ README): offline Demucs `htdemucs` separation per playlist track, encodes mono vocals/drums MP3 (64 kbps, LAME) at the track's own sample rate. MP3 at the same rate is the only format that lines up in both engines: WebKit's `decodeAudioData` keeps the MP3 encoder delay, Chromium trims it (Opus/AAC/22.05 kHz MP3 were off by ~553 samples at 22.05 kHz in one or the other). `--upload` signs in to `/api/admin` (`ADMIN_PASSWORD`), client-uploads `stems/<id>/{vocals,drums}.mp3` and attaches them with `update { id, stems }`.
- `api/admin.ts`: optional `Track.stems { vocals, drums }`; `upload` accepts `clientPayload: "stem"` (path `stems/`, audio, 8 MB); `update` validates/attaches or clears stems (old files deleted); `delete` and `gc` include stem files; `publicView` returns stems. `api/playlist.ts` passes `stems` through.
- `src/sound-engine.ts`: each voice can hold `sv`/`sd` stem buffers (same length as the track); `at()` reads `buf * gm + sv * gv + sd * gd`, so every read (main, slip return, loop/slice declick) uses the stem mix; gains glide (6 ms) toward targets and the fast path returns when back at 1/0/0. New `Engine.loadStems()` / `setStemGains()`; loading or unloading a track clears stems; instant doubles copy stems and gains.
- `src/player.ts`: `Track.stems`; per-deck stem state (`on | mute | solo` for v and d, one solo at a time) keyed by track id; stems are fetched and decoded (same mono 22.05 kHz path) on first use, fitted to the loaded track length, and re-requested after a reload; `stemView`, `stemTap`, `stemSolo`.
- `src/App.ts` / `src/dj.ts` / `src/styles.css`: `.dj-stem` icon buttons (inline SVG mic and snare) in each mixer channel and in the phone slip row; tap mutes, 420 ms hold or a second tap within 300 ms solos, keyboard Enter/Space mutes and Shift solos. Always rendered (`visibility: hidden` via `data-off` until the track has stems) so there is no layout shift; `data-loading` dims, mute dims with a strike, solo is filled.

## 0.15.36 - 2026-12-10
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-10T09:40:00-06:00" -->

- `src/player.ts` `fitMini()`: measures the shown title with an offscreen span (same font) and sets `--mini-fit` on `<html>` to sound button + disc + gaps + paddings + borders + title, and fixes `.mini-title`'s own width so the text never re-lays-out mid-animation. Past the cap (`--mini-max`, resolved with a probe on `<body>`) the title width shrinks so it ends in an ellipsis. Re-measured on `resize` and `document.fonts.ready`. The #48 `.is-snap` (no width growth when the pill appears already playing) is removed: the fold/unfold width now eases too.
- `src/player.ts` `clipMini()`: rAF loop while the full pill is narrower than its target; sets `--mini-clip` and `is-clipping`.
- `src/styles.css`: `@property --mini-fit` (length, inherited) and `:root { --mini-max }`. `.mini[data-mini="full"]` width/max-width = `min(var(--mini-fit), var(--mini-max))`, transition 280 ms `cubic-bezier(0.4, 0, 0.2, 1)` (the crossfade curve). `.mini:not([data-mini="full"])` is `width: 2.75rem`. `.mini-home` and `.mini-title` are `flex: none`. The mini `.track-ghost` is left-aligned at its natural width. `.mini.is-clipping` masks the title's right end with a 1.25rem fade. `.mini-peek` uses the same `--mini-w` with `width: max(calc(var(--mini-w) - 1.5rem), max-content)`. Reduced motion: no transitions on `.mini` / `.mini-peek`.

## 0.15.35 - 2026-12-10
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-10T10:30:00-06:00" -->

- `src/App.ts`: `MiniPeek` fragment (`.mini-peek`: label, `.mini-peek-art`, `.mini-peek-title`, `aria-hidden`) next to `MiniPlayer`.
- `src/player.ts`: `peekTick()` polls every 250 ms (`peekSync()`, only while a deck plays). For the shown deck (`miniDeck`) it computes `(trackDuration - trackTime) / (1 + pitch)`; at <= `PEEK_AT` (11 s), once per `deck:track` (`peekDone`), and only if `upNext[0]` exists, `peekShow()` fills the row (art preloaded, 1 s cap) and adds `.is-on`; `peekHide()` after `PEEK_SLIDE + PEEK_HOLD` (450 + 3000 ms). It hides on pause, a track change (also from `syncMini()`), the pill leaving `full`, a hidden tab, or a seek (playhead jump > 1.2 s off the expected advance; the peek re-arms if the jump left the window, and is suppressed if it landed inside it).
- `src/styles.css`: `.mini-peek` is fixed behind the pill (z 39), moves with `transform` + `opacity` only (`translateY(-2.75rem)` when on); under reduced motion it stays in place and fades.

## 0.15.34 - 2026-12-10
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-10T09:30:00-06:00" -->

- `src/sound-engine.ts`: new `Engine.mixLevels()` = crossfader gain x channel level (`level(d)`) per deck.
- `src/player.ts`: `miniPick()` chooses the shown deck. One deck playing: that one. Both: deck b when its share of `mixLevels()` is above 52%, deck a below 48%, else the previous choice (`MINI_BAND`). None: the active deck. `mixChanged()` (exported, rAF-coalesced) re-runs `syncMini()`; `dj.ts` calls it on crossfader and channel volume input and in `applyMixer()`.
- `src/player.ts` `paintMini()`: track or deck swaps in the mini player reuse the row crossfade (`addGhost`, `preloadArt`, `RowFade`, 280 ms opacity + blur) on `.mini-home`; instant when the pill is not `full` or under reduced motion. The ghost's `.mini-disc` copies the live disc's spin offset. `miniToggle()` plays the picked deck.
- `src/styles.css`: `.mini[data-mini="full"]` has a fixed `width: var(--mini-w)` (`min(16.5rem, 100vw - 2rem)`), `.mini-title` fills the rest; `.mini-home > .track-ghost` placement; `.mini.is-snap` skips the max-width growth when the pill appears straight into `full` (set for two frames from `syncMini()`).

## 0.15.33 - 2026-12-09
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-09T16:20:00-06:00" -->

- `src/App.ts`: `.cd-player` and `.dj` are prerendered without `hidden` and with `is-waiting`, so their space is reserved from the first paint.
- `src/player.ts` `syncUi()`: `.cd-player` and `.dj` are `hidden` only when the playlist has settled with no tracks (`!has && playlistSettled`); `is-waiting` is set while `pending` (`!has && !playlistSettled`). `pending` moved above the `.dj` loop.
- `src/styles.css`: `.cd-player.is-waiting, .dj.is-waiting { visibility: hidden; opacity: 0; pointer-events: none }`; `.cd-player, .dj` get `transition: opacity 0.3s ease` (none under reduced motion). Wide screens (>= 64rem): `.mixer-dialog { display: block }` so the inline mixer is laid out before the lazy dj module calls `show()`; `.dj.is-waiting .mixer-dialog` is invisible until the playlist answers. On phones the closed dialog stays `display: none`.
- `src/dj.ts` `applyWide()`: `dlg.show()` focuses into the dialog and scrolled the page down to the inline mixer (~1239px at 1280). Save `scrollX/scrollY` before and restore after if they changed.

## 0.15.32 - 2026-12-09
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-09T15:00:00-06:00" -->

- `src/styles.css`: new `--cd-queue-icon-inset` on `.cd-controls-wrap` = `(44px - 20px) / 2 + 20px * 4 / 24 - 20px * 1.8 / 24 / 2` (14.58px): the playlist button is the first control in the row, its 20px svg is centred in the 44px button, the leftmost line starts at x=4 of the 24 viewBox, minus half of the 1.8 stroke. `.cd-track` and `.dj-track` are `justify-content: flex-start` with `padding-inline-start` = that inset (deck A also from `button.cd-track-btn`, which resets padding). Both rows use `width: 0; min-width: 100%` so they fill the wrap without their titles widening the wrap's shrink-to-fit width (which would recentre the controls row and break the alignment). `.cd-track` gains `position: relative`; `.track-ghost` is anchored at `left: var(--cd-queue-icon-inset)` instead of centred.
- `src/player.ts` + `src/styles.css` (0.15.31 regression): the skeleton span cloned into a `.track-ghost` is not a direct child of the row, so the `.cd-track:not(.is-skel) > .track-skel` hide rule missed it and the snapshot showed the skeleton after the old title. `addGhost()` now marks a snapshot taken while the row is `.is-skel` with `is-skel-ghost`; non-skeleton ghosts hide the skeleton, and skeleton ghosts drop their empty art/title clones so the row gap doesn't shift the skeleton.

## 0.15.31 - 2026-12-09
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-09T14:50:00-06:00" -->

- `src/player.ts`: `trackLabel()` drops the `loading <title>` prefix (only the failure note remains), which also covers the mini player (`.mini-title`). New `playlistSettled` flag is set after the playlist request finishes. Until then the rows (`.cd-track`, `.dj-track`) render with `is-skel` and `.cd-readouts` has `is-pending` (BPM stack `visibility: hidden`, space kept) instead of being hidden. `RowFade.skelWaiting`: while the skeleton waits for the first art, repeated `syncUi()` calls don't restart the wait (they used to bump `gen` and drop the commit). The skeleton commits with the #44 ghost crossfade from the skeleton into the real content.
- `src/App.ts`: both track rows and `.cd-readouts` are rendered visible with the skeleton markup (`span.track-skel` > `.track-skel-art` + `.track-skel-bar`, `aria-hidden`).
- `src/styles.css`: `.track-skel` pulse `track-skel-pulse` (opacity 0.35 <-> 0.7, 1.6 s ease-in-out infinite; static 0.5 under reduced motion). Art that has a `src` but is still `hidden` keeps its 20px slot via `visibility: hidden`. This override sits in `@layer base` because Tailwind's preflight `[hidden] { display: none !important }` is layered, and layered `!important` beats unlayered `!important`.

## 0.15.30 - 2026-12-09
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-09T13:40:00-06:00" -->

- `src/player.ts`: the `.cd-track,.dj-track` block in `syncUi()` now calls `paintTrackRow()`. Per row state (`rowFades` WeakMap): `shownId`, `targetId`, `gen`, ghosts. On a track change it waits for `preloadArt()` (Image load + `decode()`, cached per src) before committing, capped at 1500 ms. Commit: `addGhost()` puts an absolutely positioned, centred `.track-ghost` snapshot (clones of the live art and title, plus any older ghosts still fading, frozen at their computed opacity/filter before their animations are cancelled) over the row, writes the new art and title underneath, and animates the ghost opacity 1 -> 0 and blur 0 -> 2.5px over 280 ms. The new art underneath gets a blur 2.5px -> 0. If art is still not decoded at the cap, it stays hidden and fades in (opacity + blur) when it arrives; failed art stays hidden. Reduced motion, no WAAPI, and a row's first paint (load or home remount) swap instantly. Same-track label changes ("loading x" -> "x") stay instant.
- `src/styles.css`: `.dj-track { position: relative }`; `.track-ghost` absolute, centred with left/top 50% + `translate: -50% -50%`, grid with stacked children, `pointer-events: none`; `.track-ghost-content` flex like the row.

## 0.15.29 - 2026-12-09
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-09T11:20:00-06:00" -->

- `src/App.ts`: deck B's now-playing line (`.dj-track` in `.cd-readouts`) had no `<img>`; it now has the same `img.cd-track-art` as deck A's `.cd-track`. The existing loop in `src/player.ts` `syncUi()` already selects `.cd-track,.dj-track` and fills any `.cd-track-art` inside from `decks[d].track.art`, so it updates on deck B track changes with no JS change.
- `src/styles.css`: `.dj-track` was a plain centred block at 0.7rem. It is now a flex row like `.cd-track` (centred, gap 0.5rem, 0.8rem, same colour). `.dj-track-title` drops `display: block`; both title spans get `min-width: 0` so ellipsis works inside the flex row.
- `src/styles.css`: `.cd-track` max-width `min(88vw, 30rem)` -> `min(100%, 30rem)`, the shared parent `.cd-controls-wrap`. On phones 88vw exceeded the `px-6` padded column (375: 330px vs 327px), so the two lines truncated at different widths.

## 0.15.28 - 2026-12-09
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-09T09:35:00-06:00" -->

- `src/cd-drag.ts`: new `--cd-refl` (reflection intensity) per platter, from the same per-frame angle delta the glint reads. Target = 0.35 + 0.65 * min(1, speed / 200 deg/s), so 1x play is full and a still disc keeps a subtle resting glint. Eased exponentially (4/s, about 250 ms) both ways, written on the scene only when the 3-decimal value changes and the disc is on screen. Reduced motion: resting.
- `src/styles.css`: `--cd-refl` only drives `opacity` on `.disc-glint`, `.cd-grooves::after` (the sheen streak, split out of `.cd-grooves`, which keeps the groove rings) and `.dj-light::after` (deck B streak, split out of `.dj-light`, which keeps the hotspot). The new pseudo layers get `will-change: transform` and `border-radius: 50%`; the #34 rules (composited rotating layers, round rainbow ring) are unchanged. The existing `--cd-spd` gradient effects are untouched.

## 0.15.27 - 2026-12-09
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-09T09:30:00-06:00" -->

- `.mixer-transport` is gone. The play/pause button (`.dj-play`) is now a `.dj-tool` in `.mixer-tools`, between `.dj-link` and `.dj-range`; same handler, `sync()` labels and `ic-play`/`ic-pause` toggling. The middle column of `.mixer-fx` ends with an empty `.dj-tempo-slot` (`flex: 1`, hidden at 64rem and up).
- The traveling-element code in `dj.ts` for the crossfader is generalized into a small `Trav` descriptor (`find`, `slot`, placeholder class, float class, `sizeAnim`) with `tLift`/`tGlide`/`tLand`/`tToSheet`/`tToPage`/`tSnapHome`; `xfT` (crossfader) and `tpT` (the `.dj-tempo` readout) share the same open/close hooks, easing, duration, follow loop and reduced-motion path. Behavior of the crossfader is unchanged.
- `.dj-tempo` is the one existing node: it is never reparented or duplicated. While the sheet is open it is `position: fixed; z-index: 70` (`.is-tp-float`) with a `.dj-tempo-ph` placeholder holding its place in `.cd-readouts`, and its transform, width and height glide to the slot (`sizeAnim`). `.is-tp-dock` switches it to a single column with 60x20 scopes and "bpm" under the lines. The z-index 70 from the start of the open is not visible as a dim jump because the backdrop (z 55) starts transparent.
- `scope.ts`: `fit()` sizes the canvas backing store from `clientWidth/clientHeight`, so the bigger docked scopes stay sharp (the page size is the fallback). New `holdScope(on)` keeps the single rAF loop drawing while the readout is in the sheet, because the one `IntersectionObserver` on `.cd-readouts` watches the page spot, which can be off screen then. Analysers and listeners are untouched.
- Desktop: the readout stays on the page. It already sits right above the inline mixer, and moving a vdom-managed node into the mixer would fight the home page's remounts.

## 0.15.26 - 2026-12-09
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-09T09:00:00-06:00" -->

- `src/dj.ts`: the shared `rangeIx` became `rangeIx: Record<Deck, number>`. `range(d)`, `posToPct(d, x)` and `pctToPos(d, pct)` take the deck, so each pitch fader's position curve, Home/End keys and clamp use that deck's own range.
- The `.dj-range` button in `.mixer-tools` stays where it is and calls `toggleRange(getActive())`. `getActive()` is the selected deck: the deck picked with the A/B chips or the last deck control touched (channel faders, knobs, slip, pitch focus, aim). `sync()` writes the selected deck's range into the label, `data-deck`, `aria-pressed` (filled ring at 66) and the aria label, e.g. "Deck B pitch range ±66%. Tap for ±33%". Toggling clamps only that deck's pitch if it no longer fits.
- `setDeckPct()` applies the moved deck's percent to the linked deck through `clampPct(other, pct)`, so linked decks share percent pitch rather than fader position and each stops at its own limit. Turning link on copies the selected deck's pitch to the other, clamped to the other's range.
- Sync: `resync()` passes the target deck's range as `syncDeck`'s limit, and the same-track branch of `syncDeck` (`player.ts`) now clamps the copied pitch to that limit. Instant double clamps the copied pitch to the target deck's range in the click handler.
- The pitch range was not persisted before, so nothing is stored now either.

## 0.15.25 - 2026-12-09
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-09T09:00:00-06:00" -->

- Selected deck is the existing `active` in `player.ts` (`getActive`/`setActive`, already used by pads, skip and the aim chip). A capture-phase `pointerdown` and a `focusin` in `dj.ts` now set it from anything inside `.mixer-chan[data-deck]` (new attribute) and from the page slip buttons; platter touch and pitch focus already did.
- The A/B chips (`.dj-chip`) are deck select buttons: `aria-pressed` and `.is-target` follow the selected deck, lit with the same fill as the selected FX type, the other chip dimmed. Mute is removed everywhere: `muted`, `setMute` and the `level()` mute term in `sound-engine.ts`, the `.is-muted` CSS, and the chip's mute click.
- Play/pause (`.dj-play`, `cd-btn` ring with the existing `ic-play`/`ic-pause` icons) sits in `.mixer-transport` at the bottom of the middle column (`.mixer-fx` now stretches; `margin-top: auto`). It calls `playDeck(getActive())`; `sync()` sets its label (`Play deck B`, `Pause deck A`) and disabled state. A cue button was tried and dropped: without scrubbing in the sheet it isn't useful there.
- The sheet's grab strip (`.mixer-grab`, added in 0.15.24) is now 24px with `top: -0.5rem` on its sticky offset, so it sits flush with the top of the scroll area and no longer overlaps the lit A/B chip.

## 0.15.24 - 2026-12-09
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-09T08:45:00-06:00" -->

- Root cause of the phone sheet not dismissing, two bugs. (1) Tap outside: the `document` `pointerdown` handler returned early for anything inside `.cd-scene`, `.dj-disc`, `.dj-tools`, `.dj-deck-ctl` and the like, which is nearly the whole visible page above the sheet, so almost every outside tap was ignored. (2) Drag: the pull started on `pointerdown` anywhere in the dialog, but only `.mixer-grab` (36x4px) had `touch-action: none`, so after a few px the browser took the touch over as a scroll (`.mixer` is `overflow-y: auto` and the page scrolls) and fired `pointercancel` before the 80px threshold; the pull also wrote `transform` and an inline `transition`, which replaced the CSS `translate` transition used by the slide, so a close that did fire didn't animate.
- Outside taps are now handled by the dimmed `.mixer-backdrop`, which has `pointer-events: auto` only while `html.mixer-open`; its `click` closes the sheet, so the tap doesn't also act on the page behind it. The traveling crossfader (z 70) stays above it.
- `.mixer-grab` is now a full-width, 28px sticky strip (`touch-action: none`) with the visible handle drawn by `::before`. Only the strip starts a pull (pointer capture on it), so faders, knobs and pads never do. The pull writes inline `translate` (the same property the open/close slide uses) and fades the backdrop with it; on release the inline value is cleared in the same task as the class change so the existing 260ms `translate` transition continues from where the finger let go. Closes past min(120px, 30% of the sheet) or on a downward flick over 0.4px/ms, else springs back. `pointercancel` always springs back. Reduced motion: the CSS already swaps the slide for a fade, so the sheet only follows the finger while held.

## 0.15.23 - 2026-12-09
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-09T08:55:00-06:00" -->

- `DiscControls` in `src/App.ts` now holds a `.cd-readouts` stack after deck A's now-playing line: the `.dj-tempo` block (two `.dj-tempo-row`s, one per deck, each with the deck letter, its BPM and a `canvas.dj-scope`) and deck B's `.dj-track`. They used to live in deck B's `.dj-disc-col`. `.cd-readouts` is hidden until there is a playlist, like `.dj` (`syncUi` in `player.ts`).
- Deck B's disc column lost the text that sized it, so `.dj-disc-col` gets `width: min(100%, 10.5rem)` to keep the small disc at its old size.
- The now-playing line's invisible hit area (`button.cd-track-btn::before`) reached 22px down and would have covered the BPM. It now reaches 3px down and 48px sideways.
- `src/scope.ts`: one `AnalyserNode` per deck in the engine (`scopeAnalyser`), tapped on the deck's crossfader gain, which is after its channel filter, up-fader and crossfader and before the shared master FX. So each scope shows that deck's own output, not the shared FX. One shared requestAnimationFrame loop draws both canvases from time-domain data with a rising-zero-crossing trigger, reuses one buffer, sizes the canvas for devicePixelRatio, and draws a flat line when silent. The loop stops while the readouts are off-screen (one IntersectionObserver, re-pointed when home remounts through the existing `#app` MutationObserver check in `player.ts`), while the tab is hidden, and under reduced motion (flat line).

## 0.15.20 - 2026-12-09
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-09T08:40:00-06:00" -->

- `MixerChannel` in `src/App.ts` renders deck A's faders as pitch then volume, and its knobs as brake then filter; deck B is unchanged (volume then pitch, filter then brake). The DOM order matches the visual order, so Tab order follows it. One mixer element serves the phone sheet and the inline desktop layout, so both change together.
- Muted-channel dimming used `.mixer-faders > .dj-fader:first-child` for the up-fader. It now targets the fader that holds the volume input: `.mixer-faders > .dj-fader:has(.dj-vol)`.

## 0.15.19 - 2026-12-09
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-09T06:55:00-06:00" -->

- `MiniPlayer` is one persistent element in the layout (after the footer), so route changes never remount it. State is the `data-mini` attribute (`off`, `fold`, `full`), set only from `syncMini()` in `player.ts`; the vdom never touches it.
- `syncMini()` runs at the end of `syncUi()` and from the `#app` MutationObserver `check()` when there is no `.cd-player` on the page. `check()` now also loads the playlist on every page so a direct visit to `/changelog` or `/stack` has a track to play.
- On home, one IntersectionObserver (no root margin) watches `.cd-controls`, the transport row with the original play button; the pill shows whenever that row is fully above the top or fully below the bottom of the viewport, and hides when any part of it is in view. It is re-pointed at the new element when home remounts. Rects are read only inside the observer callback and `syncMini()`, with no scroll listeners.
- The speaker button plays the playing deck's pause, or else plays the `active` deck (deck A if it has no track) through the normal `playDeck()` gesture path. The pill stays folded until the tap's load finishes playing so a background prefetch never flashes it open.
- The title and disc link to `/`. On home, a capture-phase click handler scrolls to `.cd-controls-wrap` instead (instant under reduced motion). The pill is `position: fixed` with `env(safe-area-inset-*)` offsets, and `html.has-mini` adds footer padding so it never covers the footer links.
- Fold and unfold animate `max-width`, `opacity` and `transform`; `visibility` is delayed on hide. `prefers-reduced-motion: reduce` removes the transitions and the disc spin.

## 0.15.18 - 2026-12-09
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-09T07:10:00-06:00" -->

- `src/styles.css`: every element that rotates with `--cd-spin` now has `will-change: transform` (`.cd-spin`, `.dj-spin`, `.cd-face::before`, `.cd-grooves`, `.cd-face > .disc-glint`, `.disc-glint-tex`). They were plain 2D transforms inside already-composited faces, so each frame's new angle invalidated the disc and re-rasterized the conic rainbow, masked groove flecks and blended sheen on the main thread (about 8 raster tasks and 40 ms of raster work per frame in headless Chrome, 16 fps). As layers, a new angle only moves a texture: 58-60 fps, per-frame angle step jitter down from sd 2.6 deg to 0.01 deg.
- `.cd-face::before` (the rainbow ring, a square layer) now has its own `border-radius: 50%`. As a composited layer it did not get the face's circular `overflow: hidden` clip on iOS Safari, which showed its rotated square corners as a jagged polygon. Every other rotating layer already had its own round shape; verified with the face's own clip disabled: zero lit pixels outside the disc in WebKit and Chrome on both sides at several angles.
- No JS change. The rotation is still the per-frame integral of platter velocity in `cd-drag.ts` (it drives the audio rate, not the reverse), so scrub, the glint and the #31/#32/#33 observers behave as before.

## 0.15.16 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-09T06:30:00-06:00" -->

- `src/player.ts`: removed the 400 ms "controls left the page" timer in `installPlayer()` that paused every playing deck when `.cd-player` was not in the DOM. The decks, engine and platters already live at module level, so playback now carries on across client-side route changes; `check()` only repaints (`loadPlaylist()` + `syncUi()`) when the controls mount again.
- Mixer state (pitch, volume, mute, FX type, FX on, pad mode) is module state mirrored into the DOM by `sync()`, so it comes back with the remounted `.dj`. The disc angle comes from the platter state and is rewritten on remount by the #32 observer re-sync.
- Space now pauses the playing decks on pages without the player controls (it never starts playback there).
- No new listeners or observers: everything is installed once on `document`/`window`, so repeated round trips do not add any.

## 0.15.15 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T23:59:00-06:00" -->

- `src/cd-drag.ts`: the perf pass (#31) created one IntersectionObserver for the disc elements present at load. Client-side route changes replace those elements; the removed disc reported `isIntersecting: false`, which set `onScreen` to false, and the new disc was never observed, so `--cd-spin`/`--cd-spd` writes were skipped for good.
- One observer now tracks the current disc per deck (`observed`). A MutationObserver on `#app` (microtask-batched) calls `syncObserved()`: when a deck's disc element changes, the old one is unobserved and the new one observed; the new disc starts on screen and gets its current angle and glint written once (`shownSpin` reset, forced `apply`).
- Observer callbacks from detached or replaced discs are ignored.
- `pageshow` with `persisted: true` (back/forward cache) re-syncs the observed discs, makes sure the rAF loop runs (`syncLoop`) and rewrites angle and glint. Listeners are on `document`/`window` and installed once, so they survive route changes.

## 0.15.14 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T23:20:00-06:00" -->

- All six self-hosted woff2 fonts are latin subsets of the official geist 1.9.2 files (`pyftsubset`, layout features kept; no Reserved Font Name in the OFL). Font bytes 229 KB -> 121 KB. Subset ranges and method in ASSETS.md.
- `src/cd-drag.ts`: `reducedMotion()` reads one cached `MediaQueryList` instead of calling `matchMedia()` every frame.
- `src/cd-drag.ts`: an `IntersectionObserver` (rootMargin 150px) tracks whether each disc is on screen. Off-screen discs skip `--cd-spin` and `--cd-spd` writes (and unchanged values are skipped too); the platter angle, glint smoothing and the audio `spinListener` keep running every frame. When a disc scrolls back in, its current angle and glint speed are written once.
- The rAF loop is unchanged: it still runs while the tab is visible because it feeds the audio engine. Preview only.

## 0.15.13 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T22:50:00-06:00" -->

- Added `@vercel/analytics` (2.0.1) and `@vercel/speed-insights` (2.1.1) with pnpm; `inject()` and `injectSpeedInsights()` run in `src/entry.client.ts` and load `/_vercel/insights/script.js` and `/_vercel/speed-insights/script.js`. Lockfile updated for `--frozen-lockfile`.

## 0.15.11 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T23:00:00-06:00" -->

- Self-hosted `GeistPixel-Triangle.woff2` (geist npm 1.9.2, SIL OFL 1.1) in `public/fonts`, preloaded in `index.html`; `.cd-hint` uses it.
- `.cd-track`, `.dj-track` and `.queue-title` use `"Geist"` (Regular). Titles keep one line with ellipsis. ASSETS.md updated.
## 0.15.10 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T22:55:00-06:00" -->

- The deck A now-playing line (`.cd-track`) is a real `<button class="cd-track-btn">` with `aria-label="Playlist"` and `aria-haspopup="dialog"`. It goes through the same click handler as `.cd-queue` in `src/player.ts`, so it opens the same dialog with the same animation.
- Hit area is 44px tall via `::before` (2px up, 22px down) so it doesn't overlap the transport buttons and doesn't change layout. No underline.
## 0.15.9 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T22:50:00-06:00" -->

- Phones (< 48rem): `.cd-hint` margin-top 1.25rem -> 2.25rem; `.cd-controls` and `.cd-track` margin-top 0.25rem -> 0.4375rem (about 1.75x each). Desktop unchanged.

## 0.15.8 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T22:40:00-06:00" -->

- Roll pads: `ROLL_PADS` / `ROLL_BEATS` extended to 1/32 through 4 beats (Serato DJ Pro default Loop Roll range, per Serato Support's XDJ-AN quickstart). `.dj-pads.is-roll` is 4 columns by 2 rows with smaller type.
- Slicer light: a rAF loop, running only while the slice layer is visible, maps the audible playhead (`engine.trackTime(aimed deck)`) to one of 8 slices per bar and toggles `.is-now` on that pad. The tap flash is a short `slice-hit` animation. Under `prefers-reduced-motion` the light stays but has no fades, and the tap flash is off.

## 0.15.7 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T23:40:00-06:00" -->

- Worklet: per-voice `roll` message (hold, loop length in track seconds, loop start snapped to the beat grid, re-snapped when the size changes, slip rejoin on release) and `slice` message (queued, fires on the next slice line, timeline head keeps running and the deck rejoins it at the bar end). Engine API: `roll(deck, on, seconds)`, `slice(deck, index, beatSeconds)`.
- Mixer FX block is now three stacked layers (`fx`, `roll`, `slice`) in one grid cell; hidden layers keep their size and are `inert`. The mode chip holds all three labels and toggles them by `data-mode`, so a mode change mutates no child nodes and sends no engine messages.
- Pads act on the aimed deck. Pointer handling is on `document` (pointerdown / move / up / cancel) so a held roll survives a mode change; keyboard activation rolls for a short burst.
## 0.15.6 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T23:00:00-06:00" -->

- `setMute(deck, muted)` on the sound engine: the channel gain ramps to 0 (and back) with a 20 ms time constant, so there is no click. The up-fader value is untouched.
- The A/B chip in the mixer now toggles mute (`aria-pressed` = muted, `.is-muted` dims the letter and up-fader). Aiming beat jumps still works through the aim button and by touching a platter.
## 0.15.5 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T22:45:00-06:00" -->

- Self-hosted `GeistPixel-Circle.woff2` (geist npm 1.9.2, SIL OFL 1.1) in `public/fonts`, preloaded in `index.html`.
- New `.page-heading` class (1.5rem, 1.75rem from 48rem) replaces `.section-heading` on services, selected works, stack, changelog and the connect dialog title. `.section-heading` stays on the small disc side labels.
- ASSETS.md font credits updated.
## 0.15.4 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T22:30:00-06:00" -->

- Stack logos (`src/stack-icons.ts`, `src/App.ts`, `src/styles.css`, `ASSETS.md`): each stack item gets an inline single-color SVG (`.stack-icon`, 0.875rem, `currentColor` at 80% opacity, centred on the text line in a flex row), keyed by the item name in `content.ts`. Paths are inlined in the bundle, no runtime requests. Eleven come from Simple Icons v16.40.0 (cc0); the rest (T3 Code, Grok, Codex, Hermes, Serato DJ, Ableton Live, Logic Pro) are official marks from the brand's own repo or site, or a traced single path of the official artwork, listed with sources in ASSETS.md. `Claude` is renamed `Claude Code`.
## 0.15.3 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T22:00:00-06:00" -->

- Disc glint (`src/cd-drag.ts`, `src/styles.css`, `src/App.ts`): `DiscGlint` (`.disc-glint` > `.disc-glint-tex`) is added once per disc (each services face, deck B, the 404 disc). `.disc-glint` is a window fixed in screen space with a streak-shaped mask (faint floor, full along the streak; on the services faces it counter-rotates by `--cd-spin`). `.disc-glint-tex` rotates with the disc and holds tiny dust specks, `::before` irregular groove flecks (conic wedges shown only in irregular radial bands, so they read as short arcs) and `::after` a soft shimmer. `cd-drag.ts` now writes `--cd-spin` on the scene (not the spin layer) so the fixed lighting layers can read it, and `--cd-spd` (0 to 1, from the real angle change per frame, 720 deg/s = 1, fast attack and slow release, rounded to 0.005 before writing) so the streak widens and flecks give way to the shimmer with speed. The existing static sheens (`.cd-grooves`, `.sad-light`, `.dj-light`) widen with `--cd-spd` too. Reduced motion: `.disc-glint` is hidden, the static sheen stays.
## 0.15.2 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T21:45:00-06:00" -->

- Traveling crossfader (`src/dj.ts`, `src/styles.css`): on phones (< 64rem) the page crossfader (`.dj-xfade-main`) is the only crossfader. The mixer sheet's `.dj-xfade-desk` row is an invisible layout slot (`visibility: hidden`) at the bottom of the sheet. When the sheet starts sliding in (the frame `.is-sheet-in` is added), the page crossfader switches to `position: fixed` (z 70, above the sheet at 60), a `.dj-xfade-ph` placeholder keeps its spot on the page, and a `transform: translate()` transition moves it to the slot's resting rect (the slot rect minus the sheet's current downward shift). It uses the sheet's 260 ms and `cubic-bezier(0.2, 0.7, 0.2, 1)`. Closing glides it back to the placeholder with the close easing `cubic-bezier(0.4, 0, 1, 1)`, then puts it back in the flow. The node is never reparented, so a drag in progress keeps its value. While docked, a rAF loop keeps it glued to the slot (pull-down, inner scroll). A generation counter drops stale transition ends when open/close reverse mid-flight. Reduced motion: instant swap. The outside-tap close now also ignores `.dj-xfade-row` (the a/b labels of the traveling crossfader). Wide screens (>= 64rem) are unchanged: the inline mixer keeps its own crossfader.

## 0.15.1 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T21:25:00-06:00" -->

- Phone mixer sheet (`src/styles.css`, `src/dj.ts`): the 0.15.0 rule that made `.mixer-dialog` `position: static` on phones (so the sheet sat in the page flow under the page crossfader) is removed. Below 64rem the sheet is `position: fixed; inset: auto 0 0` again, `max-height: 85dvh` (with an `85vh` fallback), and `.mixer` scrolls inside it. The grid-row (`0fr`/`1fr`) and `@starting-style` open animation is replaced by a class: `.is-sheet-in` is added two animation frames after `show()` and the sheet transitions `translate: 0 100%` to `0` (260 ms ease-out). Closing removes `.is-sheet-in` and `html.mixer-open`, then waits for `transitionend` on `translate` or `opacity` (fallback timeout 380 ms) before `dialog.close()`. The fixed `.mixer-backdrop` (z 55, under the sheet at z 60, pointer-events none) dims the page at 60% black. Reduced motion: no slide, 160 ms opacity fade. Wide screens (>= 64rem) keep the inline mixer, unchanged.
- Verified with Playwright WebKit (iPhone 14 emulation, 390x664) and Chromium at 375x812 and 320x812: after opening, the sheet's bottom edge sits on the viewport bottom and its full content (both channels, fx, slip, link/33/66/sync) is visible. Esc, mixer button and outside tap each animate closed and end with the dialog closed; swipe down closes it. Short screens (375x560, 320x568): sheet height 402 px under the 85% cap.

- Open-source prep: new public `README.md` (replaces the skeleton-portfolio README; its maintainer notes on the Effect UI pin, placeholder gating, /admin and the no-12 version rule moved to "notes for maintainers"), an MIT `LICENSE` (copyright 2026 Sound Systems, LC) and `ASSETS.md`, which reserves the Sound Systems name, logo, artwork and music, all rights reserved.
- Fonts: added `public/fonts/Geist-OFL.txt` and `public/fonts/GeistMono-OFL.txt`, copied from vercel/geist-font at v1.9.0. Their copyright line, "Copyright 2024 The Geist Project Authors", matches the notice embedded in the woff2 files. `GeistPixel-OFL.txt` was already there.
- `CMS_CHANGELOG.json` 0.11.0: dropped the clause saying the operator history "is not in any public file", which stops being true once the repo is public. The page and API still require sign in. The same entry's summary dropped "without exposing it publicly", and its note that the public /changelog existed "on preview deployments only" now says it went public on sndsys.co in 0.13.0.
- No version bump: repository docs and license files only, nothing changes on the site.
- Copy: `src/content.ts` adds "Audio engineering" to the Engineering items and "Tour & Party DJ" to the Ongoing items. `src/App.ts` (hero and home meta description, which feeds og/twitter) and `public/site.webmanifest` now say "i build cool tings pretty fast." The home wordmark `h1` drops `py-16` for `.wordmark-hero`: padding 2rem/2.5rem (top/bottom) on phones, 3rem/3.5rem from 48rem up.

## 0.15.0 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T20:10:00-06:00" -->

- Mixer drawer (`MixerDrawer` in `src/App.ts`, behaviour in `src/dj.ts`): a native `<dialog class="mixer-dialog">` bottom sheet inside `.dj`, opened by `.cd-mixer` (a click handler in `src/player.ts` lazy-loads `dj.ts` and calls `toggleMixer`). It is non-modal (`show()`), so the decks and the page crossfader stay usable; Esc is handled by hand, a pointerdown outside closes it (platters, crossfader, beat tools and slip toggles excluded), and a drag down over 80 px on the sheet closes it. No X button. Focus returns to the opener. On phones the sheet is `position: static`, in the page flow under the page crossfader. At >= 64rem `.cd-section` is a grid and `.dj` is `display: contents`, so the mixer is inline between the deck A controls and deck B, always open, with the mixer button hidden; a second crossfader `.dj-xfade-desk` lives inside it and `syncXfade()` keeps both in step. Layout: channel A, the shared FX block, channel B in a `1fr 7.5rem 1fr` grid; tools row (link, 33/66, sync); per channel slip toggle. Outside the drawer: prev, play, next, mixer, sound on the player row; aim, jump back and forward, jump size and the two `.dj-double` buttons under deck B.
- Knobs: one table (`KNOBS` in `dj.ts`) drives every dial (`data-knob`): `wet`, `beat`, `pos`, `filter-a|b`, `brake-a|b`. Pointer drag with capture, wheel, arrow keys (Page and Home/End), double-tap or double-click resets. Bipolar dials have a 4% centre dead zone that keys step across.
- Engine (`src/sound-engine.ts`): per deck channel strip, voice output -> high-pass -> low-pass -> volume gain -> crossfade gain. `setVolume(deck, v)` and `setChannelFilter(deck, k)` (exponential cutoff sweep, mild resonance, centre dead zone, smoothed with `setTargetAtTime`). `FxType` is now `reverb | flanger | trans | roll | filter`.
- Trans and Roll run inside the worklet voice (`Deck` class): `setFx` sends the per deck step length in track seconds (`BEATS[step] x 60 / bpm`). Trans is a gate phase locked to the playhead (`phase = (pos mod step) / step`, on for the first half) with a one-pole ramp (1.5 ms time constant); depth is the dry/wet dial. Roll captures a slice of the step length at engagement (3 ms crossfades at loop jumps), plays it looping through a virtual playhead while the real position keeps running (slip), and crossfades on loop wrap and on release. Measured in headless Chrome at 136 BPM: gate cycle medians 56, 108, 200 and 436 ms for 1/8, 1/4, 1/2 and 1 beat steps (expected 55, 110, 221, 441); roll autocorrelation at the step lag 1.0 against about 0 without roll; the playhead after a roll release is within 0.01 s of wall clock.
- Filter fx (master bus): three parallel biquads (band-pass, low-pass, high-pass) into `fltWet`, crossfaded by the position dial. At the centre the band-pass is narrow (Q 6); turning either way widens it into a low-pass or high-pass whose cutoff moves exponentially out of the audible range, The position runs an S-curve (`m*m*(3-2*m)`); left, the low-pass cutoff falls from 1 kHz to about 320 Hz and right, the high-pass cutoff rises from 1 kHz to about 3 kHz, with an equal-power crossfade from the band-pass to the side filter and Q 1.1 to 2. The ends never fully open; bypass is dry/wet 0 or fx off. At full wet the dry path is muted so there is no dry bleed. An LFO on `detune` (period = step length, off on the 1/32 step) adds the wobble. Spectrum check: channel hp 90 drops under 250 Hz by about 50 dB, lp -90 drops above 2.5 kHz by about 40 dB.
- FX on/off (`.dj-fx-on`): latch by default; pointerdown switches on immediately (so a roll captures at the press), release under 250 ms keeps the new state, a longer hold restores the previous one on release. Enter and Space toggle; `f` toggles from anywhere outside text inputs. Wet and type are kept while off.
- Brake (`src/player.ts`: `getBrake`, `setBrake`, `brakeSeconds`; `localStorage` key `ss.brake`): per deck 0..1 mapped to `3.5 s x b^2` of wind down (0 below 2% is an instant stop), start-up takes half that; default `sqrt(1/3.5)` (shown as 53) gives exactly a 1 s stop, so the default wind-up (rate 5.5) and wind-down (rate 2.2, decel 170) are exactly the main 81252dd values; a saved 0.53 from the earlier default is read as the default. `driveRates` in the engine uses the same time constant. Measured: pause at 3.5 s coasts to zero in about 3 s, cut stops within one 250 ms sample.
- Touch fix (`src/styles.css`, `src/tap.ts`): every `:hover` rule moved into `@media (hover: hover) and (pointer: fine)`; `:focus` fills are `:focus-visible` only; persistent looks come from `aria-pressed` (`.dj-range`, `.dj-link`, `.dj-fx-type`, `.dj-fx-on`, `.dj-chip`). `installTap()` adds `.is-tap` on pointerdown (or on a keyboard click) to any `button` or `.dj-knob` (not `.cd-scene`); it plays `tap-pop` (scale dip and a fading fill, 220 ms) and removes itself on animationend; reduced motion uses a 160 ms opacity flash. Verified with CDP touch emulation: after a tap `:focus-visible` is false and no fill remains on a 33 range or off fx button.
- `src/queue.ts`: the queue hint is now a visually hidden paragraph (`.queue-hint`, still the grip's `aria-describedby`), no longer shown or toggled.
- Version note: the next minor after 0.14.0 is 0.15.0. `package.json` bumped 0.14.0 to 0.15.0.

## 0.14.0 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T19:05:05-06:00" -->

- Independent decks: deck A is the top record (`.cd-scene`), deck B the bottom (`.dj-disc[data-platter="b"]`). Each has its own track, mode (`idle | playing | paused`), loading/failed state, pitch and platter. `src/player.ts` keeps `decks: Record<Deck, DeckState>` plus an `upNext` queue and an `active` deck (last touched platter, pitch fader, chip or play button). Space, the `.dj-skip-*` jump buttons, sync and the media keys act on `active`; Space defaults to deck A. `.cd-play`/`.cd-prev`/`.cd-next` are deck A's controls (`data-deck="a"`); deck B has `.deck-play`/`.deck-next` under its disc. A loaded deck that is not playing is `paused` (platter at rest, so the idle spin cannot creep the playhead); an unloaded one keeps the slow idle spin.
- Engine (`src/sound-engine.ts`): the single shared buffer is now one buffer per worklet voice. `loadTrack(deck, samples, sr)`, `unloadTrack(deck)`, `seekTrack(s, deck)`, `hasTrack(deck?)`, `trackDuration(deck?)` and `onTrackEnded(cb(deck))` are per deck; the worklet posts `{ended, voice}` and both playheads in `{t:[a,b]}`. `resync()` is replaced by `double(from, to)`: a worklet message that gives voice `to` the buffer reference, playhead and speed of voice `from` inside the audio thread, so a double is sample exact and the decoded track is held once.
- Scratching: removed the platter mirroring in `src/cd-drag.ts` (`setPlattersLinked`, `plattersLinked`, the `phys()` mapping and the a-follows-b branch in `step`). Each platter drives only its own deck. Hold pauses, drag scrubs, fling coasts, per deck; both can be touched at once.
- Queue model: shuffled list on load = A, B, then `upNext`. A track ending (`onEnded`) loads `upNext[0]` onto that deck and the finished track goes to the back, so the list cycles; with nothing queued the deck restarts. Next/previous work the same way (previous takes the back of the queue and puts the current track at the front). Loading a row onto a deck swaps: the displaced track takes the row's slot, unless it is still on the other deck. A deck that was playing keeps playing the loaded track; otherwise it is cued at 0. Tracks are de-duplicated by `id` on load.
- Instant doubles (`doubleDeck`): requires the source deck to be decoded; copies track, playhead, speed, pitch, mode and the platter angle (`matchPlatter`), cancels any pending load on the target and returns the target's old track to the front of the queue. Two `.dj-double` buttons (`data-from="a" | "b"`) sit in the tool row; the b to a icon is the same drawing mirrored with CSS.
- Sync (`.dj-resync`, `syncDeck`): same track on both decks snaps the other deck to the active deck's playhead and speed with the same worklet `double`; different tracks tempo match the other deck by pitch when both BPMs are known, trying half and double time when the straight ratio is outside the fader range (clamped to the current range, 33 or 66).
- Pitch link (`.dj-link`, `src/dj.ts`): now only moves both pitch faders together, off by default. Scratch mirroring is gone. Link and the pitch fader still clamp to the 33/66 range.
- Crossfader: default 0.5 with a small detent at the centre. At the centre both decks are open at 1.0 and 0.8 so two tracks together don't clip; towards an end the near deck is 1.0 and the far deck fades with an equal-power curve to 0. The slider's `aria-valuetext` reads "both decks", "deck A only" and so on.
- Playlist dialog (`src/queue.ts`, lazy, opened by `.cd-queue` through a click handler in `player.ts`): a native `<dialog>` opened with `showModal()` (focus trap, Esc, inert page), plus a Tab loop as a fallback, focus returned to the opener, `html.queue-open` locks scroll. Rows are 44px: a grip button, the title and two small A / B load buttons. Reorder with pointer events on the grip (mouse, pen and touch; `touch-action: none` on the grip only, so the list still scrolls; edge auto-scroll while dragging) or with Arrow Up/Down and Home/End on the focused grip; a polite `role="status"` region announces moves and loads. The dialog redraws on `onPlayerChange` and keeps focus on the same control.
- Version note: after 0.13.1 the next minor is 0.14.0. `package.json` bumped 0.13.1 to 0.14.0.

## 0.13.1 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T18:36:50-06:00" -->

- Keyword emphasis backfill: added `**` markers around existing feature, surface, page and control names in every public `CHANGELOG.md` release (0.1.0 to 0.13.0) and in `CMS_CHANGELOG.json` summaries and changes where it fit. Wording is unchanged; stripping `**` from the new files reproduces the old files exactly.
- Glossary: new `.simple-changelogs-glossary.json` (`schemaVersion` 1, `features`, `surfaces`) lists the project's known names.
- Rendering: new `src/emphasis.ts` (`splitEmphasis`) splits balanced `**...**` pairs. `ChangelogPage` in `src/App.ts` renders them as `h.strong.changelog-kw`; the admin changelog in `src/admin/main.ts` renders summary and changes through `inline()`, which builds `<strong class="kw">` with `textContent` (no HTML injection). Unbalanced markers stay literal.
- Style: `.changelog-kw` is `#fff` with Geist Bold on the `#ededed` body text; admin `.kw` is `#ededed` with bold on `#bdbdbd`/`#cfcfcf`.
- Skill: the installed `.agents/skills/simple-changelogs-web-cms` is at 32c8904, the same as GitHub main, which already has inline-emphasis rules. The glossary and backfill additions are in soundsystems/simple-changelogs PR #1 (not merged), so the installed copy is unchanged.

## 0.13.0 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T18:15:00-06:00" -->

- Public `/changelog` is now served in every environment. Removed the build-time gate `showChangelog` (`src/env.ts`, `VERCEL_ENV !== "production"`): `src/entry.server.ts` always prerenders `/changelog`, `App.ts` always renders `ChangelogPage` with the "changelog | sound systems" title, and `src/changelog.ts` always parses `CHANGELOG.md`, so the text ships in the client bundle in production too.
- Indexing: dropped the changelog case from the head `noindex` logic and removed the `/changelog` `X-Robots-Tag: noindex, nofollow` header from `vercel.json`. The page now emits `<link rel="canonical" href="https://sndsys.co/changelog">` and its own meta description (it previously pointed canonical at the home URL). Added `https://sndsys.co/changelog` to `public/sitemap.xml`. `/admin` and `/admin/changelog` keep `noindex, nofollow` and `no-store`.
- Promo block (`ChangelogPromo` in `src/App.ts`, styles in `src/styles.css`) between the heading and the first release. It links to https://github.com/soundsystems/simple-changelogs and https://github.com/soundsystems/simple-changes (both public GitHub mirrors; source of truth is GitLab) and shows the install command `pnpx skills add https://github.com/soundsystems/simple-changelogs`, which matches the simple-changelogs README Install section (it lists `bunx` and says to use `pnpx` if preferred).
- Footer: added a "changelog" link before github and x on every page.
- Policy: `.simple-changelogs.json` `releaseNoteEnvironmentScope` changed from `non-production` to `all-environments`.
- Space shortcut (`src/player.ts` `installPlayer`): a document `keydown` listener calls the existing `onPlay()` toggle when Space is pressed and the home player exists with tracks. It skips the event when it is already default-prevented, repeated, composing, or combined with Ctrl/Meta/Alt/Shift, and when `e.target` or `document.activeElement` is inside an element where Space has its own meaning: inputs, textareas, selects, contenteditable, buttons (the main record `.cd-scene` is a button that flips on Space, and the play button toggles on Space, so neither double-fires), links, summaries, media with controls, ARIA widgets (button, link, slider, checkbox, switch, radio, menuitem, tab, option, combobox, textbox) and anything with a non-negative `tabindex` (the FX knobs). Otherwise it calls `preventDefault()` so the page does not scroll.
- Disc hint (`.cd-hint` under the services disc) reads "Tap to Flip for Side A/B"; there is no "tap to pause" hint in the code. It now renders two spans, `.hint-touch` ("Tap ...") and `.hint-pointer` ("Click ..."), both in the prerendered HTML. CSS shows the pointer one under `@media (hover: hover) and (pointer: fine)` and hides the touch one; no JS or user-agent sniffing, so it is correct at prerender time. The disc button's `aria-label` keeps "Tap".
- FX beat-step dial: `BEATS` in `src/dj.ts` is now 11 power-of-two steps, 1/32 to 32 beats (added 1/32, 1/16, 16, 32). Default stays 1 beat, now index 5. The knob's `aria-valuemax` went from 6 to 10 and its initial `aria-valuenow` from 3 to 5 (`src/App.ts`). The visible readout shows the step label (1/32 ... 32); `aria-valuetext` says "N beat(s)" (plural above 1) plus the effective time.
- FX clamps in `src/sound-engine.ts` `setFx`: the old shared clamp of 0.05 s to 16 s is replaced by per-effect limits. Flanger LFO period 1/16 s to 64 s (0.0156 to 16 Hz), so 1/32 beat at a high tempo no longer turns into a buzzy ring-mod. Reverb RT60 0.12 s to 32 s (was 12 s max), so 32 beats gives a long tail. A 32 s stereo impulse at 48 kHz is about 12 MB. `dj.ts` mirrors these limits (`effectiveFxSeconds`) for the readout.
- Playlist: added four tracks through the admin API (client upload to the `soundsystems-media` Blob store, then `add` and `update` for art and BPM), the same way as the first four: dreamland (saveher + snowee) 104 BPM, feelnothing prod. amy axegale (2seat) 151, dontwakemeup (2seat) 68, still (saveher) 83.5. Audio is 192 kbps MP3 at 44.1 kHz stereo. BPM comes from the site's own detector (`src/bpm.ts`) run on mono 22.05 kHz PCM. The Blob store is shared by preview and production, so the new tracks are visible on sndsys.co as soon as they are added.
- Shuffle on load: `src/player.ts` `loadPlaylist` runs a Fisher-Yates shuffle (`shuffle`) on the tracks returned by `/api/playlist`, in the browser after the fetch. The prerendered HTML has no playlist, and `/admin` reads `/api/admin?a=state`, so the admin order stays canonical. Deck B is an instant double of the loaded track, so it follows whatever deck A gets.
- Versions: repo rule from the owner, never use the number 12 in a version, so this release is 0.13.0 after 0.11.0. The skill's policy has no field for skipped versions (its policy validators reject unknown keys), so the rule is recorded in `README.md`. `package.json` version bumped 0.11.0 to 0.13.0.

## 0.11.0 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T17:55:00-06:00" -->

- Added the Simple Changelogs web + CMS distribution (guidance 26) under `.agents/skills/simple-changelogs-web-cms`, with `.claude/skills` symlink and policy files `.simple-changelogs.json` and `.simple-changelogs-cms.json`.
- CMS history lives in `CMS_CHANGELOG.json`. `api/admin.ts` serves it only to a valid session (`GET ?a=changelog`, same cookie and checks as the playlist), reading the file with `fs` and shipping it via `vercel.json` `functions.includeFiles`. It is never imported by a client bundle, so it is not in `dist/`.
- `/admin/changelog` rewrites to the admin shell; the admin client picks the view from `location.pathname` and links playlist and changelog from the top bar. The route has the same `noindex, nofollow` and `no-store` headers as `/admin`.
- Public changelog page at `/changelog` is build-time gated on `VERCEL_ENV !== "production"` (`src/env.ts` `showChangelog`). The route is not prerendered in production, the view renders the standard 404 and `noindex` for it, and the `CHANGELOG.md` text is dead-code eliminated from the production client bundle. The page is always `noindex` and sent with `X-Robots-Tag: noindex`; it is never in `sitemap.xml`.
- `src/changelog.ts` parses `CHANGELOG.md` (imported with `?raw`) and strips signature comments. The page has no navigation entry point by design.
- Backfilled 11 public releases (0.1.0 to 0.10.0, including 0.3.1), 11 matching CMS entries and these developer notes from `git log` (8b96250 to 240b7c0). Same-day releases share a date because all history falls on 2026-12-07 and 2026-12-08. `package.json` version aligned to 0.11.0.

## 0.10.0 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T17:55:00-06:00" -->

- 240b7c0: pitch fader input is a position x in [-1, 1] (step 0.001); percent = range x sign(x) x^2 rounded to 0.1, detent under 0.3%, inverse is sqrt. Range (33 or 66) is shared by both decks; switching keeps the value and clamps. `setPitch` clamp widened to ±0.7. Rate maps 0.67 to 1.33 at ±33 and 0.34 to 1.66 at ±66, with the 6 ms worklet slew unchanged.
- Link mode in `src/cd-drag.ts` (`setPlattersLinked`, `phys`): grabbing either disc drives platter A physics, and B copies A's velocity and angle delta every frame, so hold, reverse, flings and momentum mirror. Unlinked decks are independent. Re-link sets B's pitch to A's and keeps the playhead offset (no auto resync).
- Master FX bus after the crossfader in `src/sound-engine.ts`: dry gain plus reverb (two convolvers cross-faded on change, generated impulse of decayed, progressively low-passed noise, RT60 = step x 60 / (BPM x rate)) and flanger (3 ms delay, triangle LFO with period = step x 60 / (BPM x rate), feedback 0.55). Equal-power dry/wet with linear ramps; at wet 0 the wet branches are disconnected so the path is the dry one. Beat steps 1/8 to 8.
- Knobs in `src/dj.ts` are `role=slider` elements with pointer drag (1.5 px per percent, 22 px per beat step), wheel, arrow, Page and Home/End keys and aria-valuetext.
- Background playback: `sound.ts` only suspends the context when hidden and not playing. While hidden, `player.ts` drives deck rates on the audio clock with `setTargetAtTime`; the next animation frame cancels those ramps and continues from the reached value (no rate spike). Media Session metadata (title, artwork, artist `sound systems`) and play/pause/previous/next handlers keep `playbackState` updated. iOS routes the master through a `MediaStreamAudioDestinationNode` into a hidden `<audio>` only while hidden. Verified in Chromium with a simulated hidden state; iOS and Safari are unverified.
- Verification on real tracks: 1.339 / 0.664 at ±33, 1.669 / 0.340 at ±66, linked drag moved both decks equally, flanger period matched step x 60 / BPM (0.827 s at 2 beats, 145 BPM).

## 0.9.0 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T17:55:00-06:00" -->

- 2a3c147: AudioWorklet `deck` processor supports two voices (one decoded buffer, two playheads) with `rate` and `rateB` params, Catmull-Rom interpolation and a 6 ms slew; posts both positions every 8 blocks. New messages: seek and skip per voice, and `sync` (copy voice 0 to voice 1).
- Deck B is the small disc with its own platter (`data-platter="b"`). `cd-drag.ts` became multi-platter (`setTransport(t, deck)`, `nudgePlatter`, `matchPlatter`, per-deck spin frames). Skips and resync are in `src/dj.ts`; skip distance is (60 / BPM) x 1/8, 1/4 or 1/2 in track time.
- Equal-power crossfader (gainA = cos(x pi / 2), gainB = sin(x pi / 2)). Vertical pitch faders ±8% at the time (widened in 0.10.0).
- `src/bpm.ts`: browser BPM detection (band onset envelope, autocorrelation 60 to 160 with half and double lag credit, log-normal prior at 120, parabolic refine, integer snap within 0.25), cached in localStorage as `ss-bpm:<url>`. A manual per-track BPM from admin wins. Detected 145 / 119 / 136 / 88 on the four current tracks; trap beats can be off by a 3:2 ratio, so the override exists.
- 5f677d1: per-track `bpm` field (40 to 250 or null) in `api/admin.ts`, `api/playlist.ts` and the admin row editor. The `gc` action deletes unreferenced `audio/` and `art/` blobs older than one hour.
- d3f05fc: round hit area (`border-radius: 50%`) on `.cd-spin` and `.cd-flip` so a rotated square cannot steal taps from the player buttons.

## 0.8.0 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T17:55:00-06:00" -->

- 1eb0aca: Serato-style player on the home disc in `src/player.ts`. The platter drives the playhead through the worklet (grab holds, drag reverses, release spins back up). Play and pause wind the platter up or down; next and previous change track. The player is hidden until the playlist has a track, and fetches `/api/playlist` fresh with a decode timeout (4f2889e).
- `/admin` is a vanilla-DOM mini CMS (`src/admin/main.ts`, bundled by `vite.admin.config.ts` to `public/admin-app.js`, gitignored). `api/admin.ts` is one function dispatched by `?a=`: login, logout, state, upload (Vercel Blob client-upload token), add, update, reorder, delete. Sessions are an HMAC-signed HttpOnly SameSite=Strict cookie (12 h) from `ADMIN_PASSWORD`; login is rate limited (5 failures per client and 30 overall per 15 minutes); same-origin JSON only.
- Blob store `soundsystems-media` is shared by preview and production. 5f677d1 replaced overwriting `playlist.json` with immutable snapshots under `playlists/` (newest wins via `list()`, last 5 kept) after eventual consistency lost quick consecutive edits.
- Limits: audio 15 MB (mp3, m4a, aac, wav, ogg), art 2 MB (jpg, png, webp), 50 tracks. `/admin` is `noindex, nofollow` and `no-store`.

## 0.7.0 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T17:55:00-06:00" -->

- eefbc16: lazy Web Audio scratch engine (`src/sound.ts`, `src/sound-engine.ts`): an AudioWorklet scrub deck driven by platter velocity, a synthesized vocal stab, and surface noise, behind a speaker toggle under each disc. The engine and worklet are code-split and load on first use; the toggle unlocks audio on iOS and sets `navigator.audioSession.type`.
- Fixed-light reflections on both discs. a33b35f replaced the rotating highlight with one fixed reflection: the rainbow ring counter-rotates by the full spin (it used -0.9, which drifted 10%), and the rotation-linked shimmer on the 404 disc was removed.

## 0.6.0 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T17:55:00-06:00" -->

- 57ea277: 404 page as a skipping disc (a stuttering CD, `data-cd-skip` handled in `cd-drag.ts`).
- 2530a67: replaced by a sad smiley disc in a deep red to black gradient, `404` in Geist Mono below and a back to side a link. The static `404.html` is prerendered for one path, so it does not echo the requested path. Unknown paths and `/work/*` render it with a real 404 status and `noindex`.

## 0.5.0 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T17:55:00-06:00" -->

- ba64e83 (cherry-picked to main, with 7e0e6c9 repairing `vercel.json`): canonical, og, twitter, JSON-LD, `sitemap.xml`, `robots.txt` and the Vite html origin now use `https://sndsys.co`. Permanent (308) host redirects in `vercel.json` send `soundsys.co`, `www.soundsys.co` and `www.sndsys.co` to `https://sndsys.co/:path`, keeping path and query. Contact email stays `j@soundsys.co`. http to https is handled by Vercel; it could not be tested from the build box.

## 0.4.0 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T17:55:00-06:00" -->

- 98e74af: lowercase titles and descriptions, canonical links, Open Graph and Twitter tags, Organization JSON-LD, `robots.txt`, `sitemap.xml` (home and stack), icon set (favicon.svg/ico, apple-touch-icon, 192 and 512 icons), `site.webmanifest`, footer github and x with `rel=me`, and `noindex` on the 404 and `/work/*` routes.

## 0.3.1 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T17:55:00-06:00" -->

- 614961e: made the upside-down lower label block of the CD point-symmetric with the top block (CSS and label markup).

## 0.3.0 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T17:55:00-06:00" -->

- a90a7c7: renamed the works section to selected works, lowercased the stack heading, and added the connect card with github and x.
- e51bb3b and 089143a: connect modal redesign (centered content, icon buttons, x close) with a solid black backdrop, and a slow idle CD spin blended with drag in `cd-drag.ts`.

## 0.2.0 - 2026-12-08
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T17:55:00-06:00" -->

- a90a7c7: fixed the WebKit mobile flip (mirrored back face), made the lower label text upside down, and added `src/cd-drag.ts` pointer drag-to-spin with momentum.

## 0.1.0 - 2026-12-07
<!-- simple-changelogs-signature agent="Grok Bot" at="2026-12-08T17:55:00-06:00" -->

- 8b96250 to c1f9dc1: Effect UI + Tailwind v4 skeleton, prerendered to static HTML on Vercel. Pinned Node 24 and the pnpm package manager and a frozen-lockfile install (pnpm fails on Node 26).
- d2f9de9: placeholders and the contact placeholder are build-time gated on `VERCEL_ENV` (`src/env.ts`); `import.meta.env.PROD` is true for every `vite build`, so it cannot be used.
- 5ee5be2 to 77bd1a5: jewel-case logo and favicon, flip-able CSS 3D services CD, Geist Pixel Grid wordmark and Geist Mono headings, Tracklist renamed Webography, `/stack` page with header link, real tagline on all builds, real project showcase, CD label overflow fix on phones, Geist label text, OG image, github footer link.
- Sheet animation (`src/styles.css`): `.mixer-dialog[open]` is a grid with `grid-template-rows: 1fr`; `@starting-style` starts it at `0fr`, opacity 0 and `translate: 0 1.5rem` (240 ms ease-out). Closing adds `.is-closing` (rows `0fr`, fade, slide down, 240 ms ease-in) and `dialog.close()` runs after 260 ms, so every close path animates. The row track means the in-flow sheet grows and shrinks its own space without jumping the page. A fixed `.mixer-backdrop` (pointer-events none) fades with `html.mixer-open`. Reduced motion: no slide, 160 ms fade. Wide screens: no transition.
- Slip (`src/sound-engine.ts` worklet, `src/player.ts`, `src/cd-drag.ts`): per voice `slipOn`, `divert`, `cruise`, hidden playhead `bg`. `cd-drag` reports when a platter is held or driven (`onPlatterWork`, `isWorked`). `updateSlip()` sets divert while the deck is live and held, driven, braking or paused; when divert ends with slip on, the audible position jumps to `bg` with a 128-sample crossfade. Slip buttons (`.dj-slip`) are in each mixer channel and, on phones, in a row under the page crossfader; they were missing from the dj click selector and are now included.
- Lag check, tap to brake/spin-up: measured in headless Chrome with touch emulation, time from the pointer event to the first change of the deck's `rate` AudioParam, 5 runs each. Record hold (brake) from pointerdown: main 10.5 ms, branch 10.6 ms. Record release (spin-up) from pointerup: main 16.3 ms, branch 16.3 ms. Play button pause from pointerup (the toggle is on `click` in both): main 11.1 ms, branch 10.5 ms. Play button play from pointerup: main 16.4 ms, branch 15.5 ms. No added latency on the branch; the only timing difference found was the brake default (0.983 s vs 1 s stop), now exact.
