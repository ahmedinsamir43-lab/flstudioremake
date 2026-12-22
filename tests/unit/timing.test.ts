import { describe, expect, it } from 'vitest'
import { PPQ, TICKS_PER_STEP } from '../../src/core/schema'
import {
  applySwing,
  positionAt,
  removeSwing,
  secondsToTicks,
  stepsPerBar,
  stepsPerPulse,
  tempoFromTaps,
  ticksPerBar,
  ticksToSeconds,
} from '../../src/core/timing'

describe('tempo', () => {
  it.each([
    [60, 1],
    [120, 0.5],
    [140, 60 / 140],
    [174.5, 60 / 174.5],
  ])('a quarter note at %d BPM lasts %d s', (bpm, seconds) => {
    expect(ticksToSeconds(PPQ, bpm)).toBeCloseTo(seconds, 10)
    expect(secondsToTicks(seconds, bpm)).toBeCloseTo(PPQ, 6)
  })

  it('one bar of 4/4 at 120 BPM is two seconds', () => {
    expect(ticksToSeconds(ticksPerBar({ beats: 4, unit: 4 }), 120)).toBe(2)
  })

  it('reads the tempo from taps and ignores too few of them', () => {
    expect(tempoFromTaps([0, 500])).toBeNull()
    expect(tempoFromTaps([0, 500, 1000, 1500])).toBe(120)
    expect(tempoFromTaps([0, 430, 855, 1287])).toBeCloseTo(139.9, 1)
    expect(tempoFromTaps([0, 10, 20])).toBe(240)
  })
})

describe('time signatures', () => {
  it.each([
    [{ beats: 4, unit: 4 }, 16, 4],
    [{ beats: 3, unit: 4 }, 12, 4],
    [{ beats: 6, unit: 8 }, 12, 6],
    [{ beats: 7, unit: 8 }, 14, 2],
  ] as const)('%o has %d steps in groups of %d', (ts, steps, pulse) => {
    expect(stepsPerBar(ts)).toBe(steps)
    expect(stepsPerPulse(ts)).toBe(pulse)
  })

  it('counts bars, beats and 16ths from one', () => {
    const ts = { beats: 4, unit: 4 } as const
    expect(positionAt(0, ts)).toEqual({ bar: 1, beat: 1, step: 1 })
    expect(positionAt(TICKS_PER_STEP * 21, ts)).toEqual({ bar: 2, beat: 2, step: 2 })
    expect(positionAt(TICKS_PER_STEP * 7, { beats: 6, unit: 8 })).toEqual({ bar: 1, beat: 4, step: 2 })
  })
})

describe('swing', () => {
  it('leaves straight time alone', () => {
    for (const tick of [0, 60, 120, 180, 1919]) expect(applySwing(tick, 50)).toBe(tick)
  })

  it('delays every second 16th and nothing else', () => {
    const triplet = 200 / 3
    expect(applySwing(0, triplet)).toBe(0)
    expect(applySwing(120, triplet)).toBeCloseTo(160)
    expect(applySwing(240, triplet)).toBe(240)
    expect(applySwing(360, triplet)).toBeCloseTo(400)
  })

  it('keeps the order of notes between the lines and can be undone', () => {
    let previous = -1
    for (let tick = 0; tick < 480; tick += 7) {
      const swung = applySwing(tick, 71)
      expect(swung).toBeGreaterThan(previous)
      expect(removeSwing(swung, 71)).toBeCloseTo(tick, 6)
      previous = swung
    }
  })
})
