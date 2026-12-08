import { defineConfig } from "vite"

// Bundles the /admin client (it needs @vercel/blob/client) into public/admin-app.js.
// Runs before the main build, which copies public/ into dist/.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: "public",
    emptyOutDir: false,
    target: "es2022",
    lib: { entry: "src/admin/main.ts", formats: ["es"], fileName: () => "admin-app.js" }
  }
})
