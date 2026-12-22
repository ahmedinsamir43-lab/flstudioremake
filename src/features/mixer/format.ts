import type { ParamSpec } from '../../core/effects'
import { GAIN_MAX_DB, GAIN_MIN_DB } from '../../core/schema'
import { clamp } from '../../core/timing'
import { formatHertz, formatShare, formatTime } from '../instrument/knobs'

/** What a value of an effect looks like in words. */
export function formatParam({ unit, choices, max }: ParamSpec, value: number): string {
  switch (unit) {
    case 'db':
      return `${value > 0 ? '+' : ''}${value.toFixed(1)} dB`
    case 'hertz':
      if (value === 0) return 'Off'
      return value < 20 ? `${value.toFixed(2)} Hz` : formatHertz(value)
    case 'seconds':
      return value < 0.01 ? `${(value * 1000).toFixed(1)} ms` : formatTime(value)
    case 'share':
      return formatShare(value)
    case 'ratio':
      // The Q of a filter and the ratio of a compressor.
      return max === 20 ? `${value.toFixed(1)} : 1` : value.toFixed(2)
    case 'octaves':
      return `${value.toFixed(1)} oct`
    case 'choice':
      return choices?.[value] ?? String(value)
    case 'switch':
      return value ? 'On' : 'Off'
  }
}

/** The marks beside a fader, in decibels. */
export const MARKS = [6, 0, -6, -12, -24, -48] as const

/** Where a level stands on a fader and its meter, from 0 to 1. The loud end gets more room. */
export const placeOf = (db: number) =>
  clamp((db - GAIN_MIN_DB) / (GAIN_MAX_DB - GAIN_MIN_DB), 0, 1) ** 1.7
export const levelAt = (place: number) =>
  clamp(place, 0, 1) ** (1 / 1.7) * (GAIN_MAX_DB - GAIN_MIN_DB) + GAIN_MIN_DB

