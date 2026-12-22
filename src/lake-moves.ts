// Listens in on the DJ for the party boat: what is on the decks right now, and
// what that adds up to. It only watches. Nothing here changes what anyone hears.
//
// Moves it knows:
// - a tease and its release: the filter swept away from the middle, a roll (more
//   so as it gets shorter), the drums muted or the brake, then everything back.
//   The longer the wait, the bigger the drop. A track that breaks down and comes
//   back by itself counts too, for anyone who only presses play.
// - a clean blend: both decks heard, beats lined up, one taking over from the other
// - real scratching, a few beats of it and not one touch
// - only the vocals left on
// - a train wreck: both decks loud and out of time for a couple of bars
// Good moves add up to hype. Enough of it sends the whole boat into the lake, and
// only from there does luck come into it. A wreck takes it all away, and lets
// go as soon as the beats line up again.
//
// Times are in beats of the deck that is followed. No DOM or audio in here, so a
// whole set can be played through it in a test.

import { CALM, type Crowd, type Scene } from "./lake-crowd.ts"
import { DRY, LENGTH } from "./lake-moments.ts"
import { clamp } from "./lake-noise.ts"

export type Side = "a" | "b"
export type Heard = {
  level: number // how loud it comes through, faders and all, 0 to 1
  bpm: number // as it is playing, pitch included
  beat: number | null // beats into the track, where it has a grid
  speed: number // of the platter, 1 for normal
  held: boolean // a hand is on it
  filter: number // -1 to 1
  vocals: number // stems, 0 to 1 each
  drums: number
  rest: number
  roll: number // beats in the pad that is held down, 0 for none
  part: { label: string; drums?: boolean | undefined } | null // of the track, where it is known
}
export type Desk = {
  decks: Record<Side, Heard | null> // null for one that isn't playing
  lead: Side | null
  fx: { type: string; mix: number; seconds: number; pos: number; beats: number; on: (d: Side) => boolean }
  shut: number // the trans gate, 0 to 1
}

const SIDES = ["a", "b"] as const
const off = (x: number) => Math.abs(x - Math.round(x)) // beats from the nearest beat

const HYPE = { drop: 0.13, track: 0.05, blend: 0.34, breaker: 0.26, sing: 0.14 } as const
const COOL = 170 // seconds for hype to fall to a third
const REST = 48 // beats before the same scene comes round again
const SET = 11 * 60 // seconds of a clean set before anything stirs in the deep
const WATER: readonly Scene[] = ["cannonball", "swim", "shark", "leg"]
const RANK: readonly Scene[] = ["breaker", "conga", "cannonball", "swim", "shark", "leg", "monster"]
const GRAVE: readonly Scene[] = ["shark", "leg", "monster"]
export const ODDS = { shark: 0.25, leg: 0.05, monster: 0.15 } // of the times the whole boat jumps in

export const makeReader = (chance: () => number = Math.random) => {
  const c: Crowd = { ...CALM, damp: [] }
  let said = "" // the last move it made out, in a few words
  let saidFor = 0
  const say = (what: string) => {
    said = what
    saidFor = 0
  }
  let hype = 0, clean = 0
  // The wind-up.
  let wait = 0, kinds = new Set<string>(), shortest = 9, fading = 0, gone = 0
  let due: { big: number; in: number; own: boolean } | null = null
  // The blend.
  let over = 0, share = 0, moved = 0, blended = false
  let bad = 0
  // The scratch.
  let way = 0, turns: number[] = [], rubbed = 0, hands = 0
  let sung = 0
  let clock = 0 // beats
  let last: Record<Side, number | null> = { a: null, b: null }
  const played = new Map<Scene, number>()
  const wanted: { name: Scene; until: number }[] = []

  const ask = (name: Scene, within = 12) => {
    if (clock - (played.get(name) ?? -999) < REST || wanted.some((w) => w.name === name)) return
    wanted.push({ name, until: clock + within })
  }
  const cheer = (by: number) => {
    hype = Math.min(1.6, hype + by)
  }
  // `own` is the track coming back from its own breakdown, with no hand in it.
  const drop = (big: number, own: boolean) => {
    say(own ? "the track's own drop" : big > 2 ? "long tease, big drop" : big > 1 ? "tease and drop" : "drop")
    cheer((own ? HYPE.track : HYPE.drop) * big)
    // Nobody throws confetti at a shark.
    if (c.scene && GRAVE.includes(c.scene.name)) return
    c.big = big
    c.drop = 0
    if (big > 2) ask("cannonball")
  }

  // `ready` says whether the boat has come out. `away` is a visitor who is down at
  // the decks with the lake off their screen: it still listens, and what they earn
  // waits until they look.
  const step = (desk: Desk, dt: number, ready = true, away = false) => {
    const lead = desk.lead ? desk.decks[desk.lead] : null
    const beats = lead ? (dt * lead.bpm) / 60 : (dt * 110) / 60 // the clock of the scenes keeps going
    clock += beats
    saidFor += dt
    hype *= Math.exp(-dt / COOL)
    const toward = (k: "reverb" | "flanger" | "filter" | "roll" | "gate" | "brake" | "scratch" | "tease" | "sing" | "boo" | "hand" | "shut", to: number, seconds = 0.12) => {
      c[k] += (to - c[k]) * (1 - Math.exp(-dt / seconds))
      if (Math.abs(c[k] - to) < 0.004) c[k] = to
    }

    // ---- what is turned up right now
    const { fx } = desk
    const mine = Boolean(desk.lead && fx.on(desk.lead)), wet = mine ? fx.mix : 0
    const sweep = clamp((lead?.filter ?? 0) + (fx.type === "filter" ? fx.pos * wet : 0), -1, 1)
    const rolling = lead ? (lead.roll || (fx.type === "roll" && wet > 0.05 ? fx.beats : 0)) : 0
    toward("reverb", fx.type === "reverb" ? wet : 0, 0.3)
    toward("flanger", fx.type === "flanger" ? wet : 0)
    if (fx.type === "flanger" && fx.seconds) c.flangerAt += dt / Math.max(1.6, fx.seconds)
    toward("filter", Math.abs(sweep) < 0.06 ? 0 : sweep)
    toward("roll", rolling ? (lead!.roll ? 1 : wet) : 0, 0.06)
    // A roll shorter than a quarter beat is quicker than anyone can hop.
    if (rolling) c.rollAt = (c.rollAt + beats / Math.max(0.25, Math.min(1, rolling))) % 1
    toward("gate", fx.type === "trans" ? wet : 0)
    toward("shut", desk.shut, 0.02)
    const slowed = lead && !lead.held ? clamp(1 - Math.abs(lead.speed)) : 0
    toward("brake", slowed > 0.12 ? slowed : 0, 0.1)

    // ---- scratching
    if (lead?.held) {
      const dir = lead.speed > 0.25 ? 1 : lead.speed < -0.25 ? -1 : 0
      if (dir && dir !== way) {
        if (way) turns.push(clock)
        way = dir
      }
      toward("hand", clamp(lead.speed / 2.5, -1, 1), 0.03)
    } else {
      way = 0
      toward("hand", 0)
    }
    turns = turns.filter((t) => clock - t < 5)
    const scratching = turns.length >= 2 && clock - turns.at(-1)! < 1.5
    toward("scratch", scratching ? 1 : 0, 0.1)
    rubbed = scratching ? rubbed + beats : Math.max(0, rubbed - beats * 0.5)
    hands = scratching ? Math.max(hands, turns.length) : 0
    if (rubbed > 3.5 && hands >= 5) {
      say("scratching")
      ask("breaker")
      cheer(HYPE.breaker)
      rubbed = -24
    }

    // ---- only the vocals
    const other = desk.lead === "a" ? desk.decks.b : desk.decks.a
    const alone = !other || other.level < 0.2
    const acapella = Boolean(lead && lead.level > 0.2 && alone && lead.vocals > 0.5 && lead.drums < 0.15 && lead.rest < 0.15)
    sung = acapella ? sung + beats : 0
    toward("sing", sung > 0.8 ? 1 : 0, 0.4)
    if (sung - beats < 4 && sung >= 4) {
      say("vocals only")
      cheer(HYPE.sing)
    }

    // ---- the wind-up, and letting go
    if (lead && lead.level > 0.15) {
      gone = 0
      const quiet = lead.part ? lead.part.drums === false || lead.part.label === "break" : false
      const pulls: [string, number][] = [
        ["filter", Math.abs(sweep) > 0.3 ? Math.abs(sweep) : 0],
        ["roll", rolling ? clamp(1.05 - rolling * 0.25, 0.5, 1) : 0],
        ["drums", lead.drums < 0.2 && !acapella ? 0.6 : acapella ? 0.5 : 0],
        ["brake", slowed > 0.35 ? slowed : 0],
        ["track", quiet ? 0.42 : 0]
      ]
      const pull = Math.max(...pulls.map((p) => p[1]))
      const by = pulls.filter((p) => p[1] > 0).map((p) => p[0])
      if (pull > 0) {
        for (const k of by) kinds.add(k)
        // A second hand on it winds them up faster, and so does a roll closing in.
        wait += beats * (by.length > 1 ? 1.35 : 1)
        if (rolling) {
          if (rolling < shortest && shortest < 9) wait += 3
          shortest = Math.min(shortest, rolling)
        }
        fading = 0
      } else if (wait > 0) {
        // Everything back, and still going: that was it.
        fading += beats
        if (fading > 0.2) {
          const alone = kinds.size === 1 && kinds.has("track")
          const least = alone ? 7 : 3
          if (wait >= least && Math.abs(lead.speed) > 0.8 && !lead.held) {
            const late = lead.beat === null || kinds.has("brake") ? 0 : off(lead.beat - fading)
            const size = alone ? (wait >= 30 ? 3 : wait >= 15 ? 2 : 1) : wait >= 15 ? 3 : wait >= 7 ? 2 : 1
            // Letting go off the beat costs a size, never the whole thing.
            const big = size === 2 && late > 0.3 ? 1 : size
            // They land on the beat, whenever the hand let go.
            if (c.boo < 0.4) due = { big, own: alone, in: lead.beat === null ? 0 : (Math.ceil(lead.beat - 0.12) - lead.beat + 1) % 1 }
          }
          wait = 0
          kinds = new Set()
          shortest = 9
        }
      }
      toward("tease", pull > 0 ? clamp(pull * clamp(wait / 10)) : 0, pull > 0 ? 0.3 : 0.08)
    } else {
      // A brake can stop the deck altogether. It is still a tease for a little while.
      gone += beats
      if (kinds.has("brake")) wait += beats
      if (gone > 8) {
        wait = 0
        kinds = new Set()
      }
      due = null
      toward("tease", 0)
    }
    c.drop = Math.min(99, c.drop + beats)
    if (due && (due.in -= beats) <= 0) {
      drop(due.big, due.own)
      due = null
    }

    // ---- two at once
    const { a, b } = desk.decks
    if (a && b && a.level > 0.22 && b.level > 0.22 && !a.held && !b.held && a.beat !== null && b.beat !== null && Math.abs(a.speed) > 0.7 && Math.abs(b.speed) > 0.7) {
      // Half time over double time is in time, on whichever of the quick beats.
      let ratio = a.bpm / b.bpm, x = a.beat, y = b.beat
      if (ratio > 1.5) {
        ratio /= 2
        y *= 2
      } else if (ratio < 0.67) {
        ratio *= 2
        x *= 2
      }
      const apart = off(x - y), drift = Math.abs(ratio - 1)
      const inTime = apart < 0.13 && drift < 0.012
      const now = b.level / (a.level + b.level)
      if (!over) {
        share = now
        moved = 0
      }
      over += beats
      moved = Math.max(moved, Math.abs(now - share))
      const loud = Math.min(a.level, b.level) > 0.4
      if (inTime) bad = Math.max(0, bad - beats * 3)
      else {
        over = 0 // it has to be clean from here
        if (loud && (apart > 0.2 || drift > 0.03)) bad = Math.min(11, bad + beats)
      }
      if (inTime && !blended && over > 7 && moved > 0.15) {
        blended = true
        say("clean blend")
        ask("conga", 16)
        cheer(HYPE.blend)
      }
    } else {
      over = 0
      blended = false
      bad = Math.max(0, bad - beats * 3)
    }
    if (bad >= 8.5 && c.boo < 0.5) {
      say("train wreck")
      hype = 0
      clean = 0
    }
    toward("boo", bad >= 8.5 || (c.boo > 0.3 && bad > 1) ? 1 : 0, 0.35)

    // ---- a long set without one
    clean = lead && lead.level > 0.2 ? clean + dt : Math.max(0, clean - dt * 4)
    if (hype >= 1 && !c.scene && !wanted.length && c.drop > 3) {
      const luck = chance()
      const name: Scene = clean > SET && luck > 1 - ODDS.monster ? "monster" : luck < ODDS.leg && !c.peg ? "leg" : luck < ODDS.leg + ODDS.shark ? "shark" : "swim"
      hype = 0.15
      say("on a roll")
      wanted.push({ name, until: clock + 64 })
    }

    // Drying off.
    for (const past of c.damp) past.t += beats
    if (c.damp[0] && c.damp[0].t > LENGTH[c.damp[0].name] + DRY) c.damp.shift()

    // ---- one scene at a time, starting on the beat
    if (away) {
      // One thing to come back to, the best of them.
      wanted.sort((x, y) => RANK.indexOf(y.name) - RANK.indexOf(x.name)).splice(1)
      if (wanted[0]) wanted[0].until = clock + 24
    } else if (c.scene) {
      c.scene.t += beats
      if (c.scene.t >= LENGTH[c.scene.name]) {
        if (c.scene.name === "leg") c.peg = true
        end()
        c.drop = 99
      }
    } else if (wanted.length) {
      const next = wanted[0]!
      if (clock > next.until) wanted.shift()
      else {
        const beat = lead?.beat ?? clock
        const before = last[desk.lead ?? "a"]
        const crossed = before === null || Math.floor(beat) !== Math.floor(before)
        if (ready && crossed && c.boo < 0.2) begin(wanted.shift()!.name)
      }
    }
    for (const d of SIDES) last[d] = desk.decks[d]?.beat ?? null
    return c
  }
  const end = () => {
    if (c.scene && WATER.includes(c.scene.name)) c.damp.push({ name: c.scene.name, t: c.scene.t })
    c.scene = null
  }
  const begin = (name: Scene) => {
    played.set(name, clock)
    c.scene = { name, t: 0, seed: Math.floor(chance() * 1e6) }
  }

  return {
    crowd: c,
    step,
    // By hand, from the test preview.
    call: (name: Scene) => {
      wanted.length = 0
      // Nobody is left in the lake: whoever is out there gets back on board first.
      if (c.scene && WATER.includes(c.scene.name)) say(`${name === "swim" ? "all in" : name} is next`)
      else end()
      wanted.push({ name, until: clock + 200 })
    },
    drop: (big: number) => {
      c.big = big
      c.drop = 0
    },
    waiting: () => wanted.length > 0,
    get hype() {
      return hype
    },
    get said() {
      return saidFor < 6 ? said : ""
    }
  }
}
export type Reader = ReturnType<typeof makeReader>
