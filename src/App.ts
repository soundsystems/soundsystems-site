import { Head, Router, UiSchema } from "@effect/ui"
import { Dialog } from "@effect/ui-kit"
import { Html, HtmlHead } from "@effect/ui/html"
import { Schema } from "effect"
import { contactEmail, projects, sides, stack } from "./content.ts"
import { Logo } from "./Logo.ts"
import { AppRoute } from "./routes.ts"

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

const siteUrl = "https://soundsys.co"

const titleOf = (route: AppRoute): string =>
  AppRoute.match(route, {
    Home: () => "Sound Systems",
    Stack: () => "stack | Sound Systems",
    Work: () => "Not found | Sound Systems",
    NotFound: () => "Not found | Sound Systems"
  })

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
              dialog.title(h.h2).class("text-xl font-bold section-heading").children("connect"),
              dialog.description(h.p).class("my-4").children("Email me."),
              h.p.class("mt-4").children(
                h.a.attr("href", `mailto:${contactEmail}`).class("underline")
                  .children(contactEmail)
              ),
              h.p.class("mt-3 mb-4 flex gap-6").children(
                h.a.attrs({
                  href: "https://github.com/soundsystems",
                  target: "_blank",
                  rel: "noopener noreferrer"
                }).class("underline").children("github"),
                h.a.attrs({
                  href: "https://x.com/aisleoneio",
                  target: "_blank",
                  rel: "noopener noreferrer"
                }).class("underline").children("x")
              ),
              dialog.close(h.button.attr("type", "button")).children("Close")
            )
          )
        )
      )
  })
)

const Header = AppDef.fragment((h, open: boolean) =>
  h.header.class("flex items-center justify-between py-6").children(
    h.a.attrs({ href: AppRoute.Home.href(), "aria-label": "sound systems home" })
      .class("block")
      .children(Logo(h)),
    h.nav.attr("aria-label", "site").class("flex items-center gap-6").children(
      h.a.attr("href", AppRoute.Stack.href()).children("stack"),
      ContactDialog(h, open)
    )
  )
)


type Side = "A" | "B"

const CdFace = AppDef.fragment((h, side: Side, back: boolean, hidden: boolean) => {
  const groups = sides.filter((group) => group.side === side)
  const top = groups.slice(0, 1)
  const bottom = groups.slice(1)
  const group = (g: (typeof sides)[number]) =>
    h.div.key(g.name).class("cd-group").children(
      h.h3.class("cd-group-name").children(g.name),
      h.ul.children(g.items.map((item) => h.li.key(item).children(item)))
    )
  return h.div.class("cd-face", back && "cd-back").attr("aria-hidden", hidden ? "true" : "false").children(
    h.div.class("cd-grooves"),
    h.div.class("cd-label").children(
      h.div.class("cd-half cd-half-top").children(
        h.p.class("cd-side font-mono section-heading").children(`side ${side.toLowerCase()}`),
        top.map(group)
      ),
      h.span.class("cd-hole").attr("aria-hidden", "true"),
      h.div.class("cd-half cd-half-bottom").children(
        bottom.map(group)
      )
    )
  )
})

const ServicesCd = AppDef.fragment((h, flipped: boolean) =>
  h.section.class("mb-16 cd-section").children(
    h.h2.class("mb-6 section-heading").children("services"),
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
    h.p.class("cd-hint font-mono").attr("aria-hidden", "true").children(
      flipped ? "Tap to Flip for Side A" : "Tap to Flip for Side B"
    )
  )
)

const Home = AppDef.fragment((h, flipped: boolean) =>
  h.div.children(
    h.h1.class("wordmark text-6xl py-16").children("sound systems"),
    h.p.class("mb-12").children("i build cool things pretty fast."),
    h.section.class("mb-16 projects").children(
      h.h2.class("mb-4 section-heading").children("selected works"),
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
    h.h1.class("mb-4 section-heading").children("stack"),
    h.ul.class("border-t").children(
      stack.map((name) =>
        h.li.key(name).class("border-b py-3").children(name)
      )
    )
  )
)

const NotFound = AppDef.fragment((h, path: string) =>
  h.div.children(
    h.h1.class("text-4xl font-bold py-8").children("404"),
    h.p.children(`Nothing at ${path}.`),
    h.a.attr("href", AppRoute.Home.href()).class("underline")
      .children("Home")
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
      Work: () => siteUrl,
      NotFound: () => siteUrl
    })
    return [
      Head.title(title),
      HtmlHead.meta({ property: "og:title", content: title }),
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
      HtmlHead.meta({ name: "twitter:image", content: `${siteUrl}/og-image.png` })
    ]
  },
  view: (h, { contactOpen, flipped, route }) =>
    h.div.class("mx-auto max-w-3xl px-6 min-h-screen flex flex-col").children(
      Header(h, contactOpen),
      h.main.class("grow").children(
        AppRoute.match(route, {
          Home: () => Home(h, flipped),
          Stack: () => StackPage(h),
          Work: ({ params }) => NotFound(h, `/work/${params.slug}`),
          NotFound: ({ params }) => NotFound(h, `/${params["*"]}`)
        })
      ),
      h.footer.class("flex items-baseline justify-between gap-6 py-8 font-mono whitespace-nowrap").children(
        h.p.children(
          "contact: ",
          h.a.attr("href", `mailto:${contactEmail}`).class("underline")
            .children(contactEmail)
        ),
        h.a.attrs({
          href: "https://github.com/soundsystems",
          target: "_blank",
          rel: "noopener noreferrer"
        }).class("underline").children("github")
      )
    )
})
