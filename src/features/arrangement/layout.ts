import { PPQ, type Arrangement, type Row, type RowGroup } from '../../core/schema'

/** Width of the row heads. The clips begin behind them. A phone needs the room for the song. */
export const headWidth = (phone = matchMedia('(width < 48rem)').matches) => (phone ? 112 : 216)
export const SECTIONS_HEIGHT = 24
export const LOOP_HEIGHT = 12
export const RULER_HEIGHT = 22
export const GROUP_HEIGHT = 26

/** Space above and below a curve, so that points at its ends can be held. */
export const CURVE_INSET = 5

/** Height of the name on a clip. */
export const NAME_HEIGHT = 16

export const ROW_MIN = 34
export const ROW_MAX = 120

/** Pixels per quarter note. Always even, so that bars and beats fall on whole pixels. */
const BEAT_MIN = 2
const BEAT_MAX = 240

const even = (value: number) => Math.round(value / 2) * 2
export const beatWidth = (scale: number) => scale * PPQ
export const scaleFor = (beat: number) => Math.min(BEAT_MAX, Math.max(BEAT_MIN, even(beat))) / PPQ

/** One zoom step. Goes at least to the next width, small ones are close together. */
export function zoomed(scale: number, factor: number): number {
  const beat = beatWidth(scale)
  const next = even(beat * factor)
  return scaleFor(next === even(beat) ? beat + (factor > 1 ? 2 : -2) : next)
}

/** Shows `ticks` in `width` pixels. */
export const scaleToFit = (ticks: number, width: number) =>
  scaleFor(Math.floor((width / ticks) * PPQ * 0.5) * 2)

export interface RowLane {
  kind: 'row'
  row: Row
  /** Position in the arrangement, folded rows count as well. */
  index: number
  top: number
  height: number
  group: RowGroup | null
}
export interface GroupLane {
  kind: 'group'
  group: RowGroup
  top: number
  height: number
  /** The rows that belong to it. */
  rowIds: ReadonlySet<string>
}
export type Lane = RowLane | GroupLane

/** What stands below what. A group has a head, and folded it is only that. */
export function lanesOf({ rows, groups }: Arrangement, rowHeight: number): Lane[] {
  const lanes: Lane[] = []
  let top = 0
  let open: RowGroup | null = null
  rows.forEach((row, index) => {
    const group = groups.find((g) => g.id === row.groupId) ?? null
    if (group && group !== open) {
      const rowIds = new Set(rows.filter((r) => r.groupId === group.id).map((r) => r.id))
      lanes.push({ kind: 'group', group, top, height: GROUP_HEIGHT, rowIds })
      top += GROUP_HEIGHT
    }
    open = group
    if (group?.folded) return
    lanes.push({ kind: 'row', row, index, top, height: rowHeight, group })
    top += rowHeight
  })
  return lanes
}

export const lanesHeight = (lanes: readonly Lane[]) => {
  const last = lanes.at(-1)
  return last ? last.top + last.height : 0
}

/** The row at a height, or the closest one. */
export function rowAt(lanes: readonly Lane[], y: number): RowLane | null {
  const rows = lanes.filter((lane): lane is RowLane => lane.kind === 'row')
  return rows.find((lane) => y < lane.top + lane.height) ?? rows.at(-1) ?? null
}

/** Where a curve is drawn on its row. */
export const curveBox = ({ top, height }: RowLane) => ({
  top: top + 1 + NAME_HEIGHT + CURVE_INSET,
  height: height - 2 - NAME_HEIGHT - 2 * CURVE_INSET,
})

/** Distance of the numbers in the ruler in bars, so that they do not run into each other. */
export function numberEvery(barWidth: number): number {
  for (const bars of [1, 2, 4, 8, 16, 32, 64]) if (bars * barWidth >= 36) return bars
  return 128
}
