import { Route } from "@effect/ui"
import { Schema } from "effect"

export const AppRoute = Route.union({
  Home: Route.make("/"),
  Stack: Route.make("/stack"),
  Work: Route.make("/work/:slug", { params: { slug: Schema.String } }),
  NotFound: Route.make("/*")
})
export type AppRoute = typeof AppRoute.Type
