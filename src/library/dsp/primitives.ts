/**
 * Building blocks for the factory sounds. Everything here is a pure function on
 * Float32Array, so sounds render the same in the browser, in a worker or in a
 * Node test, and every file we ship is ours by construction.
 */

export const TAU = Math.PI * 2

export const buffer = (seconds: number, sr: number) => new Float32Array(Math.ceil(seconds * sr))

/** Small deterministic noise source, so a snare is the same snare every time. */
export function noiseSource(seed: number): () => number {
  let state = Math.imul(seed, 0x9e3779b1) >>> 0 || 1
  const next = () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return ((state >>> 0) / 0xffffffff) * 2 - 1
  }
  // Small seeds start out with a run of values near -1, which is a click.
  for (let i = 0; i < 16; i++) next()
  return next
}

/** Exponential decay that has fallen by 60 dB after `t60` seconds. */
export const decay = (t: number, t60: number) => (t < 0 ? 0 : Math.exp((-6.9078 * t) / t60))

export const ramp = (t: number, seconds: number) =>
  t <= 0 ? 0 : t >= seconds ? 1 : t / seconds

export type FilterType = 'lowpass' | 'highpass' | 'bandpass' | 'peak'

/** RBJ biquad, applied in place. `freq` may follow time for sweeps. */
export function filter(
  data: Float32Array,
  sr: number,
  type: FilterType,
  freq: number | ((t: number) => number),
  q = 0.707,
  gainDb = 0,
): Float32Array {
  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0
  let b0 = 0
  let b1 = 0
  let b2 = 0
  let a1 = 0
  let a2 = 0
  const update = (hz: number) => {
    const w = (TAU * Math.min(Math.max(hz, 10), sr * 0.47)) / sr
    const cos = Math.cos(w)
    const alpha = Math.sin(w) / (2 * q)
    const amp = 10 ** (gainDb / 40)
    let a0 = 1 + alpha
    a1 = -2 * cos
    a2 = 1 - alpha
    if (type === 'lowpass') {
      b1 = 1 - cos
      b0 = b2 = b1 / 2
    } else if (type === 'highpass') {
      b1 = -(1 + cos)
      b0 = b2 = -b1 / 2
    } else if (type === 'bandpass') {
      b0 = alpha
      b1 = 0
      b2 = -alpha
    } else {
      b0 = 1 + alpha * amp
      b1 = a1
      b2 = 1 - alpha * amp
      a0 = 1 + alpha / amp
      a2 = 1 - alpha / amp
    }
    b0 /= a0
    b1 /= a0
    b2 /= a0
    a1 /= a0
    a2 /= a0
  }
  const dynamic = typeof freq === 'function'
  if (!dynamic) update(freq)
  for (let i = 0; i < data.length; i++) {
    if (dynamic && i % 16 === 0) update(freq(i / sr))
    const x = data[i]!
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    data[i] = y
  }
  return data
}

/** Soft clipping. `drive` 1 is almost clean, 10 is a wall. */
export function saturate(data: Float32Array, drive: number, bias = 0): Float32Array {
  const norm = Math.tanh(drive)
  const offset = Math.tanh(bias * drive)
  for (let i = 0; i < data.length; i++) {
    data[i] = (Math.tanh((data[i]! + bias) * drive) - offset) / norm
  }
  return data
}

export function mix(target: Float32Array, source: Float32Array, gain = 1, at = 0): Float32Array {
  const end = Math.min(target.length, at + source.length)
  for (let i = Math.max(0, at); i < end; i++) target[i]! += source[i - at]! * gain
  return target
}

/** Fills a buffer from a function of time. */
export function generate(seconds: number, sr: number, fn: (t: number, i: number) => number) {
  const out = buffer(seconds, sr)
  for (let i = 0; i < out.length; i++) out[i] = fn(i / sr, i)
  return out
}

/** Sine whose frequency follows a function of time, with continuous phase. */
export function sweep(seconds: number, sr: number, freq: (t: number) => number, phase = 0) {
  let p = phase
  return generate(seconds, sr, (t) => {
    const value = Math.sin(p)
    p += (TAU * freq(t)) / sr
    return value
  })
}

export function shape(data: Float32Array, sr: number, env: (t: number) => number): Float32Array {
  for (let i = 0; i < data.length; i++) data[i]! *= env(i / sr)
  return data
}

/** Saw oscillator with a polyBLEP edge, so it does not alias audibly. */
export function sawSource(freq: number, sr: number, phase = 0): () => number {
  const step = freq / sr
  let p = phase % 1
  return () => {
    let value = 2 * p - 1
    if (p < step) {
      const x = p / step
      value -= 2 * x - x * x - 1
    } else if (p > 1 - step) {
      const x = (p - 1) / step
      value -= x * x + 2 * x + 1
    }
    p = (p + step) % 1
    return value
  }
}

/**
 * Last step of every recipe: removes DC, fades in over a quarter millisecond and
 * out over eight so neither end can click, and brings the peak to a known level.
 */
export function finish(data: Float32Array, sr: number, peak = 0.9): Float32Array {
  let previousIn = 0
  let previousOut = 0
  const r = 1 - (TAU * 8) / sr
  let max = 0
  const attack = Math.round(sr * 0.00025)
  const fade = Math.min(data.length, Math.round(sr * 0.008))
  for (let i = 0; i < data.length; i++) {
    const x = data[i]!
    const y = x - previousIn + r * previousOut
    previousIn = x
    previousOut = y
    const left = data.length - 1 - i
    const value = i < attack ? y * (i / attack) : left < fade ? y * (left / fade) : y
    data[i] = value
    max = Math.max(max, Math.abs(value))
  }
  if (max > 0) for (let i = 0; i < data.length; i++) data[i]! *= peak / max
  return data
}
