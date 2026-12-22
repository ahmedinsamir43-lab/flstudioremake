import { GAIN_MAX_DB, GAIN_MIN_DB } from './schema'

/** Linear gain for decibels. The bottom of the fader is silence, not -60 dB. */
export const dbToGain = (db: number) => (db <= GAIN_MIN_DB ? 0 : 10 ** (db / 20))
export const gainToDb = (gain: number) => (gain <= 0 ? -Infinity : 20 * Math.log10(gain))

/** Perceived loudness is closer to a power curve than to raw velocity. */
export const velocityToGain = (velocity: number) => (velocity / 127) ** 1.7

/** Where a level stands on a fader and its meter, from 0 to 1. The loud end gets more room. */
export const faderPlace = (db: number) =>
  Math.min(1, Math.max(0, (db - GAIN_MIN_DB) / (GAIN_MAX_DB - GAIN_MIN_DB))) ** 1.7
export const faderLevel = (place: number) =>
  Math.min(1, Math.max(0, place)) ** (1 / 1.7) * (GAIN_MAX_DB - GAIN_MIN_DB) + GAIN_MIN_DB

export const formatDb = (db: number) =>
  db <= GAIN_MIN_DB ? '-∞ dB' : `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`
