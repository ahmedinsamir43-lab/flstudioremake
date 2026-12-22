import { describe, expect, it } from 'vitest'
import { createInstrument } from '../../src/core/commands'
import { instrumentSchema } from '../../src/core/schema'
import { factorySounds, findSound, neighbourSound, searchSounds } from '../../src/library/catalog'
import { midiToHz } from '../../src/library/dsp/tonal'
import { contourOf } from '../../src/library/peaks'
import { fundamental, isHeld, render, rendered, SAMPLE_RATE } from './listen'

describe('factory sounds', () => {
  it('has unique ids', () => {
    expect(new Set(factorySounds.map((s) => s.id)).size).toBe(factorySounds.length)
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
      expect(peak).toBeGreaterThan(0.18)
      expect(peak).toBeLessThanOrEqual(0.901)
      expect(Math.abs(sum / data.length)).toBeLessThan(0.01)
      expect(Math.sqrt(energy / data.length)).toBeGreaterThan(0.005)
      if (!isHeld(sound)) expect(Math.abs(data[data.length - 1]!)).toBeLessThan(0.001)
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

describe('synthesizer and 808 presets', () => {
  const presets = factorySounds.filter((s) => s.preset)

  it.each(presets.map((s) => [`${s.category} / ${s.name}`, s] as const))(
    '%s has settings that every knob can show',
    (_label, sound) => {
      const instrument = createInstrument(sound)
      expect(instrument.type).toBe(sound.category === '808' ? 'bass808' : 'synth')
      expect(instrumentSchema.safeParse(instrument).error).toBeUndefined()
      expect(Math.max(...contourOf(sound.preset!))).toBeGreaterThan(0.1)
    },
  )
})

describe('library lookup', () => {
  it('matches all words across name, category and character', () => {
    expect(searchSounds('closed hat').every((s) => s.category === 'Hi-hats')).toBe(true)
    expect(searchSounds('closed hat').length).toBe(3)
    expect(searchSounds('808 dist').map((s) => s.name)).toContain('Scorch')
    expect(searchSounds('808 dist').every((s) => s.category === '808')).toBe(true)
    expect(searchSounds('zzz')).toEqual([])
  })

  it('steps through a category and wraps', () => {
    expect(neighbourSound('factory.kick.anvil', -1)?.name).toBe('Felt')
    expect(neighbourSound('factory.kick.felt', 1)?.name).toBe('Anvil')
  })
})
