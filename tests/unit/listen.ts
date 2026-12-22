import { factorySounds, type Sound } from '../../src/library/catalog'

/** Ears for the tests: what a rendered sound is like. */

export const SAMPLE_RATE = 44100

/** Strongest period in a stretch of audio, by normalised autocorrelation. */
export function fundamental(data: Float32Array, from: number, expected: number): number {
  const size = Math.min(8192, data.length - from - 2000)
  const min = Math.floor(SAMPLE_RATE / (expected * 1.3))
  const max = Math.ceil(SAMPLE_RATE / (expected * 0.75))
  const score = (lag: number) => {
    let cross = 0
    let a = 0
    let b = 0
    for (let i = from; i < from + size; i++) {
      cross += data[i]! * data[i + lag]!
      a += data[i]! ** 2
      b += data[i + lag]! ** 2
    }
    return cross / Math.sqrt(a * b)
  }
  let best = min
  for (let lag = min; lag <= max; lag++) if (score(lag) > score(best)) best = lag
  const [l, c, r] = [score(best - 1), score(best), score(best + 1)]
  return SAMPLE_RATE / (best + (l - r) / (2 * (l - 2 * c + r)))
}

/** Patches have no samples, they are tested with the synthesizer. */
export const rendered = factorySounds.filter((s) => s.source.kind === 'code')
export function render(sound: Sound, sampleRate: number, root = sound.rootPitch): Float32Array {
  if (sound.source.kind !== 'code') throw new Error(`${sound.id} is not rendered`)
  return sound.source.render(sampleRate, root).data
}
export const isHeld = (sound: Sound) =>
  sound.source.kind === 'code' && sound.source.render(8000, sound.rootPitch).loop !== undefined

export const rmsOf = (data: Float32Array, from: number, to: number) => {
  const part = data.subarray(Math.round(from * SAMPLE_RATE), Math.round(to * SAMPLE_RATE))
  return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length)
}
