import { Router } from "@effect/ui"
import { BrowserRouter, HtmlHydrate } from "@effect/ui/html"
import { Effect, Layer } from "effect"
import { App } from "./App.ts"
import { AppRoute } from "./routes.ts"
import { installCdDrag } from "./cd-drag.ts"
import { installSound } from "./sound.ts"
import { installPlayer } from "./player.ts"
import { installTap } from "./tap.ts"
import { installInputModality } from "./input-modality.ts"
import { installUiSounds } from "./ui-sound.ts"
import { installCopySnippet } from "./copy-snippet.ts"
import { installLogoEggs } from "./logo-eggs.ts"
import { installMixerModelEgg } from "./mixer-model-egg.ts"
import { installColorCycle } from "./color-cycle.ts"
import { inject } from "@vercel/analytics"
import { injectSpeedInsights } from "@vercel/speed-insights"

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
void import("./morph-icons.ts").then((m) => m.installMorphIcons()).catch(() => {})
installInputModality()
installTap()
installUiSounds()
installCopySnippet()
installLogoEggs()
installMixerModelEgg()
installColorCycle()

// Vercel Web Analytics and Speed Insights (scripts served by Vercel at
// /_vercel/insights/script.js and /_vercel/speed-insights/script.js).
inject()
injectSpeedInsights()
