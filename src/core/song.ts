import type { Arrangement, AudioClip, Clip, Pattern, PatternClip, Project } from './schema'
import { collectHeld, collectNotes, type ScheduledNote } from './sequence'
import { patternTicks, secondsToTicks, ticksPerBar } from './timing'

/**
 * Reads the arrangement: how long a clip is, who can be heard, and what sounds
 * when. The counterpart to sequence.ts, which does the same for one pattern.
 * How the arrangement is changed is in arrangement.ts.
 */

const audioTicks = (clip: AudioClip, bpm: number) =>
  Math.max(1, Math.round(secondsToTicks(clip.seconds, bpm)))

export const clipLength = (project: Project, clip: Clip): number =>
  clip.type === 'audio' ? audioTicks(clip, project.bpm) : clip.length

export const clipEnd = (project: Project, clip: Clip): number => clip.start + clipLength(project, clip)

export const findClip = (project: Project, id: string): Clip | undefined =>
  project.arrangement.clips.find((clip) => clip.id === id)

/** Up to the end of the bar in which the last sound ends. 0 if there are none. */
export function songTicks(project: Project): number {
  const bar = ticksPerBar(project.timeSignature)
  const end = project.arrangement.clips.reduce(
    (last, clip) => (clip.type === 'automation' ? last : Math.max(last, clipEnd(project, clip))),
    0,
  )
  // The last breath of a recording does not need a bar of its own.
  return end === 0 ? 0 : Math.max(1, Math.ceil(end / bar - 1 / 32)) * bar
}

export const isSongEmpty = (project: Project) => songTicks(project) === 0

/** What repeats while the loop is on. Null if there is nothing to play. */
export function songCycle(project: Project): { start: number; end: number } | null {
  if (project.arrangement.loop) return project.arrangement.loop
  const end = songTicks(project)
  return end ? { start: 0, end } : null
}

/** Rows and groups work like tracks: solo wins over everything except a mute. */
export function audibleRows({ rows, groups }: Arrangement): Set<string> {
  const groupOf = new Map(groups.map((group) => [group.id, group]))
  const hasSolo = rows.some((r) => r.solo) || groups.some((g) => g.solo)
  const audible = rows.filter((row) => {
    const group = row.groupId === null ? undefined : groupOf.get(row.groupId)
    if (row.mute || group?.mute) return false
    return !hasSolo || row.solo || group?.solo
  })
  return new Set(audible.map((row) => row.id))
}

const audibleClips = ({ arrangement }: Project): Clip[] => {
  const rows = audibleRows(arrangement)
  return arrangement.clips.filter((clip) => rows.has(clip.rowId))
}

interface Placed {
  clip: PatternClip
  pattern: Pattern
  /** Length of the pattern. */
  size: number
  /** Where the first pass of the pattern would begin, even if the clip starts later. */
  origin: number
  end: number
}

function placedPatterns(project: Project): Placed[] {
  const patterns = new Map(project.patterns.map((p) => [p.id, p]))
  return audibleClips(project).flatMap((clip) => {
    const pattern = clip.type === 'pattern' ? patterns.get(clip.patternId) : undefined
    if (clip.type !== 'pattern' || !pattern) return []
    const size = patternTicks(pattern, project.timeSignature)
    return [{ clip, pattern, size, origin: clip.start - clip.offset, end: clip.start + clip.length }]
  })
}

/** Chances fall differently in every clip, but always the same in the same place. */
const passesBefore = ({ clip, size }: Placed) => Math.round(clip.start / size)

/** All notes that sound in the half-open window [from, to) of the song. Notes end with their clip. */
export function collectSong(project: Project, from: number, to: number): ScheduledNote[] {
  return placedPatterns(project)
    .flatMap((placed) => {
      const { clip, pattern, origin, end } = placed
      const start = Math.max(from, clip.start)
      const stop = Math.min(to, end)
      if (start >= stop) return []
      const notes = collectNotes(project, pattern, start - origin, stop - origin, passesBefore(placed))
      return notes.map((note) => ({
        ...note,
        offset: start + note.offset - from,
        length: Math.min(note.length, end - start - note.offset),
        clip,
      }))
    })
    .sort((a, b) => a.offset - b.offset)
}

/** Notes that began before `tick` and are still held there, for a start in the middle of the song. */
export function collectSongHeld(project: Project, tick: number): ScheduledNote[] {
  return placedPatterns(project).flatMap((placed) => {
    const { clip, pattern, size, origin, end } = placed
    if (clip.start >= tick || end <= tick) return []
    const pass = Math.floor((tick - origin) / size)
    const passStart = origin + pass * size
    return collectHeld(project, pattern, tick - passStart, {
      pass: passesBefore(placed) + pass,
      since: clip.start - passStart,
    }).map((note) => ({ ...note, length: Math.min(note.length, end - tick), clip }))
  })
}

export interface ScheduledAudio {
  clip: AudioClip
  /** The insert of the mixer that its row goes through. */
  channelId: string | null
  /** Ticks after the start of the window. */
  offset: number
  /** Ticks of the clip that are over by then. Only a start in the middle has some. */
  into: number
}

/** All recordings that can be heard in the window [from, to), also those that began earlier. */
export function collectAudio(project: Project, from: number, to: number): ScheduledAudio[] {
  const channels = new Map(project.arrangement.rows.map((row) => [row.id, row.channelId]))
  return audibleClips(project).flatMap((clip) => {
    if (clip.type !== 'audio' || clip.start >= to || clipEnd(project, clip) <= from) return []
    return [
      {
        clip,
        channelId: channels.get(clip.rowId) ?? null,
        offset: Math.max(0, clip.start - from),
        into: Math.max(0, from - clip.start),
      },
    ]
  })
}

/** Where a pattern is while the song is at `tick`, or null if it does not play there. */
export function patternPosition(project: Project, patternId: string, tick: number): number | null {
  const placed = placedPatterns(project).find(
    ({ clip, end }) => clip.patternId === patternId && clip.start <= tick && tick < end,
  )
  return placed ? (tick - placed.origin) % placed.size : null
}
