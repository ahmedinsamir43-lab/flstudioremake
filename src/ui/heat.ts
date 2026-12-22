import type { CSSProperties } from 'react'

const THRESHOLDS = [24, 40, 54, 68, 82, 94, 106]

/** Force as one of eight temper colours, 1 is a ghost note and 8 full force. */
export function heatLevel(velocity: number): number {
  const index = THRESHOLDS.findIndex((limit) => velocity <= limit)
  return index === -1 ? 8 : index + 1
}

export const heatColor = (velocity: number) => `var(--heat-${heatLevel(velocity)})`

/** Fill height of a pad. Even a ghost note leaves a visible sliver. */
export const heatHeight = (velocity: number) => `${Math.round(22 + 78 * (velocity / 127))}%`

export const heatStyle = (velocity: number) =>
  ({ '--heat': heatColor(velocity) }) as CSSProperties
