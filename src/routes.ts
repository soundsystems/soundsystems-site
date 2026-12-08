import { Route } from "@effect/ui"
import { Schema } from "effect"

export const AppRoute = Route.union({
  Home: Route.make("/"),
  Stack: Route.make("/stack"),
  // Preview and local builds only. In production it renders the 404 (see App.ts).
  Changelog: Route.make("/changelog"),
  Work: Route.make("/work/:slug", { params: { slug: Schema.String } }),
  NotFound: Route.make("/*")
})
export type AppRoute = typeof AppRoute.Type
