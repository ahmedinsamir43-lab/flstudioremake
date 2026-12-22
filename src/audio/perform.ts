import { hasAutomation } from '../core/automation'
import type { Project, Track } from '../core/schema'
import type { ScheduledNote } from '../core/sequence'
import { collectAudio, collectSong, collectSongHeld } from '../core/song'
import { secondsPerTick } from '../core/timing'
import type { PlaybackGraph } from './graph'

/** A drum that was hit before the start is over, a chord that is held is not. */
export const canJoin = ({ instrument }: Track) => instrument.type === 'synth' || instrument.gate

/** Seconds between two places of a knob that moves. The graph glides from one to the next. */
const AUTOMATION_STEP = 0.01

/** A stretch of the song and the context time at which it begins. */
export interface Stretch {
  time: number
  from: number
  to: number
  /** The song starts here or jumps here, so what is held here joins in. */
  joins: boolean
}

/**
 * Hands a stretch of the song to the graph. Live playback and exports both come
 * through here, so they cannot differ.
 */
export function performSong(
  graph: PlaybackGraph,
  project: Project,
  { time, from, to, joins }: Stretch,
  onNote: (note: ScheduledNote, at: number, seconds: number) => void = () => {},
): void {
  const tickSeconds = secondsPerTick(project.bpm)
  if (hasAutomation(project)) {
    const step = Math.max(1, Math.round(AUTOMATION_STEP / tickSeconds))
    for (let tick = from; tick < to; tick += step) {
      graph.automate(project, tick, time + (tick - from) * tickSeconds)
    }
  } else graph.rest(project)
  graph.playClips(
    collectAudio(project, from, to).map(({ clip, channelId, offset, into }) => ({
      clip,
      channelId,
      at: time + offset * tickSeconds,
      into: into * tickSeconds,
    })),
    time,
    project.bpm,
  )
  const held = joins ? collectSongHeld(project, from).filter((note) => canJoin(note.track)) : []
  for (const scheduled of [...held, ...collectSong(project, from, to)]) {
    const { track, note, offset, length, clip } = scheduled
    const at = time + offset * tickSeconds
    const seconds = length * tickSeconds
    if (graph.play(track, note, at, seconds, clip)) onNote(scheduled, at, seconds)
  }
}
