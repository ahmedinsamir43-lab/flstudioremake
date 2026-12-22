import type { Pattern, TimeSignature } from '../../core/schema'
import { patternSteps, stepsPerBar, stepsPerPulse } from '../../core/timing'

/** Width of the track heads. The ruler and the lane editor line up with it. */
export const HEAD_WIDTH = 236

/** Smallest useful pad. Below that the grid scrolls sideways. */
const MIN_PAD = 22
/** Pads of finer grids may be narrower, as long as a finger or pointer still hits them. */
const MIN_FINE_PAD = 13
const GAP = 3
const BEAT_GAP = 10
const BAR_GAP = 16

/**
 * The columns of a pattern. One column is one beat, and each lane divides its
 * beats on its own. That keeps beats in line, no matter how a lane counts.
 */
export interface Grid {
  /** Length of the pattern in 16ths. */
  steps: number
  /** 16ths per beat and per bar. */
  pulse: number
  bar: number
  pulses: number
  /** Value for grid-template-columns, shared by the ruler and every lane. */
  template: string
  minWidth: number
}

/** `finest` is the highest number of cells any lane has in a beat. */
export function gridFor(pattern: Pattern, ts: TimeSignature, finest = 0, minPad = MIN_PAD): Grid {
  const steps = patternSteps(pattern, ts)
  const pulse = stepsPerPulse(ts)
  const bar = stepsPerBar(ts)
  const pulses = steps / pulse
  const minBeat = Math.max(
    pulse * (minPad + GAP) - GAP,
    finest > pulse ? finest * (MIN_FINE_PAD + GAP) - GAP : 0,
  )
  const columns: string[] = []
  let gaps = 0
  for (let beat = 0; beat < pulses; beat++) {
    if (beat > 0) {
      const gap = (beat * pulse) % bar === 0 ? BAR_GAP : BEAT_GAP
      columns.push(`${gap}px`)
      gaps += gap
    }
    columns.push(`minmax(${minBeat}px, 1fr)`)
  }
  return { steps, pulse, bar, pulses, template: columns.join(' '), minWidth: pulses * minBeat + gaps }
}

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
