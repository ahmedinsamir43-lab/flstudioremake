import { EQ_BANDS } from '../../audio/effects/filters'

export const EQ_LABELS = ['Low cut', 'Low', 'Low mid', 'High mid', 'High', 'High cut'] as const

/** The knobs of each band, with names that are short because the band is known. */
export const EQ_PARAMS = EQ_BANDS.map(({ on, frequency, gain, q }) => [
  ...(on ? [{ name: on, label: 'On' }] : []),
  { name: frequency, label: 'Frequency' },
  ...(gain ? [{ name: gain, label: 'Gain' }] : []),
  ...(q ? [{ name: q, label: on ? 'Edge' : 'Q' }] : []),
])
