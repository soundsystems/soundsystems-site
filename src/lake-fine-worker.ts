// Draws the fine picture away from the page, so nothing stutters while it does.
import { buildFine } from "./lake-fine.ts"
import type { Box } from "./lake-scene.ts"

export type Order = { id: number; cols: number; k: number; screens: Box[] }

self.onmessage = (e: MessageEvent<Order>) => {
  const { id, cols, k, screens } = e.data
  const from = performance.now()
  const picture = buildFine(cols, k, screens)
  const post = self.postMessage as (message: unknown, transfer: Transferable[]) => void
  post({ id, picture, ms: performance.now() - from }, [picture.px.buffer, picture.light.buffer, picture.veil.buffer])
}
