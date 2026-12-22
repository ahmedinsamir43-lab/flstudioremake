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
}

const unreadable: SampleReader = (id) => Promise.reject(new Error(`Nobody can read ${id} here`))

/** Seconds of music that are handed to the graph at once. */
const PIECE = 2
/** How far ahead of its first note a piece is handed over. */
const AHEAD = 0.05

/**
 * Renders faster than real time through the same sequence logic and the same
 * graph as live playback. The audio tests listen to this, and the export dialog
 * of phase 7 will write its result to a file.
 *
 * Notes are not scheduled all at once. A song has thousands of them, and every
 * one costs time from the moment it exists, not from the moment it sounds.
 */
async function render(
  project: Project,
  ticks: number,
  { sampleRate = 44100, tail = 1.5, read = unreadable }: RenderOptions,
  perform: (graph: PlaybackGraph, time: number, from: number, to: number) => void,
  /** How the mixer stands when the first sample is heard. */
  start = project,
): Promise<AudioBuffer> {
  const tickSeconds = secondsPerTick(project.bpm)
  const ctx = new OfflineAudioContext(
    2,
    Math.ceil((ticks * tickSeconds + tail) * sampleRate),
    sampleRate,
  )
  const bank = new SampleBank(sampleRate, read, (_id, error) => {
    throw error
  })
  await bank.loadAll(samplesOf(project))
  const graph = await PlaybackGraph.create(ctx, bank)
  graph.sync(start)

  // Firefox cannot stop on the way, there everything has to be known before the start.
  const size = typeof ctx.suspend === 'function' ? Math.ceil(PIECE / tickSeconds) : ticks
  let failed: unknown = null
  for (let from = 0; from < ticks; from += size) {
    const time = from * tickSeconds
    const next = () => perform(graph, time, from, Math.min(from + size, ticks))
    if (from === 0) next()
    else {
      void ctx.suspend(time - AHEAD).then(() => {
        try {
          next()
        } catch (error) {
          failed ??= error
        }
        return ctx.resume()
      })
    }
  }
  const buffer = await ctx.startRendering()
  if (failed) throw failed
  return buffer
}

export function renderPattern(
  project: Project,
  pattern: Pattern,
  { loops = 1, ...options }: RenderOptions & { loops?: number } = {},
): Promise<AudioBuffer> {
  const ticks = patternTicks(pattern, project.timeSignature) * loops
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
  return render(
    project,
    Math.max(0, last - first),
    options,
    (graph, time, from, to) =>
      performSong(graph, project, {
        time,
        from: first + from,
        to: first + to,
        joins: from === 0 && first > 0,
      }),
    withAutomation(project, first),
  )
}
