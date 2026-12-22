import { mapLane } from './commands'
import { newId } from './id'
import { isInKey, snapToKey, stepInKey } from './music'
import { CHANCE_MAX, type MusicalKey, type Note, type Project } from './schema'
import { clamp } from './timing'

/**
 * Free edits of notes, for the piano roll and for everything that writes
 * melodies. The functions on plain note lists do the thinking and keep a group
 * in shape at the edges. {@link putNotes} and {@link removeNotes} are the
 * commands that write the result into a project.
 */

export type NewNote = Pick<Note, 'start' | 'duration' | 'pitch' | 'velocity'>

export const createNote = (value: NewNote): Note => ({
  id: newId(),
  repeat: 1,
  chance: CHANCE_MAX,
  ...value,
})

const isSame = (a: Note, b: Note) => (Object.keys(a) as (keyof Note)[]).every((key) => a[key] === b[key])

/** Adds notes, or replaces those that are there with the same id. */
export function putNotes(
  project: Project,
  patternId: string,
  trackId: string,
  notes: readonly Note[],
): Project {
  if (!notes.length) return project
  return mapLane(project, patternId, trackId, (lane) => {
    const incoming = new Map(notes.map((note) => [note.id, note]))
    let changed = false
    const kept = lane.map((note) => {
      const next = incoming.get(note.id)
      incoming.delete(note.id)
      // A drag that ends where it began should not leave a step in the history.
      if (!next || isSame(note, next)) return note
      changed = true
      return next
    })
    return changed || incoming.size ? [...kept, ...incoming.values()] : lane
  })
}

export const removeNotes = (
  project: Project,
  patternId: string,
  trackId: string,
  ids: ReadonlySet<string>,
): Project =>
  mapLane(project, patternId, trackId, (lane) => {
    const kept = lane.filter((note) => !ids.has(note.id))
    return kept.length === lane.length ? lane : kept
  })

const endOf = (note: Pick<Note, 'start' | 'duration'>) => note.start + note.duration

/** Moves a group in time. It stops as one when its first or last note reaches an edge. */
export function shiftNotes(notes: readonly Note[], ticks: number, end: number): Note[] {
  const first = Math.min(...notes.map((n) => n.start))
  const room = Math.max(0, end - Math.max(...notes.map(endOf)))
  const move = clamp(Math.round(ticks), -first, room)
  return notes.map((note) => ({ ...note, start: note.start + move }))
}

/** Moves a group up or down by semitones, without squashing it at the ends of the keyboard. */
export function transposeNotes(notes: readonly Note[], semitones: number): Note[] {
  const pitches = notes.map((n) => n.pitch)
  const move = clamp(semitones, -Math.min(...pitches), 127 - Math.max(...pitches))
  return notes.map((note) => ({ ...note, pitch: note.pitch + move }))
}

/** Moves a group by steps of the scale, so a chord stays in key and changes its colour. */
export function transposeInKey(notes: readonly Note[], steps: number, key: MusicalKey): Note[] {
  for (let left = steps; left !== 0; left -= Math.sign(steps)) {
    const moved = notes.map((note) => ({ ...note, pitch: stepInKey(note.pitch, left, key) }))
    if (moved.every((n) => n.pitch >= 0 && n.pitch <= 127)) return moved
  }
  return [...notes]
}

/** Changes how long notes are held. None gets shorter than `min` or longer than the pattern. */
export const resizeNotes = (notes: readonly Note[], ticks: number, min: number, end: number): Note[] =>
  notes.map((note) => ({
    ...note,
    duration: clamp(
      Math.round(note.duration + ticks),
      Math.min(min, note.duration),
      Math.max(min, end - note.start),
    ),
  }))

/**
 * Moves the start of notes to the closest grid line and keeps their length. A
 * note just before the end belongs to the next first beat. Where two notes of
 * one pitch meet, the louder stays.
 */
export function quantizeNotes(notes: readonly Note[], grid: number, end: number): Note[] {
  const kept = new Map<string, Note>()
  for (const note of notes) {
    const start = (Math.round(note.start / grid) * grid) % end
    const key = `${start}:${note.pitch}`
    const rival = kept.get(key)
    if (rival && rival.velocity >= note.velocity) continue
    kept.set(key, { ...note, start, duration: Math.min(note.duration, end - start) })
  }
  return [...kept.values()]
}

export const outsideKey = (notes: readonly Note[], key: MusicalKey) =>
  notes.filter((note) => !isInKey(note.pitch, key))

export const moveIntoKey = (notes: readonly Note[], key: MusicalKey): Note[] =>
  outsideKey(notes, key).map((note) => ({ ...note, pitch: snapToKey(note.pitch, key) }))

/** Longest a new note may be before it runs into the next one of the same pitch. */
export function roomFor(notes: readonly Note[], start: number, pitch: number, end: number): number {
  const next = notes.filter((n) => n.pitch === pitch && n.start > start).map((n) => n.start)
  return Math.min(end, ...next) - start
}

/** Notes on their way to another place. Their starts count from the start of the clip. */
/** The notes that started last before `tick`. A pattern loops, so before its start comes its end. */
export function lastBefore(notes: readonly Note[], tick: number, end: number): Note[] {
  const inside = notes.filter((n) => n.start < end)
  const earlier = inside.filter((n) => n.start < tick)
  const candidates = earlier.length ? earlier : inside
  const start = candidates.reduce((latest, n) => Math.max(latest, n.start), 0)
  return candidates.filter((n) => n.start === start)
}

export interface NoteClip {
  /** Where it was taken from. */
  start: number
  /** Rounded up to full grid lines, so that repeats follow each other. */
  length: number
  notes: readonly Note[]
}

export function clipNotes(notes: readonly Note[], grid: number): NoteClip | null {
  if (!notes.length) return null
  const start = Math.floor(Math.min(...notes.map((n) => n.start)) / grid) * grid
  const length = Math.ceil((Math.max(...notes.map(endOf)) - start) / grid) * grid
  return { start, length, notes: notes.map((note) => ({ ...note, start: note.start - start })) }
}

/** Fresh copies of a clip at a position. What does not fit in front of `end` is left out. */
export const placeClip = (clip: NoteClip, start: number, end: number): Note[] =>
  clip.notes
    .map((note) => ({ ...note, id: newId(), start: note.start + start }))
    .filter((note) => note.start < end)

/** The first free place for a clip: where it came from, or behind copies that are there. */
export function placeFor(clip: NoteClip, lane: readonly Note[]): number {
  const taken = new Set(lane.map((n) => `${n.start}:${n.pitch}`))
  let start = clip.start
  while (clip.notes.every((n) => taken.has(`${n.start + start}:${n.pitch}`))) start += clip.length
  return start
}

// Strumming

/** Notes that start this close together and overlap are one chord, strummed or not. */
const CHORD_REACH = 90
/** Ticks from string to string, about 12 ms at 120 BPM. */
const STRING_GAP = 12

function chordsIn(notes: readonly Note[]): Note[][] {
  const chords: Note[][] = []
  for (const note of [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch)) {
    const chord = chords.at(-1)
    const first = chord?.[0]
    const belongs =
      chord && first && note.start - first.start < CHORD_REACH && chord.every((n) => note.start < endOf(n))
    if (belongs) chord.push(note)
    else chords.push([note])
  }
  return chords
}

export type Strum = 'down' | 'up' | 'together'

/** How the chords among these notes are played now, or null if there is no chord. */
export function strumOf(notes: readonly Note[]): Strum | null {
  const chord = chordsIn(notes).find((c) => c.length > 1)
  if (!chord) return null
  const byPitch = [...chord].sort((a, b) => a.pitch - b.pitch)
  const [low, high] = [byPitch[0]!.start, byPitch.at(-1)!.start]
  return low === high ? 'together' : low < high ? 'down' : 'up'
}

/** Plays chords string by string, from the low one down or from the high one up. They still end together. */
export function strumNotes(notes: readonly Note[], strum: Strum): Note[] {
  return chordsIn(notes).flatMap((chord) => {
    if (chord.length < 2) return chord
    const start = Math.min(...chord.map((n) => n.start))
    const gap = strum === 'together' ? 0 : Math.min(STRING_GAP, (CHORD_REACH - 1) / (chord.length - 1))
    const order = [...chord].sort((a, b) => (strum === 'up' ? b.pitch - a.pitch : a.pitch - b.pitch))
    return order.map((note, i) => {
      const from = Math.round(start + i * gap)
      return { ...note, start: from, duration: Math.max(10, endOf(note) - from) }
    })
  })
}
