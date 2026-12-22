import { describe, expect, it } from 'vitest'
import { CEILING_DB, Limiter } from '../../src/audio/worklets/limiter'

const RATE = 44100
const CEILING = 10 ** (CEILING_DB / 20)

/** Runs a mono signal through in worklet-sized blocks. */
function run(input: Float32Array, limiter = new Limiter(RATE)): Float32Array {
  const out = new Float32Array(input.length)
  for (let at = 0; at < input.length; at += 128) {
    const block = input.subarray(at, at + 128)
    limiter.process(block, block, out.subarray(at, at + 128), new Float32Array(block.length))
  }
  return out
}
const signal = (seconds: number, fn: (t: number, i: number) => number) =>
  Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => fn(i / RATE, i))
const peak = (data: Float32Array) => data.reduce((max, v) => Math.max(max, Math.abs(v)), 0)

describe('Limiter', () => {
  it('passes quiet audio through unchanged, only later', () => {
    const limiter = new Limiter(RATE)
    const input = signal(0.1, (t) => 0.8 * Math.sin(2 * Math.PI * 220 * t))
    const out = run(input, limiter)
    for (let i = limiter.latency; i < input.length; i++) {
      expect(out[i]).toBeCloseTo(input[i - limiter.latency]!, 6)
    }
  })

  it.each([
    ['a hot 808', signal(0.5, (t) => 4 * Math.sin(2 * Math.PI * 50 * t))],
    ['a single click', signal(0.1, (_t, i) => (i === 1000 ? 9 : 0))],
    ['full-scale noise', signal(0.5, (_t, i) => 3 * Math.sin(i * i * 0.7))],
    ['a peak in the first sample', signal(0.05, (_t, i) => (i === 0 ? 5 : 0.1))],
    ['rising steps', signal(0.4, (t) => (t < 0.1 ? 1.2 : t < 0.2 ? 2.5 : 6) * Math.sin(2 * Math.PI * 300 * t))],
  ])('never lets %s over the ceiling', (_label, input) => {
    expect(peak(run(input))).toBeLessThanOrEqual(CEILING + 1e-6)
  })

  it('comes back to full level after a peak', () => {
    const input = signal(1, (t) => (t < 0.05 ? 4 : 0.5) * Math.sin(2 * Math.PI * 200 * t))
    const out = run(input)
    expect(peak(out.subarray(Math.round(0.9 * RATE)))).toBeCloseTo(0.5, 3)
  })

  it('keeps the stereo image by turning both sides down together', () => {
    const limiter = new Limiter(RATE)
    const left = signal(0.1, (t) => 2 * Math.sin(2 * Math.PI * 100 * t))
    const right = left.map((v) => v / 4)
    const outLeft = new Float32Array(left.length)
    const outRight = new Float32Array(left.length)
    limiter.process(left, right, outLeft, outRight)
    for (let i = 500; i < left.length; i += 97) expect(outRight[i]).toBeCloseTo(outLeft[i]! / 4, 6)
  })
})
