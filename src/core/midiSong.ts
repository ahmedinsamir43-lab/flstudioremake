import { addTrack, createPattern, patternColor, uniqueName } from './commands'
import { laneSwing } from './grid'
import { DRUM_CHANNEL, type MidiPart, type MidiSong } from './midi'
import { createNote, type NewNote } from './notes'
import {
  BARS_MAX,
  PATTERNS_MAX,
  TRACKS_MAX,
  type Note,
  type Pattern,
  type Project,
  type Track,
} from './schema'
import { collectSong } from './song'
import { applySwing, clamp, ticksPerBar, patternTicks } from './timing'

/** Between a project and a MIDI file. The format itself is in midi.ts. */

/** A song that is too long for one pattern is cut into pieces of this many bars. */
const PIECE = 8

/**
 * A pattern the way it sounds: rolls are written out and swing is applied, as a
 * MIDI file knows neither. `drumNoteOf` gives the General MIDI drum of a track,
 * or null for a melody, `programOf` the instrument that plays it.
 */
export function patternToMidi(
  project: Project,
  pattern: Pattern,
  tracks: readonly Track[],
  drumNoteOf: (track: Track) => number | null,
  programOf?: (track: Track) => number,
): MidiSong {
  const end = patternTicks(pattern, project.timeSignature)
  const notesOf = (track: Track) => {
    const swing = laneSwing(project, pattern, track.id)
    return (pattern.lanes[track.id] ?? [])
      .filter((note) => note.start < end)
      .flatMap((note) => performed(note, swing))
  }
  return toMidi(project, tracks, notesOf, drumNoteOf, programOf)
}

/** A stretch of the song with everything that plays in it, as it is heard. */
export function songToMidi(
  project: Project,
  { from, to }: { from: number; to: number },
  drumNoteOf: (track: Track) => number | null,
  programOf?: (track: Track) => number,
): MidiSong {
  const byTrack = new Map<string, NewNote[]>()
  for (const { track, note, offset, length } of collectSong(project, from, to)) {
    const notes = byTrack.get(track.id) ?? []
    const { pitch, velocity } = note
    notes.push({ start: offset, duration: Math.min(length, to - from - offset), pitch, velocity })
    byTrack.set(track.id, notes)
  }
  return toMidi(project, project.tracks, (track) => byTrack.get(track.id) ?? [], drumNoteOf, programOf)
}

function toMidi(
  project: Project,
  tracks: readonly Track[],
  notesOf: (track: Track) => NewNote[],
  drumNoteOf: (track: Track) => number | null,
  programOf?: (track: Track) => number,
): MidiSong {
  const parts: MidiPart[] = []
  let drums: MidiPart | null = null
  let channel = 0
  for (const track of tracks) {
    const drum = drumNoteOf(track)
    const { instrument } = track
    const tune = 'tune' in instrument ? Math.round(instrument.tune) : 0
    const notes = notesOf(track).map((note) => ({
      ...note,
      pitch: drum ?? clamp(note.pitch + tune, 0, 127),
    }))
    if (!notes.length) continue
    if (drum !== null) {
      if (!drums) parts.push((drums = { name: 'Drums', channel: DRUM_CHANNEL, notes: [] }))
      drums.notes.push(...notes)
    } else {
      parts.push({ name: track.name, channel, program: programOf?.(track), notes })
      channel = (channel + 1) % 16
      if (channel === DRUM_CHANNEL) channel++
    }
  }
  return { bpm: project.bpm, timeSignature: project.timeSignature, parts }
}

function performed({ start, duration, pitch, velocity, repeat }: Note, swing: number): NewNote[] {
  const share = duration / repeat
  return Array.from({ length: repeat }, (_, i) => {
    const from = applySwing(start + i * share, swing)
    return { start: from, duration: applySwing(start + (i + 1) * share, swing) - from, pitch, velocity }
  })
}

export interface ImportedLane {
  /** A track of the project, or a new one that is added. */
  track: Track
  notes: readonly NewNote[]
}

/**
 * Puts lanes into new patterns, so nothing that is there gets lost. A song that
 * is too long for one pattern becomes several, notes end where their piece ends.
 */
export function importLanes(
  project: Project,
  name: string,
  lanes: readonly ImportedLane[],
): { project: Project; patternIds: string[] } {
  const bar = ticksPerBar(project.timeSignature)
  const end = Math.max(0, ...lanes.flatMap(({ notes }) => notes.map((n) => n.start + n.duration)))
  // A tail that only just crosses the last bar line does not need a bar of its own.
  const bars = Math.max(1, Math.ceil((end - bar / 32) / bar))
  const size = bars > BARS_MAX ? PIECE : bars

  let next = project
  for (const { track } of lanes) {
    if (next.tracks.some((t) => t.id === track.id) || next.tracks.length >= TRACKS_MAX) continue
    next = addTrack(next, track)
  }
  const taken = next.patterns.map((p) => p.name)
  const patterns: Pattern[] = []
  const room = PATTERNS_MAX - next.patterns.length
  for (let first = 0; first < bars && patterns.length < room; first += size) {
    const from = first * bar
    const length = Math.min(size, bars - first)
    const filled: Record<string, Note[]> = {}
    for (const { track, notes } of lanes) {
      if (!next.tracks.some((t) => t.id === track.id)) continue
      const inside = notes
        .filter((n) => n.start >= from && n.start < from + length * bar)
        .map((n) =>
          createNote({
            ...n,
            start: n.start - from,
            duration: Math.max(1, Math.min(n.duration, from + length * bar - n.start)),
          }),
        )
      if (inside.length) filled[track.id] = [...(filled[track.id] ?? []), ...inside]
    }
    if (!Object.keys(filled).length) continue
    const title = uniqueName(name, [...taken, ...patterns.map((p) => p.name)])
    const color = patternColor(taken.length + patterns.length)
    patterns.push({ ...createPattern(title, length, color), lanes: filled })
  }
  return {
    project: patterns.length ? { ...next, patterns: [...next.patterns, ...patterns] } : project,
    patternIds: patterns.map((p) => p.id),
  }
}
