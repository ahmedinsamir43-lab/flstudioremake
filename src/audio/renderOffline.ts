import type { Pattern, Project } from '../core/schema'
import { collectNotes } from '../core/sequence'
import { patternTicks, secondsPerTick } from '../core/timing'
import { PlaybackGraph } from './graph'
import { SampleBank, samplesOf, type SampleReader } from './sampleBank'

export interface RenderOptions {
  sampleRate?: number
  loops?: number
  /** Seconds after the last bar for tails to ring out. */
  tail?: number
  /** Needed if the project uses samples of the user. */
  read?: SampleReader
}

const unreadable: SampleReader = (id) => Promise.reject(new Error(`Nobody can read ${id} here`))

/**
 * Renders a pattern faster than real time through the same sequence logic and
 * the same graph as live playback. The audio tests listen to this, and the
 * export dialog of phase 7 will write its result to a file.
 */
export async function renderPattern(
  project: Project,
  pattern: Pattern,
  { sampleRate = 44100, loops = 1, tail = 1.5, read = unreadable }: RenderOptions = {},
): Promise<AudioBuffer> {
  const ticks = patternTicks(pattern, project.timeSignature) * loops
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
  graph.sync(project)
  for (const { track, note, offset, length } of collectNotes(project, pattern, 0, ticks)) {
    graph.play(track, note, offset * tickSeconds, length * tickSeconds)
  }
  return ctx.startRendering()
}
