import { plugin as htmlServer } from "@effect/ui/html/HtmlServerVite"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"

export default defineConfig({
  define: {
    "import.meta.env.VERCEL_ENV": JSON.stringify(
      process.env.VERCEL_ENV ?? "development"
    )
  },
  plugins: [
    tailwindcss(),
    htmlServer({
      entry: "/src/entry.server.ts",
      origin: "https://soundsys.co"
    })
  ]
})
