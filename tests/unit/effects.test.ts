import { describe, expect, it } from 'vitest'
import { bend } from '../../src/audio/effects/distortion'
import { impulse } from '../../src/audio/effects/impulse'
import { Compressor, reductionAt, type CompressorSettings } from '../../src/audio/worklets/compressor'
import { Limiter } from '../../src/audio/worklets/limiter'

const RATE = 48000
const settings: CompressorSettings = {
  threshold: -20,
  ratio: 4,
  knee: 0,
  attack: 0.005,
  release: 0.1,
  gain: 0,
  mix: 1,
}
const sine = (seconds: number, level: (t: number) => number) =>
  Float32Array.from(
    { length: Math.round(seconds * RATE) },
    (_, i) => level(i / RATE) * Math.sin((2 * Math.PI * 1000 * i) / RATE),
  )
const peakDb = (data: Float32Array, from: number, to: number) =>
  20 *
  Math.log10(data.subarray(from * RATE, to * RATE).reduce((max, v) => Math.max(max, Math.abs(v)), 0))

function compress(input: Float32Array, patch: Partial<CompressorSettings> = {}, key = input) {
  const compressor = new Compressor(RATE)
  const out = new Float32Array(input.length)
  const other = new Float32Array(input.length)
  const reduction = new Float32Array(input.length)
  for (let at = 0; at < input.length; at += 128) {
    const block = (data: Float32Array) => data.subarray(at, at + 128)
    const [i, k] = [block(input), block(key)]
    compressor.process([i, i], [k, k], [block(out), block(other)], block(reduction), {
      ...settings,
      ...patch,
    })
  }
  return { out, reduction }
}

describe('Compressor', () => {
  it('turns loud sound down by its ratio and leaves quiet sound alone', () => {
    // 20 dB over the threshold become 5 at a ratio of 4.
    expect(peakDb(compress(sine(1, () => 1)).out, 0.8, 1)).toBeCloseTo(-15, 0)
    const quiet = sine(0.5, () => 0.05)
    const { out, reduction } = compress(quiet)
    expect(out).toEqual(quiet)
    expect(reduction.every((gain) => gain === 1)).toBe(true)
  })

  it('bends gently around the threshold with a knee', () => {
    expect(reductionAt(-30, { threshold: -20, ratio: 4, knee: 12 })).toBe(0)
    expect(reductionAt(-20, { threshold: -20, ratio: 4, knee: 12 })).toBeCloseTo(1.125)
    expect(reductionAt(-14, { threshold: -20, ratio: 4, knee: 12 })).toBeCloseTo(4.5)
    expect(reductionAt(0, { threshold: -20, ratio: 4, knee: 12 })).toBeCloseTo(15)
  })

  it('takes its time to act and to let go', () => {
    const input = sine(1, (t) => (t < 0.5 ? 1 : 0.02))
    const slow = compress(input, { attack: 0.05, release: 0.3 }).reduction
    const fast = compress(input, { attack: 0.001, release: 0.03 }).reduction
    const at = (data: Float32Array, t: number) => data[Math.round(t * RATE)]!
    expect(at(slow, 0.01)).toBeGreaterThan(at(fast, 0.01) + 0.3)
    expect(at(slow, 0.6)).toBeLessThan(0.5)
    expect(at(fast, 0.7)).toBeGreaterThan(0.95)
  })

  it('ducks under another signal', () => {
    const pad = sine(0.6, () => 0.1)
    const kick = sine(0.6, (t) => (t < 0.2 ? 1 : 0))
    const { out } = compress(pad, { threshold: -30, ratio: 8 }, kick)
    expect(peakDb(out, 0.1, 0.2)).toBeLessThan(-40)
    expect(peakDb(out, 0.55, 0.6)).toBeGreaterThan(-21)
  })

  it('mixes the untouched signal back in, and gain comes on top', () => {
    const input = sine(0.5, () => 1)
    expect(compress(input, { mix: 0, gain: 12 }).out).toEqual(input)
    expect(peakDb(compress(input, { gain: 6 }).out, 0.4, 0.5)).toBeCloseTo(-9, 0)
  })
})

describe('Limiter settings', () => {
  it('holds any ceiling and tells by how much it turns down', () => {
    const limiter = new Limiter(RATE)
    limiter.set(-12, 0.05)
    const input = sine(0.5, () => 1)
    const out = new Float32Array(input.length)
    const reduction = new Float32Array(input.length)
    limiter.process(input, input, out, new Float32Array(input.length), reduction)
    expect(peakDb(out, 0, 0.5)).toBeLessThanOrEqual(-12 + 0.001)
    expect(20 * Math.log10(reduction.at(-1)!)).toBeCloseTo(-12, 0)
  })
})

describe('impulse', () => {
  const room = { decay: 1.5, size: 0.5, damp: 8000, width: 1 }
  const level = (data: Float32Array, from: number, to: number) => {
    const part = data.subarray(from * RATE, to * RATE)
    return 10 * Math.log10(part.reduce((sum, v) => sum + v * v, 0) / part.length)
  }

  it('is 60 dB down after its decay', () => {
    const [left] = impulse(RATE, { ...room, damp: 18000 })
    // The slope in between, where neither the first reflections nor the end play a part.
    const slope = (level(left, 0.3, 0.4) - level(left, 1.1, 1.2)) / 0.8
    // The treble goes faster, so all in all it is a little more than that.
    expect(slope).toBeGreaterThan(60 / 1.5 - 2)
    expect(slope).toBeLessThan(60 / 1.5 + 8)
  })

  it('is the same every time and ends in silence', () => {
    const [left, right] = impulse(RATE, room)
    expect(impulse(RATE, room)).toEqual([left, right])
    expect(Math.abs(left.at(-1)!)).toBe(0)
    expect(left.every(Number.isFinite)).toBe(true)
  })

  it('gets as wide as it is told to', () => {
    const [left, right] = impulse(RATE, { ...room, width: 0 })
    expect(left).toEqual(right)
    const [wideLeft, wideRight] = impulse(RATE, room)
    const product = wideLeft.reduce((sum, v, i) => sum + v * wideRight[i]!, 0)
    const energy = wideLeft.reduce((sum, v) => sum + v * v, 0)
    expect(Math.abs(product / energy)).toBeLessThan(0.1)
  })

  it('loses its treble with damping', () => {
    const treble = (data: Float32Array) => {
      let sum = 0
      for (let i = RATE / 2; i < RATE; i++) sum += (data[i]! - data[i - 1]!) ** 2
      return sum / data.subarray(RATE / 2, RATE).reduce((s, v) => s + v * v, 0)
    }
    expect(treble(impulse(RATE, { ...room, damp: 2000 })[0])).toBeLessThan(
      treble(impulse(RATE, { ...room, damp: 16000 })[0]) / 4,
    )
  })
})

describe('distortion shapes', () => {
  it.each([0, 1, 2, 3])('shape %i passes silence as silence and never runs away', (shape) => {
    expect(bend({ shape, drive: 24 }, 0)).toBeCloseTo(0, 10)
    for (let x = -1; x <= 1; x += 0.05) {
      const y = bend({ shape, drive: 24 }, x)
      expect(Math.abs(y)).toBeLessThanOrEqual(1.3)
      // Folding turns around on purpose, the others keep the direction.
      if (shape !== 2 && Math.abs(y) > 0.01) expect(Math.sign(y)).toBe(Math.sign(x))
    }
  })
})
