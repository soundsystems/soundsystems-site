/// <reference types="@effect/ui/html/HtmlServerViteDocument" />
import { layerHttp } from "@effect/ui/html/HtmlServerHttp"
import { document } from "virtual:@effect/ui/document"
import { App } from "./App.ts"
import { showChangelog } from "./env.ts"
import { AppRoute } from "./routes.ts"

// Pages are served per request in dev and prerendered to static HTML in a build.
export default layerHttp(App, {
  routes: AppRoute,
  budget: "300 millis",
  document
})

export const prerender = [
  AppRoute.Home.href(),
  AppRoute.Stack.href(),
  // Not emitted in production, so /changelog gets the normal 404 there.
  ...(showChangelog ? [AppRoute.Changelog.href()] : []),
  AppRoute.NotFound.href({ params: { "*": "404" } })
]
