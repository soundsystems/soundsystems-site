import { Head, Router, UiSchema } from "@effect/ui"
import { Dialog } from "@effect/ui-kit"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"
import { contactEmail, findProject, projects, sides } from "./content.ts"
import { showPlaceholders } from "./env.ts"
import { AppRoute } from "./routes.ts"

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  OpenedContact: {},
  ClosedContact: {}
})

const AppDef = Html.component({
  name: "App",
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Struct({
    route: AppRoute,
    contactOpen: Schema.Boolean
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
  h.header.class("flex items-baseline justify-between py-6").children(
    h.a.attr("href", AppRoute.Home.href()).class("font-bold")
      .children("sound systems"),
    ContactDialog(h, open)
  )
)

const Home = AppDef.fragment((h) =>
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
    h.section.class("mb-16").children(
      h.h2.class("mb-4").children("Services"),
      h.div.class("grid gap-8 sm:grid-cols-2").children(
        sides.map((side) =>
          h.div.key(side.name).children(
            h.h3.children(
              h.span.class("font-mono mr-2").children(`Side ${side.side}`),
              side.name
            ),
            h.ul.class("mt-2").children(
              side.items.map((item) => h.li.key(item).children(item))
            )
          )
        )
      )
    )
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
  init: ($) => ({ route: $.props.route, contactOpen: false }),
  update: {
    ChangedRoute: ($, { route }) => $.evolve({ route }),
    OpenedContact: ($) => $.evolve({ contactOpen: true }),
    ClosedContact: ($) => $.evolve({ contactOpen: false })
  },
  subscriptions: ({ model }) => [
    Router.subscription(
      AppRoute,
      model.route,
      (route) => AppMessage.ChangedRoute({ route })
    )
  ],
  head: ({ model }) => [Head.title(titleOf(model.route))],
  view: (h, { contactOpen, route }) =>
    h.div.class("mx-auto max-w-3xl px-6 min-h-screen flex flex-col").children(
      Header(h, contactOpen),
      h.main.class("grow").children(
        AppRoute.match(route, {
          Home: () => Home(h),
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
