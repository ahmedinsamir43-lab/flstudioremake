import { describe, expect, it } from 'vitest'
import { createInstrument } from '../../src/core/commands'
import { searchSounds } from '../../src/library/catalog'
import { midiToHz } from '../../src/library/dsp/tonal'
import { fundamental, isHeld, render, rendered, rmsOf, SAMPLE_RATE } from './listen'

const instruments = rendered.filter((s) => s.source.kind === 'code' && s.source.zones.length > 1)

describe('instruments', () => {
  it('covers what a band and an orchestra need', () => {
    for (const word of ['guitar', 'piano', 'violin', 'trumpet', 'flute', 'marimba', 'organ', 'choir']) {
      expect(searchSounds(word).length, word).toBeGreaterThan(0)
    }
  })

  it.each(instruments.map((s) => [s.name, s] as const))(
    '%s is in tune and equally loud across its range',
    (_name, sound) => {
      if (sound.source.kind !== 'code') return
      const { zones } = sound.source
      expect(zones).toContain(sound.rootPitch)
      const loudness = [zones[0]!, sound.rootPitch, zones.at(-1)!].map((root) => {
        const data = render(sound, SAMPLE_RATE, root)
        const expected = midiToHz(root)
        const short = data.length < SAMPLE_RATE || root > 90
        const cents = 1200 * Math.log2(fundamental(data, short ? 1500 : 5500, expected) / expected)
        // The strings of a piano are stiff, so its ends are stretched on purpose.
        expect(Math.abs(cents), `${root}`).toBeLessThan(root > 90 || root < 36 ? 40 : 14)
        return 20 * Math.log10(rmsOf(data, 0, 0.35))
      })
      expect(Math.max(...loudness) - Math.min(...loudness)).toBeLessThan(10)
    },
  )

  it.each(instruments.filter(isHeld).map((s) => [s.name, s] as const))(
    '%s goes round its loop without a seam',
    (_name, sound) => {
      if (sound.source.kind !== 'code') return
      const { data, loop } = sound.source.render(SAMPLE_RATE, sound.rootPitch)
      const [from, to] = loop!
      expect(to).toBe(data.length)
      const step = (i: number) => Math.abs(data[i]! - data[i - 1]!)
      const steepest = Math.max(...Array.from({ length: 2000 }, (_, i) => step(from + 1 + i)))
      expect(Math.abs(data[from]! - data[to - 1]!)).toBeLessThanOrEqual(steepest)
      // As loud before the seam as after it.
      const seconds = [from / SAMPLE_RATE, to / SAMPLE_RATE] as const
      const [before, after] = [
        rmsOf(data, seconds[1] - 0.03, seconds[1]),
        rmsOf(data, seconds[0], seconds[0] + 0.03),
      ]
      expect(Math.abs(20 * Math.log10(before / after))).toBeLessThan(4)
      expect(createInstrument(sound)).toMatchObject({ mono: false, gate: true })
    },
  )
})
