import type { LaneGrid } from '../../core/grid'
import { CHANCE_MAX, type Note } from '../../core/schema'
import { heatHeight, heatStyle } from '../../ui/heat'

export interface Stroke {
  note: Note
  part: number
  /** Position and width as shares of the cell. */
  at: number
  width: number
}

/**
 * The hits in a cell as they fall in time. A plain note fills it, a roll cuts
 * it into strips, and a note off the grid sits to the left or right.
 */
export function strokesOf(notes: readonly Note[], cell: number, { cellTicks }: LaneGrid): Stroke[] {
  const strokes = notes.flatMap((note) =>
    Array.from({ length: note.repeat }, (_, part) => ({
      note,
      part,
      at: (note.start + (part * note.duration) / note.repeat) / cellTicks - cell,
      width: note.repeat > 1 ? note.duration / note.repeat / cellTicks : 1,
    })),
  )
  strokes.sort((a, b) => a.at - b.at)
  return strokes.map((stroke, i) => {
    const next = strokes[i + 1]
    return next ? { ...stroke, width: Math.min(stroke.width, next.at - stroke.at) } : stroke
  })
}

const percent = (share: number) => `${+(share * 100).toFixed(2)}%`

export function Strokes({
  notes,
  cell,
  lane,
}: {
  notes: readonly Note[]
  cell: number
  lane: LaneGrid
}) {
  const strokes = strokesOf(notes, cell, lane)
  return strokes.map(({ note, part, at, width }) => (
    <span
      key={`${note.id}-${part}`}
      className="pad-fill"
      data-note={note.id}
      data-maybe={note.chance < CHANCE_MAX ? '' : undefined}
      style={{
        ...heatStyle(note.velocity),
        height: heatHeight(note.velocity),
        left: percent(at),
        width: strokes.length > 1 ? `calc(${percent(width)} - 2px)` : percent(width),
      }}
    />
  ))
}

/** Colour of the pad behind the strokes: that of the hardest one. */
export const padStyle = (notes: readonly Note[] | undefined) =>
  notes?.length ? heatStyle(Math.max(...notes.map((n) => n.velocity))) : undefined
