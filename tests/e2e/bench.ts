/**
 * A test bench for the mixer. It runs in the browser: plain test signals go into
 * channels of a project, the real graph renders them, and the numbers come back.
 */
import { PlaybackGraph } from '../../src/audio/graph'
import { SampleBank } from '../../src/audio/sampleBank'
import { addTrack, createTrack } from '../../src/core/commands'
import { createEffect, type EffectType } from '../../src/core/effects'
import { insertEffect } from '../../src/core/mixer'
import type { Project } from '../../src/core/schema'
import { buildProject } from '../../src/content/recipe'
import { findSound } from '../../src/library/catalog'

export const RATE = 48000

export interface Source {
  /** Place of the track whose channel it goes into. */
  track: number
  wave: 'sine' | 'noise' | 'click'
  hertz?: number
  level?: number
  from?: number
  to?: number
  /** Only on one side. */
  side?: 0 | 1
}

/** An empty project with as many channels as asked for. The returns come first. */
export function channels(count: number): Project {
  let project = buildProject({
    id: 'bench',
    name: 'bench',
    hint: '',
    bpm: 120,
    key: { root: 0, scale: 'minor' },
    tracks: {},
    patterns: [{ name: 'p', bars: 1, parts: {} }],
  })
  for (let i = 0; i < count; i++) {
    project = addTrack(project, createTrack({ ...findSound('factory.kick.anvil')!, name: `t${i}` }))
  }
  return project
}

export const channelOf = (project: Project, track: number): string => project.tracks[track]!.channelId

/** One channel with one effect, for the simple cases. */
export function withEffect(type: EffectType, params: Record<string, number> = {}): Project {
  const project = channels(1)
  return insertEffect(project, channelOf(project, 0), createEffect(type, params))
}

/** What leaves the master, before the limiter that protects the speakers. */
export async function run(project: Project, sources: Source[], seconds = 1): Promise<Float32Array[]> {
  const ctx = new OfflineAudioContext(2, Math.round(seconds * RATE), RATE)
  const graph = await PlaybackGraph.create(ctx, new SampleBank(RATE, () => Promise.reject(new Error())))
  graph.sync(project)
  graph.output.disconnect()
  graph.mixer.output.connect(ctx.destination)
  // The limiter keeps running next to it, as it would.
  for (const { track, wave, hertz = 1000, level = 0.5, from = 0, to = seconds, side } of sources) {
    const length = Math.round((to - from) * RATE)
    const buffer = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: RATE })
    let state = 1
    const data = Float32Array.from({ length }, (_, i) => {
      if (wave === 'click') return i === 0 ? level : 0
      if (wave === 'sine') return level * Math.sin((2 * Math.PI * hertz * i) / RATE)
      state = (Math.imul(state, 1664525) + 1013904223) | 0
      return (level * state) / 2 ** 31
    })
    for (const at of side === undefined ? [0, 1] : [side]) buffer.copyToChannel(data, at)
    const source = new AudioBufferSourceNode(ctx, { buffer })
    source.connect(graph.mixer.inputOf(channelOf(project, track)))
    source.start(from)
  }
  const result = await ctx.startRendering()
  return [result.getChannelData(0), result.getChannelData(1)]
}

const part = (data: Float32Array, from: number, to: number) => data.subarray(from * RATE, to * RATE)

export const peak = (data: Float32Array, from = 0, to = 1e6) =>
  part(data, from, to).reduce((max, v) => Math.max(max, Math.abs(v)), 0)

export const rms = (data: Float32Array, from = 0, to = 1e6) => {
  const samples = part(data, from, to)
  return Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length)
}

export const db = (value: number) => 20 * Math.log10(value)

/** The largest difference between two signals. */
export const difference = (a: Float32Array, b: Float32Array) =>
  a.reduce((max, v, i) => Math.max(max, Math.abs(v - b[i]!)), 0)

/** Level of a single frequency, as the amplitude of its sine. */
export function tone(data: Float32Array, hertz: number, from = 0, to = 1e6): number {
  const samples = part(data, from, to)
  let [cos, sin] = [0, 0]
  samples.forEach((v, i) => {
    const angle = (2 * Math.PI * hertz * i) / RATE
    cos += v * Math.cos(angle)
    sin += v * Math.sin(angle)
  })
  return (2 * Math.hypot(cos, sin)) / samples.length
}

/** Samples louder than `level` after a pause, in seconds. */
export function onsets(data: Float32Array, level: number, pause = 0.02): number[] {
  const found: number[] = []
  let last = -Infinity
  data.forEach((v, i) => {
    if (Math.abs(v) < level) return
    if (i - last > pause * RATE) found.push(i / RATE)
    last = i
  })
  return found
}
