import { decay, filter, finish, generate, mix, noiseSource, saturate, shape, sweep } from './primitives'

export function impact(sr: number): Float32Array {
  const random = noiseSource(101)
  const out = sweep(2.6, sr, (t) => 34 + 90 * Math.exp(-t / 0.06))
  shape(out, sr, (t) => decay(t, 2.4))
  const debris = generate(2.6, sr, (t) => random() * (decay(t, 1.4) * 0.5 + decay(t, 0.05)))
  filter(debris, sr, 'lowpass', (t) => 260 + 5200 * Math.exp(-t / 0.18))
  mix(out, debris, 0.7)
  return finish(saturate(out, 2.4), sr, 0.9)
}

export function riser(sr: number, length: number): Float32Array {
  const random = noiseSource(103)
  const out = generate(length, sr, () => random())
  filter(out, sr, 'bandpass', (t) => 300 * 2 ** ((t / length) * 5), 1.6)
  shape(out, sr, (t) => (t / length) ** 2)
  const tone = sweep(length, sr, (t) => 110 * 2 ** ((t / length) * 2))
  mix(out, shape(tone, sr, (t) => (t / length) ** 3), 0.35)
  return finish(out, sr, 0.75)
}

/** Hot steel into water. */
export function quench(sr: number, length: number): Float32Array {
  const random = noiseSource(107)
  const out = generate(length, sr, () => random())
  filter(out, sr, 'highpass', 500)
  filter(out, sr, 'lowpass', (t) => 700 + 11000 * Math.exp(-t / (length * 0.22)), 0.8)
  shape(out, sr, (t) => Math.min(1, t / 0.01) * decay(t, length))
  return finish(out, sr, 0.7)
}

export function vinyl(sr: number, length: number): Float32Array {
  const random = noiseSource(109)
  let pop = 0
  const out = generate(length, sr, () => {
    if (random() > 0.9997) pop = random() * 0.9
    pop *= 0.9
    return random() * 0.05 + pop
  })
  filter(filter(out, sr, 'highpass', 300), sr, 'lowpass', 6500)
  shape(out, sr, (t) => Math.min(1, t / 0.05, (length - t) / 0.2))
  return finish(out, sr, 0.35)
}

/** Metronome tick. Not part of the library. */
export function click(sr: number, accent: boolean): Float32Array {
  const out = sweep(0.05, sr, () => (accent ? 1760 : 1175))
  return finish(shape(out, sr, (t) => decay(t, 0.045)), sr, 0.6)
}
