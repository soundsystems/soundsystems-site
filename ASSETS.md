# assets and brand

the [MIT license](LICENSE) covers the code in this repo. it does not cover the
brand, artwork, fonts or music listed here. those stay all rights reserved
unless a section says otherwise.

## reserved: all rights reserved

the following are © 2026 sound systems, lc. you may not use, copy, modify or
redistribute them, or use them to suggest endorsement, without written
permission:

- the **sound systems** name and wordmark
- the jewel-case cd logo and icons: `public/jewel-case.svg`,
  `public/favicon.svg`, `public/favicon.ico`, `public/apple-touch-icon.png`,
  `public/icon-192.png`, `public/logo-512.png`, and the inline logo in
  `src/Logo.ts`
- the share image `public/og-image.png`
- the disc, cd label and 404 artwork drawn in `src/App.ts` and `src/styles.css`
- sndsys.co and soundsys.co

forks are welcome. please swap in your own name, logo and artwork, and don't
present a fork as sound systems.

## music

none of the tracks are in this repo. they are streamed from sound systems'
storage at runtime and are not covered by any license here. all recordings
belong to their artists and rights holders. don't download, reuse or
redistribute them.

## fonts

the geist fonts in `public/fonts/` are licensed under the SIL open font
license 1.1:

- geist and geist mono: © 2024 the geist project authors, see
  [`Geist-OFL.txt`](public/fonts/Geist-OFL.txt) and
  [`GeistMono-OFL.txt`](public/fonts/GeistMono-OFL.txt)
- geist pixel triangle (the "tap to flip" hint), geist pixel grid (the wordmark)
  and geist pixel circle (page headers), from
  the official geist release (npm `geist` 1.9.2, vercel/geist-font): © 2023 vercel,
  in collaboration with basement.studio, see
  [`GeistPixel-OFL.txt`](public/fonts/GeistPixel-OFL.txt). `src/styles.css`
  carries cut-down copies of the grid and circle fonts, holding only the letters
  the wordmark and the page headers use

## stack logos

the small logos on the stack page (`src/stack-icons.ts`) are the trademarks of
their owners. they are used only to name the tools sound systems works with,
drawn in one color and inlined at build time, and they don't mean any of these
companies endorse sound systems. the mark files from [simple icons](https://simpleicons.org)
(v16.40.0) are released under [cc0 1.0](https://creativecommons.org/publicdomain/zero/1.0/),
which covers the artwork file and not the brand.

| item | mark | source |
| --- | --- | --- |
| swiftui | swift | simple icons `swift` (cc0). swiftui has no separate mark in simple icons, so it uses apple's swift logo |
| react native | react | simple icons `react` (cc0) |
| expo | expo | simple icons `expo` (cc0) |
| effect | effect | simple icons `effect` (cc0) |
| typescript | typescript | simple icons `typescript` (cc0) |
| tailwind css | tailwind css | simple icons `tailwindcss` (cc0) |
| next.js | next.js | simple icons `nextdotjs` (cc0) |
| resend | resend | simple icons `resend` (cc0) |
| vercel | vercel | simple icons `vercel` (cc0) |
| claude code | claude code | simple icons `claudecode` (cc0) |
| shopify | shopify | simple icons `shopify` (cc0) |
| t3 code | t3 | official logo from the [t3 code repo](https://github.com/pingdotgg/t3code/blob/main/assets/prod/logo.svg) (`assets/prod/logo.svg`), tile removed, letters only |
| grok | grok | official mark from [grok.com](https://grok.com/images/favicon.svg) (the mark paths of its favicon, tile removed); xai's [brand guidelines](https://x.ai/legal/brand-guidelines) |
| codex | codex | the codex mark from [lobe icons](https://github.com/lobehub/lobe-icons) (`@lobehub/icons-static-svg`, mit). openai doesn't publish a codex svg, so this is a community copy of the official mark |
| hermes | nous girl | official hermes agent mark, `assets/nous-girl-white.svg` from [nousresearch/hermes-agent](https://github.com/NousResearch/hermes-agent), traced to a simplified single path for small sizes. (simple icons' `hermes` is the german parcel company, not this) |
| serato dj | serato dj platter mark | official mark from the [serato dj logo](https://m.cdn.sera.to/logos/serato-dj-for-ios-logo-glass-black.png) on serato.com, traced to a single path |
| ableton live | ableton bars | the `Icon` shape of the official ableton wordmark svg ([wikimedia commons, ableton.svg](https://commons.wikimedia.org/wiki/File:Ableton.svg), from ableton's live 9 manual) |
| logic pro | logic pro disc | the disc from apple's logic pro app icon ([wikimedia commons, logicpro-icon.png](https://commons.wikimedia.org/wiki/File:Logicpro-icon.png)), traced to a single path |
| framer | framer | simple icons `framer` (cc0) |

ableton's [branding guidelines](https://www.ableton.com/en/legal/branding-trademark-guidelines/)
ask that its logo is not used to indicate compatibility, and t3 tools' and
openai's marks are reserved too. if an owner asks, the logo comes out.

## vendored skill

`.agents/skills/simple-changelogs-web-cms` (and the `.claude/skills` symlink to
it) is a copy of the [simple changelogs](https://github.com/soundsystems/simple-changelogs)
skill, which is licensed under apache-2.0. it keeps its own license and is not
covered by this repo's MIT license.

## dependencies

dependencies keep their own licenses. effect, effect ui, tailwind css and vite
and slot-text (by Daniel Belyi, the text roll on the decks) are MIT. typescript
and @vercel/blob are apache-2.0.

questions: j@sndsys.co

### subsetting (performance pass)

All six woff2 files above are latin subsets of the official geist 1.9.2 files,
made with `pyftsubset` (fonttools). Kept: basic latin (U+0020-007E), latin-1
(U+00A0-00FF), general punctuation (U+2010-2027, quotes, dashes, U+2032-2033,
U+2039-203A, U+2044), euro, trademark, arrows U+2190-2193 and minus U+2212.
Layout features are kept. The OFL files here list no Reserved Font Name, so the
family names are unchanged. The files are otherwise the official ones.
