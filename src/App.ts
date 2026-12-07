import { Head, Router, UiSchema } from "@effect/ui"
import { Dialog } from "@effect/ui-kit"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"
import { contactEmail, findProject, projects, sides } from "./content.ts"
import { showPlaceholders } from "./env.ts"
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

const titleOf = (route: AppRoute): string =>
  AppRoute.match(route, {
    Home: () => "Sound Systems",
    Work: ({ params }) =>
      `${findProject(params.slug)?.title ?? "Not found"} | Sound Systems`,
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
        dialog.trigger(h.button.attr("type", "button")).children("Contact"),
        dialog.portal(h.div)?.children(
          dialog.backdrop(h.div.class("dialog-backdrop")),
          dialog.viewport(h.div.class("dialog-viewport")).children(
            dialog.popup(h.div.class("dialog-popup")).children(
              dialog.title(h.h2).class("text-xl font-bold").children("Contact"),
              dialog.description(h.p).class("my-4").children(
                showPlaceholders
                  ? "Placeholder: the contact form lands here."
                  : "Email me."
              ),
              h.p.class("my-4").children(
                h.a.attr("href", `mailto:${contactEmail}`).class("underline")
                  .children(contactEmail)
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
    ContactDialog(h, open)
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
      h.p.class("cd-side font-mono").children(`side ${side.toLowerCase()}`),
      top.map(group),
      h.span.class("cd-hole").attr("aria-hidden", "true"),
      bottom.map(group)
    )
  )
})

const ServicesCd = AppDef.fragment((h, flipped: boolean) =>
  h.section.class("mb-16 cd-section").children(
    h.h2.class("mb-6").children("Services"),
    h.button
      .attrs({
        type: "button",
        "aria-pressed": flipped ? "true" : "false",
        "aria-label": flipped
          ? "Services disc, side B. Flip to side A"
          : "Services disc, side A. Flip to side B"
      })
      .class("cd-scene")
      .on("click", AppMessage.Flipped())
      .children(
        h.div.class("cd-flip", flipped && "is-flipped").children(
          CdFace(h, "A", false, flipped),
          CdFace(h, "B", true, !flipped)
        )
      ),
    h.p.class("cd-hint font-mono").attr("aria-hidden", "true").children(
      flipped ? "side b · tap to flip" : "side a · tap to flip"
    )
  )
)

const Home = AppDef.fragment((h, flipped: boolean) =>
  h.div.children(
    h.h1.class("text-6xl font-bold py-16").children("sound systems"),
    showPlaceholders &&
      h.p.class("mb-12").children(
        "Placeholder tagline: design, engineering and commerce for people building things."
      ),
    showPlaceholders &&
      h.section.class("mb-16").children(
        h.h2.class("mb-4").children("Tracklist"),
        h.ol.class("border-t").children(
          projects.map((project) =>
            h.li.key(project.slug).class("border-b").children(
              h.a.attr(
                "href",
                AppRoute.Work.href({ params: { slug: project.slug } })
              )
                .class("flex gap-6 py-3")
                .children(
                  h.span.class("font-mono").children(project.number),
                  h.span.class("grow").children(project.title),
                  h.span.class("font-mono").children(project.year)
                )
            )
          )
        )
      ),
    ServicesCd(h, flipped)
  )
)

const WorkPage = AppDef.fragment((h, slug: string) => {
  const project = findProject(slug)
  if (project === undefined) return NotFound(h, `/work/${slug}`)
  const rows: ReadonlyArray<readonly [string, string]> = [
    ["project", project.title],
    ["number", project.number],
    ["type", project.kind],
    ["year", project.year],
    ["stack", project.stack],
    ["timeline", project.timeline],
    ["outcome", project.outcome]
  ]
  return h.div.children(
    h.a.attr("href", AppRoute.Home.href()).class("font-mono")
      .children("← tracklist"),
    h.h1.class("text-4xl font-bold py-8").children(project.title),
    h.p.class("mb-6").children("Placeholder spec sheet."),
    h.table.class("font-mono w-full border-collapse").children(
      h.tbody.children(
        rows.map(([key, value]) =>
          h.tr.key(key).class("border-y").children(
            h.th.class("text-left py-2 pr-6 font-normal w-32").attr(
              "scope",
              "row"
            )
              .children(key),
            h.td.class("py-2").children(value)
          )
        )
      )
    )
  )
})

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
  head: ({ model }) => [Head.title(titleOf(model.route))],
  view: (h, { contactOpen, flipped, route }) =>
    h.div.class("mx-auto max-w-3xl px-6 min-h-screen flex flex-col").children(
      Header(h, contactOpen),
      h.main.class("grow").children(
        AppRoute.match(route, {
          Home: () => Home(h, flipped),
          Work: ({ params }) => WorkPage(h, params.slug),
          NotFound: ({ params }) => NotFound(h, `/${params["*"]}`)
        })
      ),
      h.footer.class("py-8 font-mono").children(
        "contact: ",
        h.a.attr("href", `mailto:${contactEmail}`).class("underline")
          .children(contactEmail)
      )
    )
})
