import { filter, noiseSource, ramp, TAU } from './primitives'
import { level, type Hill } from './struck'
import { midiToHz } from './tonal'

/**
 * Instruments that sound for as long as somebody bows, blows or sings. Their
 * notes end in a loop that goes round without a seam: all pitches and all
 * vibratos are rounded so that a whole number of their waves fits in it.
 */

export interface Looped {
  data: Float32Array
  /** Start and end of the part that repeats, in samples. */
  loop: readonly [number, number]
}

/** Samples in one stored wave. */
const TABLE = 2048
const LOUD = 0.16

interface HeldOptions {
  root: number
  /** Strength of the k-th overtone, k from 1. */
  overtone: (k: number, hz: number) => number
  /** People playing together. */
  players?: number
  /** Cents between the lowest and the highest of them. */
  spread?: number
  /** `[times a second, cents]` */
  vibrato?: readonly [rate: number, depth: number]
  /** The loudness swings with the vibrato, as for a flute. 0 to 1. */
  tremble?: number
  /** Seconds until the full sound is there. */
  attack: number
  /** How dull the attack starts: the low-pass opens from the first to the second value. */
  open?: readonly [from: number, to: number, seconds: number]
  /** What the body, the bell or the mouth does. */
  hills?: readonly Hill[]
  /** Breath or bow: level, centre in Hz and width. */
  noise?: readonly [level: number, hz: number, q: number]
  /** A stronger noise at the start, from tongue or bow. */
  chiff?: number
  /** Loudness after the attack, 1 stays. */
  settle?: number
}

const INTO_LOOP = 0.9
const LOOP = 1.9
const CROSSFADE = 0.06

/** One wave of the instrument, without overtones that would fold back. */
function waveOf(sr: number, f0: number, overtone: HeldOptions['overtone'], seed: number): Float32Array {
  const table = new Float32Array(TABLE + 1)
  const random = noiseSource(seed)
  const highest = Math.min(120, Math.floor((sr * 0.42) / f0))
  for (let k = 1; k <= highest; k++) {
    const gain = overtone(k, k * f0)
    if (Math.abs(gain) < 1e-5) continue
    // Scattered phases keep the peaks low and the sound round.
    const phase = k === 1 ? 0 : random() * 0.9
    for (let i = 0; i <= TABLE; i++) table[i]! += gain * Math.sin((TAU * k * i) / TABLE + phase)
  }
  return table
}

export function held(sr: number, o: HeldOptions): Looped {
  const f0 = midiToHz(o.root)
  const { players = 1, spread = 0, vibrato = [5.4, 0], tremble = 0, settle = 1 } = o
  // The loop holds whole waves of the pitch, and its length is a whole number of samples.
  const size = Math.round((Math.round(f0 * LOOP) * sr) / f0)
  const from = Math.round(sr * INTO_LOOP)
  const data = new Float32Array(from + size)
  const waves = (hz: number) => Math.round((hz * size) / sr)
  const table = waveOf(sr, f0, o.overtone, o.root)
  const random = noiseSource(o.root * 7 + players)

  for (let player = 0; player < players; player++) {
    const place = players === 1 ? 0 : (player / (players - 1) - 0.5) * spread
    const cycles = waves(f0 * 2 ** (place / 1200)) / size
    const [rate, depth] = vibrato
    const speed = waves(rate * (1 + (players > 1 ? 0.18 : 0) * random())) / size
    const phase = players > 1 ? random() : 0
    const swing = depth * (players > 1 ? 1 + 0.4 * random() : 1)
    // Cents of vibrato as a shift of the phase, so it comes back to where it was.
    const reach = (cycles * (swing * Math.LN2)) / 1200 / (TAU * speed)
    const start = players > 1 ? Math.abs(random()) : 0
    const late = players > 1 ? Math.abs(random()) * 0.03 : 0
    const gain = 1 / Math.sqrt(players)
    for (let i = 0; i < data.length; i++) {
      const t = i / sr - late
      if (t < 0) continue
      const wobble = Math.sin(TAU * (speed * i + phase))
      const grown = Math.min(1, Math.max(0, (t - 0.18) / 0.45))
      const at = start + cycles * i + reach * grown * wobble
      const place = (at - Math.floor(at)) * TABLE
      const j = Math.floor(place)
      const value = table[j]! + (table[j + 1]! - table[j]!) * (place - j)
      data[i]! += value * gain * (1 - tremble * grown * (0.5 + 0.5 * wobble))
    }
  }

  for (const [hz, width, gain] of o.hills ?? []) filter(data, sr, 'peak', hz, hz / width, gain)
  if (o.open) {
    const [dull, bright, seconds] = o.open
    filter(data, sr, 'lowpass', (t) => dull + (bright - dull) * (1 - Math.exp((-3 * t) / seconds)), 0.7)
  }
  let peak = 1e-6
  for (const value of data) peak = Math.max(peak, Math.abs(value))
  if (o.noise) {
    const [loud, hz, q] = o.noise
    const breath = Float32Array.from(data, () => random())
    filter(filter(breath, sr, 'bandpass', hz, q), sr, 'highpass', 200)
    const chiff = o.chiff ?? 0
    for (let i = 0; i < data.length; i++) {
      const t = i / sr
      data[i]! += breath[i]! * peak * loud * (1 + chiff * Math.exp(-t / 0.035))
    }
  }
  filter(data, sr, 'highpass', 30)
  for (let i = 0; i < data.length; i++) {
    const t = i / sr
    const rise = o.attack < 0.02 ? ramp(t, o.attack) : 1 - Math.exp((-3.2 * t) / o.attack)
    data[i]! *= rise * ramp(t, 0.004) * (settle + (1 - settle) * Math.exp(-t / 0.18))
  }
  // Into the end of the loop fades what comes before its start. The tone is the
  // same there anyway, this is for the breath.
  const fade = Math.round(sr * CROSSFADE)
  for (let i = 0; i < fade; i++) {
    const share = (i + 1) / fade
    const at = data.length - fade + i
    data[at] = data[at]! * (1 - share) + data[from - fade + i]! * share
  }
  level(data, sr, LOUD)
  return { data, loop: [from, from + size] }
}

const saw = (k: number) => 1 / k
const below = (limit: number, steep: number) => (hz: number) =>
  1 / Math.sqrt(1 + (hz / limit) ** (2 * steep))

// Bowed

const VIOLIN: readonly Hill[] = [
  [280, 90, 5],
  [470, 120, 5],
  [1100, 500, -4],
  [2600, 1400, 6],
]

export const violin = (sr: number, root: number) =>
  held(sr, {
    root,
    overtone: (k, hz) => saw(k) * below(5200, 1.5)(hz),
    hills: VIOLIN,
    vibrato: [5.8, 22],
    attack: 0.13,
    open: [900, 7500, 0.16],
    noise: [0.035, 3200, 0.5],
    chiff: 2,
  })

export const cello = (sr: number, root: number) =>
  held(sr, {
    root,
    overtone: (k, hz) => saw(k) * below(3000, 1.5)(hz),
    hills: [
      [110, 40, 4],
      [220, 70, 5],
      [420, 150, 3],
      [1500, 700, 4],
    ],
    vibrato: [5.2, 18],
    attack: 0.17,
    open: [500, 5200, 0.2],
    noise: [0.03, 1800, 0.5],
    chiff: 2,
  })

export const stringSection = (sr: number, root: number) =>
  held(sr, {
    root,
    players: 7,
    spread: 15,
    overtone: (k, hz) => saw(k) * below(4200, 1.4)(hz),
    hills: VIOLIN,
    vibrato: [5.5, 16],
    attack: 0.32,
    open: [600, 7000, 0.4],
    noise: [0.02, 3000, 0.4],
  })

/** Very short bows, so there is nothing to hold. */
export function spiccato(sr: number, root: number): Float32Array {
  const { data } = held(sr, {
    root,
    players: 6,
    spread: 14,
    overtone: (k, hz) => saw(k) * below(5200, 1.4)(hz),
    hills: VIOLIN,
    attack: 0.03,
    open: [1200, 9000, 0.05],
    noise: [0.06, 3000, 0.5],
    chiff: 6,
  })
  const out = data.slice(0, Math.round(sr * 0.45))
  for (let i = 0; i < out.length; i++) {
    const t = i / sr
    out[i]! *= Math.exp(-Math.max(0, t - 0.05) / 0.07) * Math.min(1, (0.45 - t) / 0.05)
  }
  return level(out, sr, LOUD)
}

// Brass. The louder a horn gets, the brighter, so the attack opens up.

export const trumpet = (sr: number, root: number) =>
  held(sr, {
    root,
    overtone: (k, hz) => k ** -0.35 * below(2600, 2)(hz),
    hills: [
      [1250, 700, 5],
      [2700, 1200, 3],
    ],
    vibrato: [5.2, 9],
    attack: 0.06,
    open: [700, 9000, 0.09],
    noise: [0.012, 2500, 0.5],
    chiff: 5,
    settle: 0.86,
  })

export const mutedTrumpet = (sr: number, root: number) =>
  held(sr, {
    root,
    overtone: (k, hz) => k ** -0.1 * below(5200, 2)(hz),
    hills: [
      [600, 500, -9],
      [1900, 500, 9],
      [3300, 900, 5],
    ],
    vibrato: [5.6, 12],
    attack: 0.05,
    open: [900, 9000, 0.07],
    noise: [0.02, 3000, 0.5],
    chiff: 4,
    settle: 0.9,
  })

export const trombone = (sr: number, root: number) =>
  held(sr, {
    root,
    overtone: (k, hz) => k ** -0.4 * below(1500, 2)(hz),
    hills: [
      [520, 300, 5],
      [1400, 700, 2],
    ],
    vibrato: [4.8, 6],
    attack: 0.08,
    open: [350, 6000, 0.12],
    noise: [0.012, 1500, 0.5],
    chiff: 4,
    settle: 0.88,
  })

export const frenchHorn = (sr: number, root: number) =>
  held(sr, {
    root,
    players: 2,
    spread: 4,
    overtone: (k, hz) => k ** -0.6 * below(850, 1.8)(hz),
    hills: [[350, 200, 4]],
    vibrato: [4.6, 4],
    attack: 0.12,
    open: [300, 4000, 0.2],
    noise: [0.012, 900, 0.5],
    chiff: 3,
    settle: 0.9,
  })

export const brassSection = (sr: number, root: number) =>
  held(sr, {
    root,
    players: 5,
    spread: 11,
    overtone: (k, hz) => k ** -0.35 * below(2300, 1.8)(hz),
    hills: [
      [700, 400, 3],
      [1500, 800, 4],
    ],
    vibrato: [5, 5],
    attack: 0.06,
    open: [500, 9000, 0.1],
    noise: [0.012, 2200, 0.5],
    chiff: 4,
    settle: 0.82,
  })

// Woodwinds

export const flute = (sr: number, root: number) =>
  held(sr, {
    root,
    overtone: (k) => [1, 0.42, 0.16, 0.06, 0.035, 0.02][k - 1] ?? 0,
    vibrato: [5.1, 9],
    tremble: 0.28,
    attack: 0.1,
    noise: [0.09, midiToHz(root) * 2.2, 0.7],
    chiff: 3,
  })

/** Closed at one end, so the even overtones are missing. */
export const clarinet = (sr: number, root: number) =>
  held(sr, {
    root,
    overtone: (k, hz) => (k % 2 ? 1 / k ** 0.9 : 0.05 + hz / 40000) * below(2100, 1.6)(hz),
    hills: [[1500, 700, 3]],
    vibrato: [5, 3],
    attack: 0.07,
    open: [600, 7000, 0.08],
    noise: [0.015, 2200, 0.6],
    chiff: 3,
  })

export const saxophone = (sr: number, root: number) =>
  held(sr, {
    root,
    overtone: (k, hz) => (k === 1 ? 0.75 : k ** -0.62) * below(2800, 1.7)(hz),
    hills: [
      [620, 260, 6],
      [1350, 500, 4],
      [2700, 900, 4],
    ],
    vibrato: [5.3, 16],
    tremble: 0.1,
    attack: 0.06,
    open: [700, 8000, 0.08],
    noise: [0.045, 2600, 0.4],
    chiff: 4,
    settle: 0.9,
  })

/** Bamboo and a lot of breath. */
export const panFlute = (sr: number, root: number) =>
  held(sr, {
    root,
    overtone: (k) => [1, 0.08, 0.3, 0.03, 0.08][k - 1] ?? 0,
    vibrato: [4.8, 6],
    tremble: 0.2,
    attack: 0.07,
    noise: [0.22, midiToHz(root) * 1.6, 0.9],
    chiff: 6,
  })

// Organs and voices

/** Drawbars as `[multiple of the pitch, level]`, with the octave below counted in. */
const organ = (bars: Record<number, number>) => (k: number) => bars[k] ?? 0

/** Its lowest tone lies an octave below the key, so the wave is counted from there. */
export const drawbarOrgan = (sr: number, root: number) =>
  held(sr, {
    root: root - 12,
    overtone: organ({ 1: 0.7, 2: 1, 3: 0.8, 4: 0.5, 6: 0.18, 8: 0.28, 12: 0.08, 16: 0.14 }),
    // The loudspeaker turns, so pitch and loudness swing together.
    vibrato: [6.4, 9],
    tremble: 0.22,
    attack: 0.008,
    noise: [0.006, 1800, 0.5],
    chiff: 14,
  })

export const churchOrgan = (sr: number, root: number) =>
  held(sr, {
    root: root - 12,
    players: 3,
    spread: 5,
    overtone: organ({ 1: 0.55, 2: 1, 4: 0.8, 6: 0.35, 8: 0.5, 10: 0.12, 12: 0.22, 16: 0.24, 24: 0.1 }),
    attack: 0.09,
    noise: [0.02, 2400, 0.5],
    chiff: 4,
  })

export const accordion = (sr: number, root: number) =>
  held(sr, {
    root,
    players: 3,
    spread: 22,
    overtone: (k, hz) => k ** -0.55 * below(3600, 1.6)(hz),
    hills: [
      [900, 500, 3],
      [2300, 900, 3],
    ],
    attack: 0.06,
    noise: [0.012, 2600, 0.5],
  })

/** Several singers on an open vowel. The hills are what mouth and throat do. */
const sung = (vowel: readonly Hill[], attack: number) => (sr: number, root: number) =>
  held(sr, {
    root,
    players: 9,
    spread: 26,
    overtone: (k, hz) => k ** -1 * below(4200, 1)(hz),
    hills: vowel,
    vibrato: [5.4, 26],
    attack,
    open: [700, 7000, attack],
    noise: [0.03, 2800, 0.5],
  })

export const choirAah = sung(
  [
    [700, 130, 11],
    [1120, 160, 9],
    [2500, 300, 7],
    [3300, 400, 5],
  ],
  0.25,
)
export const choirOoh = sung(
  [
    [330, 100, 9],
    [800, 140, 5],
    [1600, 1200, -14],
    [2400, 400, -8],
  ],
  0.3,
)
