// Vercel sets VERCEL_ENV at build time. Vite's import.meta.env.PROD is true
// for every `vite build`, including preview deployments, so do not use it
// to hide placeholders.
export const vercelEnv = import.meta.env.VERCEL_ENV ?? "development"
export const showPlaceholders = vercelEnv !== "production"

// The public changelog page (/changelog) is for previews and local work only.
// Same build-time signal as the placeholders: it must be false in production.
export const showChangelog = vercelEnv !== "production"
