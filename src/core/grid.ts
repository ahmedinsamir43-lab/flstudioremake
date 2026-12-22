import {
  TICKS_PER_STEP,
  type Division,
  type Note,
  type Pattern,
  type Project,
  type TimeSignature,
} from './schema'
import { clamp, patternTicks, stepsPerPulse } from './timing'

/**
 * Every lane has its own grid, so triplet hats can run over a straight kick.
 * The grid only decides which cells the step sequencer shows and where new
 * notes land. Notes keep their own position and never move when it changes.
 */

const DIVISION_TICKS: Record<Division, number> = {
  '1/16': TICKS_PER_STEP,
  '1/32': TICKS_PER_STEP / 2,
  '1/8T': (TICKS_PER_STEP * 4) / 3,
  '1/16T': (TICKS_PER_STEP * 2) / 3,
}

const ticksPerPulse = (ts: TimeSignature) => stepsPerPulse(ts) * TICKS_PER_STEP

/** Eighth triplets need a pulse of a quarter. In 7/8 there is no room for them. */
export const divisionFits = (division: Division, ts: TimeSignature) =>
  ticksPerPulse(ts) % DIVISION_TICKS[division] === 0

export const isTriplet = (division: Division) => division.endsWith('T')

export interface LaneGrid {
  division: Division
  cellTicks: number
  cells: number
  cellsPerPulse: number
}

export function laneGrid(pattern: Pattern, trackId: string, ts: TimeSignature): LaneGrid {
  const wanted = pattern.divisions[trackId] ?? '1/16'
  // After a change of time signature. Every eighth triplet is also a 16th triplet.
  const division = divisionFits(wanted, ts) ? wanted : '1/16T'
  const cellTicks = DIVISION_TICKS[division]
  return {
    division,
    cellTicks,
    cells: patternTicks(pattern, ts) / cellTicks,
    cellsPerPulse: ticksPerPulse(ts) / cellTicks,
  }
}

/** Triplets are a feel of their own. Swinging them as well would make them limp. */
export const laneSwing = (project: Project, pattern: Pattern, trackId: string) =>
  isTriplet(pattern.divisions[trackId] ?? '1/16') ? 50 : project.swing

/** The cell a note shows up in, also when it sits a little off the grid. */
export const cellOf = (note: Pick<Note, 'start'>, grid: LaneGrid) =>
  clamp(Math.round(note.start / grid.cellTicks), 0, grid.cells - 1)

/** Notes past the end belong to a longer version of the pattern and are left out. */
export function notesByCell(notes: readonly Note[], grid: LaneGrid): Map<number, Note[]> {
  const map = new Map<number, Note[]>()
  for (const note of notes) {
    if (note.start >= grid.cells * grid.cellTicks) continue
    const cell = cellOf(note, grid)
    const others = map.get(cell)
    if (others) others.push(note)
    else map.set(cell, [note])
  }
  for (const group of map.values()) group.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
  return map
}

export const isOffGrid = (note: Note, grid: LaneGrid) => note.start % grid.cellTicks !== 0

/** Longest cell there is, a triplet eighth. */
const LONGEST_CELL = DIVISION_TICKS['1/8T']

/** Long notes and chords. The step grid cannot show them, the piano roll can. */
export function isMelody(notes: readonly Note[]): boolean {
  const pitches = new Map<number, number>()
  return notes.some(({ start, duration, pitch }) => {
    const other = pitches.get(start)
    pitches.set(start, pitch)
    return duration > LONGEST_CELL || (other !== undefined && other !== pitch)
  })
}
