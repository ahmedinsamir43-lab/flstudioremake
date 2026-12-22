import type { CSSProperties } from 'react'
import type { TrackColor } from '../core/schema'

/**
 * How notes look everywhere: the hue belongs to the track, the amount of it to
 * the force. A ghost note is barely tinted steel, a hard hit is solid colour.
 */
export const forceShare = (velocity: number) => 0.4 + 0.6 * (velocity / 127)

const percent = (share: number) => `${Math.round(share * 100)}%`

/** For elements that use the `pad-fill` utility. */
export const forceStyle = (velocity: number) =>
  ({ '--force': percent(forceShare(velocity)) }) as CSSProperties

/** Fill height of a pad. Even a ghost note leaves a visible sliver. */
export const forceHeight = (velocity: number) => percent(0.24 + 0.76 * (velocity / 127))

/** Gives an element and all inside it the colour of a track. */
export const trackStyle = (color: TrackColor) =>
  ({ '--track': `var(--track-${color})` }) as CSSProperties
