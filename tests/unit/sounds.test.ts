import { describe, expect, it } from 'vitest'
import { createInstrument } from '../../src/core/commands'
import { instrumentSchema } from '../../src/core/schema'
import { allSounds, findSound, neighbourSound, searchSounds, type Sound } from '../../src/library/catalog'
import { midiToHz } from '../../src/library/dsp/tonal'
import { contourOf } from '../../src/library/peaks'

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

/** Patches have no samples, they are tested with the synthesizer. */
const rendered = allSounds.filter((s) => s.source.kind === 'code')
function render(sound: Sound, sampleRate: number): Float32Array {
  if (sound.source.kind !== 'code') throw new Error(`${sound.id} is not rendered`)
  return sound.source.render(sampleRate)
}

describe('factory sounds', () => {
  it('has unique ids', () => {
    expect(new Set(allSounds.map((s) => s.id)).size).toBe(allSounds.length)
  })

  it.each(rendered.map((s) => [`${s.category} / ${s.name}`, s] as const))(
    '%s is audible, clean and ends in silence',
    (_label, sound) => {
      const data = render(sound, SAMPLE_RATE)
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
    rendered
      .filter((s) => s.pitched && s.category !== 'Chord stabs')
      .map((s) => [`${s.category} / ${s.name}`, s] as const),
  )('%s is in tune with its root pitch', (_label, sound) => {
    const data = render(sound, SAMPLE_RATE)
    const expected = midiToHz(sound.rootPitch)
    const cents = 1200 * Math.log2(fundamental(data, 5500, expected) / expected)
    expect(Math.abs(cents)).toBeLessThan(12)
  })

  it('renders the same sound every time', () => {
    const snare = findSound('factory.snare.rivet')!
    expect(render(snare, 8000)).toEqual(render(snare, 8000))
  })
})

describe('synthesizer patches', () => {
  const patches = allSounds.filter((s) => s.source.kind === 'patch')

  it.each(patches.map((s) => [`${s.category} / ${s.name}`, s] as const))(
    '%s has settings that every knob can show',
    (_label, sound) => {
      const instrument = createInstrument(sound)
      expect(instrument.type).toBe('synth')
      expect(instrumentSchema.safeParse(instrument).error).toBeUndefined()
      expect(Math.max(...contourOf(sound.patch!))).toBeGreaterThan(0.1)
    },
  )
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
