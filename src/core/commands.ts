import { newId } from './id'
import { copyEffects, dropUnused, ensureChannel, findChannel } from './mixer'
import { rootNear } from './music'
import {
  NAME_MAX,
  type Instrument,
  type MusicalKey,
  type Note,
  type Pattern,
  type Project,
  type SamplerInstrument,
  type BassInstrument,
  type Envelope,
  type Preset,
  type SynthInstrument,
  type Track,
  type TrackColor,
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
  color: TrackColor
  /** What kind of sound it is, like Kicks. */
  category?: string
  /** Set for sounds that are made while they play instead of being a recording. */
  preset?: Preset
  /**
   * How a sampler starts out with this sound. Left out, notes ring to their end
   * and a pitched sound cuts itself off, as an 808 should.
   */
  manner?: Partial<Omit<SamplerInstrument, 'type' | 'soundId'>>
}

/** A sampler that plays a recording just as it is. */
export const plainSampler = (soundId: string): SamplerInstrument => ({
  type: 'sampler',
  soundId,
  tune: 0,
  length: 1,
  mono: false,
  gate: false,
  region: { start: 0, end: 1 },
  loop: null,
  reverse: false,
  gainDb: 0,
  fadeIn: 0,
  fadeOut: 0,
  envelope: { attack: 0.001, decay: 0.3, sustain: 1, release: 0.12 },
  glide: 0,
})

export const DEFAULT_VELOCITY = 100
export const ACCENT_VELOCITY = 127

// Lookups

/** Every sound a project cannot do without. */
export const soundIdsOf = (project: Project): Set<string> =>
  new Set([
    ...project.tracks.map((track) => track.instrument.soundId),
    ...project.arrangement.clips.flatMap((clip) => (clip.type === 'audio' ? [clip.soundId] : [])),
  ])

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

export function uniqueName(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base
  // Cut, so the number does not push a long name over the limit of the schema.
  const stem = base.replace(/ \d+$/, '').slice(0, NAME_MAX - 5).trimEnd()
  for (let n = 2; ; n++) if (!taken.includes(`${stem} ${n}`)) return `${stem} ${n}`
}

/** Pitch a fresh note gets on a track that plays this sound. */
export const defaultPitch = (sound: SoundRef, key: MusicalKey) =>
  sound.pitched ? rootNear(sound.rootPitch, key) : sound.rootPitch

// Project

type ProjectSettings = Pick<Project, 'name' | 'bpm' | 'timeSignature' | 'key' | 'swing'>

export const updateProject = (project: Project, patch: Partial<ProjectSettings>): Project => {
  const next = { ...project, ...patch }
  const stretch = ticksPerBar(next.timeSignature) / ticksPerBar(project.timeSignature)
  return stretch === 1 ? next : stretchArrangement(next, stretch)
}

/** What was in bar five is in bar five after a change of the time signature as well. */
function stretchArrangement(project: Project, by: number): Project {
  const { clips, sections, loop } = project.arrangement
  const scale = (tick: number) => Math.round(tick * by)
  const between = (start: number, end: number) => Math.max(1, scale(end) - scale(start))
  return {
    ...project,
    arrangement: {
      ...project.arrangement,
      clips: clips.map((clip) =>
        clip.type === 'audio'
          ? { ...clip, start: scale(clip.start) }
          : {
              ...clip,
              start: scale(clip.start),
              length: between(clip.start, clip.start + clip.length),
              offset: scale(clip.offset),
              ...(clip.type === 'automation' && {
                points: clip.points.map((point) => ({ ...point, at: scale(point.at) })),
              }),
            },
      ),
      sections: sections.map((s) => ({
        ...s,
        start: scale(s.start),
        length: between(s.start, s.start + s.length),
      })),
      loop: loop && { start: scale(loop.start), end: scale(loop.start) + between(loop.start, loop.end) },
    },
  }
}

// Tracks

export const createInstrument = ({ id, preset, pitched, manner }: SoundRef): Instrument =>
  preset ? { ...preset, soundId: id } : { ...plainSampler(id), mono: pitched, ...manner }

export function createTrack(sound: SoundRef, name = sound.name): Track {
  return {
    id: newId(),
    name,
    color: sound.color,
    instrument: createInstrument(sound),
    channel: { gainDb: 0, pan: 0, mute: false, solo: false },
    channelId: newId(),
    chokeGroup: null,
  }
}

export function addTrack(project: Project, track: Track): Project {
  const name = uniqueName(
    track.name,
    project.tracks.map((t) => t.name),
  )
  return ensureChannel({ ...project, tracks: [...project.tracks, { ...track, name }] }, track.channelId)
}

export function removeTrack(project: Project, trackId: string): Project {
  const track = findTrack(project, trackId)
  if (!track) return project
  const next = {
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
  return dropUnused(next, track.channelId)
}

/** Puts a copy with all its steps and effects right below the original. */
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
    channelId: newId(),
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
  const next = { ...project, tracks: project.tracks.toSpliced(index + 1, 0, track), patterns }
  const channel = findChannel(project, source.channelId)
  if (!channel) return { project: ensureChannel(next, track.channelId), track }
  const copy = { ...channel, id: track.channelId, name: null, effects: copyEffects(channel.effects) }
  return { project: { ...next, mixer: [...project.mixer, copy] }, track }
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

export const updateSampler = (
  project: Project,
  trackId: string,
  patch: Partial<Omit<SamplerInstrument, 'type'>>,
) =>
  mapTrack(project, trackId, (t) =>
    t.instrument.type === 'sampler' ? { ...t, instrument: { ...t.instrument, ...patch } } : t,
  )

export const updateSynth = (
  project: Project,
  trackId: string,
  change: (synth: SynthInstrument) => SynthInstrument,
) =>
  mapTrack(project, trackId, (t) =>
    t.instrument.type === 'synth' ? { ...t, instrument: change(t.instrument) } : t,
  )

export const updateBass = (
  project: Project,
  trackId: string,
  patch: Partial<Omit<BassInstrument, 'type' | 'envelope'>> & { envelope?: Partial<Envelope> },
) =>
  mapTrack(project, trackId, (t) =>
    t.instrument.type === 'bass808'
      ? {
          ...t,
          instrument: {
            ...t.instrument,
            ...patch,
            envelope: { ...t.instrument.envelope, ...patch.envelope },
          },
        }
      : t,
  )

/**
 * Gives all notes one pitch, for sounds that have only one. A chord becomes a
 * single hit, its loudest note.
 */
export function flattenPitch(notes: readonly Note[], pitch: number): Note[] {
  const kept = new Map<number, Note>()
  for (const note of notes) {
    const rival = kept.get(note.start)
    if (!rival || note.velocity > rival.velocity) kept.set(note.start, note.pitch === pitch ? note : { ...note, pitch })
  }
  return [...kept.values()]
}

/**
 * Swaps the sound of a track. Notes keep their timing. Pitches survive between
 * two pitched sounds, and are reset when a drum is involved, because a snare
 * that was an 808 a second ago should not play three octaves down.
 */
/** Whether a track name only said what the old sound was, like Kick on a track that is a guitar now. */
function isOutdated(name: string, previous: SoundRef, next: SoundRef): boolean {
  if (name === previous.name) return true
  if (!previous.category || previous.category === next.category) return false
  const plain = name.toLowerCase().replace(/^(closed|open|low|high) /, '')
  return plain.length > 2 && previous.category.toLowerCase().includes(plain)
}

export function setTrackSound(
  project: Project,
  trackId: string,
  next: SoundRef,
  previous: SoundRef | undefined,
): Project {
  const track = findTrack(project, trackId)
  if (!track || track.instrument.soundId === next.id) return project
  const fresh = createInstrument(next)
  const swapped = mapTrack(project, trackId, (t) => ({
    ...t,
    // A name or a colour that somebody chose stays.
    name: previous && isOutdated(t.name, previous, next) ? next.name : t.name,
    color: previous && t.color === previous.color ? next.color : t.color,
    // Where a recording is cut belongs to that recording. How it is played is a matter of taste.
    instrument:
      t.instrument.type === 'sampler' && fresh.type === 'sampler'
        ? { ...fresh, tune: t.instrument.tune, length: t.instrument.length }
        : fresh,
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
        lanes: { ...pattern.lanes, [trackId]: flattenPitch(notes, pitch) },
      }
    }),
  }
}

// Patterns

/** Neighbours in this order are easy to tell apart. */
const PATTERN_COLORS: readonly TrackColor[] = [
  'cobalt',
  'brass',
  'plum',
  'moss',
  'ember',
  'indigo',
  'verdigris',
  'rust',
  'violet',
  'ash',
]

export const patternColor = (index: number) => PATTERN_COLORS[index % PATTERN_COLORS.length]!

/** The colour that fewest patterns have. */
function freeColor({ patterns }: Project): TrackColor {
  const uses = (color: TrackColor) => patterns.filter((p) => p.color === color).length
  return PATTERN_COLORS.reduce((best, color) => (uses(color) < uses(best) ? color : best))
}

export const createPattern = (name: string, bars = 1, color = patternColor(0)): Pattern => ({
  id: newId(),
  name,
  color,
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
  const pattern = createPattern(nextPatternName(project), bars, freeColor(project))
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
    color: freeColor(project),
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

/** Takes its clips along. The last one cannot be removed, a project always has somewhere to play. */
export function removePattern(project: Project, patternId: string): Project {
  if (project.patterns.length <= 1 || !findPattern(project, patternId)) return project
  const { arrangement } = project
  const clips = arrangement.clips.filter((c) => c.type !== 'pattern' || c.patternId !== patternId)
  return {
    ...project,
    patterns: project.patterns.filter((p) => p.id !== patternId),
    arrangement: clips.length === arrangement.clips.length ? arrangement : { ...arrangement, clips },
  }
}

export const renamePattern = (project: Project, patternId: string, name: string) =>
  mapPattern(project, patternId, (p) => (name.trim() ? { ...p, name: name.trim() } : p))

export const colorPattern = (project: Project, patternId: string, color: TrackColor) =>
  mapPattern(project, patternId, (p) => (p.color === color ? p : { ...p, color }))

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
