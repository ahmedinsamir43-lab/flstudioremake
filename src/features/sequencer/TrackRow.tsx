import { Ellipsis } from 'lucide-react'
import { memo } from 'react'
import {
  assignSound,
  copySteps,
  copyTrack,
  deleteTrack,
  emptyTrack,
  pasteSteps,
  shiftTrack,
} from '../../app/actions'
import { importSamples } from '../../app/importSamples'
import { exportTrack } from '../../app/midiFiles'
import { strikeTrack } from '../../app/playing'
import { DEFAULT_VELOCITY, renameTrack, updateChannel, updateTrack } from '../../core/commands'
import { isMelody, notesByCell, type LaneGrid } from '../../core/grid'
import { CHANCE_MAX, TRACK_COLORS, type Note, type Track, type TrackColor } from '../../core/schema'
import { findSound } from '../../library/catalog'
import { edit, selectTrack } from '../../state/projectStore'
import { setView } from '../../state/viewStore'
import { IconButton } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { EditableText } from '../../ui/EditableText'
import { trackStyle } from '../../ui/force'
import { Menu } from '../../ui/Menu'
import { LevelKnob, PanKnob } from '../instrument/knobs'
import { useSoundDrop } from '../library/dragSound'
import { Beats } from './Beats'
import { HEAD_WIDTH, type Grid } from './geometry'
import { NoteMarks } from './PatternPrint'
import { Strokes } from './Strokes'
import { useStepGestures } from './useStepGestures'
import { startTrackDrag } from './useTrackDrag'

const PAD_HEIGHT = 34
const PAD_HINT =
  'Click to place, pull up or down for force, sideways to paint. Shift accents, Alt rolls, right-click erases'

interface PadProps {
  step: number
  alt: boolean
  notes: readonly Note[]
  lane: LaneGrid
  trackName: string
}

const describe = (note: Note) =>
  [
    `force ${note.velocity}`,
    note.repeat > 1 && `roll of ${note.repeat}`,
    note.chance < CHANCE_MAX && `${note.chance} % chance`,
  ]
    .filter(Boolean)
    .join(', ')

const sameNotes = (a: readonly Note[], b: readonly Note[]) =>
  a.length === b.length && a.every((note, i) => note === b[i])

/** Compares notes one by one, so an edit re-renders one pad and not the whole row. */
const Pad = memo(
  function Pad({ step, alt, notes, lane, trackName }: PadProps) {
    const [first] = notes
    return (
      <button
        type="button"
        tabIndex={step === 0 ? 0 : -1}
        aria-pressed={first !== undefined}
        aria-label={`${trackName}, step ${step + 1}${first ? `, ${describe(first)}` : ''}`}
        data-step={step}
        data-on={first ? '' : undefined}
        data-alt={alt ? '' : undefined}
        data-hint={PAD_HINT}
        className="pad hover:brightness-[1.06]"
        style={{ height: PAD_HEIGHT }}
      >
        <Strokes notes={notes} cell={step} lane={lane} />
      </button>
    )
  },
  (before, after) =>
    before.step === after.step &&
    before.alt === after.alt &&
    before.lane === after.lane &&
    before.trackName === after.trackName &&
    sameNotes(before.notes, after.notes),
)

const EMPTY: readonly Note[] = []

interface Props {
  track: Track
  /** Position in the kit, and its number key for the first nine. */
  index: number
  isLast: boolean
  notes: readonly Note[]
  grid: Grid
  lane: LaneGrid
  selected: boolean
  /** Muted, or silenced by another track's solo. */
  silent: boolean
}

export const TrackRow = memo(function TrackRow(props: Props) {
  const { track, index, isLast, notes, grid, lane, selected, silent } = props
  const sound = findSound(track.instrument.soundId)
  const gestures = useStepGestures(track.id, track.name)
  const drop = useSoundDrop(
    (next) => {
      assignSound(track.id, next)
      selectTrack(track.id)
    },
    (files) => void importSamples(files, { kind: 'track', id: track.id }),
  )
  const byCell = notesByCell(notes, lane)
  const pitched = sound?.pitched ?? false
  const { mute, solo } = track.channel
  const setChannel = (label: string, patch: Partial<Track['channel']>) =>
    edit(label, (p) => updateChannel(p, track.id, patch))
  const openRoll = () => {
    selectTrack(track.id)
    setView({ view: 'keys' })
  }

  const name = drop.over ? 'Drop to use this sound' : (sound?.name ?? 'Missing sound')

  return (
    <div className="flex" data-track={track.name} style={trackStyle(track.color)} {...drop.handlers}>
      <div
        className={cx(
          'group sticky left-0 z-10 flex shrink-0 items-center gap-1.5 border-r border-line pr-2 pl-2 transition-colors',
          selected ? 'bg-bar' : 'bg-panel',
        )}
        style={{ width: HEAD_WIDTH }}
        onPointerDown={(event) => {
          selectTrack(track.id)
          startTrackDrag(event, track.id)
        }}
      >
        <button
          type="button"
          aria-label={`Mute ${track.name}`}
          aria-pressed={mute}
          data-hint={mute ? `${track.name} is muted. Click to switch it on` : `${track.name} is on. Click to mute it`}
          onClick={() => setChannel(mute ? 'unmute' : 'mute', { mute: !mute })}
          className="-my-1 -ml-1 flex h-9 w-5 shrink-0 items-center justify-center"
        >
          <span className="lamp" data-lit={silent ? undefined : ''} />
        </button>
        <LevelKnob compact size={24} track={track} />
        <PanKnob compact size={24} track={track} />
        <div
          className={cx(
            'relative flex h-8.5 min-w-0 flex-1 cursor-grab items-stretch overflow-hidden rounded-sm transition-colors',
            drop.over
              ? 'bg-accent text-on-accent'
              : selected
                ? 'bg-[color-mix(in_oklab,var(--track)_30%,var(--raised))]'
                : 'bg-raised',
          )}
          data-hint={`${track.name}. Drag to move the track, double-click to rename`}
        >
          <button
            type="button"
            aria-label={`Play ${track.name}`}
            data-hint={
              index < 9
                ? `Play ${track.name}. Key ${index + 1} does the same, and records while recording`
                : `Play ${track.name}`
            }
            onPointerDown={() => {
              const release = strikeTrack(track.id, DEFAULT_VELOCITY)
              const end = () => {
                release()
                removeEventListener('pointerup', end)
                removeEventListener('pointercancel', end)
              }
              addEventListener('pointerup', end)
              addEventListener('pointercancel', end)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') setTimeout(strikeTrack(track.id, DEFAULT_VELOCITY), 200)
            }}
            className="tabular flex w-5.5 shrink-0 items-center justify-center bg-track font-stamp text-base leading-none font-semibold text-on-track transition-[filter] hover:brightness-110 active:brightness-125"
          >
            {index + 1}
          </button>
          <div className={cx('flex min-w-0 flex-1 flex-col justify-center pl-2', silent && 'opacity-55')}>
            <EditableText
              value={track.name}
              label="Track name"
              className="text-sm leading-[1.0625rem] font-medium"
              onCommit={(next) => edit('track name', (p) => renameTrack(p, track.id, next))}
            />
            <span className={cx('truncate text-xs leading-[0.875rem]', drop.over ? 'text-on-accent' : 'text-ink-3')}>
              {name}
            </span>
          </div>
          <Menu
            items={[
              { label: 'Open in the piano roll', onSelect: openRoll },
              {
                label: 'Copy steps',
                shortcut: 'Ctrl C',
                disabled: !notes.length,
                onSelect: () => copySteps(track.id),
              },
              { label: 'Paste steps', shortcut: 'Ctrl V', onSelect: () => pasteSteps(track.id) },
              { label: 'Clear steps', disabled: !notes.length, onSelect: () => emptyTrack(track.id) },
              { label: 'Export as MIDI', disabled: !notes.length, onSelect: () => exportTrack(track.id) },
              { label: 'Duplicate track', onSelect: () => copyTrack(track.id) },
              { label: 'Move up', disabled: index === 0, onSelect: () => shiftTrack(track.id, -1) },
              { label: 'Move down', disabled: isLast, onSelect: () => shiftTrack(track.id, 1) },
              { label: 'Delete track', danger: true, onSelect: () => deleteTrack(track.id) },
            ]}
            footer={
              <ColorChoice
                value={track.color}
                onChange={(color) => edit('track colour', (p) => updateTrack(p, track.id, { color }))}
              />
            }
            trigger={(props) => (
              <IconButton
                label={`More for ${track.name}`}
                className="absolute! inset-y-0 right-1 my-auto size-6! bg-raised opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
                {...props}
              >
                <Ellipsis size={16} strokeWidth={1.75} />
              </IconButton>
            )}
          />
        </div>
        <button
          type="button"
          aria-label={`Solo ${track.name}`}
          aria-pressed={solo}
          data-hint={solo ? `Only solo tracks play. Click to hear all` : `Hear ${track.name} alone`}
          onClick={() => setChannel(solo ? 'unsolo' : 'solo', { solo: !solo })}
          className={cx(
            'size-6 shrink-0 rounded-sm text-xs font-medium transition-colors',
            solo ? 'bg-accent text-on-accent' : 'text-ink-3 hover:bg-well hover:text-ink',
          )}
        >
          S
        </button>
      </div>
      {pitched && isMelody(notes) ? (
        <button
          type="button"
          aria-label={`Open ${track.name} in the piano roll`}
          data-hint={`${track.name} has long notes or chords. Click to edit them in the piano roll`}
          onClick={openRoll}
          className={cx('min-w-0 flex-1 px-3 py-[3px] transition-opacity', silent && 'opacity-40')}
        >
          <svg
            viewBox={`0 0 ${lane.cells * lane.cellTicks} 34`}
            preserveAspectRatio="none"
            className="block w-full rounded-xs bg-pad-alt transition-colors hover:bg-pad"
            style={{ height: PAD_HEIGHT }}
          >
            <NoteMarks notes={notes} height={34} />
          </svg>
        </button>
      ) : (
        <div
          data-pads
          data-cells={lane.cells}
          role="group"
          aria-label={`${track.name} steps`}
          className={cx('grid flex-1 touch-pan-y px-3 py-[3px] transition-opacity', silent && 'opacity-40')}
          style={{ gridTemplateColumns: grid.template }}
          onContextMenu={(event) => event.preventDefault()}
          {...gestures}
        >
          <Beats grid={grid} division={lane.cellsPerPulse}>
            {(cell, alt) => (
              <Pad
                step={cell}
                alt={alt}
                notes={byCell.get(cell) ?? EMPTY}
                lane={lane}
                trackName={track.name}
              />
            )}
          </Beats>
        </div>
      )}
    </div>
  )
})

function ColorChoice({ value, onChange }: { value: TrackColor; onChange: (color: TrackColor) => void }) {
  return (
    <div role="group" aria-label="Track colour" className="grid grid-cols-10 gap-1 px-2.5 py-2">
      {TRACK_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          aria-label={color}
          aria-pressed={color === value}
          onClick={() => onChange(color)}
          style={trackStyle(color)}
          className="flex size-4 items-center justify-center rounded-xs bg-track"
        >
          {color === value && <span className="size-1.5 rounded-full bg-on-track" />}
        </button>
      ))}
    </div>
  )
}
