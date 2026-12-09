import { Router } from "@effect/ui"
import { BrowserRouter, HtmlHydrate } from "@effect/ui/html"
import { Effect, Layer } from "effect"
import { App } from "./App.ts"
import { AppRoute } from "./routes.ts"
import { installCdDrag } from "./cd-drag.ts"
import { installSound } from "./sound.ts"
import { installPlayer } from "./player.ts"
import { installTap } from "./tap.ts"

// src/entry.server.ts prerenders the page and its state; hydrate adopts them.
const Main = HtmlHydrate.hydrate(
  App,
  Router.props(AppRoute),
  document.getElementById("app")!,
  JSON.parse(document.getElementById("state")!.textContent!)
).pipe(Layer.provide(BrowserRouter.layer({ routes: AppRoute })))

Layer.launch(Main).pipe(Effect.runFork)

installCdDrag()
installSound()
installPlayer()
installTap()
