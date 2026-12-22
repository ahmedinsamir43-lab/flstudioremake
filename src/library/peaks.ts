import type { Preset, SynthPatch } from '../core/schema'
import type { Sound } from './catalog'

/** Low on purpose: this only has to look right, not sound right. */
const PREVIEW_RATE = 11025
const COLUMNS = 160

const cache = new Map<string, readonly number[]>()

/** Waveform of a sound as peak values. Does not need an AudioContext. */
export function peaksOf(sound: Sound): readonly number[] {
  const cached = cache.get(sound.id)
  if (cached) return cached
  const peaks = measure(sound)
  const loudest = Math.max(...peaks, 0.01)
  const normalised = peaks.map((p) => p / loudest)
  cache.set(sound.id, normalised)
  return normalised
}

function measure({ source, rootPitch, preset }: Sound): readonly number[] {
  if (source.kind === 'stored') return source.peaks
  if (source.kind === 'code') return peaksIn(source.render(PREVIEW_RATE, rootPitch).data)
  return contourOf(preset!)
}

/** Details of a stored sound can change, its waveform cannot. */
export function peaksIn(data: Float32Array): number[] {
  const size = data.length / COLUMNS
  return Array.from({ length: COLUMNS }, (_, column) => {
    let peak = 0
    const end = Math.min(data.length, Math.ceil((column + 1) * size))
    for (let i = Math.floor(column * size); i < end; i++) peak = Math.max(peak, Math.abs(data[i]!))
    return peak
  })
}

/** Loudness of a synthesizer note over time, held for a second. */
export function contourOf(preset: Pick<SynthPatch, 'envelope' | 'lfo'> | Preset, columns = COLUMNS): number[] {
  const { envelope } = preset
  const lfo = 'lfo' in preset ? preset.lfo : null
  const { attack, decay, sustain, release } = envelope
  const held = Math.max(1, attack + 0.3)
  const total = held + Math.min(release, 1.5)
  const level = (t: number) =>
    t < attack ? t / attack : sustain + (1 - sustain) * Math.exp((-4 * (t - attack)) / decay)
  return Array.from({ length: columns }, (_, i) => {
    const t = (i / columns) * total
    const loud = t < held ? level(t) : level(held) * Math.exp((-5 * (t - held)) / release)
    const wobble = lfo?.target === 'level' ? 1 - (lfo.depth * (1 - Math.cos(t * lfo.rate * 2 * Math.PI))) / 2 : 1
    return loud * wobble
  })
}
