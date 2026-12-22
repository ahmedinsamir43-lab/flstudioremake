import { GAIN_MIN_DB } from './schema'

/** Linear gain for decibels. The bottom of the fader is silence, not -60 dB. */
export const dbToGain = (db: number) => (db <= GAIN_MIN_DB ? 0 : 10 ** (db / 20))
export const gainToDb = (gain: number) => (gain <= 0 ? -Infinity : 20 * Math.log10(gain))

/** Perceived loudness is closer to a power curve than to raw velocity. */
export const velocityToGain = (velocity: number) => (velocity / 127) ** 1.7

export const formatDb = (db: number) =>
  db <= GAIN_MIN_DB ? '-∞ dB' : `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`
