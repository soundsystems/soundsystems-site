/// <reference types="@effect/ui/html/HtmlServerViteDocument" />
import { layerHttp } from "@effect/ui/html/HtmlServerHttp"
import { document } from "virtual:@effect/ui/document"
import { App } from "./App.ts"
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
  AppRoute.Changelog.href(),
  AppRoute.LakeEffect.href(),
  AppRoute.NotFound.href({ params: { "*": "404" } })
]
