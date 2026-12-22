import type { ParamsOf } from '../../core/effects'
import { dbToGain } from '../../core/gain'
import { stereo, type Unit, type UnitContext } from './unit'

interface Bend {
  /** How far the curve reaches. Beyond it stays where it is. */
  reach: number
  /** What comes out for what goes in. */
  curve: (x: number) => number
}

/** Moves warmth off the centre. That is where the even overtones of tubes and tape come from. */
const BIAS = 0.25
const STEPS = 128

const BENDS: readonly Bend[] = [
  { reach: 5, curve: (x) => Math.tanh(x + BIAS) - Math.tanh(BIAS) },
  { reach: 2, curve: (x) => Math.max(-1, Math.min(1, x)) },
  { reach: 12, curve: (x) => Math.sin((x * Math.PI) / 2) },
  { reach: 1, curve: (x) => Math.round(x * STEPS) / STEPS },
]
const CRUSH = 3

/** For pictures: what comes out of a value once drive and shape have had it. */
export function bend(
  { shape, drive }: Pick<ParamsOf<'distortion'>, 'shape' | 'drive'>,
  x: number,
): number {
  const { reach, curve } = BENDS[shape] ?? BENDS[0]!
  const push = dbToGain(drive)
  const inside = (value: number) => curve(Math.max(-reach, Math.min(reach, value)))
  return shape === CRUSH ? inside(x / push) * push : inside(x * push)
}

const curves = new Map<number, Float32Array<ArrayBuffer>>()

function curveOf(shape: number): Float32Array<ArrayBuffer> {
  const known = curves.get(shape)
  if (known) return known
  const { reach, curve } = BENDS[shape] ?? BENDS[0]!
  const size = shape === CRUSH ? 32769 : 8193
  const points = Float32Array.from({ length: size }, (_, i) => curve(((i * 2) / (size - 1) - 1) * reach))
  curves.set(shape, points)
  return points
}

export function createDistortion(
  { ctx, move, quirks }: UnitContext,
  { shape }: ParamsOf<'distortion'>,
): Unit {
  const input = stereo(ctx)
  const output = stereo(ctx)
  const push = stereo(ctx)
  const bender = new WaveShaperNode(ctx, { curve: curveOf(shape), oversample: '4x' })
  // A bent wave no longer has its middle at zero.
  const centre = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 8, Q: -3 })
  const tone = new BiquadFilterNode(ctx, { type: 'lowpass', Q: -3 })
  const wet = stereo(ctx)
  input.connect(push).connect(bender).connect(centre).connect(tone).connect(wet).connect(output)

  // Oversampling is late by a few milliseconds. The dry side waits for it, or the
  // two would cancel each other out.
  const wait = new DelayNode(ctx, { delayTime: quirks.shaper, maxDelayTime: 0.1 })
  const dry = stereo(ctx)
  input.connect(wait).connect(dry).connect(output)

  const { reach } = BENDS[shape] ?? BENDS[0]!
  return {
    input,
    output,
    latency: quirks.shaper,
    apply(next) {
      const { drive, tone: cutoff, level, mix } = next as ParamsOf<'distortion'>
      const gain = dbToGain(drive)
      const isCrush = shape === CRUSH
      move(push.gain, (isCrush ? 1 / gain : gain) / reach)
      // More drive is more dirt, and only a little louder.
      const even = isCrush ? gain : 0.4 + 0.6 / gain
      move(wet.gain, even * dbToGain(level) * mix)
      move(dry.gain, 1 - mix)
      move(tone.frequency, Math.min(cutoff, ctx.sampleRate / 2))
    },
  }
}
