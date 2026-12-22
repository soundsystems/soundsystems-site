// Draws the fine picture of the raft view away from the page, so nothing stutters
// while it does. One file to a view, so only the one that shows is fetched.
import { raft } from "./lake-raft.ts"
import { serve } from "./lake-fine-worker.ts"

serve(raft)
