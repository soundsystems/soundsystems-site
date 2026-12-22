// What the fine picture's workers share (src/lake-fine-raft.ts and
// src/lake-fine-beach.ts).
import { buildFine, type Order } from "./lake-fine.ts"
import type { Place } from "./lake-view.ts"

export const serve = (place: Place) => {
  self.onmessage = (e: MessageEvent<Order & { id: number }>) => {
    const picture = buildFine(place, e.data)
    const post = self.postMessage as (message: unknown, transfer: Transferable[]) => void
    post({ id: e.data.id, picture }, [picture.px.buffer, picture.light.buffer, picture.veil.buffer])
  }
}
