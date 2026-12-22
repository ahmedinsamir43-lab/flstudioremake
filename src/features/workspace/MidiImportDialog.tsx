import { useState } from 'react'
import {
  dismissMidi,
  importMidi,
  isDrumPart,
  suggestDestination,
  type Destination,
  type MidiFile,
} from '../../app/midiFiles'
import type { MidiPart } from '../../core/midi'
import { pitchLabel } from '../../core/music'
import type { Project } from '../../core/schema'
import { findSound, getLibrary } from '../../library/catalog'
import { Button } from '../../ui/Button'
import { Select } from '../../ui/controls'
import { Dialog } from '../../ui/Dialog'

/** Where the parts of a MIDI file go. The suggestions work, so Import alone is enough. */
export function MidiImportDialog({ file, project }: { file: MidiFile; project: Project }) {
  const { name, song } = file
  const [destinations, setDestinations] = useState<Destination[]>(() =>
    song.parts.map(suggestDestination),
  )
  const isFresh = project.patterns.every((p) => Object.values(p.lanes).every((lane) => !lane.length))
  const [adoptTempo, setAdoptTempo] = useState(isFresh)
  const { bpm, timeSignature } = song
  const tempo = [
    bpm && bpm !== project.bpm ? `${bpm} BPM` : null,
    timeSignature &&
    (timeSignature.beats !== project.timeSignature.beats ||
      timeSignature.unit !== project.timeSignature.unit)
      ? `${timeSignature.beats}/${timeSignature.unit}`
      : null,
  ].filter((text) => text !== null)

  return (
    <Dialog title={`Import ${name}`} onClose={dismissMidi}>
      <ul className="flex flex-col gap-3 px-5 pt-5 pb-4">
        {song.parts.map((part, index) => (
          <li key={index} className="grid grid-cols-[minmax(0,1fr)_14rem] items-center gap-4">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{titleOf(part, index)}</div>
              <div className="text-xs text-ink-3">{summaryOf(part, project)}</div>
            </div>
            <DestinationSelect
              label={`Where ${titleOf(part, index)} goes`}
              part={part}
              project={project}
              value={destinations[index] ?? null}
              onChange={(value) =>
                setDestinations(destinations.map((d, i) => (i === index ? value : d)))
              }
            />
          </li>
        ))}
      </ul>
      {tempo.length > 0 && (
        <label className="flex items-center gap-2.5 px-5 pb-5 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-accent"
            checked={adoptTempo}
            onChange={(event) => setAdoptTempo(event.target.checked)}
          />
          Change the project to {tempo.join(' and ')}, like the file
        </label>
      )}
      <div className="flex items-center justify-between gap-4 border-t border-line px-5 py-4">
        <p className="text-sm text-ink-3">Arrives in a new pattern. Yours stay as they are</p>
        <Button
          variant="primary"
          disabled={destinations.every((d) => d === null)}
          onClick={() => importMidi(file, destinations, adoptTempo && tempo.length > 0)}
        >
          Import
        </Button>
      </div>
    </Dialog>
  )
}

const titleOf = (part: MidiPart, index: number) =>
  part.name || (isDrumPart(part) ? 'Drums' : `Part ${index + 1}`)

function summaryOf(part: MidiPart, project: Project): string {
  const count = part.notes.length === 1 ? '1 note' : `${part.notes.length} notes`
  if (isDrumPart(part)) return `${count}, drums`
  const pitches = part.notes.map((n) => n.pitch)
  // Not spread into Math.min, a long file has more notes than a call takes arguments.
  const low = pitches.reduce((a, b) => Math.min(a, b))
  const high = pitches.reduce((a, b) => Math.max(a, b))
  return `${count}, ${pitchLabel(low, project.key)} to ${pitchLabel(high, project.key)}`
}

interface DestinationProps {
  label: string
  part: MidiPart
  project: Project
  value: Destination
  onChange: (value: Destination) => void
}

function DestinationSelect({ label, part, project, value, onChange }: DestinationProps) {
  const pitched = project.tracks.filter((t) => findSound(t.instrument.soundId)?.pitched)
  const encoded =
    value === null
      ? 'skip'
      : value.kind === 'new'
        ? `new:${value.sound.id}`
        : value.kind === 'track'
          ? `track:${value.id}`
          : 'drums'
  const decode = (text: string): Destination => {
    const at = text.indexOf(':')
    const id = text.slice(at + 1)
    if (text === 'drums') return { kind: 'drums' }
    if (text.startsWith('track:')) return { kind: 'track', id }
    const sound = text.startsWith('new:') ? findSound(id) : undefined
    return sound ? { kind: 'new', sound } : null
  }
  return (
    <Select label={label} value={encoded} onChange={(event) => onChange(decode(event.target.value))}>
      {isDrumPart(part) && <option value="drums">On the drum tracks</option>}
      <option value="skip">Leave out</option>
      {pitched.length > 0 && (
        <optgroup label="On a track of this project">
          {pitched.map((track) => (
            <option key={track.id} value={`track:${track.id}`}>
              {track.name}
            </option>
          ))}
        </optgroup>
      )}
      <optgroup label="On a new track with">
        {getLibrary()
          .categories          .filter((node) => node.group !== 'drums' && node.group !== 'fx')
          .flatMap((node) =>
            node.sounds.map((sound) => (
              <option key={sound.id} value={`new:${sound.id}`}>
                {sound.name}, {node.category}
              </option>
            )),
          )}
      </optgroup>
    </Select>
  )
}
