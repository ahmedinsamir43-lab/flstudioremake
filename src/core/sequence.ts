import type { Note, Pattern, Project, Track } from './schema'
import { applySwing, patternTicks, ticksPerBar, ticksPerBeat } from './timing'

export interface ScheduledNote {
  track: Track
  note: Note
  /** Ticks after the start of the window. */
  offset: number
}

export interface ScheduledClick {
  offset: number
  accent: boolean
}

/**
 * All notes that sound in the half-open window [from, to) of a looping pattern.
 *
 * This is the only place that decides what plays when. The live engine and the
 * offline renderer both call it, so an export cannot drift from playback.
 * Windows may be longer than the pattern and may cross the loop point.
 */
export function collectNotes(
  project: Project,
  pattern: Pattern,
  from: number,
  to: number,
): ScheduledNote[] {
  const length = patternTicks(pattern, project.timeSignature)
  const events: ScheduledNote[] = []
  if (length <= 0 || to <= from) return events

  for (const track of project.tracks) {
    const notes = pattern.lanes[track.id]
    if (!notes) continue
    for (const note of notes) {
      // Notes past the end survive when a pattern is shortened, but stay silent.
      if (note.start >= length) continue
      const performed = applySwing(note.start, project.swing)
      const firstLoop = Math.ceil((from - performed) / length)
      for (let at = performed + firstLoop * length; at < to; at += length) {
        events.push({ track, note, offset: at - from })
      }
    }
  }
  return events.sort((a, b) => a.offset - b.offset)
}

export function collectClicks(project: Project, from: number, to: number): ScheduledClick[] {
  const beat = ticksPerBeat(project.timeSignature)
  const bar = ticksPerBar(project.timeSignature)
  const clicks: ScheduledClick[] = []
  for (let at = Math.ceil(from / beat) * beat; at < to; at += beat) {
    clicks.push({ offset: at - from, accent: at % bar === 0 })
  }
  return clicks
}

/** Solo wins over everything except an explicit mute on the same track. */
export function isAudible(project: Project, track: Track): boolean {
  if (track.channel.mute) return false
  return track.channel.solo || !project.tracks.some((t) => t.channel.solo)
}
