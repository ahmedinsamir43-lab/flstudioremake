import { newId } from './id'
import { rootNear } from './music'
import {
  type Instrument,
  type MusicalKey,
  type Note,
  type Pattern,
  type Project,
  type Track,
} from './schema'
import { clamp, ticksPerBar } from './timing'

/**
 * Every edit is a pure function from project to project. The UI, undo, tests
 * and later the AI assistant share these, so nobody can edit behind the back of
 * the history. A command returns the same reference when nothing changed.
 */

/** What an edit needs to know about a sound, without knowing the library. */
export interface SoundRef {
  id: string
  name: string
  /** Pitch at which the sound plays back untransposed. */
  rootPitch: number
  /** Pitched sounds follow the key, drums always play at their root. */
  pitched: boolean
}

export const DEFAULT_VELOCITY = 100
export const ACCENT_VELOCITY = 127

// Lookups

export const findTrack = (project: Project, trackId: string | null) =>
  project.tracks.find((t) => t.id === trackId)

export const findPattern = (project: Project, patternId: string | null) =>
  project.patterns.find((p) => p.id === patternId)

// Helpers

function mapTrack(project: Project, trackId: string, fn: (t: Track) => Track): Project {
  let changed = false
  const tracks = project.tracks.map((track) => {
    if (track.id !== trackId) return track
    const next = fn(track)
    if (next !== track) changed = true
    return next
  })
  return changed ? { ...project, tracks } : project
}

export function mapPattern(project: Project, patternId: string, fn: (p: Pattern) => Pattern): Project {
  let changed = false
  const patterns = project.patterns.map((pattern) => {
    if (pattern.id !== patternId) return pattern
    const next = fn(pattern)
    if (next !== pattern) changed = true
    return next
  })
  return changed ? { ...project, patterns } : project
}

export function mapLane(
  project: Project,
  patternId: string,
  trackId: string,
  fn: (notes: readonly Note[]) => readonly Note[],
): Project {
  if (!findTrack(project, trackId)) return project
  return mapPattern(project, patternId, (pattern) => {
    const before = pattern.lanes[trackId] ?? []
    const after = fn(before)
    return after === before
      ? pattern
      : { ...pattern, lanes: { ...pattern.lanes, [trackId]: [...after] } }
  })
}

function uniqueName(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base
  const stem = base.replace(/ \d+$/, '')
  for (let n = 2; ; n++) if (!taken.includes(`${stem} ${n}`)) return `${stem} ${n}`
}

/** Pitch a fresh note gets on a track that plays this sound. */
export const defaultPitch = (sound: SoundRef, key: MusicalKey) =>
  sound.pitched ? rootNear(sound.rootPitch, key) : sound.rootPitch

// Project

type ProjectSettings = Pick<Project, 'name' | 'bpm' | 'timeSignature' | 'key' | 'swing' | 'master'>

export const updateProject = (project: Project, patch: Partial<ProjectSettings>): Project => ({
  ...project,
  ...patch,
})

// Tracks

export function createTrack(sound: SoundRef, name = sound.name): Track {
  return {
    id: newId(),
    name,
    instrument: { type: 'sampler', soundId: sound.id, tune: 0, length: 1, mono: sound.pitched },
    channel: { gainDb: 0, pan: 0, mute: false, solo: false },
    chokeGroup: null,
  }
}

export function addTrack(project: Project, track: Track): Project {
  const name = uniqueName(
    track.name,
    project.tracks.map((t) => t.name),
  )
  return { ...project, tracks: [...project.tracks, { ...track, name }] }
}

export function removeTrack(project: Project, trackId: string): Project {
  if (!findTrack(project, trackId)) return project
  return {
    ...project,
    tracks: project.tracks.filter((t) => t.id !== trackId),
    patterns: project.patterns.map((pattern) => {
      if (!(trackId in pattern.lanes) && !(trackId in pattern.divisions)) return pattern
      const lanes = { ...pattern.lanes }
      const divisions = { ...pattern.divisions }
      delete lanes[trackId]
      delete divisions[trackId]
      return { ...pattern, lanes, divisions }
    }),
  }
}

/** Puts a copy with all its steps right below the original. */
export function duplicateTrack(
  project: Project,
  trackId: string,
): { project: Project; track: Track } | null {
  const index = project.tracks.findIndex((t) => t.id === trackId)
  const source = project.tracks[index]
  if (!source) return null
  const track: Track = {
    ...source,
    id: newId(),
    name: uniqueName(
      source.name,
      project.tracks.map((t) => t.name),
    ),
  }
  const patterns = project.patterns.map((pattern) => {
    const notes = pattern.lanes[trackId]
    const division = pattern.divisions[trackId]
    return {
      ...pattern,
      lanes: notes
        ? { ...pattern.lanes, [track.id]: notes.map((n) => ({ ...n, id: newId() })) }
        : pattern.lanes,
      divisions: division ? { ...pattern.divisions, [track.id]: division } : pattern.divisions,
    }
  })
  return { project: { ...project, tracks: project.tracks.toSpliced(index + 1, 0, track), patterns }, track }
}

/** Moves a track to a new place in the list. The order is also the number keys'. */
export function moveTrack(project: Project, trackId: string, to: number): Project {
  const from = project.tracks.findIndex((t) => t.id === trackId)
  const track = project.tracks[from]
  const target = clamp(to, 0, project.tracks.length - 1)
  if (!track || target === from) return project
  return { ...project, tracks: project.tracks.toSpliced(from, 1).toSpliced(target, 0, track) }
}

export const setChokeGroup = (project: Project, trackId: string, chokeGroup: string | null) =>
  mapTrack(project, trackId, (t) => (t.chokeGroup === chokeGroup ? t : { ...t, chokeGroup }))

export const updateTrack = (project: Project, trackId: string, patch: Partial<Omit<Track, 'id'>>) =>
  mapTrack(project, trackId, (t) => ({ ...t, ...patch }))

export const renameTrack = (project: Project, trackId: string, name: string) =>
  mapTrack(project, trackId, (t) => (name.trim() ? { ...t, name: name.trim() } : t))

export const updateChannel = (project: Project, trackId: string, patch: Partial<Track['channel']>) =>
  mapTrack(project, trackId, (t) => ({ ...t, channel: { ...t.channel, ...patch } }))

export const updateInstrument = (
  project: Project,
  trackId: string,
  patch: Partial<Omit<Instrument, 'type'>>,
) => mapTrack(project, trackId, (t) => ({ ...t, instrument: { ...t.instrument, ...patch } }))

/**
 * Swaps the sound of a track. Notes keep their timing. Pitches survive between
 * two pitched sounds, and are reset when a drum is involved, because a snare
 * that was an 808 a second ago should not play three octaves down.
 */
export function setTrackSound(
  project: Project,
  trackId: string,
  next: SoundRef,
  previous: SoundRef | undefined,
): Project {
  const track = findTrack(project, trackId)
  if (!track || track.instrument.soundId === next.id) return project
  const swapped = mapTrack(project, trackId, (t) => ({
    ...t,
    name: previous && t.name === previous.name ? next.name : t.name,
    instrument: { ...t.instrument, soundId: next.id, mono: next.pitched },
  }))
  if (next.pitched && previous?.pitched) return swapped
  const pitch = defaultPitch(next, project.key)
  return {
    ...swapped,
    patterns: swapped.patterns.map((pattern) => {
      const notes = pattern.lanes[trackId]
      if (!notes?.some((n) => n.pitch !== pitch)) return pattern
      return {
        ...pattern,
        lanes: { ...pattern.lanes, [trackId]: notes.map((n) => ({ ...n, pitch })) },
      }
    }),
  }
}

// Patterns

export const createPattern = (name: string, bars = 1): Pattern => ({
  id: newId(),
  name,
  bars,
  lanes: {},
  divisions: {},
})

const nextPatternName = (project: Project) => {
  const taken = project.patterns.map((p) => p.name)
  for (let n = project.patterns.length + 1; ; n++) {
    if (!taken.includes(`Pattern ${n}`)) return `Pattern ${n}`
  }
}

export function addPattern(project: Project, bars = 1): { project: Project; pattern: Pattern } {
  const pattern = createPattern(nextPatternName(project), bars)
  return { project: { ...project, patterns: [...project.patterns, pattern] }, pattern }
}

export function duplicatePattern(
  project: Project,
  patternId: string,
): { project: Project; pattern: Pattern } | null {
  const index = project.patterns.findIndex((p) => p.id === patternId)
  const source = project.patterns[index]
  if (!source) return null
  const pattern: Pattern = {
    ...source,
    id: newId(),
    name: uniqueName(
      source.name,
      project.patterns.map((p) => p.name),
    ),
    lanes: Object.fromEntries(
      Object.entries(source.lanes).map(([trackId, notes]) => [
        trackId,
        notes.map((n) => ({ ...n, id: newId() })),
      ]),
    ),
  }
  const patterns = [...project.patterns]
  patterns.splice(index + 1, 0, pattern)
  return { project: { ...project, patterns }, pattern }
}

/** The last pattern cannot be removed, a project always has somewhere to play. */
export function removePattern(project: Project, patternId: string): Project {
  if (project.patterns.length <= 1 || !findPattern(project, patternId)) return project
  return { ...project, patterns: project.patterns.filter((p) => p.id !== patternId) }
}

export const renamePattern = (project: Project, patternId: string, name: string) =>
  mapPattern(project, patternId, (p) => (name.trim() ? { ...p, name: name.trim() } : p))

export const clearPattern = (project: Project, patternId: string) =>
  mapPattern(project, patternId, (p) => (Object.keys(p.lanes).length ? { ...p, lanes: {} } : p))

/**
 * Changes the length. Growing into empty bars repeats what is there, so a one
 * bar groove becomes a two bar groove instead of a groove and a hole. Shrinking
 * only hides notes: growing again brings them back.
 */
export function setPatternBars(project: Project, patternId: string, bars: number): Project {
  const barTicks = ticksPerBar(project.timeSignature)
  return mapPattern(project, patternId, (pattern) => {
    if (bars === pattern.bars) return pattern
    const oldLength = pattern.bars * barTicks
    const newLength = bars * barTicks
    const hasHidden = Object.values(pattern.lanes).some((notes) =>
      notes.some((n) => n.start >= oldLength && n.start < newLength),
    )
    if (bars < pattern.bars || hasHidden) return { ...pattern, bars }
    const lanes = Object.fromEntries(
      Object.entries(pattern.lanes).map(([trackId, notes]) => {
        const source = notes.filter((n) => n.start < oldLength)
        const out = [...source]
        for (let at = oldLength; at < newLength; at += oldLength) {
          for (const note of source) {
            if (note.start + at < newLength) {
              out.push({ ...note, id: newId(), start: note.start + at })
            }
          }
        }
        return [trackId, out]
      }),
    )
    return { ...pattern, bars, lanes }
  })
}

export const clearLane = (project: Project, patternId: string, trackId: string) =>
  mapLane(project, patternId, trackId, (notes) => (notes.length ? [] : notes))
