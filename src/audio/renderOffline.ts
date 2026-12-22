import { withAutomation } from '../core/automation'
import type { Pattern, Project } from '../core/schema'
import { collectNotes } from '../core/sequence'
import { songTicks } from '../core/song'
import { patternTicks, secondsPerTick } from '../core/timing'
import { PlaybackGraph } from './graph'
import { performSong } from './perform'
import { SampleBank, samplesOf, type SampleReader } from './sampleBank'

export interface RenderOptions {
  sampleRate?: number
  /** Seconds after the last bar for tails to ring out. */
  tail?: number
  /** Needed if the project uses samples of the user. */
  read?: SampleReader
  /** Sounds that are loaded already, for several renders in a row. */
  bank?: SampleBank
  /** How often it plays, one time right behind the other. */
  passes?: number
  /** Seconds that the sound arrives late, because effects look ahead. */
  onLatency?: (seconds: number) => void
  /** From 0 to 1. Firefox says nothing until it is done. */
  onProgress?: (share: number) => void
  signal?: AbortSignal
}

const unreadable: SampleReader = (id) => Promise.reject(new Error(`Nobody can read ${id} here`))

/** Seconds of music that are handed to the graph at once. */
const PIECE = 2
/** How far ahead of its first note a piece is handed over. */
const AHEAD = 0.05

/**
 * Renders faster than real time through the same sequence logic and the same
 * graph as live playback. The audio tests listen to this, and bounce.ts makes files
 * out of it.
 *
 * Notes are not scheduled all at once. A song has thousands of them, and every
 * one costs time from the moment it exists, not from the moment it sounds.
 */
async function render(
  project: Project,
  ticks: number,
  options: RenderOptions,
  perform: (graph: PlaybackGraph, time: number, from: number, to: number) => void,
  /** How the mixer stands when the first sample is heard. */
  start = project,
): Promise<AudioBuffer> {
  const { sampleRate = 44100, tail = 1.5, read = unreadable, signal, onProgress, onLatency } = options
  const tickSeconds = secondsPerTick(project.bpm)
  const seconds = ticks * tickSeconds + tail
  const bank =
    options.bank ??
    new SampleBank(sampleRate, read, (_id, error) => {
      throw error
    })
  await bank.loadAll(samplesOf(project))
  signal?.throwIfAborted()
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate)
  const graph = await PlaybackGraph.create(ctx, bank)
  graph.sync(start)
  onLatency?.(graph.latency)

  // Firefox cannot stop on the way, there everything has to be known before the start.
  const size = typeof ctx.suspend === 'function' ? Math.ceil(PIECE / tickSeconds) : ticks
  let failed: unknown = null
  // Nothing can end an offline context. It is left standing at the next stop.
  let stop: (reason: unknown) => void
  const stopped = new Promise<never>((_, reject) => (stop = reject))
  for (let from = 0; from < ticks; from += size) {
    const time = from * tickSeconds
    const next = () => perform(graph, time, from, Math.min(from + size, ticks))
    if (from === 0) next()
    else {
      void ctx.suspend(time - AHEAD).then(() => {
        if (signal?.aborted) {
          stop(signal.reason)
          return
        }
        onProgress?.(time / seconds)
        try {
          next()
        } catch (error) {
          failed ??= error
        }
        return ctx.resume()
      })
    }
  }
  const buffer = await Promise.race([ctx.startRendering(), stopped])
  signal?.throwIfAborted()
  if (failed) throw failed
  return buffer
}

export function renderPattern(
  project: Project,
  pattern: Pattern,
  options: RenderOptions = {},
): Promise<AudioBuffer> {
  const ticks = patternTicks(pattern, project.timeSignature) * (options.passes ?? 1)
  const tickSeconds = secondsPerTick(project.bpm)
  return render(project, ticks, options, (graph, time, from, to) => {
    for (const { track, note, offset, length } of collectNotes(project, pattern, from, to)) {
      graph.play(track, note, time + offset * tickSeconds, length * tickSeconds)
    }
  })
}

/** Renders the arrangement, or the part of it between two ticks. */
export function renderSong(
  project: Project,
  { from: first = 0, to: last = songTicks(project), ...options }: RenderOptions & { from?: number; to?: number } = {},
): Promise<AudioBuffer> {
  const size = Math.max(0, last - first)
  const tickSeconds = secondsPerTick(project.bpm)
  const perform = (graph: PlaybackGraph, time: number, from: number, to: number) => {
    // A piece may lie across the end of a pass.
    for (let at = from; at < to; ) {
      const position = at % size
      const next = Math.min(to - at, size - position)
      const now = time + (at - from) * tickSeconds
      if (at > 0 && position === 0) graph.leave(now)
      performSong(graph, project, {
        time: now,
        from: first + position,
        to: first + position + next,
        joins: position === 0,
      })
      at += next
    }
  }
  return render(project, size * (options.passes ?? 1), options, perform, withAutomation(project, first))
}
