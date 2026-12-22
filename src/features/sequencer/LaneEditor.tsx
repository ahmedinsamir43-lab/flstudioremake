import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useRef, useState, type PointerEvent } from 'react'
import { assignSound, pitchForTrack } from '../../app/actions'
import { engine } from '../../app/services'
import { findPattern, noteAtStep, updateChannel, updateInstrument, updateStep } from '../../core/commands'
import { formatDb } from '../../core/gain'
import { pitchLabel, snapToKey } from '../../core/music'
import { GAIN_MAX_DB, type Instrument, type Note, type Project, type Track } from '../../core/schema'
import { clamp } from '../../core/timing'
import { findSound, neighbourSound } from '../../library/catalog'
import { peaksOf } from '../../library/peaks'
import { edit, useProject } from '../../state/projectStore'
import { IconButton } from '../../ui/Button'
import { Segmented } from '../../ui/controls'
import { cx } from '../../ui/cx'
import { heatStyle } from '../../ui/heat'
import { announce } from '../../ui/hint'
import { Knob } from '../../ui/Knob'
import { Waveform } from '../../ui/Waveform'
import { columnOf, HEAD_WIDTH, measureCells, stepAt, type Cell, type Grid } from './geometry'
import { notesByStep } from './PadRow'

const LANE_HEIGHT = 104
/** Reach of the pitch lane in semitones, both ways. */
const PITCH_RANGE = 12

type LaneMode = 'force' | 'pitch'

interface Props {
  project: Project
  track: Track
  notes: readonly Note[]
  grid: Grid
}

const formatPan = (pan: number) =>
  Math.abs(pan) < 0.01 ? 'Centre' : `${Math.round(Math.abs(pan) * 100)} ${pan < 0 ? 'L' : 'R'}`
const formatTune = (semitones: number) => `${semitones > 0 ? '+' : ''}${semitones} st`
const formatLength = (length: number) => `${Math.round(length * 100)} %`

let gestureCount = 0

/** The selected track in detail: its sound on the left, its hits on the right. */
export function LaneEditor({ project, track, notes, grid }: Props) {
  const [wantedMode, setMode] = useState<LaneMode>('force')
  const sound = findSound(track.instrument.soundId)
  const mode = sound?.pitched ? wantedMode : 'force'

  const setInstrument = (label: string, patch: Partial<Omit<Instrument, 'type'>>, gesture: string) =>
    edit(label, (p) => updateInstrument(p, track.id, patch), gesture)
  const setChannel = (label: string, patch: Partial<Track['channel']>, gesture: string) =>
    edit(label, (p) => updateChannel(p, track.id, patch), gesture)

  const stepSound = (direction: 1 | -1) => {
    const next = sound && neighbourSound(sound.id, direction)
    if (!next) return
    assignSound(track.id, next)
    if (engine.getState().status !== 'playing') void engine.audition(next.id)
  }

  return (
    <section
      aria-label={`${track.name} details`}
      className="sticky bottom-0 z-20 flex border-t border-line-strong bg-panel"
    >
      <div
        className="sticky left-0 z-10 flex shrink-0 flex-col gap-2 border-r border-line bg-panel px-3 py-2.5"
        style={{ width: HEAD_WIDTH }}
      >
        <div className="flex items-center gap-1">
          <IconButton
            label="Previous sound"
            hint="Previous sound in this category"
            className="size-7!"
            onClick={() => stepSound(-1)}
          >
            <ChevronLeft size={16} strokeWidth={1.75} />
          </IconButton>
          <button
            type="button"
            data-hint={sound ? `${sound.category}, ${sound.character}. Click to listen` : undefined}
            onClick={() => sound && void engine.audition(sound.id)}
            className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-sm bg-well px-2.5"
          >
            <span className="max-w-[60%] shrink-0 truncate text-sm font-medium">
              {sound?.name ?? 'Missing sound'}
            </span>
            {sound && (
              <Waveform
                peaks={peaksOf(sound)}
                length={track.instrument.length}
                className="h-7 min-w-0 flex-1 text-ink-3"
              />
            )}
          </button>
          <IconButton
            label="Next sound"
            hint="Next sound in this category"
            className="size-7!"
            onClick={() => stepSound(1)}
          >
            <ChevronRight size={16} strokeWidth={1.75} />
          </IconButton>
        </div>
        <div className="flex justify-between px-1">
          <Knob
            label="Level"
            value={track.channel.gainDb}
            min={-36}
            max={GAIN_MAX_DB}
            step={0.5}
            defaultValue={0}
            format={formatDb}
            onChange={(gainDb, gesture) => setChannel('level', { gainDb }, gesture)}
          />
          <Knob
            label="Pan"
            value={track.channel.pan}
            min={-1}
            max={1}
            step={0.01}
            origin={0}
            defaultValue={0}
            format={formatPan}
            onChange={(pan, gesture) => setChannel('pan', { pan }, gesture)}
          />
          <Knob
            label="Tune"
            value={track.instrument.tune}
            min={-24}
            max={24}
            origin={0}
            defaultValue={0}
            format={formatTune}
            hint="Tune in semitones"
            onChange={(tune, gesture) => setInstrument('tune', { tune }, gesture)}
          />
          <Knob
            label="Length"
            value={track.instrument.length}
            min={0.02}
            max={1}
            step={0.01}
            defaultValue={1}
            format={formatLength}
            hint="How much of the sound plays before it fades"
            onChange={(length, gesture) => setInstrument('length', { length }, gesture)}
          />
        </div>
      </div>

      <div className="relative flex min-w-0 flex-1 flex-col">
        <div className="flex h-10 items-center gap-3 px-3">
          {/* Sticky, so it stays in view when a long pattern is scrolled sideways. */}
          <div className="sticky flex items-center gap-3" style={{ left: HEAD_WIDTH + 12 }}>
            <Segmented
              label="Lane"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'force', label: 'Force', hint: 'How hard each hit is' },
                {
                  value: 'pitch',
                  label: 'Pitch',
                  disabled: !sound?.pitched,
                  hint: sound?.pitched
                    ? 'The note of each hit, kept in the key of the song'
                    : 'Drums have no pitch lane. Use Tune to change the whole track',
                },
              ]}
            />
            <span className="text-sm whitespace-nowrap text-ink-3">
              {notes.length
                ? mode === 'force'
                  ? `Drag across the bars to shape how hard ${track.name} hits`
                  : 'Drag a note up or down. It stays in key, hold Alt for every semitone'
                : `Place a few ${track.name} steps first`}
            </span>
          </div>
        </div>
        <Lane project={project} track={track} notes={notes} grid={grid} mode={mode} />
      </div>
    </section>
  )
}

function Lane({ project, track, notes, grid, mode }: Props & { mode: LaneMode }) {
  const drag = useRef<{ cells: Cell[]; key: string; last: number } | null>(null)
  const byStep = notesByStep(notes, grid.steps)
  const centre = pitchForTrack(project, track.id)

  const apply = (event: PointerEvent<HTMLDivElement>) => {
    const g = drag.current
    const { patternId } = useProject.getState()
    if (!g || !patternId) return
    const box = event.currentTarget.getBoundingClientRect()
    const share = clamp(1 - (event.clientY - box.top) / box.height, 0, 1)
    const step = stepAt(g.cells, event.clientX)
    const direction = Math.sign(step - g.last) || 1
    for (let s = g.last; ; s += direction) {
      const { project: current } = useProject.getState()
      const note = current && noteAtStep(findPattern(current, patternId)?.lanes[track.id], s)
      if (note) {
        if (mode === 'force') {
          const velocity = Math.max(1, Math.round(share * 127))
          edit('force', (p) => updateStep(p, patternId, track.id, s, { velocity }), g.key)
          announce(`${track.name}, step ${s + 1}: force ${velocity}`)
        } else {
          const raw = centre + Math.round((share * 2 - 1) * PITCH_RANGE)
          const pitch = event.altKey ? raw : snapToKey(raw, current.key)
          if (pitch !== note.pitch) {
            edit('pitch', (p) => updateStep(p, patternId, track.id, s, { pitch }), g.key)
            if (engine.getState().status !== 'playing') engine.strike(track.id, pitch, note.velocity)
          }
          announce(`${track.name}, step ${s + 1}: ${pitchLabel(pitch, current.key)}`)
        }
      }
      if (s === step) break
    }
    g.last = step
  }

  return (
    <div
      className="relative mb-2 grid cursor-ns-resize touch-none gap-x-[3px] px-3"
      style={{ gridTemplateColumns: grid.template, height: LANE_HEIGHT }}
      data-lane={mode}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        const cells = measureCells(event.currentTarget)
        const last = stepAt(cells, event.clientX)
        drag.current = { cells, last, key: `lane-${++gestureCount}` }
        apply(event)
      }}
      onPointerMove={apply}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      {Array.from({ length: grid.steps }, (_, step) => {
        const note = byStep.get(step)
        const offset = note ? clamp(note.pitch - centre, -PITCH_RANGE, PITCH_RANGE) : 0
        return (
          <div
            key={step}
            data-step={step}
            data-note={note?.id}
            className="relative overflow-hidden rounded-sm bg-pad-alt"
            style={{ gridColumn: columnOf(step, grid), ...(note && heatStyle(note.velocity)) }}
          >
            {mode === 'pitch' && <span className="absolute inset-x-0 top-1/2 h-px bg-line-strong" />}
            {note && mode === 'force' && (
              <span className="pad-fill" style={{ height: `${(note.velocity / 127) * 100}%` }} />
            )}
            {note && mode === 'pitch' && (
              <span
                className="absolute inset-x-0 flex h-4 items-center justify-center rounded-xs bg-ink text-xs leading-none text-panel"
                style={{
                  // The block is 16 px tall, so its centre may travel the rest.
                  top: `calc(${(1 - (offset + PITCH_RANGE) / (PITCH_RANGE * 2)) * 100}% - ${
                    (1 - (offset + PITCH_RANGE) / (PITCH_RANGE * 2)) * 16
                  }px)`,
                }}
              >
                <span className={cx(grid.steps > 32 && 'hidden')}>{pitchLabel(note.pitch, project.key)}</span>
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}
