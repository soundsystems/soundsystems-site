// Scratch + deck audio engine. Loaded lazily, only once sound is turned on.
//
// Decks run in one AudioWorklet processor. A deck plays a mono or stereo
// sample at a signed, smoothly slewed rate with cubic interpolation, so it can
// go forward, backward and stand still like a platter under a needle:
//   - the scratch deck loops one synthesized turn of "record" (a vocal-ish
//     "ahh" stab and an "ohh" over a quiet bed), generated in code below;
//   - the track node plays decoded tracks (see player.ts) with two voices:
//     deck A and deck B, each with its own track, platter and playhead, mixed
//     by the crossfader. "Instant doubles" copies one deck onto the other.
//     A deck can also hold its track's vocals and drums stems (same timeline)
//     and mute or solo them; they ride the same playhead, so they never drift.
// One revolution is one second and eight tenths, the same as the player's
// 33 1/3 rpm clock, so rate = degrees per second / 200.
//
// All sound is generated here or decoded from files the owner uploads.

export { DEG_PER_SEC_AT_1X } from "./sound-engine-consts.ts"
import { DEG_PER_SEC_AT_1X } from "./sound-engine-consts.ts"
import { clampKeyShift } from "./key-shift.ts"
import {
  COLOR_VOICES,
  LIM_PREGAIN,
  colorSatCurveFor,
  softClipCurve
} from "./master-color.ts"
import {
  COLOR_XFADE_S,
  readColorModel,
  type ColorModel
} from "./color-model.ts"
import {
  applyGlidedGain,
  CHAN_TRIM_GLIDE_S,
  dbToGain,
  glideAudioParam,
  TRACK_GAIN_GLIDE_S
} from "./gain-glide.ts"

// One processor type. A node plays one or two voices, each with its own
// buffer, playhead, signed slewed rate and stereo output. The track node uses
// voice 0 for deck A and voice 1 for deck B: independent decks that can hold
// different tracks. "Instant doubles" (`double`) hands one voice's buffer
// reference, playhead and speed to the other inside the audio thread, so the
// copy is sample exact and the decoded track is held once.
const WORKLET = `
class Deck extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "rate", defaultValue: 0, automationRate: "k-rate" },
      { name: "rateB", defaultValue: 0, automationRate: "k-rate" }
    ]
  }
  constructor(opts) {
    super()
    const po = (opts && opts.processorOptions) || {}
    this.nv = po.voices === 2 ? 2 : 1
    this.v = []
    for (let i = 0; i < this.nv; i++) {
      this.v.push({
        pos: 0, r: 0, ended: false, waveformHold: false, scratchHold: false, waveformResume: null, buf: null, bufR: null, len: 0, sr: 22050, scale: 1, loop: false,
        // beat FX per voice: kind 0 none, 1 trans (gate), 2 roll (slip loop)
        fk: 0, fon: false, fd: 0, fl: 0.5, gg: 1,
        rolling: false, ls: 0, slip: 0, tp: 0, tn: 0, lo: 0,
        // roll pads: hold-to-roll (pr), loop length in track seconds (pl), re-snap the loop start (rs)
        // rollSlip: this roll keeps a hidden timeline (pad rolls follow slipOn; Beat FX roll always slips)
        pr: false, pl: 0.25, rs: false, rollSlip: false,
        // counted bar loop: on (bl), start (bls), length (bll), wraps left (bln)
        bl: false, bls: 0, bll: 0, bln: 0,
        // beat grid: first downbeat in track seconds (go); beats, bars, rolls,
        // slices and the trans gate count from here
        go: 0,
        // key lock: wanted (kl), blend into the stretched signal (kw), two
        // overlapping grains (read head gp, age ga; gn = the newer one), active (gon)
        // key shift: integer semitones (ks), -12..+12, 0 = off
        kl: false, ks: 0, kw: 0, gp: new Float64Array(2), ga: new Float64Array(2), gn: 0, gon: false, ka: 0,
        // slice pads: queued slice (sq, -1 none), seconds per beat (sb), domain beats (sdom),
        // last slice cell seen (sc), playing a slice (sa) with the timeline head (sh)
        // running on to the domain end (se)
        sq: -1, sb: 0.5, sdom: 4, sc: -1, sa: false, sh: 0, se: 0,
        // slip mode: a hidden playhead (bg) keeps running at the cruise rate
        // while the audible one is scratched, braked or paused
        slipOn: false, divert: false, cruise: 1, vinyl: false, bg: 0, sn: 0, sp: 0, sf: 0, sN: 0,
        // flip censor: reverse the audible head for the selected beat step while bg keeps cruising
        censor: false, censorLeft: 0, censorResume: false,
        // stems: vocals (sv) and drums (sd) buffers the same length as buf; a
        // sample is buf * gm + sv * gv + sd * gd (so "other" = mix - v - d), with
        // the gains slewed towards their targets (tm, tv, td) while st is set
        sv: null, sd: null, svR: null, sdR: null, gm: 1, gv: 0, gd: 0, tm: 1, tv: 0, td: 0, st: false,
        loR: 0
      })
    }
    this.blocks = 0
    this.kL = 0
    this.kR = 0
    this.pairRates = null
    this.port.onmessage = (e) => {
      const d = e.data
      if (d.deckRates !== undefined) {
        this.pairRates = d.deckRates
        return
      }
      const one = this.v[d.voice || 0]
      if (d.load) {
        if (!one) return
        one.buf = d.load
        one.bufR = d.loadR && d.loadR.length === d.load.length ? d.loadR : null
        one.len = d.load.length
        one.sr = d.sr
        one.scale = d.load instanceof Int16Array ? 1 / 32768 : 1
        one.loop = !!d.loop
        one.go = d.grid || 0
        one.pos = Math.max(0, Math.min(one.len - 1, (d.start || 0) * d.sr))
        one.r = 0
        one.ended = false
        one.waveformHold = false
        one.waveformResume = null
        one.censor = false
        one.censorLeft = 0
        one.censorResume = false
        one.ks = 0
        one.gon = false
        one.ka = 0
        this.noStems(one)
      } else if (d.unload) {
        if (!one) return
        one.buf = null
        one.bufR = null
        one.len = 0
        one.waveformHold = false
        one.waveformResume = null
        this.noStems(one)
        one.sq = -1
        one.sa = false
        one.pr = false
        one.rolling = false
        one.rollSlip = false
        one.censor = false
        one.censorLeft = 0
        one.censorResume = false
        one.ks = 0
        one.gon = false
        one.ka = 0
      } else if (d.stems) {
        let ok = false
        if (one && one.buf) {
          // Main thread already fitted the stems. Copying a full track on the
          // audio thread while the other voice is playing glitches iOS.
          const sv = d.stems.v
          const sd = d.stems.d
          if (sv && sd && sv.length === one.len && sd.length === one.len) {
            const svR = d.stems.vR
            const sdR = d.stems.dR
            let good = true
            if (one.bufR) {
              if (svR && svR.length !== one.len) good = false
              if (sdR && sdR.length !== one.len) good = false
            }
            if (good) {
              one.sv = sv
              one.sd = sd
              one.svR = one.bufR && svR && svR.length === one.len ? svR : null
              one.sdR = one.bufR && sdR && sdR.length === one.len ? sdR : null
              ok = true
            }
          }
        }
        this.port.postMessage({ stemsLoaded: true, voice: d.voice || 0, ok })
      } else if (d.stemGain) {
        if (!one || !one.sv || !one.sd) return
        one.tm = d.stemGain.m
        one.tv = d.stemGain.v
        one.td = d.stemGain.d
        one.st = true
      } else if (d.keyLock !== undefined) {
        if (one) one.kl = !!d.keyLock
      } else if (d.keyShift !== undefined) {
        if (one) {
          const next = Math.max(-12, Math.min(12, d.keyShift | 0))
          if (next !== one.ks) {
            one.ks = next
            one.gon = false
            one.ka = 0
          }
        }
      } else if (d.roll) {
        if (!one) return
        one.pr = !!d.roll.on
        if (d.roll.len > 0) one.pl = Math.max(0.002, d.roll.len)
        one.rs = true
        if (one.pr) one.bl = false
        if (one.rolling) {
          if (one.pr && !one.loop) one.rollSlip = !!one.slipOn || !!one.censor
          else if (one.fk === 2 && one.fon && !one.loop) one.rollSlip = true
        }
      } else if (d.barLoop) {
        if (!one || !one.len) return
        if (!d.barLoop.on) {
          one.bl = false
        } else {
          const bar = Math.max(0.05, d.barLoop.bar || 2) * one.sr
          const go = one.go * one.sr
          let ls = Math.floor((one.pos - go) / bar) * bar + go
          if (ls < 0) ls = Math.max(0, go)
          one.bls = ls
          one.bll = Math.max(bar, (d.barLoop.len || 0) * one.sr)
          one.bln = Math.max(0, (d.barLoop.times | 0) - 1)
          one.bl = one.bln > 0
          one.pr = false
        }
      } else if (d.slice) {
        if (!one || !one.len) return
        one.sq = Math.max(0, Math.min(7, d.slice.index | 0))
        one.sb = Math.max(0.05, d.slice.beat || 0.5)
        one.sdom = d.slice.domain === 2 || d.slice.domain === 8 || d.slice.domain === 16 ? d.slice.domain : 4
        one.sc = -1
      } else if (d.waveformHold) {
        if (one) {
          one.waveformHold = true
          one.waveformResume = null
          one.censor = false
          one.censorLeft = 0
          one.censorResume = false
        }
      } else if (d.scratchHold !== undefined) {
        if (one) one.scratchHold = !!d.scratchHold
      } else if (d.waveformRelease) {
        if (one && one.len && one.waveformHold) {
          const { seconds, rate } = d.waveformRelease
          if (seconds !== null) {
            one.sp = one.pos
            one.sn = 128
            one.sN = 0
            one.sf = 0
            one.pos = Math.max(0, Math.min(one.len - 1, seconds * one.sr))
            one.bg = one.pos
            one.ended = false
            one.sq = -1
            one.sa = false
            one.bl = false
            one.censor = false
            one.censorLeft = 0
            one.censorResume = false
            this.resetGrains(one)
          }
          // Resume at transport speed in the same worklet message as the
          // landing. A stale k-rate parameter must not nudge the new position.
          one.r = rate
          one.waveformResume = { rate, blocks: 3 }
          one.waveformHold = false
        }
      } else if (d.seek !== undefined) {
        for (let i = 0; i < this.nv; i++) {
          if (d.voice === undefined || d.voice === i) {
            const v = this.v[i]
            if (!v.len) continue
            v.pos = Math.max(0, Math.min(v.len - 1, d.seek * v.sr))
            v.bg = v.pos
            v.ended = false
            v.sq = -1
            v.sa = false
            v.bl = false
            v.censor = false
            v.censorLeft = 0
            v.censorResume = false
            this.resetGrains(v)
          }
        }
      } else if (d.skip !== undefined) {
        if (one && one.len) {
          one.pos = Math.max(0, Math.min(one.len - 1, one.pos + d.skip * one.sr))
          one.bg = one.pos
          one.ended = false
          one.sq = -1
          one.sa = false
          one.bl = false
          one.censor = false
          one.censorLeft = 0
          one.censorResume = false
          this.resetGrains(one)
        }
      } else if (d.fx) {
        for (let i = 0; i < this.nv; i++) {
          const v = this.v[i]
          v.fk = d.fx.kind
          v.fon = !!d.fx.on && (!d.fx.voices || !!d.fx.voices[i])
          v.fd = Math.max(0, Math.min(1, d.fx.depth))
          v.fl = Math.max(0.002, d.fx.steps[i] || d.fx.steps[0] || 0.5)
        }
      } else if (d.slip) {
        if (!one) return
        if (d.slip.on !== undefined) {
          const nextOn = !!d.slip.on
          // Pad rolls follow Slip live: turning it on starts a hidden head at
          // the audible loop, turning it off drops that head so release stays put.
          if (one.rolling && one.pr && !one.loop && nextOn !== one.slipOn && !one.censor) {
            one.rollSlip = nextOn
            one.slip = one.pos
          }
          one.slipOn = nextOn
        }
        if (d.slip.cruise !== undefined) one.cruise = d.slip.cruise
        if (d.slip.vinyl !== undefined) one.vinyl = !!d.slip.vinyl
        if (d.slip.divert !== undefined) {
          // A running censor already owns the hidden head. Starting divert
          // must not snap bg back to the reverse read head, and ending divert
          // must not jump pos onto bg until the censor beat finishes.
          if (d.slip.divert && !one.divert && !one.censor) one.bg = one.rolling ? one.slip : one.pos
          if (!d.slip.divert && one.divert && one.slipOn && !one.censor) {
            // back to the hidden playhead, declicked
            one.sp = one.pos
            one.sn = 128
            one.sN = 0
            one.sf = 0
            one.pos = one.bg
          }
          one.divert = !!d.slip.divert
        }
      } else if (d.censor) {
        if (!one || !one.len) return
        if (d.censor.on) {
          if (!one.censor) {
            if (one.rolling) {
              one.bg = one.slip
              one.rollSlip = true
            } else if (!(one.slipOn && one.divert)) one.bg = one.pos
          }
          one.censor = true
          one.censorResume = false
          if (d.censor.cruise !== undefined) one.cruise = d.censor.cruise
          one.censorLeft = this.censorSamples(one, d.censor.bpm, d.censor.grid, d.censor.dur, d.censor.beats)
          // Crossfade the outgoing forward head into reverse so the tap stays
          // audible and click-free. Snap reverse on this message so the tap is
          // heard immediately, without waiting for the main-thread rate to slew.
          if (one.r > 0.05) {
            one.sp = one.pos
            one.sf = one.r
            one.sN = 96
            one.sn = 96
          }
          one.r = -Math.abs(one.cruise)
          one.bl = false
        } else if (one.censor) {
          this.dropCensor(one, true)
        }
      } else if (d.double) {
        // Instant doubles: voice "to" takes voice "from" 's buffer, playhead and speed.
        const f = this.v[d.double.from]
        const t = this.v[d.double.to]
        if (f && t && f !== t && f.buf) {
          t.buf = f.buf
          t.bufR = f.bufR
          t.len = f.len
          t.sr = f.sr
          t.scale = f.scale
          t.loop = f.loop
          t.go = f.go
          t.pos = f.pos
          t.r = f.r
          t.ended = f.ended
          // A paused target can stay diverted after canceling its scratch.
          // Its hidden playhead must move with the copied record too.
          t.bg = f.pos
          const waveformWasActive = t.waveformHold || t.waveformResume !== null
          t.waveformHold = false
          t.waveformResume = waveformWasActive ? { rate: f.r, blocks: 3 } : null
          for (const k of ["sv", "sd", "svR", "sdR", "gm", "gv", "gd", "tm", "tv", "td", "st"]) t[k] = f[k]
          t.rolling = false
          t.rollSlip = false
          t.tn = 0
          t.sq = -1
          t.sa = false
          t.censor = false
          t.censorLeft = 0
          t.censorResume = false
          t.ks = f.ks
          t.gon = false
          t.ka = 0
        }
      }
    }
  }
  censorSamples(v, bpm, grid, fallbackDur, beats) {
    const cruise = Math.abs(v.cruise) || 1
    const step = v.sr / sampleRate
    const beatMul = typeof beats === "number" && beats > 0 ? beats : 1
    if (!(typeof bpm === "number" && bpm > 0) || !(step > 0) || !(cruise > 0)) {
      return Math.max(1, Math.round((fallbackDur || 0.5 * beatMul) * sampleRate))
    }
    const beatSec = (beatMul * 60) / bpm
    const go = typeof grid === "number" ? grid : v.go
    const posSec = v.bg / v.sr
    let phase = (posSec - go) % beatSec
    if (phase < 0) phase += beatSec
    let rem = beatSec - phase
    if (rem <= 1e-9) rem = beatSec
    if (rem < 0.5 * beatSec) rem += beatSec
    const targetBg = (posSec + rem) * v.sr
    const samples = (targetBg - v.bg) / (cruise * step)
    return Math.max(1, Math.round(samples))
  }
  dropCensor(v, rejoin) {
    if (!v.censor) return
    v.censor = false
    v.censorLeft = 0
    // Hold forward cruise until the main thread's rate parameter catches up.
    // params.rate is still reverse for a few blocks after censorDone.
    v.censorResume = true
    v.r = Math.abs(v.cruise)
    if (!rejoin || !v.len) return
    if (v.rolling) {
      v.slip = v.bg
      return
    }
    // Always rejoin the slip head when the flip censor ends. Leaving pos at
    // the reverse head while slip divert is set is what made tap-to-flip
    // reverse without slipping, including when the user's slip toggle is on.
    v.sp = v.pos
    v.sn = 128
    v.sN = v.sn
    v.sf = -Math.abs(v.cruise)
    v.pos = Math.max(0, Math.min(v.len - 1, v.bg))
    v.gon = false
    v.ka = 0
  }
  noStems(v) {
    v.sv = v.sd = v.svR = v.sdR = null
    v.gm = v.tm = 1
    v.gv = v.gd = v.tv = v.td = 0
    v.st = false
  }
  at(v, i, ch) {
    const n = v.len
    if (v.rolling) {
      const { ll, le } = this.rollWindow(v)
      if (i >= le || i < v.ls) {
        const rel = i - v.ls
        i = v.ls + ((rel % ll) + ll) % ll
      }
    } else if (v.bl && v.bll > 0) {
      const ll = v.bll
      const le = v.bls + ll
      if (i >= le || i < v.bls) {
        const rel = i - v.bls
        i = v.bls + ((rel % ll) + ll) % ll
      }
      if (i < 0) i = 0
      else if (i >= n) i = n - 1
    } else if (v.loop) {
      i = ((i % n) + n) % n
    } else if (i < 0 || i >= n) {
      return 0
    }
    const buf = ch && v.bufR ? v.bufR : v.buf
    if (!v.st || !v.sv || !v.sd) return buf[i] * v.scale
    const svBuf = ch && v.svR ? v.svR : v.sv
    const sdBuf = ch && v.sdR ? v.sdR : v.sd
    const sv = svBuf[i]
    const sd = sdBuf[i]
    if (sv === undefined || sd === undefined) return buf[i] * v.scale
    return (buf[i] * v.gm + sv * v.gv + sd * v.gd) * v.scale
  }
  monoAt(v, i) {
    const l = this.at(v, i, 0)
    if (!v.bufR) return l
    return (l + this.at(v, i, 1)) * 0.5
  }
  cubic(v, p, ch) {
    const i0 = Math.floor(p)
    const f = p - i0
    const y0 = this.at(v, i0 - 1, ch)
    const y1 = this.at(v, i0, ch)
    const y2 = this.at(v, i0 + 1, ch)
    const y3 = this.at(v, i0 + 2, ch)
    const c1 = 0.5 * (y2 - y0)
    const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3
    const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2)
    return ((c3 * f + c2) * f + c1) * f + y1
  }
  rollWindow(v) {
    const pad = v.pr && !v.loop
    const rollLen = pad ? v.pl : v.fl
    const ll = Math.max(32, Math.floor(Math.min(rollLen * v.sr, v.len - 2 - v.ls)))
    return { ll, le: v.ls + ll }
  }
  wrapRoll(v, p) {
    if (v.rolling) {
      const { ll, le } = this.rollWindow(v)
      if (p >= le) return v.ls + ((p - le) % ll)
      if (p < v.ls) return le - ((v.ls - p) % ll)
      return p
    }
    if (v.bl && v.bll > 0) {
      const ll = v.bll
      const le = v.bls + ll
      if (p >= le) return v.bls + ((p - le) % ll)
      if (p < v.bls) return le - ((v.bls - p) % ll)
      return p
    }
    if (v.loop && v.len > 0) {
      const n = v.len
      return ((p % n) + n) % n
    }
    return p
  }
  resetGrains(v) {
    v.gon = false
    v.ka = 0
  }
  shiftGrains(v, delta) {
    v.gp[0] = this.wrapRoll(v, v.gp[0] + delta)
    v.gp[1] = this.wrapRoll(v, v.gp[1] + delta)
  }
  // Key lock (master tempo): WSOLA time stretch straight from the buffer. Two
  // Hann grains, 120 ms long, overlap by half; each reads at the track's own
  // speed (so its own pitch) while the playhead moves at the deck's rate, and
  // every 60 ms a new grain starts where the playhead will be at its middle,
  // nudged (up to 12 ms) to the spot that best continues the grain before it.
  // Reading the buffer directly needs no look-ahead, so there is no latency:
  // what you hear stays on the playhead (and so on the beat grid), and the
  // stems ride along because every read goes through at().
  klSeek(v, cand, ref) {
    // Search +/-12 ms around the candidate for the spot that best continues
    // the reference grain: normalised cross-correlation over a 12 ms window
    // taken every 2nd sample. Both stretches are read into flat arrays once
    // (no per-tap at() calls), the energy is a running sum, and the coarse
    // pass steps 3 samples before a fine pass, so a hop costs ~40k
    // multiply-adds instead of ~200k function calls: no audio-thread spike.
    const S = Math.round(v.sr * 0.012)
    const m = Math.min(256, Math.round(v.sr * 0.006))
    const base = Math.round(cand)
    const ri = Math.floor(ref)
    const span = 2 * S + 2 * m + 2
    if (!this.kr || this.kr.length < m) this.kr = new Float32Array(m)
    if (!this.kc || this.kc.length < span) this.kc = new Float32Array(span)
    const rs = this.kr
    const cs = this.kc
    for (let j = 0; j < m; j++) rs[j] = this.monoAt(v, ri + 2 * j)
    const o = base - S
    for (let j = 0; j < span; j++) cs[j] = this.monoAt(v, o + j)
    const score = (k) => {
      let c = 0
      let e = 1e-9
      for (let j = 0; j < m; j++) {
        const x = cs[k + 2 * j]
        c += x * rs[j]
        e += x * x
      }
      return c / Math.sqrt(e)
    }
    let best = S
    let bs = -Infinity
    for (let k = 0; k <= 2 * S; k += 3) {
      const sc = score(k)
      if (sc > bs) {
        bs = sc
        best = k
      }
    }
    const c0 = best
    for (let k = Math.max(0, c0 - 2); k <= Math.min(2 * S, c0 + 2); k++) {
      if (k === c0) continue
      const sc = score(k)
      if (sc > bs) {
        bs = sc
        best = k
      }
    }
    // keep the reference grain's fraction, so a steady tone lines up exactly
    return o + best + (ref - ri)
  }
  klNext(v, p, r, step) {
    const N = 2 * Math.round(v.sr * 0.06)
    const H = N / 2
    // Grain read ratio: key lock holds the track pitch (then key shift);
    // vinyl follows the platter, then key shift. Tempo stays on the playhead.
    const OCT = 6 + 6
    const kr = v.ks ? Math.pow(2, v.ks / OCT) : 1
    const pr = v.kl ? kr : r * kr
    const gstep = pr * step
    if (!v.gon) {
      v.gon = true
      v.gp[0] = p
      v.ga[0] = H
      v.ga[1] = N
      v.gn = 0
    }
    const g = v.gn
    if (v.ga[g] >= H) {
      const o = 1 - g
      const lead = v.ga[g] - H
      const cand = this.wrapRoll(v, p + (r - pr) * H)
      // Near 1x with no key shift (the fader back at 0, or crossing it) grains
      // start right on the playhead, no search: two hops later the stretch is
      // sample for sample the plain signal, so handing back has nothing to cancel.
      if (Math.abs(r - 1) < 0.002 && Math.abs(pr - 1) < 0.002) {
        v.gp[o] = cand
        v.ka++
      } else {
        v.gp[o] = this.wrapRoll(v, this.klSeek(v, cand, v.gp[g]) + lead)
        v.ka = 0
      }
      v.ga[o] = lead
      v.gn = o
    }
    let outL = 0
    let outR = 0
    const right = v.bufR ? 1 : 0
    for (let k = 0; k < 2; k++) {
      const a = v.ga[k]
      if (a >= N) continue
      const w = 0.5 - 0.5 * Math.cos((6.283185307179586 * a) / N)
      const gp = this.wrapRoll(v, v.gp[k])
      outL += w * this.cubic(v, gp, 0)
      outR += w * this.cubic(v, gp, right)
      const nextGp = v.gp[k] + gstep
      v.gp[k] = this.wrapRoll(v, nextGp)
      if (v.rolling && Math.abs(v.gp[k] - nextGp) > 1) v.tn = Math.max(v.tn, Math.max(16, Math.round(sampleRate * 0.003)))
      v.ga[k] = a + step
    }
    this.kL = outL
    this.kR = outR
  }
  render(v, vi, target, L, R, paramRate) {
    const n = L.length
    const resume = v.waveformResume
    if (resume) {
      if (Math.abs(target - resume.rate) < 1e-4) {
        v.waveformResume = null
      } else {
        target = resume.rate
        if (--resume.blocks === 0) v.waveformResume = null
      }
    }
    let tgt = target
    const scratching = v.waveformHold || v.scratchHold
    const k = 1 - Math.exp(-1 / (sampleRate * (scratching ? 0.0025 : 0.006)))
    const kg = 1 - Math.exp(-1 / (sampleRate * 0.0015)) // gate ramp, a few ms
    const kk = 1 - Math.exp(-1 / (sampleRate * (scratching ? 0.003 : 0.008))) // key lock blend in and out
    const fade = Math.max(16, Math.round(sampleRate * 0.003)) // declick for loop jumps
    const step = v.sr / sampleRate
    const len = v.len
    // Roll: loop the slice that starts where it was engaged. Beat FX roll
    // always keeps a hidden slip head and rejoins it on release. Pad rolls
    // follow the deck Slip toggle: Slip off continues from the audible
    // playhead, Slip on rejoins the hidden head.
    // Roll pads (pr) snap the loop start down to the beat grid (from the
    // first downbeat) so the roll stays in time.
    const pad = v.pr && !v.loop
    const want = (v.fk === 2 && v.fon && !v.loop) || pad
    const go = v.go * v.sr
    const snap = () => {
      const g = Math.max(32, v.pl * v.sr)
      return Math.max(0, Math.floor((v.pos - go) / g) * g + go)
    }
    if (want && !v.rolling) {
      v.rolling = true
      v.ls = pad ? snap() : v.pos
      v.slip = v.pos
      v.rollSlip = pad ? !!v.slipOn || !!v.censor : true
      v.tn = 0
      v.rs = false
    } else if (!want && v.rolling) {
      const jumped = v.rollSlip && Math.abs(v.slip - v.pos) > 1
      v.rolling = false
      v.rollSlip = false
      if (jumped) {
        v.tp = v.pos
        v.tn = fade
        v.pos = Math.max(0, Math.min(len - 1, v.slip))
        // Playhead jumps back to the slip head: restart key-lock grains there.
        this.resetGrains(v)
      }
    } else if (v.rolling) {
      if (v.censor) v.rollSlip = true
      else if (!pad && v.fk === 2 && v.fon && !v.loop) v.rollSlip = true
    }
    if (v.rs) {
      // pad pressed or its size changed while rolling: keep the loop on the grid
      if (v.rolling && pad) v.ls = snap()
      v.rs = false
    }
    const rollLen = pad ? v.pl : v.fl
    if (v.rolling) {
      const { le } = this.rollWindow(v)
      if (v.pos >= le || v.pos < v.ls) {
        v.tp = v.pos
        v.tn = fade
        const wrapped = this.wrapRoll(v, v.pos)
        const delta = wrapped - v.pos
        v.pos = wrapped
        this.shiftGrains(v, delta)
      }
    }
    const sliceLen = Math.max(32, (v.sb * v.sdom / 8) * v.sr)
    const gating = v.fk === 1 && v.fon
    const gdepth = v.fd
    const gstep = v.fl * v.sr
    for (let i = 0; i < n; i++) {
      if (v.censor) tgt = -Math.abs(v.cruise)
      else if (v.censorResume) {
        if (paramRate < 0) tgt = Math.abs(v.cruise)
        else {
          v.censorResume = false
          tgt = paramRate
        }
      } else if (!v.waveformResume) tgt = paramRate
      v.r += (tgt - v.r) * k
      if (v.st) {
        // stem gains glide (no clicks); every read below (main, slip, declick) uses them
        v.gm += (v.tm - v.gm) * k
        v.gv += (v.tv - v.gv) * k
        v.gd += (v.td - v.gd) * k
        if (v.tm === 1 && v.tv === 0 && v.td === 0 && Math.abs(v.gm - 1) + Math.abs(v.gv) + Math.abs(v.gd) < 1e-4) {
          v.gm = 1
          v.gv = v.gd = 0
          v.st = false
        }
      }
      let r = v.r
      let adv = r * step
      let p = v.pos + adv
      if (v.rolling) {
        if (v.rollSlip) {
          v.slip += v.censor ? v.cruise * step : adv
          if (v.slip > len - 1) v.slip = len - 1
          else if (v.slip < 0) v.slip = 0
        }
        const ll = Math.max(32, Math.min(rollLen * v.sr, len - 2 - v.ls))
        const le = v.ls + ll
        if (p >= le) {
          v.tp = p
          v.tn = fade
          const wrapped = v.ls + ((p - le) % ll)
          const delta = wrapped - p
          p = wrapped
          this.shiftGrains(v, delta)
        } else if (p < v.ls) {
          v.tp = p
          v.tn = fade
          const wrapped = le - ((v.ls - p) % ll)
          const delta = wrapped - p
          p = wrapped
          this.shiftGrains(v, delta)
        }
        if (!v.rollSlip) v.slip = p
      } else if (v.bl) {
        const le = v.bls + v.bll
        if (p >= le) {
          if (v.bln > 0) {
            v.tp = p
            v.tn = fade
            const wrapped = v.bls + ((p - le) % v.bll)
            const delta = wrapped - p
            p = wrapped
            this.shiftGrains(v, delta)
            v.bln--
          } else {
            v.bl = false
          }
        }
      } else if (v.loop) {
        if (p >= len) {
          const wrapped = p - len
          const delta = wrapped - p
          p = wrapped
          this.shiftGrains(v, delta)
        } else if (p < 0) {
          const wrapped = p + len
          const delta = wrapped - p
          p = wrapped
          this.shiftGrains(v, delta)
        }
      } else if (p >= len - 1) {
        p = len - 1
        // Reaching the tail under a waveform pointer is not a completed
        // track: the DJ can still pull that same audio back into the mix.
        if (!v.ended && !v.waveformHold && tgt > 0) {
          v.ended = true
          this.port.postMessage({ ended: true, voice: vi })
        }
      } else if (p < 0) {
        p = 0
      }
      // Slice pads: a queued slice starts at the next slice line (an eighth of
      // the domain) so it stays on the grid; the timeline head keeps running
      // and the deck rejoins it at the end of the domain.
      if (!v.rolling && !v.loop && (v.sq >= 0 || v.sa)) {
        if (v.sa) {
          v.sh += v.censor ? v.cruise * step : adv
          if (v.sh >= v.se || v.sh < 0) {
            v.tp = p
            v.tn = fade
            p = Math.max(0, Math.min(len - 1, v.sh))
            v.sa = false
            this.resetGrains(v)
          }
        }
        if (v.sq >= 0) {
          const head = v.sa ? v.sh : p
          const cell = Math.floor((head - go) / sliceLen)
          if (v.sc >= 0 && cell !== v.sc) {
            const barLen = sliceLen * 8
            const barStart = Math.floor((head - go) / barLen) * barLen + go
            v.tp = p
            v.tn = fade
            if (!v.sa) {
              v.sa = true
              v.sh = head
            }
            v.se = barStart + barLen
            p = Math.max(0, Math.min(len - 1, barStart + v.sq * sliceLen + (head - go - cell * sliceLen)))
            v.sq = -1
            this.resetGrains(v)
          }
          v.sc = cell
        }
      }
      v.pos = p
      if (((v.slipOn && v.divert) || v.censor) && !v.rolling) {
        v.bg += v.cruise * step
        if (v.loop) {
          if (v.bg > len - 1) v.bg -= len
          else if (v.bg < 0) v.bg += len
        } else v.bg = Math.max(0, Math.min(len - 1, v.bg))
      } else if (!v.rolling) {
        v.bg = v.sa ? v.sh : p
      }
      if (v.censor) {
        if (v.censorLeft > 0) v.censorLeft--
        if (v.censorLeft <= 0) {
          this.dropCensor(v, true)
          tgt = Math.abs(v.cruise)
          v.r = tgt
          r = tgt
          adv = r * step
          p = v.pos
          this.port.postMessage({ censorDone: true, voice: vi })
        }
      }
      // Key lock while the deck cruises off its own speed. Rolls, slices,
      // bar loops and the looping platter keep key lock so a pitched or
      // shifted deck does not snap back to the original key. Vinyl brake,
      // spin-up and a held scratch still use the plain needle.
      // Back at 1x it lets go only once its grains sit on the playhead.
      // A key shift always stretches: tempo stays on the grid, pitch moves
      // by the dial even when key lock is off.
      const shifted = (v.ks | 0) !== 0
      const klOk = (v.kl || shifted) && !v.vinyl && !scratching && r > 0.45 && r < 2
      const kwant = klOk && (shifted || Math.abs(r - 1) > 5e-4 || (v.gon && v.ka < 3)) ? 1 : 0
      v.kw += (kwant - v.kw) * kk
      if (kwant === 1 && v.kw > 0.9995) v.kw = 1
      const right = v.bufR ? 1 : 0
      let sL = 0
      let sR = 0
      if (v.kw < 1 || v.sn > 0 || v.tn > 0) {
        sL = this.cubic(v, p, 0)
        sR = this.cubic(v, p, right)
      }
      if (v.sn > 0 && v.sN > 0) {
        v.sp += v.sf * step
        const w2 = v.sn / v.sN
        const sp = Math.max(0, Math.min(len - 1, v.sp))
        sL = sL * (1 - w2) + this.cubic(v, sp, 0) * w2
        sR = sR * (1 - w2) + this.cubic(v, sp, right) * w2
        v.sn--
        if (v.sn <= 0) {
          v.sN = 0
          v.sf = 0
        }
      }
      if (v.sn > 0 && !(v.sN > 0)) {
        v.sp += adv
        const w2 = v.sn / 128
        const sp = Math.max(0, Math.min(len - 1, v.sp))
        sL = sL * (1 - w2) + this.cubic(v, sp, 0) * w2
        sR = sR * (1 - w2) + this.cubic(v, sp, right) * w2
        v.sn--
      }
      if (kwant === 0 && v.kw < 1e-3) {
        v.kw = 0
        v.gon = false
        v.ka = 0
      } else if (v.kw === 1) {
        this.klNext(v, p, r, step)
        sL = this.kL
        sR = this.kR
      } else {
        this.klNext(v, p, r, step)
        sL += (this.kL - sL) * v.kw
        sR += (this.kR - sR) * v.kw
      }
      // Declick after key lock so a wrap or release cannot overwrite the fade.
      // While key lock is up, fade from the last sample: cubic of the old
      // playhead would be at needle pitch and chirp for a few milliseconds.
      if (v.tn > 0) {
        const w = v.tn / fade
        if (v.kw >= 0.5) {
          sL = v.lo * w + sL * (1 - w)
          sR = v.loR * w + sR * (1 - w)
        } else {
          v.tp += adv
          const tp = Math.max(0, Math.min(len - 1, v.tp))
          sL = sL * (1 - w) + this.cubic(v, tp, 0) * w
          sR = sR * (1 - w) + this.cubic(v, tp, right) * w
        }
        v.tn--
      }
      // Trans: on for the first half of every step, phase-locked to the
      // playhead (on the beat grid, from the first downbeat).
      let gt = 1
      if (gating) {
        const ph = (p - go) / gstep
        gt = ph - Math.floor(ph) < 0.5 ? 1 : 1 - gdepth
      }
      v.gg += (gt - v.gg) * kg
      sL *= v.gg
      sR *= v.gg
      const a = Math.abs(r) * 8
      // Censor holds cruise, so the standstill fade must not dip the reverse.
      // Spin-up is rising from rest: keep it audible so the vinyl pitch climb
      // is not gated away. Spin-down still fades as the platter nears a stop.
      const rising = v.vinyl || tgt > v.r
      const fadeR = v.censor || v.censorResume || rising || a >= 1 ? 1 : a
      sL *= fadeR
      sR *= fadeR
      v.lo = sL
      v.loR = sR
      L[i] = sL
      if (R !== L) R[i] = sR
    }
  }
  process(_inputs, outputs, params) {
    let any = false
    for (let vi = 0; vi < this.nv; vi++) {
      const out = outputs[vi]
      if (!out || !out[0]) continue
      const L = out[0]
      const R = out[1] || L
      const v = this.v[vi]
      if (!v.buf) {
        L.fill(0)
        if (R !== L) R.fill(0)
        continue
      }
      any = true
      const pair = this.pairRates
      const paramRate = pair ? (vi === 0 ? pair.a : pair.b) : vi === 0 ? params.rate[0] : params.rateB[0]
      const target = v.censor ? -Math.abs(v.cruise) : v.censorResume && paramRate < 0 ? Math.abs(v.cruise) : paramRate
      this.render(v, vi, target, L, R, paramRate)
    }
    if (any && ++this.blocks % 8 === 0) {
      this.port.postMessage({
        t: this.v.map((v) => (v.buf ? v.pos / v.sr : 0)),
        r: this.v.map((v) => (v.buf && v.rolling && v.rollSlip ? (v.slip - v.pos) / v.sr : v.buf && (v.censor || (v.slipOn && v.divert)) ? (v.bg - v.pos) / v.sr : 0)),
        // The remaining repeat count belongs to the audio clock, not a timer.
        b: this.v.map((v) => (v.buf && v.bl ? v.bln : null))
      })
    }
    return true
  }
}
registerProcessor("deck", Deck)
`

const SYNTH_SR = 22050

const LOOP_SECONDS = 360 / DEG_PER_SEC_AT_1X // 1.8

// A formant "vowel": sum of three resonators driven by a glottal pulse train.
const makeVowel = (
  out: Float32Array,
  start: number,
  dur: number,
  f0From: number,
  f0To: number,
  formants: ReadonlyArray<readonly [number, number, number]>,
  amp: number
) => {
  const sr = SYNTH_SR
  const n = Math.floor(dur * sr)
  const states = formants.map(([f, bw]) => {
    const r = Math.exp((-Math.PI * bw) / sr)
    return { a1: 2 * r * Math.cos((2 * Math.PI * f) / sr), a2: -r * r, g: 1 - r, w: 0, y1: 0, y2: 0 }
  })
  let phase = 0
  let prev = 0
  const s0 = Math.floor(start * sr)
  for (let i = 0; i < n; i++) {
    const t = i / n
    const f0 = f0From + (f0To - f0From) * t + Math.sin(i / sr * 38) * 2.2
    phase += f0 / sr
    if (phase >= 1) phase -= 1
    // Rosenberg-style glottal pulse, then differentiate (lip radiation).
    const g =
      phase < 0.4
        ? 0.5 * (1 - Math.cos((Math.PI * phase) / 0.4))
        : phase < 0.5
          ? Math.cos((Math.PI * (phase - 0.4)) / 0.2)
          : 0
    const src = (g - prev) * 8
    prev = g
    let y = 0
    for (let k = 0; k < states.length; k++) {
      const s = states[k]
      const v = s.g * src + s.a1 * s.y1 + s.a2 * s.y2
      s.y2 = s.y1
      s.y1 = v
      y += v * formants[k][2]
    }
    const env = Math.min(1, i / (0.02 * sr)) * Math.min(1, (n - i) / (0.09 * sr))
    const j = (s0 + i) % out.length
    out[j] += y * env * amp
  }
}

const makeLoop = (): Float32Array => {
  const sr = SYNTH_SR
  const n = Math.round(LOOP_SECONDS * sr)
  const out = new Float32Array(n)
  // Quiet bed: integer cycles per loop so the seam is seamless.
  const tones: ReadonlyArray<readonly [number, number]> = [
    [99 / LOOP_SECONDS, 0.1],
    [198 / LOOP_SECONDS, 0.05],
    [396 / LOOP_SECONDS, 0.035],
    [472 / LOOP_SECONDS, 0.025],
    [593 / LOOP_SECONDS, 0.022]
  ]
  for (let i = 0; i < n; i++) {
    const t = i / sr
    let v = 0
    for (const [f, a] of tones) v += Math.sin(2 * Math.PI * f * t) * a
    out[i] = v
  }
  // Kicks at 0 and half way, closed hats at the quarter marks.
  const kick = (at: number) => {
    const m = Math.floor(0.22 * sr)
    let ph = 0
    for (let i = 0; i < m; i++) {
      const t = i / sr
      ph += (45 + 90 * Math.exp(-t * 28)) / sr
      out[(Math.floor(at * sr) + i) % n] += Math.sin(2 * Math.PI * ph) * Math.exp(-t * 13) * 0.55
    }
  }
  const hat = (at: number) => {
    const m = Math.floor(0.045 * sr)
    let last = 0
    for (let i = 0; i < m; i++) {
      const w = Math.random() * 2 - 1
      const hp = w - last
      last = w
      out[(Math.floor(at * sr) + i) % n] += hp * Math.exp(-i / (0.012 * sr)) * 0.16
    }
  }
  kick(0)
  kick(LOOP_SECONDS / 2)
  hat(LOOP_SECONDS / 4)
  hat((LOOP_SECONDS * 3) / 4)
  // The stabs: a falling "ahh" and a lower "ohh".
  makeVowel(out, 0.02, 0.55, 168, 118, [[730, 80, 1], [1090, 90, 0.55], [2440, 120, 0.3]], 0.2)
  makeVowel(out, 0.93, 0.5, 112, 92, [[570, 80, 1], [840, 90, 0.5], [2410, 120, 0.25]], 0.2)
  let peak = 0
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]))
  const norm = peak > 0 ? 0.8 / peak : 1
  for (let i = 0; i < n; i++) out[i] *= norm
  return out
}

// Surface noise: soft hiss with sparse crackle pops, loopable.
const makeNoise = (ctx: BaseAudioContext): AudioBuffer => {
  const sr = SYNTH_SR
  const n = sr * 2
  const buf = ctx.createBuffer(1, n, sr)
  const d = buf.getChannelData(0)
  let b0 = 0
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1
    b0 = 0.97 * b0 + 0.03 * w
    d[i] = (w - b0) * 0.25
    if (Math.random() < 0.0006) d[i] += (Math.random() * 2 - 1) * 0.9
  }
  return buf
}

export type DeckId = "a" | "b"
export type FxType = "reverb" | "flanger" | "trans" | "roll" | "filter"

// FX step limits. Shortest flanger LFO period 1/16 s (16 Hz): at 1/32 beat and
// a high tempo the raw step is a few ms, which would turn the sweep into a
// buzzy ring-mod. Longest 64 s, so 32 beats is a slow sweep even at low tempos.
// Reverb decay 0.12 s to 32 s (a 32 s stereo impulse is about 12 MB at 48 kHz).
const FX_LFO_MIN_PERIOD = 1 / 16
const FX_LFO_MAX_PERIOD = 64
const FX_REVERB_MIN_RT60 = 0.12
const FX_REVERB_MAX_RT60 = 32

/** Skip tiny RT60 nudges so XY drags do not rebuild the convolver every frame. */
export const reverbRebuildNeeded = (prev: number, next: number) =>
  !prev || Math.abs(next - prev) >= Math.max(0.05, prev * 0.08)

// Reverb impulse: stereo noise with an exponential decay that falls 60 dB over
// rt60 seconds, darkening as it decays, with a short fade-in. Made in code.
const makeImpulse = (ctx: BaseAudioContext, rt60: number): AudioBuffer => {
  const sr = ctx.sampleRate
  const n = Math.max(1, Math.floor(rt60 * sr))
  const buf = ctx.createBuffer(2, n, sr)
  const k = 6.907755 / rt60 // ln(1000): -60 dB at rt60
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c)
    let lp = 0
    let energy = 0
    for (let i = 0; i < n; i++) {
      const t = i / sr
      const w = Math.random() * 2 - 1
      // One-pole lowpass whose cutoff falls over the tail.
      const a = 0.15 + 0.8 * Math.min(1, t / rt60)
      lp += (w - lp) * (1 - a)
      const env = Math.exp(-k * t) * Math.min(1, t / 0.008)
      const v = lp * env
      d[i] = v
      energy += v * v
    }
    const g = energy > 0 ? 0.6 / Math.sqrt(energy) : 0
    for (let i = 0; i < n; i++) d[i] *= g
  }
  return buf
}

export type Engine = {
  ctx: AudioContext
  setEnabled(on: boolean): void
  /** Feed one platter frame. omega in deg/s. */
  frame(f: { omega: number; held: boolean; driven: boolean; dt: number }, deck?: DeckId): void
  /** Hold rate publishes so both decks can land on one AudioContext time. */
  beginRateBatch(): void
  /** Publish both deck rates together at the current AudioContext time. */
  endRateBatch(): void
  blip(): void
  /** A track is loaded on this deck (either deck when omitted). */
  hasTrack(deck?: DeckId): boolean
  /** Load Int16 PCM onto one deck, cued at 0. samplesR is the right plane when the decode is stereo. grid = first downbeat in seconds. */
  loadTrack(deck: DeckId, samples: Int16Array, sampleRate: number, grid?: number, samplesR?: Int16Array | null): void
  /** Auto gain for the deck's track in dB (0 = as is), glided over ~50 ms. */
  setTrackGain(deck: DeckId, db: number): void
  /** Manual channel trim in dB, after auto gain and before the up-fader. */
  setChannelTrim(deck: DeckId, db: number): void
  /** Vocals and drums stems for the deck's loaded track (same length and rate). */
  loadStems(deck: DeckId, vocals: Int16Array, drums: Int16Array, vocalsR?: Int16Array | null, drumsR?: Int16Array | null): Promise<boolean>
  /** Stem mix: mix * m + vocals * v + drums * d, glided on the audio thread. */
  setStemGains(deck: DeckId, g: { m: number; v: number; d: number }): void
  /** Per-deck echo, sent after the channel fader and returned after the
   * crossfader, so its tail rings on when the deck is cut. send 0 = off. */
  setEcho(deck: DeckId, e: { send: number; seconds: number; feedback: number }): void
  unloadTrack(deck: DeckId): void
  /** Seek one deck. */
  seekTrack(seconds: number, deck: DeckId): void
  beginWaveformHold(deck: DeckId): void
  releaseWaveformHold(deck: DeckId, seconds: number | null, rate: number): void
  /** Jump a deck's playhead by seconds (negative = back). */
  skip(deck: DeckId, seconds: number): void
  /** Instant doubles: deck "to" takes deck "from" 's track, playhead and
   * speed, sample exact (the decoded track is shared, not copied). */
  double(from: DeckId, to: DeckId): void
  /** Master FX after the crossfader. wet 0..1 (0 = bypass); seconds = step
   * length in time (beats x 60 / tempo): reverb decay (RT60) or flanger LFO period.
   * Clamped so the extremes stay musical: flanger period 1/16 s to 64 s (LFO
   * 0.0156 to 16 Hz), reverb RT60 0.12 s to 32 s. */
  setFx(fx: {
    type: FxType
    wet: number
    seconds: number
    /** trans / roll: step length in track time per deck (beats x 60 / that deck's BPM). */
    steps: { a: number; b: number }
    /** filter: knob position -1 (low-pass side) .. 1 (high-pass side), 0 = band-pass. */
    pos: number
    /** filter: sweep the cutoff with a beat-synced LFO (period = seconds). */
    wobble: boolean
    /** flanger modulation depth, 0..1 (0.5 is the default sweep). */
    depth?: number
    /** Which decks the effect is on (both when omitted). */
    decks?: { a: boolean; b: boolean }
  }): void
  /** Key lock (master tempo) per deck: tempo changes keep the track's pitch. */
  setKeyLock(deck: DeckId, on: boolean): void
  /** Per-deck key shift in semitones, -12..+12. Tempo stays on the beat grid. */
  setKeyShift(deck: DeckId, semitones: number): void
  /** Roll pad: hold a loop of `seconds` (track time) that starts on the beat
   * grid. Slip off continues from the audible playhead on release; Slip on
   * rejoins the hidden timeline. Call again while held to change the size. */
  roll(deck: DeckId, on: boolean, seconds: number): void
  /** Counted bar loop: repeat the bar-aligned region of seconds so it is
   * heard times times, then continue forward out of the loop (not slip). */
  loopBars(deck: DeckId, on: boolean, seconds: number, barSeconds: number, times: number): void
  /** Counted repeats left, or null when the worklet reports no active bar loop. */
  barLoopRepeats(deck: DeckId): number | null
  /** Slice pad: at the next slice line (an eighth of the domain) jump to
   * slice `index` (0..7) of the current domain; the deck rejoins the timeline
   * at the end of the domain. beatSeconds = 60 / BPM in track time.
   * domainBeats is 2, 4, 8 or 16 (default 4). */
  slice(deck: DeckId, index: number, beatSeconds: number, domainBeats?: number): void
  /** Channel up-fader (volume before the crossfader), 0..1. */
  setVolume(deck: DeckId, v: number): void
  /** Silence or restore a deck at the channel gain without moving its fader.
   * fadeS is the linear ramp length; 0.066 s is the mixer chip mute. */
  setMute(deck: DeckId, on: boolean, fadeS?: number): void
  /** Channel filter knob -1 (low-pass sweep) .. 0 (off) .. 1 (high-pass sweep). */
  setChannelFilter(deck: DeckId, k: number): void
  /** While the page is hidden (no animation frames), hold or ramp the deck
   * rates on the audio clock. Frames take over again by themselves. */
  /** Slip mode per deck: on, whether the audible playhead is being diverted
   * (scratch, hold, brake or pause) and the cruise rate of the hidden one. */
  setSlip(deck: DeckId, s: { on?: boolean; divert?: boolean; cruise?: number; vinyl?: boolean }): void
  /** Reverse the audible head while the slip head cruises, then rejoin on the selected beat step. */
  censor(deck: DeckId, c: { on: boolean; dur?: number; cruise?: number; bpm?: number; grid?: number; beats?: number }): void
  onCensorDone(cb: (deck: DeckId) => void): void
  driveRates(a: number, b: number, tau: number): void
  /** iOS background: send the output through a media element instead of
   * straight to the speakers (only when a stream destination was given). */
  setBackgroundRoute(on: boolean): void
  /** Tap the master mix (post crossfader, FX and master gain) as a MediaStream
   * for recording. Calling again returns the same stream; releaseTap disconnects it. */
  tapMaster(): MediaStream
  releaseTap(): void
  /** Connect a node to the same point tapMaster records (the post-limiter
   * master bus). Used by the recorder's raw PCM capture. */
  connectMasterTap(node: AudioNode): void
  disconnectMasterTap(node: AudioNode): void
  /** Crossfader, 0 = all A, 0.5 = both decks open, 1 = all B. */
  setXfade(x: number): void
  xfadeGains(): { a: number; b: number }
  /** What each deck contributes to the output: crossfader gain x up-fader level. */
  mixLevels(): { a: number; b: number }
  /** Raw crossfader position and per-channel gain before the audio crossfader. */
  visualMixer(): { position: number; channels: { a: number; b: number } }
  /** Per-deck scope tap: the deck's signal after its filter, up-fader and
   * crossfader gain, before the shared master FX. Null until created once. */
  scopeAnalyser(deck: DeckId): AnalyserNode
  /** Channel meter tap after the up-fader and before the crossfader, so a
   * cut deck still shows its own level. Listen-only. */
  channelAnalyser(deck: DeckId): AnalyserNode
  /** Master tap after the limiter. Listen-only: nothing downstream reads it,
   * so playback, recording and the iOS background route stay untouched. */
  masterAnalyser(): AnalyserNode
  /** Master DJ filter after the master gain and before the limiter.
   * x -1 low-pass .. 0 bypass .. 1 high-pass; y 0 gentle .. 1 resonant. */
  setMasterFilter(x: number, y: number): void
  masterFilter(): { x: number; y: number }
  /** Color stage between the master XY filter and the limiter. Default on. */
  setMasterColor(on: boolean): void
  masterColor(): boolean
  /** Hidden color model. Default lem. Crossfades without a click. */
  setMasterColorModel(model: ColorModel): void
  masterColorModel(): ColorModel
  /** A deck reached the end of its track while playing. */
  onTrackEnded(cb: (deck: DeckId) => void): void
  trackTime(deck?: DeckId): number
  /** Where the deck will be on its timeline: trackTime, or during a slipping
   * roll, slip divert, or flip censor the hidden playhead it rejoins. */
  timelineTime(deck?: DeckId): number
  trackDuration(deck?: DeckId): number
  destroy(): void
}

export const createEngine = async (
  ctx: AudioContext,
  opts: { bgDest?: MediaStreamAudioDestinationNode | null } = {}
): Promise<Engine> => {
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }))
  try {
    await ctx.audioWorklet.addModule(url)
  } finally {
    URL.revokeObjectURL(url)
  }

  const scratch = new AudioWorkletNode(ctx, "deck", { numberOfInputs: 0, outputChannelCount: [2] })
  // One node, two voices (deck A and deck B), each with its own track.
  const track = new AudioWorkletNode(ctx, "deck", {
    numberOfInputs: 0,
    numberOfOutputs: 2,
    outputChannelCount: [2, 2],
    processorOptions: { voices: 2 }
  })
  const scratchGain = ctx.createGain()
  const gainA = ctx.createGain()
  const gainB = ctx.createGain()
  scratchGain.gain.value = 0
  gainA.gain.value = 0
  gainB.gain.value = 0
  scratch.connect(scratchGain)
  // Channel strip per deck: filter (high-pass then low-pass, both wide open
  // at the centre) -> auto gain -> channel trim -> up-fader -> crossfader gain.
  const strip = (out: number, xfade: GainNode) => {
    const hp = ctx.createBiquadFilter()
    hp.type = "highpass"
    hp.frequency.value = 20
    hp.Q.value = 0
    const lp = ctx.createBiquadFilter()
    lp.type = "lowpass"
    lp.frequency.value = 20000
    lp.Q.value = 0
    const vol = ctx.createGain()
    // auto gain: the loaded track's static level match (setTrackGain)
    const trim = ctx.createGain()
    // manual trim: the channel TRIM knob, 0 dB at rest
    const chanTrim = ctx.createGain()
    track.connect(hp, out)
    hp.connect(lp).connect(trim).connect(chanTrim).connect(vol).connect(xfade)
    return { hp, lp, vol, trim, chanTrim }
  }
  const stripA = strip(0, gainA)
  const stripB = strip(1, gainB)
  const strips = { a: stripA, b: stripB }
  const autoGain = { a: { value: 1 }, b: { value: 1 } }
  const chanTrimGain = { a: { value: 1 }, b: { value: 1 } }
  // Scope taps: analysers that nothing reads from downstream, so the sound is
  // untouched. One per deck, created with the engine.
  const scope = { a: ctx.createAnalyser(), b: ctx.createAnalyser() }
  for (const d of ["a", "b"] as const) {
    scope[d].fftSize = 1024
    scope[d].smoothingTimeConstant = 0
  }
  gainA.connect(scope.a)
  gainB.connect(scope.b)
  // Channel meters read the strip after the up-fader, before the crossfader.
  const channel = { a: ctx.createAnalyser(), b: ctx.createAnalyser() }
  for (const d of ["a", "b"] as const) {
    channel[d].fftSize = 1024
    channel[d].smoothingTimeConstant = 0
  }
  stripA.vol.connect(channel.a)
  stripB.vol.connect(channel.b)
  // Master meter tap: after the limiter, with no downstream connection, so
  // the speakers, recorder and iOS background element still hear the same bus.
  const masterScope = ctx.createAnalyser()
  masterScope.fftSize = 2048
  masterScope.smoothingTimeConstant = 0
  const volume = { a: 1, b: 1 }
  const muted = { a: false, b: false }
  const CHIP_MUTE_FADE_S = 0.066
  const level = (d: DeckId) => (muted[d] ? 0 : volume[d] ** 2)
  const rampChannel = (deck: DeckId, fadeS: number) => {
    const g = strips[deck].vol.gain
    const t = ctx.currentTime
    const cur = g.value
    g.cancelScheduledValues(t)
    g.setValueAtTime(cur, t)
    const dest = level(deck)
    if (fadeS <= 0) g.setValueAtTime(dest, t)
    else g.linearRampToValueAtTime(dest, t + fadeS)
  }

  const noiseGain = ctx.createGain()
  noiseGain.gain.value = 0
  const noiseFilter = ctx.createBiquadFilter()
  noiseFilter.type = "bandpass"
  noiseFilter.frequency.value = 3000
  noiseFilter.Q.value = 0.5
  const noiseSrc = ctx.createBufferSource()
  noiseSrc.buffer = makeNoise(ctx)
  noiseSrc.loop = true
  noiseSrc.connect(noiseFilter).connect(noiseGain)
  noiseSrc.start()

  // Speed opens the lowpass: slow drags sound dull, fast ones bright.
  const lowpass = ctx.createBiquadFilter()
  lowpass.type = "lowpass"
  lowpass.frequency.value = 2500
  lowpass.Q.value = 0.4
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -14
  comp.ratio.value = 4
  const master = ctx.createGain()
  master.gain.value = 0
  scratchGain.connect(lowpass)
  // FX assign: each deck goes into the FX bus (lowpass -> dry/wet below) or,
  // when it is not assigned, around it through its own copy of the lowpass.
  const lowpassBy = ctx.createBiquadFilter()
  lowpassBy.type = "lowpass"
  lowpassBy.Q.value = 0.4
  lowpassBy.connect(comp)
  const fxRoute = { a: { fx: ctx.createGain(), by: ctx.createGain() }, b: { fx: ctx.createGain(), by: ctx.createGain() } }
  for (const [d, g] of [["a", gainA], ["b", gainB]] as const) {
    fxRoute[d].by.gain.value = 0
    g.connect(fxRoute[d].fx).connect(lowpass)
    g.connect(fxRoute[d].by).connect(lowpassBy)
  }
  noiseGain.connect(comp)
  // Per-deck echo: vol -> send -> delay <-> (high-pass -> feedback), out after
  // the crossfader. The high-pass keeps the repeats free of kick and bass.
  const echo = Object.fromEntries(
    (["a", "b"] as const).map((d) => {
      const send = ctx.createGain()
      send.gain.value = 0
      const delay = ctx.createDelay(4)
      const hp = ctx.createBiquadFilter()
      hp.type = "highpass"
      hp.frequency.value = 250
      const fb = ctx.createGain()
      fb.gain.value = 0
      strips[d].vol.connect(send).connect(delay).connect(hp).connect(fb).connect(delay)
      hp.connect(lowpass)
      return [d, { send, delay, fb }]
    })
  ) as Record<DeckId, { send: GainNode; delay: DelayNode; fb: GainNode }>

  // ---- Master FX (after the crossfader, so on both decks) ----------------
  // lowpass -> dry ----------------------------------------------> comp
  //         -> reverb send -> convolver x2 (crossfaded on change) -> comp
  //         -> flanger: (x + delay(x, LFO-modulated, feedback)) / 2 -> comp
  // Equal-power dry/wet; at wet 0 the dry gain is exactly 1 and the wet
  // branches are disconnected, so the signal path is the plain dry one.
  const dry = ctx.createGain()
  lowpass.connect(dry).connect(comp)
  const revWet = ctx.createGain()
  revWet.gain.value = 0
  revWet.connect(comp)
  const convs = [ctx.createConvolver(), ctx.createConvolver()]
  const convGains = convs.map((c) => {
    const g = ctx.createGain()
    g.gain.value = 0
    c.connect(g).connect(revWet)
    return g
  })
  let convIdx = 0
  let revRt = 0
  const flgWet = ctx.createGain()
  flgWet.gain.value = 0
  flgWet.connect(comp)
  const flgMix = ctx.createGain()
  flgMix.gain.value = 0.5
  flgMix.connect(flgWet)
  const flgDelay = ctx.createDelay(0.05)
  flgDelay.delayTime.value = 0.0028
  const flgFb = ctx.createGain()
  flgFb.gain.value = 0.55
  flgDelay.connect(flgFb).connect(flgDelay)
  flgDelay.connect(flgMix)
  const lfo = ctx.createOscillator()
  lfo.type = "triangle"
  lfo.frequency.value = 0.5
  const lfoDepth = ctx.createGain()
  lfoDepth.gain.value = 0.0022
  lfo.connect(lfoDepth).connect(flgDelay.delayTime)
  lfo.start()
  // Filter FX: a continuous morph driven by the position knob p in [-1, 1].
  //   centre (0): narrow resonant band-pass around 1 kHz
  //   left  (<0): crossfades into a low-pass whose cutoff falls, to ~320 Hz at
  //               the far left (strong cut), with a bit of resonance
  //   right (>0): crossfades into a high-pass whose cutoff rises, to ~3 kHz at
  //               the far right
  // The ends are never fully open: bypass is dry/wet 0 or the FX off button.
  // An optional LFO wobbles the cutoff (detune) in time with the step dial.
  // The dry path is disconnected while the filter is fully wet so the filtered
  // signal isn't mixed with a dry copy.
  const fltIn = ctx.createGain()
  lowpass.connect(fltIn)
  const fltWet = ctx.createGain()
  fltWet.gain.value = 0
  fltWet.connect(comp)
  // Make-up for the low/high-pass: they lose level as they cut, and their
  // resonant peak (Q up to ~2) can exceed unity, so keep them moderate.
  const fltTrim = ctx.createGain()
  fltTrim.gain.value = 1.25
  fltTrim.connect(fltWet)
  const mkFlt = (type: BiquadFilterType, q: number) => {
    const f = ctx.createBiquadFilter()
    f.type = type
    f.frequency.value = 1000
    f.Q.value = q
    return f
  }
  const fltBp = mkFlt("bandpass", 6)
  const fltLp = mkFlt("lowpass", 1.2)
  const fltHp = mkFlt("highpass", 1.2)
  const fltBpG = ctx.createGain()
  const fltLpG = ctx.createGain()
  const fltHpG = ctx.createGain()
  fltBpG.gain.value = 1
  fltLpG.gain.value = 0
  fltHpG.gain.value = 0
  fltIn.connect(fltBp).connect(fltBpG).connect(fltWet)
  fltIn.connect(fltLp).connect(fltLpG).connect(fltTrim)
  fltIn.connect(fltHp).connect(fltHpG).connect(fltTrim)
  const fltBands = [fltBp, fltLp, fltHp]
  const fltLfo = ctx.createOscillator()
  fltLfo.type = "sine"
  fltLfo.frequency.value = 1
  const fltLfoDepth = ctx.createGain()
  fltLfoDepth.gain.value = 0
  fltLfo.connect(fltLfoDepth)
  fltBands.forEach((f) => fltLfoDepth.connect(f.detune))
  fltLfo.start()
  let fxType: FxType = "reverb"
  let fxWet = 0
  let revOn = false
  let flgOn = false
  let fltOn = false
  let offTimer = 0
  const setBranch = (which: "rev" | "flg" | "flt", on: boolean) => {
    if (which === "flt" && on !== fltOn) {
      fltOn = on
      if (on) lowpass.connect(fltIn)
      else lowpass.disconnect(fltIn)
    }
    if (which === "rev" && on !== revOn) {
      revOn = on
      if (on) convs.forEach((c) => lowpass.connect(c))
      else convs.forEach((c) => lowpass.disconnect(c))
    }
    if (which === "flg" && on !== flgOn) {
      flgOn = on
      if (on) {
        lowpass.connect(flgDelay)
        lowpass.connect(flgMix)
      } else {
        lowpass.disconnect(flgDelay)
        lowpass.disconnect(flgMix)
      }
    }
  }
  const setReverbTime = (rt: number) => {
    if (!reverbRebuildNeeded(revRt, rt)) return
    revRt = rt
    const t = ctx.currentTime
    const next = 1 - convIdx
    convs[next].buffer = makeImpulse(ctx, rt)
    convGains[convIdx].gain.setTargetAtTime(0, t, 0.03)
    convGains[next].gain.cancelScheduledValues(t)
    convGains[next].gain.setTargetAtTime(1, t, 0.03)
    convIdx = next
  }

  // Output: straight to the speakers, or (iOS background) through a media
  // stream that a hidden <audio> element plays. Recording taps the limiter too
  // (after the compressor and master gain), so what you hear is what you get.
  const direct = ctx.createGain()
  // Safety limiter: a static soft clip after the master gain, so the speakers
  // and recordings never go over full scale. Exactly linear up to -2.5 dBFS,
  // then a tanh knee that tops out at -0.5 dBFS (handles up to +6 dBFS in).
  // Native 4x oversampling, no look-ahead.
  const limIn = ctx.createGain()
  limIn.gain.value = LIM_PREGAIN
  const limiter = ctx.createWaveShaper()
  limiter.curve = softClipCurve()
  limiter.oversample = "4x"
  // Master XY filter: wide-open high-pass then low-pass, so bypass is the
  // same dry path. Cutoffs and Q glide with setTargetAtTime (no zipper).
  const mHp = ctx.createBiquadFilter()
  mHp.type = "highpass"
  mHp.frequency.value = 20
  mHp.Q.value = 0.0001
  const mLp = ctx.createBiquadFilter()
  mLp.type = "lowpass"
  mLp.frequency.value = 20000
  mLp.Q.value = 0.0001
  // Color stage, voiced after a late-1980s Italian club mixer: a little
  // low-end weight, a soft air rolloff, then asymmetric saturation with
  // DC blocking. Always on; WebMCP can bypass it for A/B.
  // A second identical chain is used only while the hidden model crossfades.
  type ColorChain = {
    low: BiquadFilterNode
    high: BiquadFilterNode
    inn: GainNode
    shaper: WaveShaperNode
    dc: BiquadFilterNode
    makeup: GainNode
    out: GainNode
  }
  const makeColorChain = (): ColorChain => {
    const low = ctx.createBiquadFilter()
    low.type = "lowshelf"
    const high = ctx.createBiquadFilter()
    high.type = "highshelf"
    const inn = ctx.createGain()
    const shaper = ctx.createWaveShaper()
    shaper.oversample = "4x"
    const dc = ctx.createBiquadFilter()
    dc.type = "highpass"
    const makeup = ctx.createGain()
    const out = ctx.createGain()
    low.connect(high).connect(inn).connect(shaper).connect(dc).connect(makeup).connect(out).connect(limIn)
    return { low, high, inn, shaper, dc, makeup, out }
  }
  const paintChain = (chain: ColorChain, model: ColorModel) => {
    const voice = COLOR_VOICES[model]
    chain.low.frequency.value = voice.lowHz
    chain.low.gain.value = voice.lowDb
    chain.low.Q.value = voice.lowQ
    chain.high.frequency.value = voice.highHz
    chain.high.gain.value = voice.highDb
    chain.high.Q.value = voice.highQ
    chain.inn.gain.value = voice.pregain
    chain.shaper.curve = colorSatCurveFor(model)
    chain.dc.frequency.value = voice.dcHz
    chain.dc.Q.value = voice.dcQ
    chain.makeup.gain.value = voice.makeup
  }
  const colorA = makeColorChain()
  const colorB = makeColorChain()
  let colorModel: ColorModel = readColorModel()
  let colorLive: 0 | 1 = 0
  paintChain(colorA, colorModel)
  paintChain(colorB, colorModel)
  colorA.out.gain.value = 1
  colorB.out.gain.value = 0
  let colorOn = true
  let colorFadeTimer = 0
  const liveChain = () => (colorLive === 0 ? colorA : colorB)
  const idleChain = () => (colorLive === 0 ? colorB : colorA)
  const routeColor = (on: boolean) => {
    colorOn = on
    try {
      mLp.disconnect(colorA.low)
    } catch {}
    try {
      mLp.disconnect(colorB.low)
    } catch {}
    try {
      mLp.disconnect(limIn)
    } catch {}
    if (on) mLp.connect(liveChain().low)
    else mLp.connect(limIn)
  }
  const fadeCurve = (up: boolean) => {
    const n = 33
    const c = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const x = i / (n - 1)
      c[i] = up ? Math.sin(x * Math.PI * 0.5) : Math.cos(x * Math.PI * 0.5)
    }
    return c
  }
  const setColorModel = (model: ColorModel) => {
    if (model === colorModel) return
    colorModel = model
    if (!colorOn) {
      paintChain(liveChain(), model)
      return
    }
    const from = liveChain()
    const to = idleChain()
    paintChain(to, model)
    try {
      mLp.connect(to.low)
    } catch {}
    const t = ctx.currentTime
    from.out.gain.cancelScheduledValues(t)
    to.out.gain.cancelScheduledValues(t)
    from.out.gain.setValueCurveAtTime(fadeCurve(false), t, COLOR_XFADE_S)
    to.out.gain.setValueCurveAtTime(fadeCurve(true), t, COLOR_XFADE_S)
    colorLive = colorLive === 0 ? 1 : 0
    if (colorFadeTimer) clearTimeout(colorFadeTimer)
    colorFadeTimer = setTimeout(() => {
      colorFadeTimer = 0
      try {
        mLp.disconnect(from.low)
      } catch {}
      from.out.gain.value = 0
      to.out.gain.value = 1
    }, Math.ceil(COLOR_XFADE_S * 1000) + 8) as unknown as number
  }
  comp.connect(master).connect(mHp).connect(mLp)
  routeColor(true)
  limiter.connect(direct).connect(ctx.destination)
  limIn.connect(limiter)
  limiter.connect(masterScope)
  let mfX = 0
  let mfY = 0
  const bgGain = ctx.createGain()
  bgGain.gain.value = 0
  if (opts.bgDest) limiter.connect(bgGain).connect(opts.bgDest)
  let bgDriven = false
  let tapDest: MediaStreamAudioDestinationNode | null = null
  let tapUsers = 0

  // Synthesize one turn of record and hand it to the scratch deck.
  const loop = makeLoop()
  scratch.port.postMessage({ load: loop, sr: SYNTH_SR, loop: true, start: 0 })

  const scratchRate = scratch.parameters.get("rate")!
  const rateA = track.parameters.get("rate")!
  const rateB = track.parameters.get("rateB")!
  let blipUntil = 0
  const loaded = { a: false, b: false }
  const trackLen = { a: 0, b: 0 }
  const trackSamples = { a: 0, b: 0 }
  const stemAck: Record<DeckId, ((ok: boolean) => void) | null> = { a: null, b: null }
  const pos = { a: 0, b: 0 }
  const rollAhead = { a: 0, b: 0 } // a slipping roll's hidden playhead, ahead of pos
  const barRepeats: Record<DeckId, number | null> = { a: null, b: null }
  let endedCb: ((deck: DeckId) => void) | null = null
  let censorCb: ((deck: DeckId) => void) | null = null
  track.port.onmessage = (e) => {
    const d = e.data as { t?: number[]; r?: number[]; b?: Array<number | null>; ended?: boolean; censorDone?: boolean; voice?: number; stemsLoaded?: boolean; ok?: boolean }
    if (d.t) {
      pos.a = d.t[0] ?? 0
      pos.b = d.t[1] ?? 0
      rollAhead.a = d.r?.[0] ?? 0
      rollAhead.b = d.r?.[1] ?? 0
      barRepeats.a = d.b?.[0] ?? null
      barRepeats.b = d.b?.[1] ?? null
    }
    if (d.ended) endedCb?.(d.voice === 1 ? "b" : "a")
    if (d.censorDone) censorCb?.(d.voice === 1 ? "b" : "a")
    if (d.stemsLoaded) {
      const deck: DeckId = d.voice === 1 ? "b" : "a"
      const wait = stemAck[deck]
      stemAck[deck] = null
      wait?.(!!d.ok)
    }
  }

  // Crossfader. Both decks are open at the centre (each a little under full
  // level so two tracks together don't clip), so a second deck is audible
  // from the start; sliding to a side brings that deck to full and fades the
  // other out with an equal-power curve.
  let xf = 0.5
  const xg = () => {
    const t = Math.abs(xf - 0.5) * 2 // 0 at the centre, 1 at an end
    const lead = 1 - 0.2 * (1 - t)
    const other = 0.8 * Math.cos((t * Math.PI) / 2)
    return xf <= 0.5 ? { a: lead, b: other } : { a: other, b: lead }
  }

  // Smoothed values (per-frame, in JS) feeding the audio params.
  const rS = { a: 0, b: 0 }
  let rateBatch = false
  const heldSent = { a: false, b: false }
  const speedOf = { a: 0, b: 0 }
  const active = { a: false, b: false }
  let lpS = 2500
  let sGain = 0
  let nGain = 0

  const publishDeckRates = () => {
    const t = ctx.currentTime
    const a = loaded.a ? rS.a : 0
    const b = loaded.b ? rS.b : 0
    rateA.cancelScheduledValues(t)
    rateB.cancelScheduledValues(t)
    rateA.setValueAtTime(a, t)
    rateB.setValueAtTime(b, t)
    track.port.postMessage({ deckRates: { a, b } })
  }

  const engine: Engine = {
    ctx,
    setEnabled(on) {
      master.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, 0.04)
    },
    tapMaster() {
      if (!tapDest) {
        tapDest = ctx.createMediaStreamDestination()
        limiter.connect(tapDest)
      }
      tapUsers++
      return tapDest.stream
    },
    releaseTap() {
      if (tapUsers > 0) tapUsers--
      if (tapUsers === 0 && tapDest) {
        try {
          limiter.disconnect(tapDest)
        } catch {}
        tapDest = null
      }
    },
    connectMasterTap(node) {
      limiter.connect(node)
    },
    disconnectMasterTap(node) {
      try {
        limiter.disconnect(node)
      } catch {}
    },
    frame({ omega, held, driven, dt }, deck = "a") {
      if (bgDriven) {
        // Frames are back: drop the audio-clock ramps and continue from the
        // rates they reached, so there is no step.
        bgDriven = false
        const t = ctx.currentTime
        for (const [k, prm] of [["a", rateA], ["b", rateB]] as const) {
          const v = prm.value
          prm.cancelScheduledValues(t)
          prm.value = v
          rS[k] = v
        }
        track.port.postMessage({ deckRates: { a: rS.a, b: rS.b } })
      }
      if (held !== heldSent[deck]) {
        heldSent[deck] = held
        track.port.postMessage({ scratchHold: held, voice: deck === "b" ? 1 : 0 })
        if (deck === "a") scratch.port.postMessage({ scratchHold: held })
      }
      // Smooth the measured speed: pointer events arrive unevenly.
      // A held platter or waveform scratch follows the hand with a shorter
      // time constant so the audible playhead stays with the finger.
      const tau = held ? 0.0025 : loaded[deck] ? 0.018 : 0.03
      let r = rS[deck] + (omega / DEG_PER_SEC_AT_1X - rS[deck]) * (1 - Math.exp(-dt / tau))
      if (Math.abs(r) < 0.0005) r = 0
      rS[deck] = r
      speedOf[deck] = Math.abs(r)
      active[deck] = held || driven
      const blipping = ctx.currentTime < blipUntil
      if (!rateBatch) publishDeckRates()
      if (deck === "b") {
        // Deck B only plays tracks (its platter is hidden until there is a playlist).
        return
      }
      const speed = speedOf.a
      if (loaded.a) {
        if (!blipping) scratchRate.value = 0
      } else if (!blipping) scratchRate.value = r
      const k = 1 - Math.exp(-dt / 0.035)
      // Idle spin is silent; only a hand or a coasting fling makes noise.
      const synthTarget = !loaded.a && (held || driven) ? Math.min(1, speed / 0.6) ** 0.7 : 0
      sGain += (synthTarget - sGain) * k
      if (!blipping) scratchGain.gain.value = sGain
      const any = loaded.a || loaded.b
      const g = xg()
      gainA.gain.value = loaded.a ? g.a : 0
      gainB.gain.value = loaded.b ? g.b : 0
      // Surface noise and brightness follow whichever deck is being worked.
      const ga = any ? (loaded.a ? g.a * level("a") : 0) : 1
      const gb = any && loaded.b ? g.b * level("b") : 0
      const work = Math.max(active.a ? speed * ga : 0, active.b ? speedOf.b * gb : 0)
      const anyActive = (active.a && ga > 0.05) || (active.b && gb > 0.05)
      const noiseTarget = anyActive ? Math.min(1, work / 3) * (any ? 0.1 : 0.28) : 0
      nGain += (noiseTarget - nGain) * k
      noiseGain.gain.value = nGain
      const bright = any ? Math.max(speed * ga, speedOf.b * gb) : speed
      const lpTarget = 2500 + Math.min(1, bright / 2.2) * 8500
      lpS += (lpTarget - lpS) * k
      lowpass.frequency.value = any ? Math.max(lpS, 6000) : lpS
      lowpassBy.frequency.value = lowpass.frequency.value
      noiseFilter.frequency.value = 1500 + Math.min(1, work / 3) * 4500
    },
    blip() {
      // A tiny confirmation scrub so the toggle feels alive.
      const t = ctx.currentTime
      blipUntil = t + 0.25
      sGain = 0
      scratchGain.gain.cancelScheduledValues(t)
      scratchRate.setValueAtTime(0.1, t)
      scratchRate.linearRampToValueAtTime(1.9, t + 0.07)
      scratchRate.linearRampToValueAtTime(0, t + 0.2)
      scratchGain.gain.setValueAtTime(0.4, t)
      scratchGain.gain.linearRampToValueAtTime(0, t + 0.22)
    },
    hasTrack: (deck) => (deck ? loaded[deck] : loaded.a || loaded.b),
    loadTrack(deck, samples, sr, grid = 0, samplesR = null) {
      pos[deck] = 0
      trackLen[deck] = samples.length / sr
      trackSamples[deck] = samples.length
      const right = samplesR && samplesR.length === samples.length ? samplesR : null
      const transfer = right ? [samples.buffer, right.buffer] : [samples.buffer]
      track.port.postMessage({ load: samples, loadR: right, sr, loop: false, start: 0, grid, voice: deck === "b" ? 1 : 0 }, transfer)
      loaded[deck] = true
    },
    setTrackGain(deck, db) {
      const g = dbToGain(db)
      applyGlidedGain(strips[deck].trim.gain, g, ctx.currentTime, TRACK_GAIN_GLIDE_S, autoGain[deck])
    },
    setChannelTrim(deck, db) {
      const g = dbToGain(db)
      applyGlidedGain(strips[deck].chanTrim.gain, g, ctx.currentTime, CHAN_TRIM_GLIDE_S, chanTrimGain[deck])
    },
    loadStems(deck, v, d, vR = null, dR = null) {
      if (!loaded[deck] || !v.length || v.length !== d.length || v.length !== trackSamples[deck]) {
        return Promise.resolve(false)
      }
      const rightV = vR && vR.length === v.length ? vR : null
      const rightD = dR && dR.length === d.length ? dR : null
      const transfer = [v.buffer, d.buffer]
      if (rightV) transfer.push(rightV.buffer)
      if (rightD) transfer.push(rightD.buffer)
      return new Promise<boolean>((resolve) => {
        const prev = stemAck[deck]
        stemAck[deck] = resolve
        prev?.(false)
        track.port.postMessage({ stems: { v, d, vR: rightV, dR: rightD }, voice: deck === "b" ? 1 : 0 }, transfer)
      })
    },
    setEcho(deck, e) {
      const t = ctx.currentTime
      const x = echo[deck]
      x.send.gain.setTargetAtTime(Math.max(0, Math.min(1, e.send)), t, 0.01)
      x.delay.delayTime.setTargetAtTime(Math.max(0.01, Math.min(4, e.seconds)), t, 0.02)
      x.fb.gain.setTargetAtTime(Math.max(0, Math.min(0.9, e.feedback)), t, 0.01)
    },
    setStemGains(deck, g) {
      track.port.postMessage({ stemGain: g, voice: deck === "b" ? 1 : 0 })
    },
    unloadTrack(deck) {
      track.port.postMessage({ unload: true, voice: deck === "b" ? 1 : 0 })
      loaded[deck] = false
      pos[deck] = 0
      trackLen[deck] = 0
      trackSamples[deck] = 0
      const wait = stemAck[deck]
      stemAck[deck] = null
      wait?.(false)
    },
    seekTrack(s, deck) {
      track.port.postMessage({ seek: s, voice: deck === "b" ? 1 : 0 })
      pos[deck] = s
    },
    beginWaveformHold(deck) {
      track.port.postMessage({ waveformHold: true, voice: deck === "b" ? 1 : 0 })
    },
    releaseWaveformHold(deck, seconds, rate) {
      if (!loaded[deck]) return
      const param = deck === "b" ? rateB : rateA
      rS[deck] = rate
      param.cancelScheduledValues(ctx.currentTime)
      param.value = rate
      track.port.postMessage({ waveformRelease: { seconds, rate }, voice: deck === "b" ? 1 : 0 })
      if (seconds !== null) pos[deck] = seconds
    },
    skip(deck, seconds) {
      if (!loaded[deck]) return
      track.port.postMessage({ skip: seconds, voice: deck === "b" ? 1 : 0 })
      pos[deck] = Math.max(0, Math.min(trackLen[deck], pos[deck] + seconds))
    },
    double(from, to) {
      if (!loaded[from] || from === to) return
      // Publish the copied rate too: the destination parameter can still
      // carry the pitch of the scratch that Double just replaced.
      const targetRate = to === "b" ? rateB : rateA
      targetRate.cancelScheduledValues(ctx.currentTime)
      targetRate.value = rS[from]
      track.port.postMessage({ double: { from: from === "b" ? 1 : 0, to: to === "b" ? 1 : 0 } })
      glideAudioParam(strips[to].trim.gain, strips[from].trim.gain.value, ctx.currentTime, 0.02)
      autoGain[to].value = strips[from].trim.gain.value
      loaded[to] = true
      pos[to] = pos[from]
      trackLen[to] = trackLen[from]
      trackSamples[to] = trackSamples[from]
      rS[to] = rS[from]
    },
    setXfade(x) {
      xf = Math.max(0, Math.min(1, x))
      const g = xg()
      gainA.gain.value = loaded.a ? g.a : 0
      gainB.gain.value = loaded.b ? g.b : 0
    },
    xfadeGains: xg,
    mixLevels() {
      const g = xg()
      return { a: g.a * level("a"), b: g.b * level("b") }
    },
    visualMixer: () => ({ position: xf, channels: { a: level("a"), b: level("b") } }),
    scopeAnalyser: (deck) => scope[deck],
    channelAnalyser: (deck) => channel[deck],
    masterAnalyser: () => masterScope,
    setMasterFilter(x, y) {
      mfX = Math.max(-1, Math.min(1, x))
      mfY = Math.max(0, Math.min(1, y))
      const t = ctx.currentTime
      const dead = 0.06
      const ax = Math.abs(mfX)
      const open = ax <= dead
      const m = open ? 0 : (ax - dead) / (1 - dead)
      const q = open ? 0.0001 : 0.55 + mfY * 9.5
      const lpF = !open && mfX < 0 ? 18000 * (220 / 18000) ** m : 20000
      const hpF = !open && mfX > 0 ? 20 * (5200 / 20) ** m : 20
      const glide = (prm: AudioParam, v: number) => prm.setTargetAtTime(v, t, 0.018)
      glide(mLp.frequency, lpF)
      glide(mHp.frequency, hpF)
      glide(mLp.Q, !open && mfX < 0 ? q : 0.0001)
      glide(mHp.Q, !open && mfX > 0 ? q : 0.0001)
    },
    masterFilter: () => ({ x: mfX, y: mfY }),
    setMasterColor(on) {
      routeColor(!!on)
    },
    masterColor: () => colorOn,
    setMasterColorModel(model) {
      setColorModel(model)
    },
    masterColorModel: () => colorModel,
    setVolume(deck, v) {
      volume[deck] = Math.max(0, Math.min(1, v))
      if (muted[deck]) return
      strips[deck].vol.gain.setTargetAtTime(level(deck), ctx.currentTime, 0.015)
    },
    setMute(deck, on, fadeS = CHIP_MUTE_FADE_S) {
      muted[deck] = !!on
      rampChannel(deck, Math.max(0, fadeS))
    },
    setKeyLock(deck, on) {
      track.port.postMessage({ keyLock: on, voice: deck === "b" ? 1 : 0 })
    },
    setKeyShift(deck, semitones) {
      const n = clampKeyShift(semitones)
      track.port.postMessage({ keyShift: n, voice: deck === "b" ? 1 : 0 })
    },
    roll(deck, on, seconds) {
      if (!loaded[deck]) return
      track.port.postMessage({ roll: { on, len: seconds }, voice: deck === "b" ? 1 : 0 })
    },
    loopBars(deck, on, seconds, barSeconds, times) {
      if (!loaded[deck]) return
      track.port.postMessage({ barLoop: { on, len: seconds, bar: barSeconds, times }, voice: deck === "b" ? 1 : 0 })
    },
    barLoopRepeats: (deck) => barRepeats[deck],
    slice(deck, index, beatSeconds, domainBeats) {
      if (!loaded[deck]) return
      track.port.postMessage({ slice: { index, beat: beatSeconds, domain: domainBeats ?? 4 }, voice: deck === "b" ? 1 : 0 })
    },
    setChannelFilter(deck, k) {
      const t = ctx.currentTime
      const dead = 0.04 // small dead zone around the centre
      const m = Math.max(0, (Math.abs(k) - dead) / (1 - dead))
      const { hp, lp } = strips[deck]
      // Exponential cutoff maps: low-pass 20 kHz down to 150 Hz, high-pass
      // 20 Hz up to 7 kHz, with a little resonance towards the ends.
      const lpF = k < 0 ? 20000 * (150 / 20000) ** m : 20000
      const hpF = k > 0 ? 20 * (7000 / 20) ** m : 20
      const q = 4 * m
      const to = (prm: AudioParam, v: number) => {
        const cur = prm.value
        prm.cancelScheduledValues(t)
        prm.setValueAtTime(cur, t)
        if (v > 0) prm.exponentialRampToValueAtTime(Math.max(0.001, v), t + 0.05)
        else prm.linearRampToValueAtTime(v, t + 0.05)
      }
      to(lp.frequency, lpF)
      to(hp.frequency, hpF)
      lp.Q.setTargetAtTime(k < 0 ? q : 0, t, 0.03)
      hp.Q.setTargetAtTime(k > 0 ? q : 0, t, 0.03)
    },
    setFx({ type, wet, seconds, steps, pos, wobble, depth, decks }) {
      const t = ctx.currentTime
      for (const d of ["a", "b"] as const) {
        const on = decks ? decks[d] : true
        fxRoute[d].fx.gain.setTargetAtTime(on ? 1 : 0, t, 0.01)
        fxRoute[d].by.gain.setTargetAtTime(on ? 0 : 1, t, 0.01)
      }
      const w = Math.max(0, Math.min(1, wet))
      const sec = Math.max(FX_LFO_MIN_PERIOD, Math.min(FX_LFO_MAX_PERIOD, seconds))
      fxType = type
      fxWet = w
      window.clearTimeout(offTimer)
      const mixed = type === "reverb" || type === "flanger" || type === "filter"
      const dryG = Math.cos((w * Math.PI) / 2)
      const wetG = Math.sin((w * Math.PI) / 2)
      // Linear ramps land exactly on the target (bit-exact dry at wet 0).
      const ramp = (prm: AudioParam, v: number) => {
        const cur = prm.value
        prm.cancelScheduledValues(t)
        prm.setValueAtTime(cur, t)
        prm.linearRampToValueAtTime(v, t + 0.03)
      }
      // trans and roll work inside the decks (see the worklet): the master
      // path stays the plain dry one.
      // Filter FX at full wet: no dry bleed, so the cut is obvious.
      const filterOnly = type === "filter" && w >= 0.999
      ramp(dry.gain, w === 0 || !mixed || filterOnly ? (filterOnly ? 0 : 1) : dryG)
      if (w > 0 && mixed) setBranch(type === "reverb" ? "rev" : type === "flanger" ? "flg" : "flt", true)
      ramp(revWet.gain, type === "reverb" ? wetG : 0)
      ramp(flgWet.gain, type === "flanger" ? wetG : 0)
      ramp(fltWet.gain, type === "filter" ? wetG : 0)
      if (type === "reverb" || revRt === 0) setReverbTime(Math.max(FX_REVERB_MIN_RT60, Math.min(FX_REVERB_MAX_RT60, sec)))
      lfo.frequency.setTargetAtTime(1 / sec, t, 0.05)
      if (typeof depth === "number") lfoDepth.gain.setTargetAtTime(0.0044 * Math.max(0, Math.min(1, depth)), t, 0.03)
      if (type === "filter") {
        const p = Math.max(-1, Math.min(1, pos))
        const m = Math.abs(p)
        // Smooth S-curve so the centre has a small plateau (stays band-pass
        // around the detent) and the ends settle.
        const e = m * m * (3 - 2 * m)
        const goto = (prm: AudioParam, v: number, tc = 0.02) => prm.setTargetAtTime(v, t, tc)
        // Band-pass: 1 kHz, narrow.
        goto(fltBp.frequency, 1000)
        goto(fltBp.Q, 6)
        // Low-pass (left): 1 kHz at the centre -> ~320 Hz at the far left.
        const lpF = 1000 * (320 / 1000) ** e
        // High-pass (right): 1 kHz at the centre -> ~3 kHz at the far right.
        const hpF = 1000 * 3 ** e
        goto(fltLp.frequency, p < 0 ? lpF : 1000)
        goto(fltHp.frequency, p > 0 ? hpF : 1000)
        goto(fltLp.Q, 1.1 + 0.9 * e)
        goto(fltHp.Q, 1.1 + 0.9 * e)
        // Equal-power crossfade band-pass <-> low/high-pass.
        const bpMix = Math.cos((e * Math.PI) / 2)
        const sideMix = Math.sin((e * Math.PI) / 2)
        goto(fltBpG.gain, bpMix * 1.6)
        goto(fltLpG.gain, p < 0 ? sideMix : 0)
        goto(fltHpG.gain, p > 0 ? sideMix : 0)
        // Wobble: +/- ~1 octave around the chosen cutoff.
        goto(fltLfoDepth.gain, wobble ? 1200 : 0, 0.05)
        fltLfo.frequency.setTargetAtTime(1 / sec, t, 0.05)
      }
      track.port.postMessage({
        fx: { kind: type === "trans" ? 1 : type === "roll" ? 2 : 0, on: w > 0, depth: w, steps: [steps.a, steps.b], voices: decks ? [decks.a, decks.b] : null }
      })
      // Disconnect idle branches once their gain has faded (saves CPU; at
      // wet 0 the path is exactly the dry one).
      offTimer = window.setTimeout(() => {
        if (fxWet === 0 || fxType !== "flanger") setBranch("flg", false)
        if (fxWet === 0 || fxType !== "reverb") setBranch("rev", false)
        if (fxWet === 0 || fxType !== "filter") setBranch("flt", false)
      }, 300)
    },
    setSlip(deck, sl) {
      track.port.postMessage({ slip: sl, voice: deck === "b" ? 1 : 0 })
    },
    censor(deck, c) {
      if (!loaded[deck]) return
      track.port.postMessage({ censor: c, voice: deck === "b" ? 1 : 0 })
    },
    onCensorDone(cb) {
      censorCb = cb
    },
    beginRateBatch() {
      rateBatch = true
    },
    endRateBatch() {
      rateBatch = false
      publishDeckRates()
    },
    driveRates(a, b, tau) {
      bgDriven = true
      const t = ctx.currentTime
      track.port.postMessage({ deckRates: null })
      for (const [prm, v] of [[rateA, loaded.a ? a : 0], [rateB, loaded.b ? b : 0]] as const) {
        const cur = prm.value
        prm.cancelScheduledValues(t)
        prm.setValueAtTime(cur, t)
        prm.setTargetAtTime(v, t, Math.max(0.005, tau))
      }
    },
    setBackgroundRoute(on) {
      if (!opts.bgDest) return
      const t = ctx.currentTime
      direct.gain.setTargetAtTime(on ? 0 : 1, t, 0.03)
      bgGain.gain.setTargetAtTime(on ? 1 : 0, t, 0.03)
    },
    onTrackEnded(cb) {
      endedCb = cb
    },
    trackTime: (deck = "a") => pos[deck],
    timelineTime: (deck = "a") => pos[deck] + rollAhead[deck],
    trackDuration: (deck = "a") => trackLen[deck],
    destroy() {
      try {
        noiseSrc.stop()
      } catch {}
      try {
        lfo.stop()
        fltLfo.stop()
      } catch {}
      scratch.disconnect()
      track.disconnect()
      master.disconnect()
      mHp.disconnect()
      mLp.disconnect()
      colorA.low.disconnect()
      colorA.high.disconnect()
      colorA.inn.disconnect()
      colorA.shaper.disconnect()
      colorA.dc.disconnect()
      colorA.makeup.disconnect()
      colorA.out.disconnect()
      colorB.low.disconnect()
      colorB.high.disconnect()
      colorB.inn.disconnect()
      colorB.shaper.disconnect()
      colorB.dc.disconnect()
      colorB.makeup.disconnect()
      colorB.out.disconnect()
      limIn.disconnect()
      limiter.disconnect()
      tapDest = null
      tapUsers = 0
    }
  }
  return engine
}
