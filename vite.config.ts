import { plugin as htmlServer } from "@effect/ui/html/HtmlServerVite"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"
import { ringBootScript } from "./src/deck-a-ring.ts"

export default defineConfig({
  define: {
    "import.meta.env.VERCEL_ENV": JSON.stringify(
      process.env.VERCEL_ENV ?? "development"
    )
  },
  plugins: [
    tailwindcss(),
    {
      name: "deck-a-ring-boot",
      transformIndexHtml: () => [
        { tag: "script", children: ringBootScript(), injectTo: "head" }
      ]
    },
    htmlServer({
      entry: "/src/entry.server.ts",
      origin: "https://sndsys.co"
    })
  ]
})
