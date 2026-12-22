// The mural bridge: the same post-limiter mix you hear, sampled locally.
import { getEngine, isSoundOn } from "./sound.ts"
import { currentBpm, currentTrack, getPitch, isPlaying, trackReady } from "./player.ts"

import { chooseMuralBeat, muralBandLevel, muralRmsLevel, silence } from "./lake-effect-signal.ts"
import type { Candidate, Deck, MuralAudioFrame, MuralBeat } from "./lake-effect-signal.ts"

const size = 8192

const beatFor = (engine: NonNullable<ReturnType<typeof getEngine>>, deck: Deck, gain: number): Candidate => {
  if (!isPlaying(deck) || !trackReady(deck)) return { deck, gain: 0, beat: null }
  const grid = currentTrack(deck)?.grid
  const bpm = currentBpm(deck)
  const liveBpm = bpm === null ? NaN : bpm * (1 + getPitch(deck))
  const valid = !!grid && Number.isFinite(grid.offset) && (grid.conf ?? 1) >= 0.55
    && Number.isFinite(liveBpm) && liveBpm >= 35 && liveBpm <= 300
  if (!valid || bpm === null || !grid) return { deck, gain, beat: null }
  const beats = (engine.timelineTime(deck) - grid.offset) * bpm / 60
  return { deck, gain, beat: Number.isFinite(beats) ? { deck, bpm: liveBpm, beats } : null }
}

export const installLakeEffect = (frame: HTMLIFrameElement) => {
  const lifecycle = new AbortController()
  const options = { signal: lifecycle.signal }
  let engine: ReturnType<typeof getEngine> = null
  let analyser: AnalyserNode | null = null
  let raf = 0
  let last = -Infinity
  const bins = new Float32Array(size / 2)
  const samples = new Float32Array(size)
  const level: MuralAudioFrame = { ...silence }
  let beat: MuralBeat | null = null
  let dominant: Deck | null = null
  const send = () => {
    try {
      frame.contentWindow?.dispatchEvent(new CustomEvent("sndsys:mural-audio", { detail: { ...level, beat } }))
    } catch {
      // Avoid sending outside the original same-origin scene frame.
    }
  }
  const detach = () => {
    if (analyser) engine?.disconnectMasterTap(analyser)
    analyser = null
    engine = null
  }
  const step = (now: number) => {
    if (!frame.isConnected) {
      stop()
      return
    }
    if (now - last >= 1000 / 30 - 1) {
      last = now
      const current = getEngine()
      if (current !== engine) {
        detach()
        engine = current
        if (engine) {
          analyser = engine.ctx.createAnalyser()
          analyser.fftSize = size
          analyser.smoothingTimeConstant = 0
          // No output connection: this branch cannot change the audible mix.
          engine.connectMasterTap(analyser)
        }
      }
      let target = silence
      beat = null
      if (analyser && engine?.ctx.state === "running" && isSoundOn()) {
        analyser.getFloatTimeDomainData(samples)
        const rms = muralRmsLevel(samples)
        if (rms > 0.004) {
          const mix = engine.mixLevels()
          const clock = chooseMuralBeat(beatFor(engine, "a", mix.a), beatFor(engine, "b", mix.b), dominant)
          dominant = clock?.deck ?? null
          beat = clock?.beat ?? null
          analyser.getFloatFrequencyData(bins)
          const hz = engine.ctx.sampleRate / size
          target = {
            rms,
            subBass: muralBandLevel(bins, hz, 30, 60),
            bass: muralBandLevel(bins, hz, 60, 220),
            mid: muralBandLevel(bins, hz, 220, 2500),
            high: muralBandLevel(bins, hz, 2500, 12000),
          }
        }
      }
      for (const key of Object.keys(silence) as (keyof MuralAudioFrame)[]) {
        const next = target[key]
        const eased = level[key] + (next - level[key]) * (next > level[key] ? 0.48 : 0.23)
        level[key] = eased < 0.001 ? 0 : eased
      }
      send()
    }
    raf = requestAnimationFrame(step)
  }
  const stop = () => {
    cancelAnimationFrame(raf)
    raf = 0
    last = -Infinity
    detach()
    Object.assign(level, silence)
    beat = null
    dominant = null
    send()
  }
  const syncVisibility = () => {
    if (document.hidden) stop()
    else if (!raf) raf = requestAnimationFrame(step)
  }
  document.addEventListener("visibilitychange", syncVisibility, options)
  window.addEventListener("pagehide", stop, options)
  window.addEventListener("pageshow", syncVisibility, options)
  frame.addEventListener("load", send, options)
  syncVisibility()
  return () => {
    lifecycle.abort()
    stop()
  }
}
