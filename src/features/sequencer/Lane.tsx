import { useRef, type PointerEvent, type ReactNode } from 'react'
import { pitchForTrack } from '../../app/actions'
import { engine } from '../../app/services'
import { notesByCell, type LaneGrid } from '../../core/grid'
import { pitchLabel, snapToKey } from '../../core/music'
import type { MusicalKey, Note, Project, Track } from '../../core/schema'
import { notesAtStep, SHIFT_RANGE, updateStep, type StepPatch } from '../../core/steps'
import { clamp, ticksToSeconds } from '../../core/timing'
import { edit, useProject } from '../../state/projectStore'
import { forceStyle } from '../../ui/force'
import { announce } from '../../ui/hint'
import { Beats } from './Beats'
import { measureCells, stepAt, type Cell, type Grid } from './geometry'

const LANE_HEIGHT = 96
/** Height of the blocks that carry a value, like a note name. */
const BLOCK = 16
/** Reach of the pitch lane in semitones, both ways. */
const PITCH_RANGE = 12
/** The roll lane stops here. More than four hits in a 16th is a buzz. */
const MAX_ROLL = 4

export type LaneModeId = 'force' | 'pitch' | 'roll' | 'chance' | 'timing'

interface Context {
  key: MusicalKey
  bpm: number
  /** Pitch in the middle of the pitch lane. */
  centre: number
  lane: LaneGrid
  alt: boolean
}

/** One property of the hits, edited by pulling up and down. */
interface LaneMode {
  id: LaneModeId
  label: string
  hint: string
  tip: string
  /** Turns a height in the lane, 0 to 1, into an edit. */
  patch: (height: number, context: Context) => StepPatch
  /** Says what the edit did, for the hint line. */
  say: (patch: StepPatch, context: Context) => string
  draw: (note: Note, cell: number, context: Context) => ReactNode
}

const shiftOf = (note: Note, cell: number, lane: LaneGrid) => note.start - cell * lane.cellTicks
const inMs = (ticks: number, bpm: number) => Math.round(ticksToSeconds(ticks, bpm) * 1000)

export const LANE_MODES: readonly LaneMode[] = [
  {
    id: 'force',
    label: 'Force',
    hint: 'How hard each hit is',
    tip: 'Pull the bars up and down, or draw across them',
    patch: (height) => ({ velocity: Math.max(1, Math.round(height * 127)) }),
    say: ({ velocity }) => `force ${velocity}`,
    draw: (note) => (
      <span
        className="pad-fill"
        style={{ ...forceStyle(note.velocity), height: `${(note.velocity / 127) * 100}%` }}
      />
    ),
  },
  {
    id: 'pitch',
    label: 'Pitch',
    hint: 'The note of each hit, kept in the key of the song',
    tip: 'Pull a note up or down. It stays in key, hold Alt for every semitone',
    patch(height, { centre, key, alt }) {
      const raw = centre + Math.round((height * 2 - 1) * PITCH_RANGE)
      return { pitch: alt ? raw : snapToKey(raw, key) }
    },
    say: ({ pitch = 0 }, { key }) => pitchLabel(pitch, key),
    draw: (note, _cell, { centre, key }) => (
      <Block height={(note.pitch - centre + PITCH_RANGE) / (PITCH_RANGE * 2)} middle>
        {pitchLabel(note.pitch, key)}
      </Block>
    ),
  },
  {
    id: 'roll',
    label: 'Roll',
    hint: 'How many times a hit repeats within its step',
    tip: 'Pull up for two, three or four hits in one step',
    patch: (height) => ({ repeat: clamp(Math.ceil(height * MAX_ROLL), 1, MAX_ROLL) }),
    say: ({ repeat = 1 }) => (repeat > 1 ? `roll of ${repeat}` : 'one hit'),
    draw: ({ repeat }) => (
      <span
        className="absolute inset-x-0 bottom-0 flex gap-[2px]"
        style={{ height: `${(Math.min(repeat, MAX_ROLL) / MAX_ROLL) * 100}%` }}
      >
        {Array.from({ length: repeat }, (_, part) => (
          <span key={part} className="min-w-0 flex-1 bg-ink-3" />
        ))}
      </span>
    ),
  },
  {
    id: 'chance',
    label: 'Chance',
    hint: 'How often a hit plays when the pattern repeats',
    tip: 'Pull down to make a hit play only now and then',
    patch: (height) => ({ chance: clamp(Math.round(height * 20) * 5, 5, 100) }),
    say: ({ chance }) => `plays ${chance} % of the time`,
    draw: ({ chance }) => (
      <>
        <span className="absolute inset-x-0 bottom-0 bg-line-strong" style={{ height: `${chance}%` }} />
        <Block height={chance / 100}>{chance}</Block>
      </>
    ),
  },
  {
    id: 'timing',
    label: 'Timing',
    hint: 'A little before or after the grid, in milliseconds',
    tip: 'Pull up to rush, pull down to drag. The line is the grid',
    patch(height, { lane }) {
      const share = (0.5 - height) * 2
      // The grid itself is a little magnetic.
      return { shift: Math.abs(share) < 0.08 ? 0 : share * SHIFT_RANGE * lane.cellTicks }
    },
    say({ shift = 0 }, { bpm }) {
      const ms = inMs(shift, bpm)
      return ms === 0 ? 'on the grid' : `${Math.abs(ms)} ms ${ms < 0 ? 'early' : 'late'}`
    },
    draw(note, cell, { lane, bpm }) {
      const shift = shiftOf(note, cell, lane)
      const ms = inMs(shift, bpm)
      return (
        <Block height={0.5 - shift / (2 * SHIFT_RANGE * lane.cellTicks)} middle>
          {ms > 0 ? `+${ms}` : ms}
        </Block>
      )
    },
  },
]

/** A block at a height from 0 to 1. Its own height is taken off the way it can travel. */
function Block(props: { height: number; middle?: boolean; children: ReactNode }) {
  const top = 1 - clamp(props.height, 0, 1)
  return (
    <>
      {props.middle && <span className="absolute inset-x-0 top-1/2 h-px bg-line-strong" />}
      <span
        className="tabular absolute inset-x-0 flex items-center justify-center overflow-hidden rounded-xs bg-track text-xs leading-none text-on-track"
        style={{ height: BLOCK, top: `calc(${top * 100}% - ${top * BLOCK}px)` }}
      >
        <span className="group-data-narrow/lane:hidden">{props.children}</span>
      </span>
    </>
  )
}

interface Props {
  project: Project
  track: Track
  notes: readonly Note[]
  grid: Grid
  lane: LaneGrid
  mode: LaneModeId
}

let gestureCount = 0

export function Lane({ project, track, notes, grid, lane, mode: modeId }: Props) {
  const drag = useRef<{ cells: Cell[]; key: string; last: number } | null>(null)
  const mode = LANE_MODES.find((m) => m.id === modeId)!
  const byCell = notesByCell(notes, lane)
  const context: Context = {
    key: project.key,
    bpm: project.bpm,
    centre: pitchForTrack(project, track.id),
    lane,
    alt: false,
  }

  const apply = (event: PointerEvent<HTMLDivElement>) => {
    const g = drag.current
    const { patternId } = useProject.getState()
    if (!g || !patternId) return
    const box = event.currentTarget.getBoundingClientRect()
    const height = clamp(1 - (event.clientY - box.top) / box.height, 0, 1)
    const patch = mode.patch(height, { ...context, alt: event.altKey })
    const step = stepAt(g.cells, event.clientX)
    // A fast pointer skips cells, so fill in what it jumped over.
    const direction = Math.sign(step - g.last) || 1
    for (let s = g.last; ; s += direction) {
      const note = notesAtStep(useProject.getState().project!, patternId, track.id, s)[0]
      if (note) {
        edit(mode.label.toLowerCase(), (p) => updateStep(p, patternId, track.id, s, patch), g.key)
        if (
          patch.pitch !== undefined &&
          patch.pitch !== note.pitch &&
          engine.getState().status !== 'playing'
        ) {
          engine.strike(track.id, { pitch: patch.pitch, velocity: note.velocity })
        }
        announce(`${track.name}, step ${s + 1}: ${mode.say(patch, context)}`)
      }
      if (s === step) break
    }
    g.last = step
  }

  return (
    <div
      className="group/lane relative mb-2 grid cursor-ns-resize touch-none px-3"
      style={{ gridTemplateColumns: grid.template, height: LANE_HEIGHT }}
      data-lane={modeId}
      data-hint={mode.tip}
      data-narrow={lane.cells > 32 ? '' : undefined}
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
      <Beats grid={grid} division={lane.cellsPerPulse}>
        {(cell) => {
          const note = byCell.get(cell)?.[0]
          return (
            <div data-step={cell} className="relative overflow-hidden rounded-sm bg-pad-alt">
              {note && mode.draw(note, cell, context)}
            </div>
          )
        }}
      </Beats>
      {byCell.size === 0 && (
        <span className="pointer-events-none absolute inset-0 flex items-center px-6 text-sm text-ink-2">
          Place a few {track.name} steps first
        </span>
      )}
    </div>
  )
}
