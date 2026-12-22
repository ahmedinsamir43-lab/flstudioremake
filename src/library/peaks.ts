import type { Sound } from './catalog'

/** Low on purpose: this only has to look right, not sound right. */
const PREVIEW_RATE = 11025
const COLUMNS = 160

const cache = new Map<string, readonly number[]>()

/** Waveform of a sound as peak values. Does not need an AudioContext. */
export function peaksOf(sound: Sound): readonly number[] {
  const cached = cache.get(sound.id)
  if (cached) return cached
  const data = sound.source.render(PREVIEW_RATE)
  const size = data.length / COLUMNS
  const peaks = Array.from({ length: COLUMNS }, (_, column) => {
    let peak = 0
    const end = Math.min(data.length, Math.ceil((column + 1) * size))
    for (let i = Math.floor(column * size); i < end; i++) peak = Math.max(peak, Math.abs(data[i]!))
    return peak
  })
  const loudest = Math.max(...peaks, 0.01)
  const normalised = peaks.map((p) => p / loudest)
  cache.set(sound.id, normalised)
  return normalised
}
