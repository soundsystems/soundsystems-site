// Offline render helpers for the trim click and master-ceiling checks.
// Built for Chrome when bun has no OfflineAudioContext of its own.

import {
  applyGlidedGain,
  CHAN_TRIM_GLIDE_S,
  dbToGain,
  glideAudioParam
} from "../src/gain-glide.ts"
import { LIM_CEIL, LIM_PREGAIN, applySoftClip, softClipCurve } from "../src/master-color.ts"
import { TRIM_DB_MAX, TRIM_DB_MIN } from "../src/trim.ts"

const SR = 48000
const SECONDS = 0.5
const N = SR * SECONDS
const F0 = 440
const AMP = 0.35
const HOP_FRAMES = 160

export type ClickReport = {
  updates: number
  maxD2: number
  sineD2: number
  steppedD2: number
  limit: number
  peak: number
  masterPeak: number
  ceiling: number
}

const secondDiffPeak = (x: ArrayLike<number>) => {
  let m = 0
  for (let i = 2; i < x.length; i++) {
    const d = Math.abs(x[i]! - 2 * x[i - 1]! + x[i - 2]!)
    if (d > m) m = d
  }
  return m
}

const samplePeak = (x: ArrayLike<number>) => {
  let m = 0
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]!)
    if (a > m) m = a
  }
  return m
}

const sineD2 = (amp: number) => {
  const w = (2 * Math.PI * F0) / SR
  return amp * (2 - 2 * Math.cos(w))
}

const renderSine = async (hammer: boolean, stepped: boolean) => {
  const ctx = new OfflineAudioContext(1, N, SR)
  const osc = ctx.createOscillator()
  osc.frequency.value = F0
  const trim = ctx.createGain()
  const amp = ctx.createGain()
  amp.gain.value = AMP
  osc.connect(amp).connect(trim).connect(ctx.destination)
  osc.start()

  const last = { value: 1 }
  let updates = 0
  const applyDb = (db: number) => {
    updates++
    const g = dbToGain(db)
    if (stepped) {
      trim.gain.cancelScheduledValues(ctx.currentTime)
      trim.gain.setValueAtTime(g, ctx.currentTime)
      last.value = g
      return
    }
    if (hammer) applyGlidedGain(trim.gain, g, ctx.currentTime, CHAN_TRIM_GLIDE_S, last)
    else glideAudioParam(trim.gain, g, ctx.currentTime, CHAN_TRIM_GLIDE_S)
  }

  if (!hammer && !stepped) {
    applyDb(TRIM_DB_MAX)
  } else {
    let n = 0
    let seed = 7
    const next = () => {
      seed = (seed * 75 + 74) % 65537
      return seed / 65537
    }
    for (let frame = HOP_FRAMES; frame < N; frame += HOP_FRAMES) {
      ctx.suspend(frame / SR).then(() => {
        const wander = TRIM_DB_MIN + next() * (TRIM_DB_MAX - TRIM_DB_MIN)
        applyDb(wander)
        applyDb(n % 2 === 0 ? TRIM_DB_MAX : TRIM_DB_MIN)
        applyDb(n % 3 === 0 ? 0 : wander * 0.5)
        if (n % 9 === 0) applyDb(0)
        if (n % 11 === 0) applyDb(TRIM_DB_MAX)
        n++
        void ctx.resume()
      })
    }
  }

  const buf = await ctx.startRendering()
  return { samples: buf.getChannelData(0), updates }
}

const renderMaster = async () => {
  const ctx = new OfflineAudioContext(1, N, SR)
  const osc = ctx.createOscillator()
  osc.frequency.value = F0
  const trim = ctx.createGain()
  trim.gain.value = dbToGain(TRIM_DB_MAX)
  const limIn = ctx.createGain()
  limIn.gain.value = LIM_PREGAIN
  const limiter = ctx.createWaveShaper()
  limiter.curve = softClipCurve()
  limiter.oversample = "4x"
  osc.connect(trim).connect(limIn).connect(limiter).connect(ctx.destination)
  osc.start()
  const buf = await ctx.startRendering()
  return buf.getChannelData(0)
}

export const runTrimPlaybackChecks = async (): Promise<ClickReport> => {
  const held = await renderSine(false, false)
  const hammered = await renderSine(true, false)
  const stepped = await renderSine(true, true)
  const master = await renderMaster()
  const maxGain = dbToGain(TRIM_DB_MAX)
  const sinePeakD2 = sineD2(AMP * maxGain)
  const limit = sinePeakD2 * 6 + 0.0002
  let sampleCeil = 0
  for (let i = 0; i < master.length; i++) {
    const y = applySoftClip(Math.sin((2 * Math.PI * F0 * i) / SR) * maxGain)
    const a = Math.abs(y)
    if (a > sampleCeil) sampleCeil = a
  }
  return {
    updates: hammered.updates,
    maxD2: secondDiffPeak(hammered.samples),
    sineD2: Math.max(secondDiffPeak(held.samples), sinePeakD2),
    steppedD2: secondDiffPeak(stepped.samples),
    limit,
    peak: samplePeak(hammered.samples),
    masterPeak: Math.max(samplePeak(master), sampleCeil),
    ceiling: LIM_CEIL
  }
}

const boot = async () => {
  const out = document.getElementById("out")
  if (!out) return
  try {
    const report = await runTrimPlaybackChecks()
    out.textContent = JSON.stringify({ ok: true, report })
  } catch (err) {
    out.textContent = JSON.stringify({ ok: false, err: String(err) })
  }
}

if (typeof document !== "undefined") void boot()
