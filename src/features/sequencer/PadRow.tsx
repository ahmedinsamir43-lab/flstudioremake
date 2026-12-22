import { memo } from 'react'
import { stepOfNote } from '../../core/commands'
import type { Note } from '../../core/schema'
import { heatHeight, heatStyle } from '../../ui/heat'
import { columnOf, isAltPulse, type Grid } from './geometry'

interface Props {
  grid: Grid
  notes: readonly Note[]
}

/** Which note shows up in which cell of the grid. */
export function notesByStep(notes: readonly Note[], steps: number): Map<number, Note> {
  const map = new Map<number, Note>()
  for (const note of notes) {
    const step = stepOfNote(note)
    if (step < steps && !map.has(step)) map.set(step, note)
  }
  return map
}

/** One track of a pattern as a picture that fills its box. TrackRow is the editable one. */
export const PadRow = memo(function PadRow({ grid, notes }: Props) {
  const byStep = notesByStep(notes, grid.steps)
  return (
    <div className="grid h-full gap-x-[3px]" style={{ gridTemplateColumns: grid.template }} aria-hidden>
      {Array.from({ length: grid.steps }, (_, step) => {
        const note = byStep.get(step)
        return (
          <div
            key={step}
            data-step={step}
            data-note={note?.id}
            data-on={note ? '' : undefined}
            data-alt={isAltPulse(step, grid) ? '' : undefined}
            className="pad"
            style={{
              gridColumn: columnOf(step, grid),
              ...(note && heatStyle(note.velocity)),
            }}
          >
            {note && <span className="pad-fill" style={{ height: heatHeight(note.velocity) }} />}
          </div>
        )
      })}
    </div>
  )
})
