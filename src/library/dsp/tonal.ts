import {
  TAU,
  buffer,
  decay,
  filter,
  finish,
  generate,
  mix,
  noiseSource,
  ramp,
  saturate,
  sawSource,
  shape,
  sweep,
} from './primitives'

export const midiToHz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12)

export interface Bass808Options {
  root: number
  length: number
  drive: number
  /** Level of the pitch drop at the front, which reads as the kick. */
  punch: number
  cutoff: number
}

export function bass808(sr: number, o: Bass808Options): Float32Array {
  const freq = midiToHz(o.root)
  const out = sweep(o.length, sr, (t) => freq * (1 + o.punch * Math.exp(-t / 0.022)))
  // Flat for a moment, then falling: a pure exponential sounds small at the start.
  const hold = o.length * 0.18
  shape(out, sr, (t) => ramp(t, 0.002) * (t < hold ? 1 : decay(t - hold, o.length * 0.95)))
  saturate(out, o.drive, 0.08)
  filter(out, sr, 'lowpass', o.cutoff)
  return finish(out, sr, 0.9)
}

export function subBass(sr: number, root: number, length: number, warmth: number): Float32Array {
  const freq = midiToHz(root)
  const out = generate(
    length,
    sr,
    (t) =>
      (Math.sin(TAU * freq * t) +
        warmth * 0.35 * Math.sin(TAU * freq * 2 * t) +
        warmth * 0.12 * Math.sin(TAU * freq * 3 * t)) *
      ramp(t, 0.006) *
      (t < length * 0.5 ? 1 : 1 - ramp(t - length * 0.5, length * 0.5)),
  )
  return finish(out, sr, 0.85)
}

/** Detuned saws through a closing filter. */
export function synthBass(
  sr: number,
  root: number,
  length: number,
  detune: number,
  open: number,
): Float32Array {
  const freq = midiToHz(root)
  const a = sawSource(freq * (1 - detune), sr)
  const b = sawSource(freq * (1 + detune), sr)
  const out = generate(length, sr, (t) => (a() + b()) * 0.5 * ramp(t, 0.003) * decay(t, length))
  filter(out, sr, 'lowpass', (t) => 140 + open * Math.exp(-t / (length * 0.16)), 1.6)
  mix(out, shape(sweep(length, sr, () => freq), sr, (t) => ramp(t, 0.004) * decay(t, length)), 0.5)
  return finish(saturate(out, 1.8), sr, 0.85)
}

/** The hollow wooden bass of amapiano: a bent sine that knocks. */
export function logDrum(sr: number, root: number, length: number): Float32Array {
  const freq = midiToHz(root)
  const out = sweep(length, sr, (t) => freq * (1 + 0.5 * Math.exp(-t / 0.03)))
  shape(out, sr, (t) => ramp(t, 0.001) * decay(t, length))
  const wood = sweep(length, sr, (t) => freq * 3.02 * (1 + 0.25 * Math.exp(-t / 0.02)))
  mix(out, shape(wood, sr, (t) => decay(t, length * 0.28)), 0.4)
  const random = noiseSource(91)
  const knock = generate(0.02, sr, (t) => random() * decay(t, 0.015))
  mix(out, filter(knock, sr, 'bandpass', 1100, 1), 0.5)
  return finish(filter(saturate(out, 2.6, 0.1), sr, 'lowpass', 2600), sr, 0.88)
}

/** Karplus-Strong string. `damping` 0 rings forever, 1 is a thud. */
export function string(
  sr: number,
  root: number,
  length: number,
  damping: number,
  tone: number,
): Float32Array {
  const freq = midiToHz(root)
  const period = sr / freq - 0.5
  const size = Math.max(2, Math.floor(period))
  const fraction = period - size
  const line = new Float32Array(size + 1)
  const random = noiseSource(97)
  for (let i = 0; i < line.length; i++) line[i] = random()
  filter(line, sr, 'lowpass', tone)
  const loss = 10 ** ((-3 * (1 / freq)) / (length * (1 - damping * 0.7)))
  let index = 0
  let last = 0
  const out = generate(length, sr, () => {
    const a = line[index]!
    const b = line[(index + 1) % line.length]!
    const read = a + (b - a) * (1 - fraction)
    line[index] = (read * 0.5 + last * 0.5) * loss
    last = read
    index = (index + 1) % line.length
    return read
  })
  shape(out, sr, (t) => ramp(t, 0.001) * (1 - ramp(t - length * 0.7, length * 0.3)))
  return finish(out, sr, 0.8)
}

/** Two-operator FM, the electric piano and the bell of every ballad. */
export function fmTone(
  sr: number,
  root: number,
  length: number,
  ratio: number,
  index: number,
  indexDecay: number,
): Float32Array {
  const freq = midiToHz(root)
  const out = generate(length, sr, (t) => {
    const mod = Math.sin(TAU * freq * ratio * t) * index * decay(t, indexDecay)
    return Math.sin(TAU * freq * t + mod) * ramp(t, 0.002) * decay(t, length)
  })
  return finish(out, sr, 0.75)
}

/** Inharmonic partials of a struck bar. */
export function bell(sr: number, root: number, length: number, bright: number): Float32Array {
  const freq = midiToHz(root)
  const out = buffer(length, sr)
  const partials = [
    [0.5, 0.35, 1],
    [1, 1, 0.9],
    [2, 0.55, 0.7],
    [2.76, 0.4 * bright, 0.45],
    [4.07, 0.28 * bright, 0.3],
    [5.4, 0.2 * bright, 0.2],
  ] as const
  for (const [ratio, gain, life] of partials) {
    const partial = sweep(length, sr, () => freq * ratio)
    mix(out, shape(partial, sr, (t) => ramp(t, 0.001) * decay(t, length * life)), gain)
  }
  return finish(out, sr, 0.7)
}

/** A chord as one sample, the way house records use them. */
export function chordStab(
  sr: number,
  root: number,
  intervals: readonly number[],
  length: number,
  open: number,
): Float32Array {
  const out = buffer(length, sr)
  for (const interval of intervals) {
    const freq = midiToHz(root + interval)
    const a = sawSource(freq * 0.997, sr)
    const b = sawSource(freq * 1.003, sr, 0.3)
    mix(
      out,
      generate(length, sr, () => a() + b()),
      1 / intervals.length,
    )
  }
  filter(out, sr, 'lowpass', (t) => 320 + open * Math.exp(-t / (length * 0.2)), 0.9)
  shape(out, sr, (t) => ramp(t, 0.003) * decay(t, length))
  return finish(filter(out, sr, 'highpass', 140), sr, 0.7)
}
