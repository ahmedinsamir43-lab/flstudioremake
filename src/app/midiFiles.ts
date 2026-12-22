import { create } from 'zustand'
import { createTrack, findPattern, findTrack, updateProject } from '../core/commands'
import {
  decodeMidi,
  DRUM_CHANNEL,
  encodeMidi,
  MidiFormatError,
  type MidiPart,
  type MidiSong,
} from '../core/midi'
import { importLanes, patternToMidi, songToMidi, type ImportedLane } from '../core/midiSong'
import type { Project, Track } from '../core/schema'
import { isAudible } from '../core/sequence'
import type { Range } from '../core/stems'
import { DRUM_PITCH, type Sound } from '../library/catalog'
import { drumKeyOf, drumSound, programOf, soundForPart, trackForDrum } from '../library/generalMidi'
import { edit, selectPattern, selectTrack, useProject } from '../state/projectStore'
import { showToast } from '../state/toastStore'
import { download, fileName } from '../storage/download'
import { announce } from '../ui/hint'

/** Bringing notes in from other programs and handing them out again. */

export interface MidiFile {
  name: string
  song: MidiSong
}

/** A file that was read and waits for the user to say where its parts go. */
export const usePendingMidi = create<{ file: MidiFile | null }>(() => ({ file: null }))
export const dismissMidi = () => usePendingMidi.setState({ file: null })

const isMidiFile = (file: File) => /\.(mid|midi|kar)$/i.test(file.name) || file.type.includes('midi')
export const midiFileIn = (files: FileList | null | undefined) => [...(files ?? [])].find(isMidiFile)
export const MIDI_TYPES = '.mid,.midi,.kar,audio/midi'

export async function readMidi(file: File): Promise<void> {
  try {
    const song = decodeMidi(new Uint8Array(await file.arrayBuffer()))
    if (!song.parts.length) throw new MidiFormatError('There are no notes in this MIDI file')
    const name =
      file.name
        .replace(/\.\w+$/, '')
        .trim()
        .slice(0, 60) || 'MIDI'
    usePendingMidi.setState({ file: { name, song } })
  } catch (error) {
    console.error('Could not read the MIDI file', error)
    const message = error instanceof MidiFormatError ? error.message : 'The file could not be read'
    showToast(message, { tone: 'error' })
  }
}

/** What to do with a part: a track of its own, one that is there, or nothing. */
export type Destination =
  | { kind: 'new'; sound: Sound }
  | { kind: 'track'; id: string }
  | { kind: 'drums' }
  | null

export const isDrumPart = (part: MidiPart) => part.channel === DRUM_CHANNEL

export const suggestDestination = (part: MidiPart): Destination =>
  isDrumPart(part) ? { kind: 'drums' } : { kind: 'new', sound: soundForPart(part.notes, part.program) }

/** Spreads a drum part over the tracks of the kit. Drums that are missing get a new track. */
function drumLanes(project: Project, part: MidiPart): ImportedLane[] {
  const lanes = new Map<string, { track: Track; notes: ImportedLane['notes'][number][] }>()
  const fresh = new Map<string, Track>()
  for (const note of part.notes) {
    const sound = drumSound(note.pitch)
    let track = trackForDrum(project.tracks, sound) ?? fresh.get(sound.id)
    if (!track) {
      track = createTrack(sound)
      if (sound.category === 'Hi-hats') track.chokeGroup = 'hats'
      fresh.set(sound.id, track)
    }
    const lane = lanes.get(track.id) ?? { track, notes: [] }
    // Two keys for one drum can fall on the same moment. One hit is enough.
    if (!lane.notes.some((n) => n.start === note.start)) lane.notes.push({ ...note, pitch: DRUM_PITCH })
    lanes.set(track.id, lane)
  }
  return [...lanes.values()]
}

export function importMidi(
  { name, song }: MidiFile,
  destinations: readonly Destination[],
  adoptTempo: boolean,
): void {
  let created: string[] = []
  let first: string | undefined
  edit('MIDI import', (project) => {
    const base =
      adoptTempo && (song.bpm || song.timeSignature)
        ? updateProject(project, {
            bpm: song.bpm ?? project.bpm,
            timeSignature: song.timeSignature ?? project.timeSignature,
          })
        : project
    const lanes = song.parts.flatMap((part, i): ImportedLane[] => {
      const destination = destinations[i]
      if (!destination) return []
      if (destination.kind === 'drums') return drumLanes(base, part)
      if (destination.kind === 'new') {
        const title = part.name.slice(0, 80) || destination.sound.name
        return [{ track: createTrack(destination.sound, title), notes: part.notes }]
      }
      const track = findTrack(base, destination.id)
      return track ? [{ track, notes: part.notes }] : []
    })
    const result = importLanes(base, name, lanes)
    created = result.patternIds
    first = lanes[0]?.track.id
    return result.project
  })
  dismissMidi()
  if (!created[0]) return
  selectPattern(created[0])
  if (first) selectTrack(first)
  announce(created.length === 1 ? `Imported ${name}` : `Imported ${name} as ${created.length} patterns`)
}

const MIDI = 'audio/midi'

/** Every track that can be heard, one MIDI track each, drums together. */
export function exportPattern(): void {
  const { project, patternId } = useProject.getState()
  const pattern = project && findPattern(project, patternId)
  if (!pattern) return
  const file = midiOf(project, { pattern })
  if (!file) {
    showToast('There are no notes to export in this pattern')
    return
  }
  download(fileName(`${project.name} ${pattern.name}`, '.mid'), file)
}

/** The notes of a range as a file, or null if there are none. */
export function midiOf(project: Project, range: Range): Blob | null {
  const song =
    'pattern' in range
      ? patternToMidi(
          project,
          range.pattern,
          project.tracks.filter((track) => isAudible(project, track)),
          drumKeyOf,
          programOf,
        )
      : songToMidi(project, range, drumKeyOf, programOf)
  return song.parts.length ? new Blob([encodeMidi(song)], { type: MIDI }) : null
}

export function exportTrack(trackId: string): void {
  const { project, patternId } = useProject.getState()
  const pattern = project && findPattern(project, patternId)
  const track = project && findTrack(project, trackId)
  if (!pattern || !track) return
  const song = patternToMidi(project, pattern, [track], drumKeyOf, programOf)
  download(fileName(`${project.name} ${track.name}`, '.mid'), new Blob([encodeMidi(song)], { type: MIDI }))
}
