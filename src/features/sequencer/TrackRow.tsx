import { Ellipsis } from 'lucide-react'
import { memo } from 'react'
import { assignSound, deleteTrack, emptyTrack, strikeTrack } from '../../app/actions'
import { DEFAULT_VELOCITY, renameTrack, updateChannel } from '../../core/commands'
import { formatDb } from '../../core/gain'
import { GAIN_MAX_DB, type Note, type Track } from '../../core/schema'
import { findSound } from '../../library/catalog'
import { edit, selectTrack } from '../../state/projectStore'
import { IconButton } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { EditableText } from '../../ui/EditableText'
import { heatHeight, heatStyle } from '../../ui/heat'
import { Knob } from '../../ui/Knob'
import { Menu } from '../../ui/Menu'
import { useSoundDrop } from '../library/dragSound'
import { columnOf, HEAD_WIDTH, isAltPulse, type Grid } from './geometry'
import { notesByStep } from './PadRow'
import { useStepGestures } from './useStepGestures'

const PAD_HEIGHT = 36
const PAD_HINT =
  'Click to place, pull up or down for force, pull sideways to paint. Right-click erases, Shift accents'

interface PadProps {
  step: number
  column: number
  alt: boolean
  noteId: string | undefined
  velocity: number
  trackName: string
}

/** Plain values only, so an edit re-renders one pad and not the whole row. */
const Pad = memo(function Pad({ step, column, alt, noteId, velocity, trackName }: PadProps) {
  const on = noteId !== undefined
  return (
    <button
      type="button"
      tabIndex={step === 0 ? 0 : -1}
      aria-pressed={on}
      aria-label={`${trackName}, step ${step + 1}${on ? `, force ${velocity}` : ''}`}
      data-step={step}
      data-note={noteId}
      data-on={on ? '' : undefined}
      data-alt={alt ? '' : undefined}
      data-hint={PAD_HINT}
      className="pad hover:brightness-[1.06]"
      style={{ height: PAD_HEIGHT, gridColumn: column, ...(on && heatStyle(velocity)) }}
    >
      {on && <span className="pad-fill" style={{ height: heatHeight(velocity) }} />}
    </button>
  )
})

interface Props {
  track: Track
  /** Position in the kit, and its number key for the first nine. */
  index: number
  notes: readonly Note[]
  grid: Grid
  selected: boolean
  /** Muted, or silenced by another track's solo. */
  silent: boolean
}

export const TrackRow = memo(function TrackRow({ track, index, notes, grid, selected, silent }: Props) {
  const sound = findSound(track.instrument.soundId)
  const gestures = useStepGestures(track.id, track.name)
  const drop = useSoundDrop((next) => {
    assignSound(track.id, next)
    selectTrack(track.id)
  })
  const byStep = notesByStep(notes, grid.steps)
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
        onPointerDown={() => selectTrack(track.id)}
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
        <div className={cx('relative flex min-w-0 flex-1 flex-col', silent && 'opacity-50')}>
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
              { label: 'Clear steps', disabled: !notes.length, onSelect: () => emptyTrack(track.id) },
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
        role="group"
        aria-label={`${track.name} steps`}
        className={cx(
          'grid flex-1 touch-pan-y gap-x-[3px] px-3 py-[2px] transition-opacity',
          silent && 'opacity-40',
        )}
        style={{ gridTemplateColumns: grid.template }}
        onContextMenu={(event) => event.preventDefault()}
        {...gestures}
      >
        {Array.from({ length: grid.steps }, (_, step) => {
          const note = byStep.get(step)
          return (
            <Pad
              key={step}
              step={step}
              column={columnOf(step, grid)}
              alt={isAltPulse(step, grid)}
              noteId={note?.id}
              velocity={note?.velocity ?? 0}
              trackName={track.name}
            />
          )
        })}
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
