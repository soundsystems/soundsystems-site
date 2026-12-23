import assert from "node:assert/strict"
import test from "node:test"
import { CUE_VOLUME, UI_MASTER_VOLUME } from "../src/ui-sound-engine.ts"

test("UI cue gains stay in a phone-audible range without stacking two quiet faders", () => {
  assert.ok(UI_MASTER_VOLUME >= 0.9 && UI_MASTER_VOLUME <= 1)
  for (const [id, volume] of Object.entries(CUE_VOLUME)) {
    assert.ok(volume >= 0.9 && volume <= 1, `${id} volume ${volume} is outside 0.9-1`)
    const effective = UI_MASTER_VOLUME * volume
    assert.ok(effective >= 0.9, `${id} effective gain ${effective.toFixed(3)} is still too quiet`)
  }
})
