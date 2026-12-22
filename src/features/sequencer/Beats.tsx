import { Fragment, type ReactNode } from 'react'
import type { Grid } from './geometry'

interface Props {
  grid: Grid
  /** Cells per beat. */
  division: number
  /** Every other beat is a shade darker, which is what lets the eye count to 16. */
  children: (cell: number, alt: boolean) => ReactNode
}

/** Lays out the cells of one lane, beat by beat. Goes into a box with `grid.template`. */
export function Beats({ grid, division, children }: Props) {
  const beatsPerBar = grid.bar / grid.pulse
  return Array.from({ length: grid.pulses }, (_, beat) => (
    <div
      key={beat}
      className="grid min-w-0 gap-x-[3px]"
      // Odd columns are beats, even ones are the gaps between them.
      style={{ gridColumn: beat * 2 + 1, gridTemplateColumns: `repeat(${division}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: division }, (_, i) => {
        const cell = beat * division + i
        return <Fragment key={cell}>{children(cell, (beat % beatsPerBar) % 2 === 1)}</Fragment>
      })}
    </div>
  ))
}
