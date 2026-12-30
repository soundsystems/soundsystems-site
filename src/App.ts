import { Head, Router, UiSchema } from "@effect/ui"
import { Dialog } from "@effect/ui-kit"
import { Html, HtmlHead } from "@effect/ui/html"
import { Schema } from "effect"
import { contactEmail, projects, sides, stack } from "./content.ts"
import { stackIcons } from "./stack-icons.ts"
import { releases } from "./changelog.ts"
import { splitEmphasis } from "./emphasis.ts"
import { Logo } from "./Logo.ts"
import { AppRoute } from "./routes.ts"
import { PITCH_RANGE_DEFAULT, PITCH_RANGES, pitchPadLabel, pitchPadSemitone } from "./pitch-play.ts"
import { KEY_SHIFT_MAX, KEY_SHIFT_MIN, keyShiftAngle } from "./key-shift.ts"
import { TRIM_DB_MAX, TRIM_DB_MIN } from "./trim.ts"
import { arcPathD, fitServiceItems, halfLines, sideArcPathD } from "./cd-arc.ts"

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  OpenedContact: {},
  ClosedContact: {},
  Flipped: {}
})

const AppDef = Html.component({
  name: "App",
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Struct({
    route: AppRoute,
    contactOpen: Schema.Boolean,
    flipped: Schema.Boolean
  }),
  message: AppMessage
})

const siteUrl = "https://sndsys.co"

const homeDescription =
  "sound systems: product & design, engineering, commerce and ongoing support. i build cool tings pretty fast."
const stackDescription =
  "the tools and tech behind sound systems: swiftui, react native, expo, effect, typescript, tailwind css, next.js, vercel, shopify and more."

const organizationJsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "sound systems",
  url: `${siteUrl}/`,
  logo: `${siteUrl}/logo-512.png`,
  email: contactEmail,
  sameAs: ["https://github.com/soundsystems", "https://x.com/aisleoneio"]
} as const

const titleOf = (route: AppRoute): string =>
  AppRoute.match(route, {
    Home: () => "sound systems | design & engineering studio",
    Stack: () => "stack | sound systems",
    Changelog: () => "changelog | sound systems",
    Work: () => "not found | sound systems",
    NotFound: () => "not found | sound systems"
  })

// Official brand marks (simple-icons paths, 24x24 viewBox).
const GITHUB_MARK =
  "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"
const X_MARK =
  "M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"

const BrandIcon = AppDef.fragment((h, d: string) =>
  h.svg.attrs({ viewBox: "0 0 24 24", "aria-hidden": "true" })
    .class("connect-icon")
    .children(h.path.attrs({ d, fill: "currentColor" }))
)

const CloseIcon = AppDef.fragment((h) =>
  h.svg.attrs({ viewBox: "0 0 24 24", "aria-hidden": "true" })
    .class("connect-close-icon")
    .children(
      h.path.attrs({
        d: "M6 6l12 12M18 6L6 18",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "1.75",
        "stroke-linecap": "round"
      })
    )
)

const ContactDialog = AppDef.fragment((h, open: boolean) =>
  Dialog(h, {
    key: "contact",
    props: { open },
    onEmit: {
      RequestedOpen: () => AppMessage.OpenedContact(),
      RequestedClose: () => AppMessage.ClosedContact(),
      Settled: () => undefined
    },
    view: (dialog) =>
      h.span.children(
        dialog.trigger(h.button.attr("type", "button")).children("connect"),
        dialog.portal(h.div)?.children(
          dialog.backdrop(h.div.class("dialog-backdrop")),
          dialog.viewport(h.div.class("dialog-viewport")).children(
            dialog.popup(h.div.class("dialog-popup")).children(
              dialog.close(h.button.attrs({ type: "button", "aria-label": "close" }))
                .class("connect-close")
                .children(CloseIcon(h)),
              dialog.title(h.h2).class("connect-title page-heading").children("connect"),
              h.a.attr("href", `mailto:${contactEmail}`).class("connect-email")
                .children(contactEmail),
              h.div.class("connect-socials").children(
                h.a.attrs({
                  href: "https://github.com/soundsystems",
                  target: "_blank",
                  rel: "noopener noreferrer",
                  "aria-label": "github"
                }).class("connect-social").children(BrandIcon(h, GITHUB_MARK)),
                h.a.attrs({
                  href: "https://x.com/aisleoneio",
                  target: "_blank",
                  rel: "noopener noreferrer",
                  "aria-label": "x"
                }).class("connect-social").children(BrandIcon(h, X_MARK))
              ),
              h.p.class("connect-motto").children("I LIKE TO BUILD LOUD THINGS")
            )
          )
        )
      )
  })
)


const Header = AppDef.fragment((h, open: boolean) =>
  h.header.class("flex items-center justify-between py-6").children(
    h.a.attrs({ href: AppRoute.Home.href(), "aria-label": "sound systems home", draggable: "false" })
      .class("block logo-link")
      .children(Logo(h)),
    h.nav.attr("aria-label", "site").class("flex items-center gap-6").children(
      h.a.attr("href", AppRoute.Stack.href()).children("stack"),
      ContactDialog(h, open)
    )
  )
)


type Side = "A" | "B"

// The disc's reflection layer: a fixed window with a surface (specks, groove
// flecks) that turns with the disc and glints as it crosses the light, driven
// by the platter's real rotation and speed (see cd-drag.ts, styles.css).
const DiscGlint = AppDef.fragment((h) =>
  h.span.class("disc-glint").attr("aria-hidden", "true").children(h.span.class("disc-glint-tex"))
)

const arcSlug = (text: string): string =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")

type ArcKind = "side" | "name" | "item"

const CdFace = AppDef.fragment((h, side: Side, back: boolean, hidden: boolean) => {
  const groups = sides.filter((group) => group.side === side)
  const topGroup = groups[0]!
  const bottomGroup = groups[1]!
  const topItems = fitServiceItems(topGroup.items)
  const bottomItems = fitServiceItems(bottomGroup.items)
  const topLines = halfLines(null, topGroup.name, topItems)
  const bottomLines = halfLines(null, bottomGroup.name, bottomItems)
  const prefix = `cd-arc-${side.toLowerCase()}`
  const shift = "var(--cd-shift)"
  const sideCopy = `side ${side.toLowerCase()}`

  const arc = (id: string, text: string, mid: string, kind: ArcKind) =>
    h.svg
      .key(id)
      .class(
        "cd-arc",
        kind === "side" && "cd-arc-side",
        kind === "name" && "cd-arc-name",
        kind === "item" && "cd-arc-item"
      )
      .attrs({
        viewBox: "0 0 100 100",
        style: `--cd-arc-mid:${mid}`
      })
      .children(
        h.defs.children(
          h.path.attrs({ id, d: arcPathD(50, "top", 50, 50) })
        ),
        h.svgText
          .class(
            kind === "side" && "cd-side font-mono section-heading",
            kind === "name" && "cd-group-name",
            kind === "item" && "cd-arc-copy"
          )
          .attrs({ "text-anchor": "middle" })
          .children(
            h.textPath.attrs({ href: `#${id}`, startOffset: "50%" }).children(text)
          )
      )

  // Same rhythm as the straight label, bent onto rings. The stack starts at
  // the hub and shifts out toward the rim so inner lines get a larger radius.
  // Neighboring centers stay one line-height apart.
  const topMid = (index: number, lines: typeof topLines): string => {
    const line = lines[index]!
    const itemsAfter = lines.slice(index + 1).filter((entry) => entry.kind === "item").length
    const inner = `calc(var(--cd-hub) + var(--cd-item-lh) / 2 + ${shift})`
    if (line.kind === "item") {
      return `calc(${inner} + ${itemsAfter} * var(--cd-item-lh))`
    }
    const itemCount = lines.filter((entry) => entry.kind === "item").length
    return `calc(${inner} + ${Math.max(itemCount - 1, 0)} * var(--cd-item-lh) + var(--cd-item-lh) / 2 + var(--cd-name-mb) + var(--cd-name-lh) / 2)`
  }

  // Top and bottom headings share the outer ring, so both stacks start at the rim.
  const topName = topMid(0, topLines)
  const bottomMid = (index: number): string => {
    const line = bottomLines[index]!
    if (line.kind === "name") return topName
    const itemIndex = index - 1
    return `calc(${topName} - var(--cd-name-lh) / 2 - var(--cd-name-mb) - var(--cd-item-lh) / 2 - ${itemIndex} * var(--cd-item-lh))`
  }

  const sideMark = (clock: "left" | "right", duplicate: boolean) => {
    const id = `${prefix}-side-${clock}`
    return h.svg
      .key(id)
      .class("cd-arc", "cd-arc-side")
      .attrs({
        viewBox: "0 0 100 100",
        ...(duplicate ? { "aria-hidden": "true" } : {})
      })
      .children(
        h.defs.children(
          h.path.attrs({ id, d: sideArcPathD(50, clock, 50, 50) })
        ),
        h.svgText
          .class("cd-side font-mono section-heading")
          .attrs({ "text-anchor": "middle" })
          .children(
            h.textPath.attrs({ href: `#${id}`, startOffset: "50%" }).children(sideCopy)
          )
      )
  }

  const topItemCount = topLines.filter((line) => line.kind === "item").length

  return h.div.class("cd-face", back && "cd-back").attr("aria-hidden", hidden ? "true" : "false").children(
    h.span.class("cd-ring-swap cd-ring-swap-a").attr("aria-hidden", "true"),
    h.span.class("cd-ring-swap cd-ring-swap-b").attr("aria-hidden", "true"),
    h.div.class("cd-grooves"),
    DiscGlint(h),
    h.div.class("cd-label").attrs({ style: `--cd-items:${topItemCount}` }).children(
      ...topLines.map((line, index) =>
        arc(`${prefix}-top-${index}-${arcSlug(line.text)}`, line.text, topMid(index, topLines), line.kind)
      ),
      sideMark("right", false),
      sideMark("left", true),
      h.span.class("cd-hole").attr("aria-hidden", "true"),
      h.div.class("cd-rot").children(
        ...bottomLines.map((line, index) =>
          arc(`${prefix}-bottom-${index}-${arcSlug(line.text)}`, line.text, bottomMid(index), line.kind)
        )
      )
    )
  )
})

// Speaker toggle. State (aria-pressed, title) is owned by src/sound.ts so it
// survives re-renders; the markup is the same on every page. It lives in the
// transport row on wide screens, and on the 404 page, which has no decks.
const SoundToggle = AppDef.fragment((h) =>
  h.button
    .attrs({
      type: "button",
      class: "cd-sound",
      "aria-label": "Disc sound",
      "aria-pressed": "false",
      title: "Sound off"
    })
    .children(
      h.svg
        .attrs({ viewBox: "0 0 24 24", class: "cd-sound-icon", "aria-hidden": "true" })
        .children(
          h.path.attrs({
            d: "M4 9.5v5h3.5L12.5 19V5L7.5 9.5H4z",
            fill: "currentColor"
          }),
          h.path.attrs({
            class: "snd-off",
            d: "M16.5 9.5l5 5M21.5 9.5l-5 5",
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "1.7",
            "stroke-linecap": "round"
          }),
          h.path.attrs({
            class: "snd-on",
            d: "M16 9.2a4 4 0 0 1 0 5.6M18.6 6.6a7.7 7.7 0 0 1 0 10.8",
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "1.7",
            "stroke-linecap": "round"
          })
        )
    )
)

type BtnHost = Parameters<Parameters<typeof AppDef.fragment>[0]>[0]

// CDJ cue. Lit state (aria-pressed) is painted by src/player.ts.
const cueButton = (h: BtnHost, deck: "a" | "b") =>
  h.button
    .attrs({
      type: "button",
      class: deck === "b" ? "cd-btn cd-btn-sm cd-cue font-mono" : "cd-btn cd-cue font-mono",
      "data-deck": deck,
      "aria-label": `Cue deck ${deck.toUpperCase()}`,
      "aria-pressed": "false",
      title: "cue"
    })
    .children("cue")

const icon = (h: Parameters<Parameters<typeof AppDef.fragment>[0]>[0], paths: ReadonlyArray<readonly [string, string]>) =>
  h.svg
    .attrs({ viewBox: "0 0 24 24", class: "cd-btn-icon", "aria-hidden": "true" })
    .children(...paths.map(([cls, d]) => h.path.attrs({ class: cls, d, fill: "currentColor" })))

// Player controls (home disc only). Hidden until /api/playlist returns tracks;
// state and labels are owned by src/player.ts. The now-playing pill opens the
// playlist (src/queue.ts), so this row is prev, cue, play, next.
const Player = AppDef.fragment((h) =>
  h.div
    // Not hidden while the playlist loads: the row keeps its space
    // (visibility) so the skeleton rows below start at their final left
    // edge. src/player.ts marks it is-waiting until the playlist answers.
    .attrs({ class: "cd-player is-waiting", role: "group", "aria-label": "Deck A player" })
    .children(
      h.button
        .attrs({ type: "button", class: "cd-btn cd-prev", "data-deck": "a", "aria-label": "Previous track on deck A" })
        .children(icon(h, [["", "M6 6h2v12H6zM19 6v12l-9.5-6z"]])),
      cueButton(h, "a"),
      h.button
        .attrs({ type: "button", class: "cd-btn cd-play", "data-deck": "a", "aria-label": "Play deck A" })
        .children(
          icon(h, [
            ["ic-play", "M8.5 5.5v13l10.5-6.5z"],
            ["ic-pause", "M7 5.5h3.4v13H7zM13.6 5.5H17v13h-3.4z"]
          ])
        ),
      h.button
        .attrs({ type: "button", class: "cd-btn cd-next", "data-deck": "a", "aria-label": "Next track on deck A" })
        .children(icon(h, [["", "M16 6h2v12h-2zM5 6v12l9.5-6z"]])),
      // Mixer: opens the drawer (faders, pitch, filter, FX, crossfader; src/dj.ts).
      h.button
        .attrs({
          type: "button",
          class: "cd-btn cd-mixer",
          "aria-haspopup": "dialog",
          "aria-label": "Mixer",
          title: "mixer"
        })
        .children(
          h.svg
            .attrs({ viewBox: "0 0 24 24", class: "cd-btn-icon", "aria-hidden": "true" })
            .children(
              h.path.attrs({
                d: "M6 4v16M12 4v16M18 4v16",
                fill: "none",
                stroke: "currentColor",
                "stroke-width": "1.6",
                "stroke-linecap": "round"
              }),
              h.path.attrs({ d: "M3.8 14h4.4v3H3.8zM9.8 7h4.4v3H9.8zM15.8 11h4.4v3h-4.4z", fill: "currentColor" })
            )
        )
    )
)

// The now-playing line is a button: tapping the art or the song name opens the
// playlist (same handler in src/player.ts).
const TrackLine = AppDef.fragment((h) =>
  h.button
    .attrs({
      type: "button",
      class: "cd-track cd-track-btn font-mono is-skel",
      "data-deck": "a",
      "aria-haspopup": "dialog",
      "aria-label": "Playlist"
    })
    .children(
      h.img.attrs({ class: "cd-track-art", alt: "", hidden: "", width: "20", height: "20" }),
      h.span.class("cd-track-title"),
      // Skeleton placeholder until the playlist (and its art) is ready; src/player.ts.
      h.span.attrs({ class: "track-skel", "aria-hidden": "true" }).children(
        h.span.class("track-skel-art"),
        h.span.class("track-skel-bar")
      )
    )
)

// Mini player: a small floating pill. It lives in the layout (outside the
// routed page), so it is never remounted by navigation. src/player.ts keeps it
// folded into a round speaker button on home while the decks are in view,
// and unfolds it (disc + song name) once they scroll away or on other pages.
// .mini-sound is always vinyl-brake play/pause; the icon is speaker on/off
// (waves while playing, mute X while paused), matching .cd-sound. Its state is
// data-mini="off|fold|full", set from JS.
const MiniPlayer = AppDef.fragment((h) =>
  h.div
    .attrs({ class: "mini", "data-mini": "off", role: "group", "aria-label": "Mini player" })
    .children(
      h.button
        .attrs({ type: "button", class: "mini-sound", "aria-label": "Play" })
        .children(
          h.svg
            .attrs({ viewBox: "0 0 24 24", class: "mini-icon", "aria-hidden": "true" })
            .children(
              h.path.attrs({
                d: "M4 9.5v5h3.5L12.5 19V5L7.5 9.5H4z",
                fill: "currentColor"
              }),
              h.path.attrs({
                class: "mini-off",
                d: "M16.5 9.5l5 5M21.5 9.5l-5 5",
                fill: "none",
                stroke: "currentColor",
                "stroke-width": "1.7",
                "stroke-linecap": "round"
              }),
              h.path.attrs({
                class: "mini-on",
                d: "M16 9.2a4 4 0 0 1 0 5.6M18.6 6.6a7.7 7.7 0 0 1 0 10.8",
                fill: "none",
                stroke: "currentColor",
                "stroke-width": "1.7",
                "stroke-linecap": "round"
              })
            )
        ),
      h.a
        .attrs({ href: AppRoute.Home.href(), class: "mini-home", "aria-label": "Back to the player", draggable: "false" })
        .children(
          h.span.class("mini-disc").children(h.img.attrs({ class: "mini-art", alt: "", hidden: "", width: "24", height: "24", draggable: "false" })),
          h.span.class("mini-title")
        )
    )
)

// A slim "next" row that slides up from behind the mini player shortly before
// the shown track ends (src/player.ts peekTick). Decorative: aria-hidden.
const MiniPeek = AppDef.fragment((h) =>
  h.div
    .attrs({ class: "mini-peek", "aria-hidden": "true" })
    .children(
      h.span.class("mini-peek-label").children("next"),
      h.img.attrs({ class: "mini-peek-art", alt: "", hidden: "", width: "20", height: "20" }),
      h.span.class("mini-peek-title")
    )
)

const DiscControls = AppDef.fragment((h, withPlayer: boolean) =>
  h.div.class("cd-controls-wrap").children(
    h.div.class("cd-controls").children(
      withPlayer ? Player(h) : null,
      SoundToggle(h)
    ),
    withPlayer ? TrackLine(h) : null,
    withPlayer
      ? h.div.attrs({ class: "cd-readouts is-pending" }).children(
          // Stacked waveforms. Fixed height. On phones this takes no space
          // until the mixer sheet opens and dj.ts parks it in .dj-waves-slot.
          h.div.attrs({ class: "dj-waves", role: "group", "aria-label": "Deck waveforms" }).children(
            h.canvas.attrs({ class: "dj-waves-canvas", width: "416", height: "72", "aria-hidden": "true" }),
            h.div.class("dj-wave-controls").children(
              ...(["a", "b"] as const).map((deck) =>
                h.div.attrs({
                  class: "dj-wave-scrub",
                  role: "slider",
                  "data-wave-deck": deck,
                  "aria-label": `Seek deck ${deck.toUpperCase()}`,
                  "aria-orientation": "horizontal",
                  "aria-disabled": "true",
                  "aria-valuemin": "0",
                  "aria-valuemax": "0",
                  "aria-valuenow": "0",
                  tabindex: "-1"
                })
              )
            )
          ),
          h.div.attrs({ class: "dj-tempo font-mono", role: "group", "aria-label": "Tempo" }).children(
            ...(["a", "b"] as const).map((d) =>
              h.div.class("dj-tempo-row").children(
                h.span.class("dj-tempo-deck").children(d),
                h.span.attrs({ class: "dj-bpm", "data-deck": d }).children("--.-"),
                h.span.class("dj-bpm-unit").attr("aria-hidden", "true").children("bpm"),
                h.span.attrs({ class: "dj-key", "data-deck": d }).children("--"),
                h.canvas.attrs({ class: "dj-scope", "data-deck": d, width: "56", height: "14", "aria-hidden": "true" })
              )
            ),
            h.canvas.attrs({ class: "dj-phase", width: "48", height: "14", "aria-hidden": "true" })
          ),
          h.button
            .attrs({
              type: "button",
              class: "dj-track dj-track-btn font-mono is-skel",
              "data-deck": "b",
              "aria-haspopup": "dialog",
              "aria-label": "Choose a song for deck B"
            })
            .children(
              h.img.attrs({ class: "cd-track-art", alt: "", hidden: "", width: "20", height: "20" }),
              h.span.attrs({ class: "dj-track-title", "aria-live": "polite" }),
              h.span.attrs({ class: "track-skel", "aria-hidden": "true" }).children(
                h.span.class("track-skel-art"),
                h.span.class("track-skel-bar")
              )
            )
        )
      : null
  )
)

type H = Parameters<Parameters<typeof AppDef.fragment>[0]>[0]

// Stroke icon (24x24) for the DJ tool row.
const strokeIcon = (h: H, d: string) =>
  h.svg
    .attrs({ viewBox: "0 0 24 24", class: "dj-icon", "aria-hidden": "true" })
    .children(
      h.path.attrs({
        d,
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "1.8",
        "stroke-linecap": "round",
        "stroke-linejoin": "round"
      })
    )

// Record mark: a filled dot inside a crisp ring. viewBox 22 keeps the centre
// on 11 so the drawing stays even without a 24-unit midpoint.
const recIcon = (h: H) =>
  h.svg
    .attrs({ viewBox: "0 0 22 22", class: "dj-icon dj-rec-icon", "aria-hidden": "true" })
    .children(
      h.circle.attrs({
        class: "dj-rec-ring",
        cx: "11",
        cy: "11",
        r: "7.25",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "1.6"
      }),
      h.circle.attrs({
        class: "dj-rec-dot",
        cx: "11",
        cy: "11",
        r: "3.15",
        fill: "currentColor"
      })
    )

// Unlocked / locked shackles for the XY pad latch. Same stroke as the mixer icons.
const latchStroke = (h: H, d: string, cls: string) =>
  h.svg
    .attrs({ viewBox: "0 0 24 24", class: `dj-icon ${cls}`, "aria-hidden": "true" })
    .children(
      h.path.attrs({
        d,
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "1.8",
        "stroke-linecap": "round",
        "stroke-linejoin": "round"
      })
    )

const latchLockIcon = (h: H) =>
  h.span.class("dj-xy-lock").children(
    latchStroke(h, "M8 11V8a4 4 0 0 1 7.5-1.9M6 11h11v8H6z", "dj-xy-lock-open"),
    latchStroke(h, "M8 11V8a4 4 0 0 1 8 0v3M6 11h11v8H6z", "dj-xy-lock-shut")
  )

// Desktop-only 33/66 beside each pitch fader. Hidden below 64rem, where the
// shared mixer-tools button still sets the selected deck.
const RangeButton = (h: H, deck: "a" | "b") =>
  h.button
    .attrs({
      type: "button",
      class: "dj-tool dj-range dj-range-deck font-mono",
      "data-deck": deck,
      "aria-pressed": "false",
      "aria-label": `Deck ${deck.toUpperCase()} pitch range \u00b133%. Tap for \u00b166%`,
      title: `deck ${deck} pitch range`
    })
    .children("33")

// Per-deck pitch sync. On wide screens it sits under 33/66 in the outer stack.
// Below 64rem a second copy sits in the outer key+sync stack beside the A/B chip.
const PitchSyncButton = (h: H, deck: "a" | "b") =>
  h.button
    .attrs({
      type: "button",
      class: "dj-tool dj-sync-deck",
      "data-deck": deck,
      "aria-pressed": "false",
      "aria-label": `Sync deck ${deck.toUpperCase()} pitch`,
      title: `sync ${deck}`
    })
    .children(
      strokeIcon(
        h,
        "M8 7h8M16 7l-2.2-2.2M16 7l-2.2 2.2M16 17H8M8 17l2.2-2.2M8 17l2.2 2.2"
      )
    )

const OuterTools = (h: H, deck: "a" | "b") =>
  h.div.class("mixer-outer-tools").children(RangeButton(h, deck), PitchSyncButton(h, deck))

const PitchFader = (h: H, deck: "a" | "b") =>
  h.div.class("dj-fader").children(
    h.span.class("dj-fader-end").attr("aria-hidden", "true").children("\u2212"),
    h.div.class("dj-fader-track").children(
      h.input.attrs({
        type: "range",
        class: "dj-pitch",
        "data-deck": deck,
        // Fader position -1..1; pitch = range x sign x position^2 (finer
        // near the middle), in 0.1% steps. See src/dj.ts.
        min: "-1",
        max: "1",
        step: "0.001",
        value: "0",
        "aria-label": `Deck ${deck.toUpperCase()} pitch`,
        "aria-valuetext": "\u00b10.0%",
        title: `pitch ${deck} (double-tap to reset)`
      })
    ),
    h.span.class("dj-fader-end").attr("aria-hidden", "true").children("+"),
    h.output.attrs({ class: "dj-pitch-val font-mono", "data-deck": deck }).children("\u00b10.0%")
  )

// Channel up-fader: volume before the crossfader. Up is louder.
const VolumeFader = (h: H, deck: "a" | "b") =>
  h.div.class("dj-fader is-vol").attrs({ "data-deck": deck }).children(
    h.span.class("dj-fader-end dj-vol-plus").attr("aria-hidden", "true").children("+"),
    h.div.class("dj-fader-track is-vol").children(
      h.span.class("dj-clip-leds").attrs({ "aria-hidden": "true", "data-deck": deck }).children(
        h.span.class("dj-clip-led"),
        h.span.class("dj-clip-led")
      ),
      h.canvas.attrs({
        class: "dj-ch-meter",
        "data-deck": deck,
        role: "meter",
        "aria-label": `Deck ${deck.toUpperCase()} level`,
        "aria-valuemin": "0",
        "aria-valuemax": "100",
        "aria-valuenow": "0",
        width: "18",
        height: "136"
      }),
      h.input.attrs({
        type: "range",
        class: "dj-vol",
        "data-deck": deck,
        min: "0",
        max: "1",
        step: "0.01",
        value: "1",
        "aria-label": `Deck ${deck.toUpperCase()} volume`,
        "aria-valuetext": "100%",
        title: `volume ${deck}`
      })
    ),
    h.span.class("dj-fader-end").attr("aria-hidden", "true").children("\u2212"),
    h.output.attrs({ class: "dj-vol-val font-mono", "data-deck": deck }).children("100")
  )

// Round dial: drag up/down, wheel, arrow keys. One per setting; src/dj.ts maps
// data-knob to its range, readout and effect.
const Knob = (h: H, id: string, label: string, value: string) =>
  h.div.attrs({ class: `dj-knob-wrap knob-${id}` }).children(
    h.div
      .attrs({
        class: "dj-knob",
        "data-knob": id,
        role: "slider",
        tabindex: "0",
        "aria-label": label,
        "aria-valuemin": "0",
        "aria-valuemax": "100",
        "aria-valuenow": "0",
        "aria-orientation": "vertical",
        title: label
      })
      .children(h.span.class("dj-knob-dot").attr("aria-hidden", "true")),
    h.span.class("dj-knob-val font-mono").attr("aria-hidden", "true").children(value)
  )

// Notched slicer domain dial: 2 / 4 / 8 / 16 beats. Hidden unless slice mode
// is on; src/dj.ts snaps drag, keys and the wheel onto those 4 detents.
const SliceDomainDial = (h: H) =>
  h.div.attrs({ class: "dj-knob-wrap dj-slice-domain" }).children(
    h.div
      .attrs({
        class: "dj-knob dj-slice-dial",
        role: "slider",
        tabindex: "-1",
        "aria-label": "Slicer domain",
        "aria-valuemin": "2",
        "aria-valuemax": "16",
        "aria-valuenow": "4",
        "aria-valuetext": "4 beats",
        "aria-orientation": "vertical",
        "aria-hidden": "true",
        inert: "",
        title: "slicer domain"
      })
      .children(
        h.span.class("dj-slice-tick").attr("aria-hidden", "true"),
        h.span.class("dj-slice-tick").attr("aria-hidden", "true"),
        h.span.class("dj-slice-tick").attr("aria-hidden", "true"),
        h.span.class("dj-slice-tick").attr("aria-hidden", "true"),
        h.span.class("dj-knob-dot").attr("aria-hidden", "true")
      ),
    h.span.class("dj-knob-val font-mono").attr("aria-hidden", "true").children("4b")
  )

const filterKnob = (h: H, deck: "a" | "b") =>
  Knob(h, `filter-${deck}`, `Deck ${deck.toUpperCase()} filter`, "off")
const brakeKnob = (h: H, deck: "a" | "b") =>
  Knob(h, `brake-${deck}`, `Deck ${deck.toUpperCase()} brake: how fast play and pause wind down and up`, "1.0s")
const trimKnob = (h: H, deck: "a" | "b") =>
  h.div.attrs({ class: `dj-knob-wrap mixer-trim knob-trim-${deck}` }).children(
    h.div
      .attrs({
        class: "dj-knob",
        "data-knob": `trim-${deck}`,
        role: "slider",
        tabindex: "0",
        "aria-label": `Deck ${deck.toUpperCase()} trim`,
        "aria-valuemin": String(TRIM_DB_MIN),
        "aria-valuemax": String(TRIM_DB_MAX),
        "aria-valuenow": "0",
        "aria-valuetext": "0 dB",
        "aria-orientation": "vertical",
        title: `trim ${deck}`
      })
      .children(h.span.class("dj-knob-dot").attr("aria-hidden", "true")),
    h.span.class("dj-knob-val font-mono").attr("aria-hidden", "true").children("0")
  )

// Notched key shift: one detent per semitone, a full octave, centre at 0.
const KEY_SHIFT_TICKS = Array.from(
  { length: KEY_SHIFT_MAX - KEY_SHIFT_MIN + 1 },
  (_, i) => KEY_SHIFT_MIN + i
)
const keyTickAngle = (semitones: number) => keyShiftAngle(semitones)
const KeyDial = (h: H, deck: "a" | "b") =>
  h.div.attrs({ class: "dj-knob-wrap dj-key-shift" }).children(
    h.div
      .attrs({
        class: "dj-knob dj-key-dial",
        "data-deck": deck,
        role: "slider",
        tabindex: "0",
        "aria-label": `Deck ${deck.toUpperCase()} key shift`,
        "aria-valuemin": String(KEY_SHIFT_MIN),
        "aria-valuemax": String(KEY_SHIFT_MAX),
        "aria-valuenow": "0",
        "aria-valuetext": "0 semitones",
        "aria-orientation": "vertical",
        title: `key ${deck}`
      })
      .children(
        ...KEY_SHIFT_TICKS.map((n) =>
          h.span.attrs({
            class: n === 0 ? "dj-key-tick is-zero" : "dj-key-tick",
            "data-shift": String(n),
            style: `--tick:${keyTickAngle(n)}deg`,
            "aria-hidden": "true"
          })
        ),
        h.span.class("dj-knob-dot").attr("aria-hidden", "true")
      ),
    h.span.class("dj-knob-val font-mono").attr("aria-hidden", "true").children("0")
  )

// Stem toggles (a mic and a snare): tap mutes, hold or double tap solos.
// Always rendered (hidden until the deck's track has stems), so nothing moves.
const STEM_ICONS = {
  v: "M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6",
  d: "M4 10a8 3 0 1 0 16 0a8 3 0 1 0-16 0M4 10v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6M13.5 8.5L20 3"
} as const
const StemButtons = (h: H, deck: "a" | "b", main = false) =>
  h.div.class(main ? "dj-stems dj-stems-main" : "dj-stems").children(
    // Deck A mirrors deck B: drums sit on the outer edge, vocals toward the mixer.
    ...(deck === "a" ? (["d", "v"] as const) : (["v", "d"] as const)).map((k) =>
      h.button
        .attrs({
          type: "button",
          class: "dj-stem",
          "data-deck": deck,
          "data-stem": k,
          "data-state": "on",
          "data-off": "",
          "aria-hidden": "true",
          tabindex: "-1",
          "aria-label": `${k === "v" ? "Vocals" : "Drums"} on deck ${deck.toUpperCase()}. Tap to mute, hold to solo`,
          title: `${k === "v" ? "vocals" : "drums"} ${deck}`
        })
        .children(strokeIcon(h, STEM_ICONS[k]))
    )
  )

const DeckChip = (h: H, deck: "a" | "b") =>
  h.button
    .attrs({
      type: "button",
      class: "dj-chip",
      "data-deck": deck,
      "aria-pressed": deck === "a" ? "true" : "false",
      "aria-label": `Select deck ${deck.toUpperCase()}`,
      title: `select ${deck}`
    })
    .children(
      h.span.class("dj-chip-id").attr("aria-hidden", "true").children(deck),
      h.svg
        .attrs({ viewBox: "0 0 24 24", class: "dj-chip-mute", "aria-hidden": "true" })
        .children(
          h.path.attrs({
            d: "M16 9.2a4 4 0 0 1 0 5.6M18.6 6.6a7.7 7.7 0 0 1 0 10.8",
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "1.7",
            "stroke-linecap": "round"
          })
        )
    )

// Invisible columns that keep the A/B chip on the volume fader centre.
// Outer tools only occupy space on wide screens; phones hide that spacer.
const HeadSpacer = (h: H) =>
  h.span.attrs({ class: "mixer-head-spacer is-pitch", "aria-hidden": "true" })

const MixerChannel = (h: H, deck: "a" | "b") =>
  h.div.attrs({ class: "mixer-chan", role: "group", "data-deck": deck, "aria-label": `Channel ${deck.toUpperCase()}` }).children(
    // Chip sits in the old head-meter slot, centred on this deck's volume fader.
    // Head height stays the chip + slot stack so the faders below do not move.
    deck === "a"
      ? h.div.class("mixer-chan-head").children(
          trimKnob(h, deck),
          HeadSpacer(h),
          h.div.class("mixer-head-vol").children(DeckChip(h, deck))
        )
      : h.div.class("mixer-chan-head").children(
          h.div.class("mixer-head-vol").children(DeckChip(h, deck)),
          HeadSpacer(h),
          trimKnob(h, deck)
        ),
    // Deck A mirrors deck B: the pitch fader (and its brake knob below) sits
    // on the outer edge, the volume up-fader (and its filter knob) inside.
    // On desktop 33/66 and pitch sync sit further out, left of A and right of B.
    deck === "a"
      ? h.div.class("mixer-faders").children(OuterTools(h, deck), PitchFader(h, deck), VolumeFader(h, deck))
      : h.div.class("mixer-faders").children(VolumeFader(h, deck), PitchFader(h, deck), OuterTools(h, deck)),
    deck === "a"
      ? h.div.class("mixer-knobs").children(brakeKnob(h, deck), filterKnob(h, deck))
      : h.div.class("mixer-knobs").children(filterKnob(h, deck), brakeKnob(h, deck)),
    // Key shift and the phone pitch-sync copy travel together. On phones the
    // stack sits in the outer gap beside the A/B chip. Wide screens
    // flatten the wrap so the key dial stays under the knobs.
    h.div.class("mixer-side").children(
      h.div.class("mixer-key").children(KeyDial(h, deck)),
      h.div.class("mixer-sync-mobile").children(PitchSyncButton(h, deck))
    ),
    StemButtons(h, deck),
    // Key lock sits under the pitch fader side (outer edge), slip inside.
    deck === "a"
      ? h.div.class("mixer-pills").children(KeyLockButton(h, deck), SlipButton(h, deck))
      : h.div.class("mixer-pills").children(SlipButton(h, deck), KeyLockButton(h, deck))
  )

const SlipButton = AppDef.fragment((h, deck: "a" | "b") =>
  h.button
    .attrs({
      type: "button",
      class: "dj-slip font-mono",
      "data-deck": deck,
      "aria-pressed": "false",
      "aria-label": `Slip mode on deck ${deck.toUpperCase()}`,
      title: `slip ${deck}`
    })
    .children("slip")
)

const KeyLockButton = AppDef.fragment((h, deck: "a" | "b") =>
  h.button
    .attrs({
      type: "button",
      class: "dj-slip dj-keylock font-mono",
      "data-deck": deck,
      "aria-pressed": "true",
      "aria-label": `Key lock on deck ${deck.toUpperCase()}`,
      title: `key lock ${deck}`
    })
    .children("key")
)

// Serato DJ Pro's default Loop Roll range for its eight pads (Serato Support,
// XDJ-AN quickstart: "holding pads A-H activates a loop roll of sizes from 1/32 to 4 beats").
const ROLL_PADS = ["1/32", "1/16", "1/8", "1/4", "1/2", "1", "2", "4"] as const
const PITCH_PAD_IX = [0, 1, 2, 3, 4, 5, 6, 7] as const

const FX_TYPES = [
  ["reverb", "rev"],
  ["flanger", "flg"],
  ["trans", "trn"],
  ["roll", "rol"],
  ["filter", "flt"]
] as const

// The mixer drawer: a native <dialog> styled as a bottom sheet (opened by the
// mixer button). Two channels (up-fader, pitch, filter, brake), one shared FX
// block, previous track / range / sync. No close button: it closes on a tap outside, a drag
// down on the grab handle, Esc or the mixer button. The crossfader sits on the page
// under the beat tools. On wide screens (>= 64rem) it is shown inline below
// both decks instead of as a sheet. Desktop channels carry their own 33/66
// beside the pitch fader with pitch sync under it; the shared mixer-tools 33/66
// stays for smaller screens, and each channel parks key shift and pitch sync
// beside the A/B chip.
// Behaviour lives in src/dj.ts.
const MixerDrawer = (h: H) =>
  h.dialog.attrs({ class: "mixer-dialog", "aria-label": "Mixer" }).children(
    h.div.attrs({ class: "mixer", tabindex: "-1" }).children(
      h.div.class("mixer-grab").attr("aria-hidden", "true"),
      // Empty on phones until the sheet opens: the stacked waveforms park here,
      // above the controls. Hidden on wide screens, where they stay in the readout.
      h.div.class("dj-waves-slot"),
      h.div.class("mixer-chans").children(
        MixerChannel(h, "a"),
        h.div.class("mixer-fx").children(
          h.div.class("dj-xy").children(
            h.canvas.attrs({ class: "dj-xy-pad", width: "120", height: "120", "aria-hidden": "true" }),
            h.button.attrs({ type: "button", class: "dj-xy-latch", "aria-pressed": "false", "aria-label": "Latch effect" }).children(latchLockIcon(h))
          ),
          h.div.class("mixer-layers").children(
            h.div.attrs({ class: "mixer-layer", "data-layer": "fx" }).children(
              h.div
                .attrs({ class: "mixer-types", role: "group", "aria-label": "Effect" })
                .children(
                  ...FX_TYPES.map(([type, short]) =>
                    h.button
                      .attrs({
                        type: "button",
                        class: "dj-fx-type font-mono",
                        "data-type": type,
                        "aria-pressed": type === "reverb" ? "true" : "false",
                        "aria-label": type,
                        title: type
                      })
                      .children(short)
                  ),
                  h.button
                    .attrs({
                      type: "button",
                      class: "dj-fx-deck font-mono",
                      "data-deck": "both",
                      "aria-label": "Effect on decks A and B. Tap for A",
                      title: "fx deck: a+b, a, b"
                    })
                    .children(
                      h.span.class("dj-fx-deck-both").children("a+b"),
                      h.span.class("dj-fx-deck-a").children("a"),
                      h.span.class("dj-fx-deck-b").children("b")
                    )
                ),
              h.div.class("mixer-fx-row").children(
                Knob(h, "wet", "Effect dry/wet", "0%"),
                Knob(h, "beat", "Effect step", "1"),
                Knob(h, "pos", "Filter position", "bp")
              )
            ),
            h.div
              .attrs({
                class: "mixer-layer dj-pads is-roll",
                "data-layer": "roll",
                role: "group",
                "aria-label": "Roll pads: hold to loop that many beats (1/32 to 4), slide to change size"
              })
              .children(
                ...ROLL_PADS.map((label, i) =>
                  h.button
                    .attrs({
                      type: "button",
                      class: "dj-pad font-mono",
                      "data-layer": "roll",
                      "data-pad": String(i),
                      "aria-pressed": "false",
                      "aria-label": `Roll ${label} beat. Hold`,
                      title: `roll ${label}`
                    })
                    .children(label)
                )
              ),
            h.div
              .attrs({
                class: "mixer-layer dj-pads is-slice",
                "data-layer": "slice",
                role: "group",
                "aria-label": "Slice pads: jump to one of 8 slices in the current domain"
              })
              .children(
                ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) =>
                  h.button
                    .attrs({
                      type: "button",
                      class: "dj-pad font-mono",
                      "data-layer": "slice",
                      "data-pad": String(n - 1),
                      "aria-label": `Slice ${n} of 8`,
                      title: `slice ${n}`
                    })
                    .children(String(n))
                )
              ),
            h.div
              .attrs({
                class: "mixer-layer dj-pads is-pitch",
                "data-layer": "pitch",
                role: "group",
                "aria-label": "Pitch Play pads: jump to the selected cue at that semitone"
              })
              .children(
                ...PITCH_PAD_IX.map((i) => {
                  const semis = pitchPadSemitone(PITCH_RANGE_DEFAULT, i)
                  const label = pitchPadLabel(PITCH_RANGE_DEFAULT, i)
                  return h.button
                    .attrs({
                      type: "button",
                      class: semis === 0 ? "dj-pad font-mono is-root" : "dj-pad font-mono",
                      "data-layer": "pitch",
                      "data-pad": String(i),
                      "data-shift": String(semis),
                      "aria-pressed": "false",
                      "aria-label": `Pitch Play ${label} semitones`,
                      title: `pitch ${label}`
                    })
                    .children(label)
                })
              )
          ),
          h.div.class("mixer-foot").children(
            h.button
              .attrs({
                type: "button",
                class: "dj-fx-on font-mono",
                "aria-pressed": "true",
                "aria-label": "Effect on. Tap to switch on or off, hold for momentary",
                title: "fx on/off (f)"
              })
              .children("on"),
            SliceDomainDial(h),
            h.div
              .attrs({
                class: "dj-pitch-range",
                role: "group",
                "aria-label": "Pitch Play range",
                "aria-hidden": "true",
                inert: ""
              })
              .children(
                ...PITCH_RANGES.map((range) =>
                  h.button
                    .attrs({
                      type: "button",
                      class: "dj-pitch-range-btn font-mono",
                      "data-range": range,
                      "aria-pressed": range === PITCH_RANGE_DEFAULT ? "true" : "false",
                      "aria-label": `Pitch Play range ${range}`,
                      title: `pitch ${range}`
                    })
                    .children(range === "down" ? "\u2212" : range === "up" ? "+" : "0")
                ),
                h.button
                  .attrs({
                    type: "button",
                    class: "dj-pitch-rst font-mono",
                    "aria-label": "Reset Pitch Play",
                    title: "rst"
                  })
                  .children("rst")
              ),
            h.button
              .attrs({
                type: "button",
                class: "dj-mode font-mono",
                "data-mode": "fx",
                "aria-label": "Pad mode: fx. Tap for roll",
                title: "mode: fx, roll, slice, pitch"
              })
              .children(
                h.span.class("dj-mode-fx").children("fx"),
                h.span.class("dj-mode-roll").children("roll"),
                h.span.class("dj-mode-slice").children("slice"),
                h.span.class("dj-mode-pitch").children("pitch")
              )
          ),
          // Empty slot: the page's tempo readout (BPM and scopes) glides in here.
          h.div.attrs({ class: "dj-tempo-slot", "aria-hidden": "true" })
        ),
        MixerChannel(h, "b")
      ),
      h.div.class("mixer-tools").children(
        h.div.class("mixer-tools-row").children(
          h.button
            .attrs({
              type: "button",
              class: "dj-tool dj-rec",
              "aria-pressed": "false",
              "aria-label": "Record the mix",
              title: "rec"
            })
            .children(recIcon(h)),
          h.button
            .attrs({ type: "button", class: "dj-tool dj-play", "aria-label": "Play deck A", title: "play a", disabled: "" })
            .children(
              icon(h, [
                ["ic-play", "M8.5 5.5v13l10.5-6.5z"],
                ["ic-pause", "M7 5.5h3.4v13H7zM13.6 5.5H17v13h-3.4z"]
              ])
            ),
          h.button
            .attrs({
              type: "button",
              class: "dj-tool dj-prev",
              "aria-label": "Previous track on deck A",
              title: "previous a",
              disabled: ""
            })
            .children(icon(h, [["", "M6 6h2v11H6zM19 6v11l-9.5-5.5z"]])),
          h.button
            .attrs({
              type: "button",
              class: "dj-tool dj-range font-mono",
              "aria-pressed": "false",
              "data-deck": "a",
              "aria-label": "Deck A pitch range \u00b133%. Tap for \u00b166%",
              title: "deck a pitch range"
            })
            .children("33"),
          h.button
            .attrs({ type: "button", class: "dj-tool dj-resync", "aria-label": "Sync deck B to deck A", title: "sync b to a", disabled: "" })
            .children(
              strokeIcon(
                h,
                "M19.5 12a7.5 7.5 0 0 1-13 5.1M4.5 12a7.5 7.5 0 0 1 13-5.1M17.8 3.4v3.7h-3.7M6.2 20.6v-3.7h3.7"
              )
            )
        ),
        h.div.attrs({ class: "dj-rec-meta font-mono", hidden: "" }).children(
          h.span.attrs({ class: "dj-rec-time", "aria-hidden": "true", hidden: "" }).children("0:00"),
          h.span.attrs({ class: "dj-rec-pick", role: "group", "aria-label": "Save recording", hidden: "" }).children(
            h.button.attrs({ type: "button", class: "dj-rec-save", "data-format": "wav", "aria-label": "Download wav, full quality", title: "wav" }).children("wav"),
            h.button.attrs({ type: "button", class: "dj-rec-save", "data-format": "small", "aria-label": "Download small, compressed", title: "small" }).children("small")
          )
        )
      ),
      h.div.class("dj-xfade-row dj-xfade-desk font-mono").children(
        h.span.attr("aria-hidden", "true").children("a"),
        h.input.attrs({
          type: "range",
          class: "dj-xfade",
          min: "0",
          max: "1",
          step: "0.01",
          value: "0.5",
          "aria-label": "Crossfader",
          "aria-valuetext": "both decks",
          title: "crossfader"
        }),
        h.span.attr("aria-hidden", "true").children("b")
      )
    )
  )

// Two decks: A is the big disc above, B (its own track, cued next in the queue)
// is the small disc here, with the beat tools: aim (last touched deck), skip
// back / forward, jump size and the two instant doubles. Everything else lives
// in the mixer drawer. Hidden until there is a playlist; behaviour lives in
// src/dj.ts (lazy) and src/cd-drag.ts (the platters).
const DjPanel = AppDef.fragment((h) =>
  h.div.attrs({ class: "dj is-waiting", role: "group", "aria-label": "Decks" }).children(
    h.div.class("dj-disc-col").children(
      h.div
        .attrs({
          class: "dj-disc",
          "data-platter": "b",
          role: "img",
          "aria-label": "Deck B. Drag to scratch, hold to pause"
        })
        .children(
          h.div.class("dj-spin").children(
            h.div.class("dj-vinyl").children(
              h.div.class("dj-label").children(
                h.img.attrs({ class: "dj-label-art", alt: "", hidden: "", width: "64", height: "64", draggable: "false" }),
                h.span.class("dj-label-mark").attr("aria-hidden", "true")
              )
            )
          ),
          h.span.class("dj-light").attr("aria-hidden", "true"),
          DiscGlint(h)
        ),
      h.div.class("dj-deck-ctl").children(
        h.button
          .attrs({ type: "button", class: "cd-btn cd-btn-sm cd-prev", "data-deck": "b", "aria-label": "Previous track on deck B" })
          .children(icon(h, [["", "M6 6h2v12H6zM19 6v12l-9.5-6z"]])),
        cueButton(h, "b"),
        h.button
          .attrs({ type: "button", class: "cd-btn cd-btn-sm deck-play", "data-deck": "b", "aria-label": "Play deck B" })
          .children(
            icon(h, [
              ["ic-play", "M8.5 5.5v13l10.5-6.5z"],
              ["ic-pause", "M7 5.5h3.4v13H7zM13.6 5.5H17v13h-3.4z"]
            ])
          ),
        h.button
          .attrs({ type: "button", class: "cd-btn cd-btn-sm deck-next", "data-deck": "b", "aria-label": "Next track on deck B" })
          .children(icon(h, [["", "M16 6h2v12h-2zM5 6v12l9.5-6z"]]))
      ),
    ),
    h.div.class("dj-tools").children(
      h.button
        .attrs({
          type: "button",
          class: "dj-tool dj-aim font-mono",
          "aria-label": "Aimed at deck A. Tap to aim beat jumps at deck B",
          title: "aimed at deck a"
        })
        .children("a"),
      h.button
        .attrs({ type: "button", class: "dj-tool dj-skip-back", "aria-label": "Jump back 1/2 beat", title: "back 1/2 beat", disabled: "" })
        .children(strokeIcon(h, "M11.5 7l-5 5 5 5M18 7l-5 5 5 5")),
      h.button
        .attrs({ type: "button", class: "dj-tool dj-skip-fwd", "aria-label": "Jump forward 1/2 beat", title: "forward 1/2 beat", disabled: "" })
        .children(strokeIcon(h, "M6 7l5 5-5 5M12.5 7l5 5-5 5")),
      h.button
        .attrs({ type: "button", class: "dj-tool dj-interval", "aria-label": "Jump size: 1/2 beat. Tap to change", title: "jump 1/2 beat" })
        .children(h.span.class("dj-frac font-mono").children("1/2")),
      // Instant doubles: two records and an arrow from the source deck to the other.
      ...(["a", "b"] as const).map((from) =>
        h.button
          .attrs({
            type: "button",
            class: `dj-tool dj-double dj-double-${from}`,
            "data-from": from,
            "aria-label": `Instant double: copy deck ${from.toUpperCase()} onto deck ${from === "a" ? "B" : "A"}`,
            title: `instant double ${from} \u2192 ${from === "a" ? "b" : "a"}`,
            disabled: ""
          })
          .children(strokeIcon(h, "M3 8.5a3 3 0 1 0 6 0a3 3 0 1 0-6 0M15 8.5a3 3 0 1 0 6 0a3 3 0 1 0-6 0M5 18.5h13.5M15.5 15.5l3 3-3 3"))
      )
    ),
    h.div.class("dj-xfade-row dj-xfade-main font-mono").children(
        h.span.attr("aria-hidden", "true").children("a"),
        h.input.attrs({
          type: "range",
          class: "dj-xfade",
          min: "0",
          max: "1",
          step: "0.01",
          value: "0.5",
          "aria-label": "Crossfader",
          "aria-valuetext": "both decks",
          title: "crossfader"
        }),
        h.span.attr("aria-hidden", "true").children("b")
    ),
    h.div.class("dj-slip-row").children(
      h.div.class("dj-slip-side").children(
        h.button
          .attrs({
            type: "button",
            class: "dj-slip font-mono dj-slip-main",
            "data-deck": "a",
            "aria-pressed": "false",
            "aria-label": "Slip mode on deck A",
            title: "slip a"
          })
          .children("slip"),
        StemButtons(h, "a", true)
      ),
      h.div.class("dj-slip-side").children(
        StemButtons(h, "b", true),
        h.button
          .attrs({
            type: "button",
            class: "dj-slip font-mono dj-slip-main",
            "data-deck": "b",
            "aria-pressed": "false",
            "aria-label": "Slip mode on deck B",
            title: "slip b"
          })
          .children("slip")
      )
    ),
    h.div.attrs({ class: "mixer-backdrop", "aria-hidden": "true" }),
    MixerDrawer(h)
  )
)

const ServicesCd = AppDef.fragment((h, flipped: boolean) =>
  h.section.attrs({ class: "mb-16 cd-section", "data-active-deck": "a" }).children(
    h.h2.class("mb-6 page-heading").children("services"),
    h.button
      .attrs({
        type: "button",
        "aria-pressed": flipped ? "true" : "false",
        "aria-label": flipped
          ? "Services disc, side B. Tap to Flip for Side A"
          : "Services disc, side A. Tap to Flip for Side B"
      })
      .class("cd-scene")
      .on("click", AppMessage.Flipped())
      .children(
        h.div.class("cd-spin").children(
          h.div.class("cd-flip", flipped && "is-flipped").children(
            CdFace(h, "A", false, flipped),
            CdFace(h, "B", true, !flipped)
          )
        )
      ),
    // Touch says "tap", mouse/trackpad says "click". Both are in the
    // prerendered HTML; CSS (pointer/hover media query) shows one of them, so
    // the wording is right from the first paint without JS or a user agent.
    // The platter and this hint both flip the disc, including from the keyboard.
    h.button
      .attrs({ type: "button" })
      .class("cd-hint font-mono")
      .on("click", AppMessage.Flipped())
      .children(
        h.span.class("hint-touch").children(flipped ? "Tap to Flip for Side A" : "Tap to Flip for Side B"),
        h.span.class("hint-pointer").children(flipped ? "Click to Flip for Side A" : "Click to Flip for Side B")
      ),
    DiscControls(h, true),
    DjPanel(h)
  )
)

const Home = AppDef.fragment((h, flipped: boolean) =>
  h.div.children(
    // The wordmark is drawn again, color cycling, on the canvas (src/color-cycle.ts).
    // The text stays for screen readers and until the first frame is drawn.
    h.h1.class("wordmark text-6xl wordmark-hero cc-word").children(
      h.span.class("cc-word-text").children(
        h.span.class("cc-word-line").children("sound"),
        " ",
        h.span.class("cc-word-line").children("systems"),
        h.canvas.attrs({ class: "cc-word-canvas", "aria-hidden": "true" })
      )
    ),
    h.p.class("mb-12 cc-tagline").children(
      // Switches the wordmark's palette (src/color-cycle.ts shows the name).
      h.button.class("cc-palette font-mono").attrs({ type: "button", disabled: "", "aria-label": "Wordmark colors. Tap for the next" }).children("colors")
    ),
    h.section.class("mb-16 projects").children(
      h.h2.class("mb-4 page-heading").children("selected works"),
      h.ol.class("border-t").children(
        projects.map((project) =>
          h.li.key(project.name).class("border-b").children(
            h.a.attrs({
              href: project.url,
              target: "_blank",
              rel: "noopener noreferrer"
            })
              .class("flex gap-6 py-3")
              .children(
                h.span.class("font-mono").children(project.number),
                h.span.class("grow").children(project.name),
                h.span.class("font-mono").children(project.year)
              )
          )
        )
      )
    ),
    ServicesCd(h, flipped)
  )
)

const StackPage = AppDef.fragment((h) =>
  h.div.children(
    h.h1.class("mb-4 page-heading").children("stack"),
    h.ul.class("border-t").children(
      stack.map((name) => {
        const icon = stackIcons[name]
        return h.li.key(name).class("border-b py-3 stack-item").children(
          icon
            ? h.svg
                .attrs({ viewBox: icon.viewBox, class: "stack-icon", "aria-hidden": "true" })
                .children(icon.paths.map((d) => h.path.attrs({ d, fill: "currentColor" })))
            : null,
          name
        )
      })
    )
  )
)

// Public release notes, rendered in every environment. Text comes from CHANGELOG.md.
const changelogDescription =
  "what changed on sound systems, release by release. these notes are written with simple changelogs, our skill for agents."

// The two skills this page points people to. Both are public GitHub mirrors
// (development happens on GitLab) and both READMEs install with the Skills CLI.
const simpleChangelogsUrl = "https://github.com/soundsystems/simple-changelogs"
const simpleChangesUrl = "https://github.com/soundsystems/simple-changes"

const ExternalLink = AppDef.fragment((h, href: string, label: string) =>
  h.a.attrs({ href, target: "_blank", rel: "noopener noreferrer" })
    .class("underline").children(label)
)

const ChangelogPromo = AppDef.fragment((h) =>
  h.aside.class("changelog-promo font-mono").attr("aria-label", "about these notes").children(
    h.p.class("changelog-promo-text").children(
      "these notes are written with ",
      ExternalLink(h, simpleChangelogsUrl, "simple changelogs"),
      ", our skill for agents."
    ),
    h.p.class("changelog-promo-install").children(
      h.span.class("changelog-promo-prompt").attr("aria-hidden", "true").children("$ "),
      h.code.children(
        "pnpx skills add ",
        h.wbr,
        "https://github.com/",
        h.wbr,
        "soundsystems/simple-changelogs"
      )
    ),
    h.p.class("changelog-promo-text").children(
      "pairs well with ",
      ExternalLink(h, simpleChangesUrl, "simple changes"),
      ": keep working, merge when ready."
    )
  )
)

const ChangelogPage = AppDef.fragment((h) =>
  h.div.class("changelog").children(
    h.h1.class("mb-4 page-heading").children("changelog"),
    ChangelogPromo(h),
    releases.map((release) =>
      h.section.key(release.version).class("changelog-release border-t").children(
        h.h2.class("changelog-head font-mono").children(
          h.span.class("changelog-version").children(release.version),
          h.time.attr("datetime", release.date).class("changelog-date").children(release.date)
        ),
        h.ul.class("changelog-list").children(
          release.changes.map((change, i) =>
            h.li.key(String(i)).children(
              splitEmphasis(change).map((part, j) =>
                part.strong
                  ? h.strong.key(String(j)).class("changelog-kw").children(part.text)
                  : part.text
              )
            )
          )
        )
      )
    )
  )
)

// Footer snippet: the monospace text `pnpx sndsys`, a button that copies it to
// the clipboard (src/copy-snippet.ts). It sits next to the contact email on
// wide screens and on the links' row, left-aligned, on phones (see
// .site-footer in styles.css). The command and the "copied" feedback share
// one grid cell, so the swap never changes the width.
const cliCommand = "pnpx sndsys"

const CopySnippet = AppDef.fragment((h) =>
  h.button
    .attrs({
      type: "button",
      class: "copy-snippet underline",
      "data-copy": cliCommand,
      "aria-label": `copy ${cliCommand}`
    })
    .children(
      h.span.class("copy-snippet-cmd").children(cliCommand),
      h.span.class("copy-snippet-done").attr("aria-hidden", "true").children("copied"),
      h.span.class("sr-only").attrs({ role: "status", "aria-live": "polite", "data-copy-status": "" })
    )
)

// 404 "skipping disc": a sad-smiley disc in a deep red-to-black gradient. It
// stutters like a scratched CD (see cd-drag.ts, data-cd-skip). No flip.
// The face is drawn in a 200x200 box: two eyes and a frown, no hub.
const SadFace = AppDef.fragment((h) =>
  h.svg
    .attrs({
      class: "sad-face",
      viewBox: "0 0 200 200",
      "aria-hidden": "true",
    })
    .children(
      h.circle.attrs({ cx: "72", cy: "80", r: "8.5", fill: "currentColor" }),
      h.circle.attrs({ cx: "128", cy: "80", r: "8.5", fill: "currentColor" }),
      h.path.attrs({
        d: "M66 140 Q100 110 134 140",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "8",
        "stroke-linecap": "round"
      })
    )
)

const SkippingDisc = AppDef.fragment((h) =>
  h.div
    .attrs({
      class: "cd-scene cd-scene-static sad-scene",
      "data-cd-skip": "",
      role: "img",
      "aria-label": "sad face disc"
    })
    .children(
      h.div.class("cd-spin").children(
        h.div.class("sad-disc").children(
          SadFace(h)
        )
      ),
      // Lighting sits outside the spin layer, so it stays put while the face
      // turns underneath: a fixed light source reflecting off the disc.
      h.span.class("sad-light").attr("aria-hidden", "true"),
      DiscGlint(h)
    )
)

// The static 404.html is prerendered for one path, so don't echo the path.
const NotFound = AppDef.fragment((h, _path: string) =>
  h.div.class("notfound cd-section").children(
    SkippingDisc(h),
    DiscControls(h, false),
    h.h1.class("notfound-code").children("404"),
    h.p.class("notfound-text font-mono").children("nothing here."),
    h.a.attr("href", AppRoute.Home.href()).class("notfound-back font-mono underline")
      .children("back to side a")
  )
)

export const App = AppDef.make({
  init: ($) => ({ route: $.props.route, contactOpen: false, flipped: false }),
  update: {
    ChangedRoute: ($, { route }) => $.evolve({ route }),
    OpenedContact: ($) => $.evolve({ contactOpen: true }),
    ClosedContact: ($) => $.evolve({ contactOpen: false }),
    Flipped: ($) => $.evolve({ flipped: (flipped) => !flipped })
  },
  subscriptions: ({ model }) => [
    Router.subscription(
      AppRoute,
      model.route,
      (route) => AppMessage.ChangedRoute({ route })
    )
  ],
  head: ({ model }) => {
    const title = titleOf(model.route)
    const url = AppRoute.match(model.route, {
      Home: () => `${siteUrl}/`,
      Stack: () => `${siteUrl}/stack`,
      Changelog: () => `${siteUrl}/changelog`,
      Work: () => siteUrl,
      NotFound: () => siteUrl
    })
    const description = AppRoute.match(model.route, {
      Home: () => homeDescription,
      Stack: () => stackDescription,
      Changelog: () => changelogDescription,
      Work: () => homeDescription,
      NotFound: () => homeDescription
    })
    const noindex =
      model.route._tag === "NotFound" ||
      model.route._tag === "Work"
    return [
      Head.title(title),
      HtmlHead.meta({ name: "description", content: description }),
      ...(noindex
        ? [HtmlHead.meta({ name: "robots", content: "noindex" })]
        : [HtmlHead.link({ rel: "canonical", href: url })]),
      HtmlHead.meta({ property: "og:title", content: title }),
      HtmlHead.meta({ property: "og:description", content: description }),
      HtmlHead.meta({ property: "og:site_name", content: "sound systems" }),
      HtmlHead.meta({ property: "og:type", content: "website" }),
      HtmlHead.meta({ property: "og:url", content: url }),
      HtmlHead.meta({ property: "og:image", content: `${siteUrl}/og-image.png` }),
      HtmlHead.meta({ property: "og:image:width", content: "1200" }),
      HtmlHead.meta({ property: "og:image:height", content: "630" }),
      HtmlHead.meta({
        property: "og:image:alt",
        content: "sound systems, with a CD in a clear jewel case"
      }),
      HtmlHead.meta({ name: "twitter:card", content: "summary_large_image" }),
      HtmlHead.meta({ name: "twitter:title", content: title }),
      HtmlHead.meta({ name: "twitter:description", content: description }),
      HtmlHead.meta({ name: "twitter:image", content: `${siteUrl}/og-image.png` }),
      ...(noindex ? [] : [HtmlHead.jsonLd(organizationJsonLd)])
    ]
  },
  view: (h, { contactOpen, flipped, route }) =>
    h.div.class("mx-auto max-w-3xl px-6 min-h-screen flex flex-col").children(
      Header(h, contactOpen),
      h.main.class("grow").children(
        AppRoute.match(route, {
          Home: () => Home(h, flipped),
          Stack: () => StackPage(h),
          Changelog: () => ChangelogPage(h),
          Work: ({ params }) => NotFound(h, `/work/${params.slug}`),
          NotFound: ({ params }) => NotFound(h, `/${params["*"]}`)
        })
      ),
      h.footer.class("site-footer grid items-baseline gap-x-6 gap-y-3 py-8 font-mono").children(
        h.p.class("footer-contact").children(
          "contact: ",
          h.a.attr("href", `mailto:${contactEmail}`).class("underline")
            .children(contactEmail)
        ),
        CopySnippet(h),
        h.p.class("footer-links flex gap-6").children(
          h.a.attr("href", AppRoute.Changelog.href()).class("underline").children("changelog"),
          h.a.attrs({
            href: "https://github.com/soundsystems",
            target: "_blank",
            rel: "me noopener noreferrer"
          }).class("underline").children("github"),
          h.a.attrs({
            href: "https://x.com/aisleoneio",
            target: "_blank",
            rel: "me noopener noreferrer"
          }).class("underline").children("x")
        )
      ),
      MiniPlayer(h),
      MiniPeek(h)
    )
})
