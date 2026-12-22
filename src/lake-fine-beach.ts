// Draws the fine picture of the beach view away from the page, so nothing stutters
// while it does. One file to a view, so only the one that shows is fetched.
import { beach } from "./lake-beach.ts"
import { serve } from "./lake-fine-worker.ts"

serve(beach)
