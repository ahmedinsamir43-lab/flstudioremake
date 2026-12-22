import { memo } from 'react'
import { notesByCell, type LaneGrid } from '../../core/grid'
import type { Note } from '../../core/schema'
import { Beats } from './Beats'
import type { Grid } from './geometry'
import { padStyle, Strokes } from './Strokes'

interface Props {
  grid: Grid
  lane: LaneGrid
  notes: readonly Note[]
}

/** One track of a pattern as a picture that fills its box. TrackRow is the editable one. */
export const PadRow = memo(function PadRow({ grid, lane, notes }: Props) {
  const byCell = notesByCell(notes, lane)
  return (
    <div className="grid h-full" style={{ gridTemplateColumns: grid.template }} aria-hidden>
      <Beats grid={grid} division={lane.cellsPerPulse}>
        {(cell, alt) => {
          const hits = byCell.get(cell)
          return (
            <div
              data-step={cell}
              data-on={hits ? '' : undefined}
              data-alt={alt ? '' : undefined}
              className="pad"
              style={padStyle(hits)}
            >
              {hits && <Strokes notes={hits} cell={cell} lane={lane} />}
            </div>
          )
        }}
      </Beats>
    </div>
  )
})
