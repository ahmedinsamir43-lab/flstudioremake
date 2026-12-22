import {
  buffer,
  decay,
  filter,
  finish,
  generate,
  mix,
  noiseSource,
  ramp,
  saturate,
  shape,
  sweep,
} from './primitives'

export interface KickOptions {
  /** Where the pitch lands, in Hz. */
  body: number
  /** How far above the body the pitch starts, in Hz. */
  punch: number
  /** How fast the pitch falls, in seconds. */
  snap: number
  length: number
  click: number
  drive: number
  /** Tape and vinyl dirt, 0 to 1. */
  dust?: number
  cutoff?: number
}

export function kick(sr: number, o: KickOptions): Float32Array {
  const seconds = o.length * 1.05
  const out = sweep(
    seconds,
    sr,
    (t) => o.body + o.punch * Math.exp(-t / o.snap) + o.punch * 3 * Math.exp(-t / 0.0025),
    0.4,
  )
  shape(out, sr, (t) => ramp(t, 0.0008) * decay(t, o.length))
  const noise = noiseSource(11)
  const click = generate(0.02, sr, (t) => noise() * decay(t, 0.012))
  mix(out, filter(click, sr, 'highpass', 1800), o.click)
  if (o.dust) {
    const dust = generate(0.14, sr, (t) => noise() * decay(t, 0.11))
    mix(out, filter(dust, sr, 'bandpass', 900, 0.6), o.dust)
  }
  saturate(out, o.drive, 0.04)
  if (o.cutoff) filter(out, sr, 'lowpass', o.cutoff)
  return finish(out, sr)
}

export interface SnareOptions {
  tone: number
  toneLength: number
  noiseLength: number
  /** Balance between shell and wires, 0 is all shell. */
  wires: number
  bright: number
  drive: number
  dust?: boolean
}

export function snare(sr: number, o: SnareOptions): Float32Array {
  const seconds = Math.max(o.toneLength, o.noiseLength) * 1.05
  const out = buffer(seconds, sr)
  const shell = sweep(seconds, sr, (t) => o.tone * (1 + 0.7 * Math.exp(-t / 0.008)))
  const ring = sweep(seconds, sr, (t) => o.tone * 1.78 * (1 + 0.3 * Math.exp(-t / 0.006)))
  mix(out, shape(shell, sr, (t) => ramp(t, 0.0005) * decay(t, o.toneLength)), 1 - o.wires * 0.5)
  mix(out, shape(ring, sr, (t) => decay(t, o.toneLength * 0.6)), 0.45 * (1 - o.wires * 0.5))
  const random = noiseSource(23)
  const wires = generate(seconds, sr, () => random())
  filter(wires, sr, 'highpass', o.bright * 0.35)
  filter(wires, sr, 'peak', o.bright, 0.9, 7)
  filter(wires, sr, 'lowpass', o.bright * 2.2)
  shape(wires, sr, (t) => 0.75 * decay(t, o.noiseLength) + 0.6 * decay(t, 0.03))
  mix(out, wires, o.wires * 0.8)
  saturate(out, o.drive)
  if (o.dust) filter(filter(out, sr, 'lowpass', 6200), sr, 'peak', 380, 0.8, 3)
  return finish(out, sr)
}

export interface ClapOptions {
  centre: number
  spread: number
  tail: number
  hands?: number
}

export function clap(sr: number, o: ClapOptions): Float32Array {
  const random = noiseSource(37)
  const hands = o.hands ?? 4
  const last = (hands - 1) * o.spread
  const out = generate(last + o.tail * 1.1, sr, (t) => {
    let env = 0
    for (let n = 0; n < hands - 1; n++) {
      // Real hands never land evenly, so each burst is a little late or early.
      env += decay(t - n * o.spread * (1 + 0.13 * Math.sin(n * 7.3)), 0.022)
    }
    return random() * (env * 0.9 + decay(t - last, o.tail))
  })
  filter(out, sr, 'bandpass', o.centre, 0.9)
  const air = noiseSource(41)
  const top = generate(last + o.tail, sr, (t) => air() * decay(t - last, o.tail * 0.5))
  mix(out, filter(top, sr, 'highpass', 5200), 0.12)
  return finish(saturate(out, 2.2), sr, 0.85)
}

/** Six detuned square waves, the classic recipe for metal. */
const METAL = [205.3, 304.4, 369.6, 522.7, 540, 800]

function metal(seconds: number, sr: number, pitch: number): Float32Array {
  const phases = METAL.map((_, i) => i * 0.17)
  return generate(seconds, sr, () => {
    let sum = 0
    for (let i = 0; i < METAL.length; i++) {
      phases[i] = (phases[i]! + (METAL[i]! * pitch) / sr) % 1
      sum += phases[i]! < 0.5 ? 1 : -1
    }
    return sum / METAL.length
  })
}

export interface HatOptions {
  length: number
  pitch: number
  /** 0 is pure metal, 1 is pure air. */
  air: number
  cutoff: number
}

export function hat(sr: number, o: HatOptions): Float32Array {
  const seconds = o.length * 1.05
  const random = noiseSource(53)
  const out = metal(seconds, sr, o.pitch)
  filter(out, sr, 'bandpass', 9800, 0.7)
  const air = generate(seconds, sr, () => random())
  for (let i = 0; i < out.length; i++) out[i] = out[i]! * (1 - o.air) * 2.4 + air[i]! * o.air * 0.6
  filter(filter(out, sr, 'highpass', o.cutoff), sr, 'highpass', o.cutoff)
  shape(out, sr, (t) => ramp(t, 0.0004) * (0.7 * decay(t, o.length) + 0.5 * decay(t, 0.018)))
  return finish(out, sr, 0.7)
}

export function cymbal(sr: number, length: number, pitch: number, bell: number): Float32Array {
  const seconds = length * 1.05
  const random = noiseSource(67)
  const out = metal(seconds, sr, pitch)
  mix(out, metal(seconds, sr, pitch * 1.47), 0.8)
  const wash = generate(seconds, sr, () => random())
  filter(out, sr, 'highpass', 3600)
  filter(wash, sr, 'highpass', 5200)
  mix(out, wash, 0.5)
  shape(out, sr, (t) => ramp(t, 0.002) * (0.6 * decay(t, length) + 0.5 * decay(t, length * 0.25)))
  if (bell > 0) {
    for (const [ratio, gain] of [
      [1, 1],
      [2.41, 0.6],
      [3.9, 0.4],
    ] as const) {
      const partial = sweep(seconds, sr, () => 720 * pitch * ratio)
      mix(out, shape(partial, sr, (t) => decay(t, length * 0.5)), bell * gain * 0.35)
    }
  }
  return finish(out, sr, 0.7)
}

/** Skins and wood: a pitched membrane with a short slap. */
export function membrane(
  sr: number,
  freq: number,
  length: number,
  bend: number,
  slap: number,
): Float32Array {
  const seconds = length * 1.05
  const out = sweep(seconds, sr, (t) => freq * (1 + bend * Math.exp(-t / 0.02)))
  shape(out, sr, (t) => ramp(t, 0.0008) * decay(t, length))
  const overtone = sweep(seconds, sr, (t) => freq * 1.59 * (1 + bend * Math.exp(-t / 0.015)))
  mix(out, shape(overtone, sr, (t) => decay(t, length * 0.45)), 0.35)
  const random = noiseSource(71)
  const hit = generate(0.03, sr, (t) => random() * decay(t, 0.02))
  mix(out, filter(hit, sr, 'bandpass', freq * 6, 0.8), slap)
  return finish(saturate(out, 1.4), sr, 0.85)
}

export function rim(sr: number, freq: number, length: number): Float32Array {
  const seconds = length * 1.1
  const out = sweep(seconds, sr, () => freq)
  shape(out, sr, (t) => decay(t, length * 0.6))
  mix(out, shape(sweep(seconds, sr, () => freq * 2.73), sr, (t) => decay(t, length * 0.35)), 0.7)
  mix(out, shape(sweep(seconds, sr, () => freq * 0.52), sr, (t) => decay(t, length)), 0.5)
  const random = noiseSource(73)
  mix(out, filter(generate(0.01, sr, (t) => random() * decay(t, 0.008)), sr, 'highpass', 2500), 0.8)
  return finish(saturate(out, 2.4), sr, 0.8)
}

export function cowbell(sr: number, freq: number, length: number): Float32Array {
  let a = 0
  let b = 0
  const out = generate(length * 1.05, sr, (t) => {
    a = (a + freq / sr) % 1
    b = (b + (freq * 1.481) / sr) % 1
    const env = 0.6 * decay(t, length) + 0.6 * decay(t, 0.05)
    return ((a < 0.5 ? 1 : -1) + (b < 0.5 ? 1 : -1)) * env
  })
  return finish(filter(out, sr, 'bandpass', freq * 3, 0.9), sr, 0.75)
}

export function shaker(sr: number, length: number, centre: number): Float32Array {
  const random = noiseSource(79)
  const out = generate(length * 1.1, sr, (t) => {
    const env = t < length * 0.3 ? (t / (length * 0.3)) ** 2 : decay(t - length * 0.3, length * 0.7)
    return random() * env
  })
  filter(filter(out, sr, 'bandpass', centre, 0.8), sr, 'highpass', centre * 0.5)
  return finish(out, sr, 0.65)
}

export function snap(sr: number): Float32Array {
  const random = noiseSource(83)
  const out = generate(0.16, sr, (t) => random() * (decay(t, 0.02) * 0.4 + decay(t - 0.012, 0.09)))
  filter(filter(out, sr, 'bandpass', 2300, 1.8), sr, 'peak', 2100, 2, 8)
  return finish(saturate(out, 1.8), sr, 0.75)
}
