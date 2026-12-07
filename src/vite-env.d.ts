/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VERCEL_ENV?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
