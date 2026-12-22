import { Router } from "@effect/ui"
import { BrowserRouter, HtmlHydrate } from "@effect/ui/html"
import { Effect, Layer } from "effect"
import { App } from "./App.ts"
import { AppRoute } from "./routes.ts"
import { installCdDrag } from "./cd-drag.ts"
import { installSound } from "./sound.ts"
import { installPlayer } from "./player.ts"
import { installTap } from "./tap.ts"
import { installCopySnippet } from "./copy-snippet.ts"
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
installTap()
installCopySnippet()
installColorCycle()

// The mural is optional. Keep the analyser and its listeners off every other
// page, including when the router switches pages without reloading the mixer.
const app = document.getElementById("app")!
let mural: HTMLIFrameElement | null = null
let stopMural: (() => void) | undefined
const syncMural = () => {
  const next = app.querySelector<HTMLIFrameElement>(".lake-effect-frame")
  if (next === mural) return
  mural = next
  stopMural?.()
  stopMural = undefined
  if (next) void import("./lake-effect.ts").then(({ installLakeEffect }) => {
    if (next === mural && next.isConnected) stopMural = installLakeEffect(next)
  })
}
new MutationObserver(syncMural).observe(app, { childList: true, subtree: true })
syncMural()

// Vercel Web Analytics and Speed Insights (scripts served by Vercel at
// /_vercel/insights/script.js and /_vercel/speed-insights/script.js).
inject()
injectSpeedInsights()
