import { BPM_MAX, BPM_MIN, PPQ, TICKS_PER_STEP, type Pattern, type TimeSignature } from './schema'

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export const secondsPerTick = (bpm: number) => 60 / bpm / PPQ
export const ticksToSeconds = (ticks: number, bpm: number) => ticks * secondsPerTick(bpm)
export const secondsToTicks = (seconds: number, bpm: number) => seconds / secondsPerTick(bpm)

export const ticksPerBeat = (ts: TimeSignature) => (PPQ * 4) / ts.unit
export const ticksPerBar = (ts: TimeSignature) => ts.beats * ticksPerBeat(ts)
export const stepsPerBar = (ts: TimeSignature) => ticksPerBar(ts) / TICKS_PER_STEP

/** Steps that belong together visually. In 6/8 and 12/8 the pulse is a dotted quarter. */
export function stepsPerPulse(ts: TimeSignature): number {
  if (ts.unit === 4) return 4
  return ts.beats % 3 === 0 ? 6 : 2
}

export const patternSteps = (pattern: Pattern, ts: TimeSignature) => pattern.bars * stepsPerBar(ts)
export const patternTicks = (pattern: Pattern, ts: TimeSignature) => pattern.bars * ticksPerBar(ts)

/**
 * Swing as a warp of time instead of a per-note delay. Each pair of 16ths keeps
 * its length, but its middle moves from 50 % to `swing` %. Because the map is
 * monotonic, notes between the grid lines keep their order.
 */
export function applySwing(tick: number, swing: number): number {
  const pair = TICKS_PER_STEP * 2
  const base = Math.floor(tick / pair) * pair
  const pos = tick - base
  const middle = pair * (swing / 100)
  return pos < TICKS_PER_STEP
    ? base + (pos / TICKS_PER_STEP) * middle
    : base + middle + ((pos - TICKS_PER_STEP) / TICKS_PER_STEP) * (pair - middle)
}

/** Inverse of {@link applySwing}, used to map what was heard back to the grid. */
export function removeSwing(tick: number, swing: number): number {
  const pair = TICKS_PER_STEP * 2
  const base = Math.floor(tick / pair) * pair
  const pos = tick - base
  const middle = pair * (swing / 100)
  return pos < middle
    ? base + (pos / middle) * TICKS_PER_STEP
    : base + TICKS_PER_STEP + ((pos - middle) / (pair - middle)) * TICKS_PER_STEP
}

export interface SongPosition {
  bar: number
  beat: number
  step: number
}

/** One-based bar, beat and 16th, the way musicians count. */
export function positionAt(tick: number, ts: TimeSignature): SongPosition {
  const safe = Math.max(0, tick)
  const bar = Math.floor(safe / ticksPerBar(ts))
  const inBar = safe - bar * ticksPerBar(ts)
  const beat = Math.floor(inBar / ticksPerBeat(ts))
  const step = Math.floor((inBar - beat * ticksPerBeat(ts)) / TICKS_PER_STEP)
  return { bar: bar + 1, beat: beat + 1, step: step + 1 }
}

/** Tempo from tap timestamps in milliseconds, or null while there are too few. */
export function tempoFromTaps(taps: readonly number[]): number | null {
  if (taps.length < 3) return null
  const recent = taps.slice(-8)
  const first = recent[0]
  const last = recent[recent.length - 1]
  if (first === undefined || last === undefined || last <= first) return null
  const bpm = 60000 / ((last - first) / (recent.length - 1))
  return clamp(Math.round(bpm * 10) / 10, BPM_MIN, BPM_MAX)
}
