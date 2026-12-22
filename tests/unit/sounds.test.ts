import { describe, expect, it } from 'vitest'
import { allSounds, findSound, neighbourSound, searchSounds } from '../../src/library/catalog'
import { midiToHz } from '../../src/library/dsp/tonal'

const SAMPLE_RATE = 44100

/** Strongest period in a stretch of audio, by normalised autocorrelation. */
function fundamental(data: Float32Array, from: number, expected: number): number {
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

describe('factory sounds', () => {
  it('has unique ids', () => {
    expect(new Set(allSounds.map((s) => s.id)).size).toBe(allSounds.length)
  })

  it.each(allSounds.map((s) => [`${s.category} / ${s.name}`, s] as const))(
    '%s is audible, clean and ends in silence',
    (_label, sound) => {
      const data = sound.source.render(SAMPLE_RATE)
      let peak = 0
      let sum = 0
      let energy = 0
      for (const value of data) {
        if (!Number.isFinite(value)) throw new Error('not a finite sample')
        peak = Math.max(peak, Math.abs(value))
        sum += value
        energy += value * value
      }
      expect(peak).toBeGreaterThan(0.3)
      expect(peak).toBeLessThanOrEqual(0.901)
      expect(Math.abs(sum / data.length)).toBeLessThan(0.01)
      expect(Math.sqrt(energy / data.length)).toBeGreaterThan(0.005)
      expect(Math.abs(data[data.length - 1]!)).toBeLessThan(0.001)
      expect(data[0]).toBeCloseTo(0)
    },
  )

  it.each(
    allSounds
      .filter((s) => s.pitched && s.category !== 'Chord stabs')
      .map((s) => [`${s.category} / ${s.name}`, s] as const),
  )('%s is in tune with its root pitch', (_label, sound) => {
    const data = sound.source.render(SAMPLE_RATE)
    const expected = midiToHz(sound.rootPitch)
    const cents = 1200 * Math.log2(fundamental(data, 5500, expected) / expected)
    expect(Math.abs(cents)).toBeLessThan(12)
  })

  it('renders the same sound every time', () => {
    const snare = findSound('factory.snare.rivet')!
    expect(snare.source.render(8000)).toEqual(snare.source.render(8000))
  })
})

describe('library lookup', () => {
  it('matches all words across name, category and character', () => {
    expect(searchSounds('closed hat').every((s) => s.category === 'Hi-hats')).toBe(true)
    expect(searchSounds('closed hat').length).toBe(3)
    expect(searchSounds('808 dist').map((s) => s.name)).toEqual(['Scorch'])
    expect(searchSounds('zzz')).toEqual([])
  })

  it('steps through a category and wraps', () => {
    expect(neighbourSound('factory.kick.anvil', -1)?.name).toBe('Felt')
    expect(neighbourSound('factory.kick.felt', 1)?.name).toBe('Anvil')
  })
})
