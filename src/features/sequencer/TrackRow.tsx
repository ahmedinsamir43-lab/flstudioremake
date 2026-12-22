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
  strikeTrack,
} from '../../app/actions'
import { DEFAULT_VELOCITY, renameTrack, updateChannel } from '../../core/commands'
import { formatDb } from '../../core/gain'
import { notesByCell, type LaneGrid } from '../../core/grid'
import { CHANCE_MAX, GAIN_MAX_DB, type Note, type Track } from '../../core/schema'
import { findSound } from '../../library/catalog'
import { edit, selectTrack } from '../../state/projectStore'
import { IconButton } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { EditableText } from '../../ui/EditableText'
import { Knob } from '../../ui/Knob'
import { Menu } from '../../ui/Menu'
import { useSoundDrop } from '../library/dragSound'
import { Beats } from './Beats'
import { HEAD_WIDTH, type Grid } from './geometry'
import { padStyle, Strokes } from './Strokes'
import { useStepGestures } from './useStepGestures'
import { startTrackDrag } from './useTrackDrag'

const PAD_HEIGHT = 36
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
        style={{ height: PAD_HEIGHT, ...padStyle(notes) }}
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
  const drop = useSoundDrop((next) => {
    assignSound(track.id, next)
    selectTrack(track.id)
  })
  const byCell = notesByCell(notes, lane)
  const { gainDb, mute, solo } = track.channel
  const setChannel = (label: string, patch: Partial<Track['channel']>, gesture?: string) =>
    edit(label, (p) => updateChannel(p, track.id, patch), gesture)

  return (
    <div className="flex" data-track={track.name} {...drop.handlers}>
      <div
        className={cx(
          'group sticky left-0 z-10 flex shrink-0 items-center gap-1 border-r border-line bg-(--row) pr-2 pl-1 text-(--on-row) transition-colors',
          drop.over
            ? '[--on-row:var(--on-accent)] [--row:var(--accent)]'
            : selected
              ? '[--on-row:var(--ink)] [--row:var(--raised)]'
              : '[--on-row:var(--ink)] [--row:var(--panel)]',
        )}
        style={{ width: HEAD_WIDTH }}
        onPointerDown={(event) => {
          selectTrack(track.id)
          startTrackDrag(event, track.id)
        }}
      >
        <button
          type="button"
          aria-label={`Play ${track.name}`}
          data-hint={
            index < 9
              ? `Play ${track.name}. Key ${index + 1} does the same, and records while recording`
              : `Play ${track.name}`
          }
          onPointerDown={() => strikeTrack(track.id, DEFAULT_VELOCITY)}
          onKeyDown={(event) => event.key === 'Enter' && strikeTrack(track.id, DEFAULT_VELOCITY)}
          className={cx(
            'tabular flex h-7 w-6 shrink-0 items-center justify-center rounded-sm font-stamp text-base transition-colors hover:bg-well active:bg-ink active:text-panel',
            selected ? 'text-ink' : 'text-ink-3',
          )}
        >
          {index + 1}
        </button>
        <div
          className={cx('relative flex min-w-0 flex-1 cursor-grab flex-col', silent && 'opacity-50')}
          data-hint={`${track.name}. Drag to move the track, double-click to rename`}
        >
          <EditableText
            value={track.name}
            label="Track name"
            className="text-sm leading-[1.125rem] font-medium"
            onCommit={(name) => edit('track name', (p) => renameTrack(p, track.id, name))}
          />
          <span
            className={cx(
              'truncate text-xs leading-[0.875rem]',
              drop.over ? 'text-on-accent' : 'text-ink-3',
            )}
          >
            {sound?.name ?? 'Missing sound'}
          </span>
          <Menu
            items={[
              {
                label: 'Copy steps',
                shortcut: 'Ctrl C',
                disabled: !notes.length,
                onSelect: () => copySteps(track.id),
              },
              { label: 'Paste steps', shortcut: 'Ctrl V', onSelect: () => pasteSteps(track.id) },
              { label: 'Clear steps', disabled: !notes.length, onSelect: () => emptyTrack(track.id) },
              { label: 'Duplicate track', onSelect: () => copyTrack(track.id) },
              { label: 'Move up', disabled: index === 0, onSelect: () => shiftTrack(track.id, -1) },
              { label: 'Move down', disabled: isLast, onSelect: () => shiftTrack(track.id, 1) },
              { label: 'Delete track', danger: true, onSelect: () => deleteTrack(track.id) },
            ]}
            trigger={(props) => (
              <IconButton
                label={`More for ${track.name}`}
                className="absolute! inset-y-0 right-0 my-auto size-6! bg-(--row) opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
                {...props}
              >
                <Ellipsis size={16} strokeWidth={1.75} />
              </IconButton>
            )}
          />
        </div>
        <Toggle
          letter="M"
          label={`Mute ${track.name}`}
          active={mute}
          onToggle={() => setChannel(mute ? 'unmute' : 'mute', { mute: !mute })}
        />
        <Toggle
          letter="S"
          label={`Solo ${track.name}`}
          active={solo}
          onToggle={() => setChannel(solo ? 'unsolo' : 'solo', { solo: !solo })}
        />
        <Knob
          compact
          size={26}
          label={`${track.name} level`}
          value={gainDb}
          min={-36}
          max={GAIN_MAX_DB}
          step={0.5}
          defaultValue={0}
          format={formatDb}
          onChange={(value, gesture) => setChannel('level', { gainDb: value }, gesture)}
        />
      </div>
      <div
        data-pads
        data-cells={lane.cells}
        role="group"
        aria-label={`${track.name} steps`}
        className={cx(
          'grid flex-1 touch-pan-y px-3 py-[2px] transition-opacity',
          silent && 'opacity-40',
        )}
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
    </div>
  )
})

function Toggle(props: { letter: string; label: string; active: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      aria-pressed={props.active}
      data-hint={props.label}
      onClick={props.onToggle}
      className={cx(
        'size-6 shrink-0 rounded-sm text-xs font-medium transition-colors',
        props.active ? 'bg-ink text-panel' : 'text-ink-3 hover:bg-well hover:text-ink',
      )}
    >
      {props.letter}
    </button>
  )
}
