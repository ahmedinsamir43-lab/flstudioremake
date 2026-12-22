import {
  AlignStartVertical,
  Guitar,
  Keyboard,
  Layers,
  Maximize,
  Music4,
  Pencil,
  Pin,
  PlugZap,
  SlidersHorizontal,
  SquareDashedMousePointer,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { toggleStrip } from '../../app/keyboard'
import { toggleMidi, useMidi } from '../../app/midiInput'
import { quantizeSelected, strumSelected } from '../../app/rollActions'
import { keyLabel } from '../../core/music'
import type { Note, Project, Track } from '../../core/schema'
import { findSound } from '../../library/catalog'
import { selectTrack } from '../../state/projectStore'
import { useSettings } from '../../state/settingsStore'
import { setView, useView, type Snap } from '../../state/viewStore'
import { IconButton } from '../../ui/Button'
import { Segmented, Select } from '../../ui/controls'
import { trackStyle } from '../../ui/force'
import { fit, KEYS_WIDTH, RULER_HEIGHT, zoom } from './viewport'
import { setViewport, useViewport } from './viewportStore'

const SNAPS: readonly [Snap, string][] = [
  ['bar', 'Bar'],
  ['1/2', '1/2'],
  ['1/4', '1/4'],
  ['1/8', '1/8'],
  ['1/16', '1/16'],
  ['1/32', '1/32'],
  ['1/8T', '1/8T'],
  ['1/16T', '1/16T'],
  ['off', 'Off'],
]

const ICON = { size: 16, strokeWidth: 1.75 } as const

interface Props {
  project: Project
  track: Track
  notes: readonly Note[]
  end: number
}

export function Toolbar({ project, track, notes, end }: Props) {
  const { tool, snap, inKey, ghosts, chordSize, dock } = useView()
  const keyStrip = useSettings((s) => s.keyStrip)
  const midi = useMidi()
  const sound = findSound(track.instrument.soundId)
  const pitched = sound?.pitched ?? false

  const zoomBy = (factor: number) => {
    const v = useViewport.getState()
    setViewport(zoom(v, end, KEYS_WIDTH, RULER_HEIGHT + v.height / 2, factor, 1))
  }
  return (
    <div
      role="toolbar"
      aria-label="Piano roll"
      className="flex h-11 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-line bg-panel px-2 [scrollbar-width:none]"
    >
      {/* The track and the panels stay in sight when a narrow window makes the rest scroll. */}
      <label
        className="sticky left-0 z-10 flex shrink-0 items-center bg-panel"
        style={trackStyle(track.color)}
      >
        <span className="h-8 w-2 rounded-l-sm bg-track" />
        <Select
          label="Track"
          compact
          className="w-40 max-wide:w-28 [&_select]:rounded-l-none"
          data-hint="The track whose notes you edit"
          value={track.id}
          onChange={(event) => selectTrack(event.target.value)}
        >
          {project.tracks.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </Select>
      </label>
      <Divider />
      <IconButton
        label="Draw"
        hint="Draw (B): click to write a note, drag to the right to hold it longer"
        pressed={tool === 'draw'}
        onClick={() => setView({ tool: 'draw' })}
      >
        <Pencil {...ICON} />
      </IconButton>
      <IconButton
        label="Select"
        hint="Select (V): draw a frame around notes. Ctrl does the same while you draw"
        pressed={tool === 'select'}
        onClick={() => setView({ tool: 'select' })}
      >
        <SquareDashedMousePointer {...ICON} />
      </IconButton>
      <Divider />
      <label
        className="flex shrink-0 items-center gap-2 text-sm text-ink-3"
        data-hint="The grid that notes stick to. Hold Alt to ignore it for a moment"
      >
        <span className="max-wide:hidden">Snap</span>
        <Select
          label="Snap"
          compact
          className="w-20"
          value={snap}
          onChange={(event) => setView({ snap: event.target.value as Snap })}
        >
          {SNAPS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </label>
      <IconButton
        label="Quantize"
        hint="Quantize (Q): move the selected notes to the grid, or all of them"
        disabled={!notes.length}
        onClick={quantizeSelected}
      >
        <AlignStartVertical {...ICON} />
      </IconButton>
      <Divider />
      <IconButton
        label="Stay in key"
        hint={
          pitched
            ? `Stay in key: notes keep to ${keyLabel(project.key)}, so nothing sounds wrong. Alt goes past it`
            : 'Drums have no key'
        }
        disabled={!pitched}
        pressed={inKey && pitched}
        onClick={() => setView({ inKey: !inKey })}
      >
        <Pin {...ICON} />
      </IconButton>
      <Segmented<1 | 3 | 4>
        label="Notes per click"
        value={pitched ? chordSize : 1}
        onChange={(size) => setView({ chordSize: size })}
        options={[
          { value: 1, label: 'Note', hint: 'A click writes one note' },
          {
            value: 3,
            label: 'Triad',
            hint: 'A click writes a chord of three notes from the key',
            disabled: !pitched,
          },
          {
            value: 4,
            label: 'Seventh',
            hint: 'A click writes a richer chord of four notes from the key',
            disabled: !pitched,
          },
        ]}
      />
      <IconButton
        label="Strum"
        hint="Strum: chords play string by string, like on a guitar. Again turns the direction round, once more ends it"
        disabled={!pitched || !notes.length}
        onClick={strumSelected}
      >
        <Guitar {...ICON} />
      </IconButton>
      <IconButton
        label="Other tracks"
        hint="Show the notes of the other tracks faintly in the background"
        pressed={ghosts}
        onClick={() => setView({ ghosts: !ghosts })}
      >
        <Layers {...ICON} />
      </IconButton>
      <span className="min-w-2 flex-1" />
      <IconButton
        label="Zoom out"
        hint="Zoom out. Ctrl and the wheel zoom too, Alt and the wheel change the height"
        onClick={() => zoomBy(1 / 1.4)}
      >
        <ZoomOut {...ICON} />
      </IconButton>
      <IconButton
        label="Zoom in"
        hint="Zoom in. Ctrl and the wheel zoom too, Alt and the wheel change the height"
        onClick={() => zoomBy(1.4)}
      >
        <ZoomIn {...ICON} />
      </IconButton>
      <IconButton
        label="Show all"
        hint="Fit the whole pattern on the screen"
        onClick={() => setViewport(fit(useViewport.getState(), end, notes, sound?.rootPitch ?? 60))}
      >
        <Maximize {...ICON} />
      </IconButton>
      <Divider />
      <IconButton
        label="Keyboard"
        hint="Keyboard (N): play and write notes with the letters of your computer keyboard"
        pressed={keyStrip}
        onClick={toggleStrip}
      >
        <Keyboard {...ICON} />
      </IconButton>
      <IconButton
        label="MIDI keyboard"
        hint={midi.hint}
        pressed={midi.status === 'on'}
        onClick={() => void toggleMidi()}
      >
        <PlugZap {...ICON} />
      </IconButton>
      <div className="sticky right-0 z-10 flex shrink-0 items-center gap-1.5 bg-panel">
        <Divider />
        <IconButton
          label="Sound panel"
          hint="Shape the sound of this track"
          pressed={dock === 'sound'}
          onClick={() => setView({ dock: dock === 'sound' ? null : 'sound' })}
        >
          <SlidersHorizontal {...ICON} />
        </IconButton>
        <IconButton
          label="Chord panel"
          hint="Chords that fit the key, and which one could come next"
          pressed={dock === 'chords'}
          onClick={() => setView({ dock: dock === 'chords' ? null : 'chords' })}
        >
          <Music4 {...ICON} />
        </IconButton>
      </div>
    </div>
  )
}

const Divider = () => <span className="mx-0.5 h-5 w-px shrink-0 bg-edge" />
