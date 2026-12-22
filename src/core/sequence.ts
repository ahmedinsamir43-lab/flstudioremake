import { laneSwing } from './grid'
import {
  CHANCE_MAX,
  type Note,
  type Pattern,
  type PatternClip,
  type Project,
  type Track,
} from './schema'
import { applySwing, patternTicks, ticksPerBar, ticksPerBeat } from './timing'

export interface ScheduledNote {
  track: Track
  note: Note
  /** Ticks after the start of the window. */
  offset: number
  /** How long it is held, in ticks. */
  length: number
  /** Which hit of a roll this is, 0 for a plain note. */
  part: number
  /** The clip it comes from while the song plays. */
  clip?: PatternClip
}

export interface ScheduledClick {
  offset: number
  accent: boolean
}

/**
 * Decides whether a note with a chance plays in one pass through the pattern.
 * Looks random but is computed from the note and the pass, so a beat is the
 * same after a reload, and an export contains what was heard.
 */
export function playsInPass(note: Pick<Note, 'id' | 'chance'>, pass: number): boolean {
  if (note.chance >= CHANCE_MAX) return true
  let hash = 0x811c9dc5 ^ Math.imul(pass + 1, 0x9e3779b1)
  for (let i = 0; i < note.id.length; i++) hash = Math.imul(hash ^ note.id.charCodeAt(i), 0x01000193)
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b)
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35)
  return ((hash ^ (hash >>> 16)) >>> 0) / 2 ** 32 < note.chance / CHANCE_MAX
}

/**
 * All notes that sound in the half-open window [from, to) of a looping pattern.
 *
 * This is the only place that decides what plays when. The live engine and the
 * offline renderer both call it, so an export cannot drift from playback.
 * Windows may be longer than the pattern and may cross the loop point.
 *
 * @param passed Passes that count as played before. It only matters for chances.
 */
export function collectNotes(
  project: Project,
  pattern: Pattern,
  from: number,
  to: number,
  passed = 0,
): ScheduledNote[] {
  const length = patternTicks(pattern, project.timeSignature)
  const events: ScheduledNote[] = []
  if (length <= 0 || to <= from) return events

  for (const track of project.tracks) {
    const notes = pattern.lanes[track.id]
    if (!notes) continue
    const swing = laneSwing(project, pattern, track.id)
    for (const note of notes) {
      // Notes past the end survive when a pattern is shortened, but stay silent.
      if (note.start >= length) continue
      const share = note.duration / note.repeat
      for (let part = 0; part < note.repeat; part++) {
        const performed = applySwing(note.start + part * share, swing)
        const held = applySwing(note.start + (part + 1) * share, swing) - performed
        // A roll may run over the end, but not into a first pass it did not start in.
        for (let pass = Math.max(0, Math.ceil((from - performed) / length)); ; pass++) {
          const at = performed + pass * length
          if (at >= to) break
          if (playsInPass(note, passed + pass)) {
            events.push({ track, note, offset: at - from, length: held, part })
          }
        }
      }
    }
  }
  return events.sort((a, b) => a.offset - b.offset)
}

/**
 * Notes that began before `tick` and are still held there, for a start in the
 * middle of a pattern. Rolls are left out, their next hit comes by itself.
 */
export function collectHeld(
  project: Project,
  pattern: Pattern,
  tick: number,
  { pass = 0, since = 0 }: { pass?: number; /** Notes from before this tick never began. */ since?: number } = {},
): ScheduledNote[] {
  return project.tracks.flatMap((track) => {
    const swing = laneSwing(project, pattern, track.id)
    return (pattern.lanes[track.id] ?? []).flatMap((note) => {
      const start = applySwing(note.start, swing)
      const end = applySwing(note.start + note.duration, swing)
      const held = note.repeat === 1 && start >= since && start < tick && end > tick
      return held && playsInPass(note, pass)
        ? [{ track, note, offset: 0, length: end - tick, part: 0 }]
        : []
    })
  })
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
