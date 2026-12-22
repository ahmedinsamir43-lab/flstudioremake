import type { Pattern, TimeSignature } from '../../core/schema'
import { patternSteps, stepsPerBar, stepsPerPulse } from '../../core/timing'

/** Width of the track heads. The ruler and the lane editor line up with it. */
export const HEAD_WIDTH = 236

/** Smallest useful pad. Below that the grid scrolls sideways. */
const MIN_PAD = 22

export interface Grid {
  steps: number
  pulse: number
  bar: number
  /** Value for grid-template-columns. Shared by every row, so columns line up. */
  template: string
  minWidth: number
}

export function gridFor(pattern: Pattern, ts: TimeSignature, minPad = MIN_PAD): Grid {
  const steps = patternSteps(pattern, ts)
  const pulse = stepsPerPulse(ts)
  const bar = stepsPerBar(ts)
  const columns: string[] = []
  let gaps = 0
  for (let step = 0; step < steps; step++) {
    if (step > 0 && step % pulse === 0) {
      const gap = step % bar === 0 ? 10 : 4
      columns.push(`${gap}px`)
      gaps += gap + 3
    }
    columns.push(`minmax(${minPad}px, 1fr)`)
  }
  return {
    steps,
    pulse,
    bar,
    template: columns.join(' '),
    minWidth: steps * (minPad + 3) + gaps,
  }
}

/** Column of a step, counting the spacer columns between beats. */
export const columnOf = (step: number, grid: Grid) => step + Math.floor(step / grid.pulse) + 1

/** Every other beat is a shade darker, which is what lets the eye count to 16. */
export const isAltPulse = (step: number, grid: Grid) =>
  Math.floor((step % grid.bar) / grid.pulse) % 2 === 1

export interface Cell {
  step: number
  left: number
  right: number
}

/** Pixel positions of the steps in a row, measured once per gesture. */
export const measureCells = (row: Element): Cell[] =>
  [...row.querySelectorAll('[data-step]')].map((element) => {
    const { left, right } = element.getBoundingClientRect()
    return { step: Number(element.getAttribute('data-step')), left, right }
  })

/** The step under x, or the closest one when the pointer is in a gap or outside. */
export function stepAt(cells: readonly Cell[], x: number): number {
  let best = 0
  let distance = Infinity
  for (const cell of cells) {
    const d = x < cell.left ? cell.left - x : x > cell.right ? x - cell.right : 0
    if (d < distance) {
      distance = d
      best = cell.step
    }
  }
  return best
}
