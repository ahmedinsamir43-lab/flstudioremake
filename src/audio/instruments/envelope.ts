import type { Envelope } from '../../core/schema'

/** An envelope stage is through after four time constants. */
export const constant = (seconds: number) => seconds / 4

/** What a release of this many seconds is as a time constant. A little faster, or it would sound late. */
export const releaseConstant = (seconds: number) => constant(seconds) * 0.8

/** Shorter than this is no attack at all. */
const INSTANT = 0.0015

/**
 * From silence up to the peak and down to where the note is held. A recording
 * `startsAtOnce` with the shortest attack, so the first sample of a drum stays
 * what it is. An oscillator would click.
 */
export function shape(
  param: AudioParam,
  { attack, decay, sustain }: Envelope,
  peak: number,
  at: number,
  startsAtOnce = false,
): void {
  const isInstant = startsAtOnce && attack <= INSTANT
  param.setValueAtTime(isInstant ? peak : 0, at)
  if (!isInstant) param.linearRampToValueAtTime(peak, at + attack)
  if (sustain < 1) {
    param.setTargetAtTime(peak * sustain, isInstant ? at : at + attack, constant(decay))
  }
}
