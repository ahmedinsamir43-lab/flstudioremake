import {
  buffer,
  decay,
  filter,
  generate,
  mix,
  noiseSource,
  ramp,
  saturate,
  shape,
  TAU,
} from './primitives'
import { midiToHz } from './tonal'

/**
 * Instruments that are plucked or struck and then ring by themselves. A string,
 * a bar or a tine vibrates in many modes at once, each a sine that dies away at
 * its own speed. Adding them up keeps every note in tune and lets the numbers be
 * the ones that can be measured on the real thing: where the string is plucked,
 * how stiff it is, what the body lets through.
 */

export interface Mode {
  hz: number
  gain: number
  /** Seconds until it has fallen by 60 dB. */
  t60: number
}

/** Adds up modes that all start at zero, so the attack has no click. */
export function ring(seconds: number, sr: number, modes: readonly Mode[]): Float32Array {
  const out = buffer(seconds, sr)
  const loudest = Math.max(...modes.map((m) => Math.abs(m.gain)), 1e-9)
  for (const { hz, gain, t60 } of modes) {
    if (hz >= sr * 0.46 || t60 <= 0) continue
    const audible = 80 + 20 * Math.log10(Math.abs(gain) / loudest + 1e-9)
    if (audible <= 0) continue
    // Below that nobody hears it, and high modes are gone after a moment.
    const end = Math.min(out.length, Math.ceil((sr * t60 * audible) / 60))
    const r = 10 ** (-3 / (t60 * sr))
    const w = (TAU * hz) / sr
    const a = 2 * r * Math.cos(w)
    const b = r * r
    let y2 = 0
    let y1 = gain * r * Math.sin(w)
    for (let i = 1; i < end; i++) {
      out[i]! += y1
      const y = a * y1 - b * y2
      y2 = y1
      y1 = y
    }
  }
  return out
}

/** A hill in the frequency response: where, how wide in Hz, and how much louder. */
export type Hill = readonly [hz: number, width: number, gain: number]

const through = (body: readonly Hill[], floor: number, hz: number) =>
  body.reduce((sum, [at, width, gain]) => sum + gain / (1 + ((hz - at) / width) ** 2), floor)

/**
 * Brings a note to a loudness instead of a peak, as the ear hears it: little
 * weight below 100 Hz and more around 3 kHz. Measured over the first part of
 * the note, so a short and a long one of the same instrument match.
 */
export function level(data: Float32Array, sr: number, target: number, limit = 0.9): Float32Array {
  const heard = data.slice(0, Math.min(data.length, Math.round(sr * 0.5)))
  filter(heard, sr, 'highpass', 90, 0.6)
  filter(heard, sr, 'peak', 3200, 0.7, 5)
  const size = Math.round(sr * 0.05)
  const blocks: number[] = []
  for (let from = 0; from + size <= heard.length; from += size) {
    let energy = 0
    for (let i = from; i < from + size; i++) energy += heard[i]! ** 2
    blocks.push(energy / size)
  }
  blocks.sort((a, b) => b - a)
  const loud = blocks.slice(0, 4)
  const rms = Math.sqrt(loud.reduce((sum, e) => sum + e, 0) / Math.max(1, loud.length))
  let peak = 0
  for (const value of data) peak = Math.max(peak, Math.abs(value))
  const gain = Math.min(target / Math.max(rms, 1e-6), limit / Math.max(peak, 1e-6))
  for (let i = 0; i < data.length; i++) data[i]! *= gain
  return data
}

/** Lets a note that is cut at the end of its buffer fade out before. */
const fadeOut = (data: Float32Array, sr: number, seconds: number) => {
  const total = data.length / sr
  return shape(data, sr, (t) => (t < total - seconds ? 1 : ((total - t) / seconds) ** 2))
}

const LOUD = 0.16

export interface StringOptions {
  root: number
  /** Seconds that are kept. */
  length: number
  /** Where the finger or hammer meets the string, as a share of its length. */
  at: number
  /** Overtones above this many Hz fade. A soft finger is around 1500, a pick 5000. */
  bright: number
  /** Ringing time in seconds of the deepest tone, and of what lies around 2 kHz. */
  t60: number
  t60High: number
  /** Stiffness. Pulls the overtones of thick strings sharp. */
  stiff: number
  /** Where a pickup listens, for electric instruments. */
  pickup?: number
  body?: readonly Hill[]
  /** What the body lets through apart from its hills. */
  floor?: number
  /** Cents between two strings, or the two directions one string swings in. */
  spread?: number
  /** Higher keys ring shorter. The key where `t60` holds. */
  centre?: number
}

/** The modes of a string, before anything else happens to it. */
export function stringModes(sr: number, o: StringOptions): Mode[] {
  const f0 = midiToHz(o.root)
  const { body = [], floor = 1, spread = 1.2, centre = o.root } = o
  const random = noiseSource(o.root + 11)
  const t60 = o.t60 * 2 ** ((centre - o.root) / 22)
  const modes: Mode[] = []
  for (let k = 1; k < 90; k++) {
    const hz = k * f0 * Math.sqrt((1 + o.stiff * k * k) / (1 + o.stiff))
    if (hz > Math.min(sr * 0.46, 11000)) break
    const pluck = Math.sin(Math.PI * k * o.at) / k
    const heard = o.pickup === undefined ? 1 : k ** 0.35 * Math.sin(Math.PI * k * o.pickup)
    const soft = 1 / (1 + (hz / o.bright) ** 2)
    // No two overtones of a real string are as even as the formula.
    const uneven = 1 + 0.22 * random()
    const gain = pluck * heard * soft * uneven * through(body, floor, hz)
    const life = 1 / (1 / t60 + (hz / 2000) ** 1.6 / o.t60High)
    // Swinging towards the body it is loud and short, sideways soft and long.
    modes.push({ hz, gain: gain * 0.72, t60: life * 0.55 })
    modes.push({ hz: hz * 2 ** (spread / 1200), gain: gain * 0.34, t60: life * 1.25 })
  }
  return modes
}

interface Touch {
  /** Seconds, centre in Hz and level of the sound of the finger, pick or hammer. */
  noise: readonly [seconds: number, hz: number, level: number]
  /** The hollow knock of the body: `[hz, seconds, level]` each. */
  knock?: readonly (readonly [hz: number, seconds: number, level: number])[]
}

function touched(
  data: Float32Array,
  sr: number,
  seed: number,
  { noise, knock = [] }: Touch,
): Float32Array {
  let peak = 1e-6
  for (const value of data) peak = Math.max(peak, Math.abs(value))
  const [seconds, hz, loud] = noise
  const random = noiseSource(seed)
  const click = generate(seconds * 3, sr, (t) => random() * ramp(t, 0.0006) * decay(t, seconds * 2))
  mix(data, filter(click, sr, 'bandpass', hz, 0.8), peak * loud)
  if (knock.length) {
    const modes = knock.map(([at, t60, gain]) => ({ hz: at, t60, gain: gain * peak }))
    mix(data, ring(Math.max(...knock.map(([, t60]) => t60)), sr, modes))
  }
  return data
}

/** Air and top of a guitar body. */
const GUITAR: readonly Hill[] = [
  [108, 22, 1.1],
  [205, 38, 1.5],
  [395, 90, 0.7],
  [2700, 1500, 0.6],
]

export function nylonGuitar(sr: number, root: number): Float32Array {
  const modes = stringModes(sr, {
    root,
    length: 3.2,
    at: 0.2,
    bright: 1500,
    t60: 3.4,
    t60High: 0.5,
    stiff: 2e-5,
    centre: 52,
    body: GUITAR,
    floor: 0.55,
  })
  const out = touched(ring(3.2, sr, modes), sr, root, {
    noise: [0.007, 1500, 0.16],
    knock: [
      [106, 0.22, 0.1],
      [212, 0.16, 0.08],
    ],
  })
  return level(fadeOut(out, sr, 0.8), sr, LOUD)
}

export function steelGuitar(sr: number, root: number): Float32Array {
  const modes = stringModes(sr, {
    root,
    length: 4,
    at: 0.14,
    bright: 6000,
    t60: 5.2,
    t60High: 1.5,
    stiff: 6e-5,
    centre: 52,
    body: GUITAR,
    floor: 0.6,
    spread: 1.6,
  })
  const out = touched(ring(4, sr, modes), sr, root, {
    noise: [0.004, 3400, 0.2],
    knock: [
      [106, 0.18, 0.07],
      [212, 0.13, 0.06],
    ],
  })
  return level(fadeOut(out, sr, 1), sr, LOUD)
}

/** Every string has a thin sister beside it, for the low ones an octave higher. */
export function twelveString(sr: number, root: number): Float32Array {
  const first = steelGuitar(sr, root)
  const sister = steelGuitar(sr, root < 57 ? root + 12 : root)
  // A little out of tune and a moment later, as the pick reaches it.
  const rate = 2 ** (7 / 1200)
  const late = Math.round(sr * 0.006)
  for (let i = late; i < first.length; i++) {
    const at = (i - late) * rate
    const j = Math.floor(at)
    if (j + 1 >= sister.length) break
    first[i]! += 0.7 * (sister[j]! + (sister[j + 1]! - sister[j]!) * (at - j))
  }
  return level(fadeOut(first, sr, 0.8), sr, LOUD)
}

export function ukulele(sr: number, root: number): Float32Array {
  const modes = stringModes(sr, {
    root,
    length: 1.8,
    at: 0.24,
    bright: 2100,
    t60: 1.5,
    t60High: 0.35,
    stiff: 2e-5,
    centre: 67,
    floor: 0.5,
    body: [
      [285, 60, 1.2],
      [520, 90, 1],
      [1100, 300, 0.4],
    ],
  })
  const out = touched(ring(1.8, sr, modes), sr, root, {
    noise: [0.006, 1900, 0.18],
    knock: [[285, 0.12, 0.14]],
  })
  return level(fadeOut(out, sr, 0.5), sr, LOUD)
}

/** Loudspeaker of a guitar amplifier: nothing deep, a bite at 2.6 kHz, nothing high. */
function cabinet(data: Float32Array, sr: number, dark = 0): Float32Array {
  filter(data, sr, 'highpass', 85, 0.8)
  filter(data, sr, 'peak', 130, 1, 2.5)
  filter(data, sr, 'peak', 450, 0.8, -3)
  filter(data, sr, 'peak', 2600, 1.1, 5 - dark * 4)
  filter(data, sr, 'lowpass', 4900 - dark * 1500, 0.8)
  return filter(data, sr, 'lowpass', 5600 - dark * 1500, 0.6)
}

const ELECTRIC = {
  at: 0.13,
  stiff: 4e-5,
  centre: 52,
  spread: 1,
  floor: 0.75,
  body: [[3100, 1100, 0.8]],
} as const

export function cleanGuitar(sr: number, root: number): Float32Array {
  const modes = stringModes(sr, {
    ...ELECTRIC,
    root,
    length: 4,
    pickup: 0.24,
    bright: 5200,
    t60: 5.5,
    t60High: 1.5,
  })
  const out = touched(ring(4, sr, modes), sr, root, { noise: [0.003, 2600, 0.12] })
  level(out, sr, 0.22)
  return level(fadeOut(cabinet(saturate(out, 1.6, 0.06), sr, 0.2), sr, 1), sr, LOUD)
}

/** The palm lies on the strings. */
export function mutedGuitar(sr: number, root: number): Float32Array {
  const modes = stringModes(sr, {
    ...ELECTRIC,
    root,
    length: 0.7,
    pickup: 0.12,
    bright: 2200,
    t60: 0.55,
    t60High: 0.12,
  })
  const out = touched(ring(0.7, sr, modes), sr, root, {
    noise: [0.004, 1800, 0.1],
    knock: [[95, 0.1, 0.16]],
  })
  level(out, sr, 0.3)
  return level(fadeOut(cabinet(saturate(out, 2.2, 0.08), sr, 0.3), sr, 0.2), sr, LOUD)
}

/** Averages pairs of samples. What lies above has been filtered away before. */
const halve = (data: Float32Array) =>
  Float32Array.from(
    { length: Math.floor(data.length / 2) },
    (_, i) => (data[2 * i]! + data[2 * i + 1]!) / 2,
  )

/**
 * A guitar through an amplifier that is turned up. Runs at twice the rate,
 * because distortion makes overtones far above what the file could hold.
 */
function driven(
  sr: number,
  roots: readonly number[],
  length: number,
  drive: number,
  dark: number,
): Float32Array {
  const fine = sr * 2
  const sum = buffer(length, fine)
  for (const root of roots) {
    const modes = stringModes(fine, {
      ...ELECTRIC,
      root,
      length,
      pickup: 0.11,
      bright: 3000,
      t60: 8,
      t60High: 1.4,
    })
    mix(sum, touched(ring(length, fine, modes), fine, root, { noise: [0.003, 2400, 0.15] }))
  }
  // Less bass into the distortion, or it turns to mud.
  filter(sum, fine, 'highpass', 150, 0.7)
  filter(sum, fine, 'peak', 900, 0.8, 4)
  level(sum, fine, 0.25, 1)
  saturate(sum, drive, 0.04)
  filter(sum, fine, 'lowpass', 7000, 0.7)
  saturate(sum, 1.6, 0.05)
  const out = halve(cabinet(sum, fine, dark))
  return level(fadeOut(out, sr, 0.7), sr, LOUD * 0.9)
}

export const crunchGuitar = (sr: number, root: number) => driven(sr, [root], 3.6, 5, 0.25)
export const leadGuitar = (sr: number, root: number) => driven(sr, [root], 4.2, 26, 0.45)
/** Root, fifth and octave through one amplifier, which is what makes them growl. */
export const powerChord = (sr: number, root: number) =>
  driven(sr, [root, root + 7, root + 12], 3.6, 16, 0.35)

// Basses

export function pickedBass(sr: number, root: number): Float32Array {
  const modes = stringModes(sr, {
    root,
    length: 3,
    at: 0.12,
    pickup: 0.15,
    bright: 1900,
    t60: 5,
    t60High: 0.7,
    stiff: 9e-5,
    centre: 33,
    floor: 1,
    spread: 0.8,
  })
  const out = touched(ring(3, sr, modes), sr, root, { noise: [0.004, 2100, 0.14] })
  level(out, sr, 0.25)
  filter(saturate(out, 1.8, 0.05), sr, 'lowpass', 3800, 0.7)
  return level(fadeOut(out, sr, 0.8), sr, LOUD)
}

export function slapBass(sr: number, root: number): Float32Array {
  const modes = stringModes(sr, {
    root,
    length: 2.2,
    at: 0.05,
    pickup: 0.2,
    bright: 5200,
    t60: 3.4,
    t60High: 0.55,
    stiff: 9e-5,
    centre: 33,
    floor: 0.8,
    spread: 0.8,
    body: [
      [90, 60, 1.2],
      [3500, 1500, 0.9],
    ],
  })
  // The string hits the metal of the frets.
  const out = touched(ring(2.2, sr, modes), sr, root, { noise: [0.006, 3800, 0.4] })
  level(out, sr, 0.3)
  saturate(out, 2.2, 0.03)
  filter(out, sr, 'peak', 700, 0.9, -5)
  return level(fadeOut(out, sr, 0.6), sr, LOUD)
}

export function uprightBass(sr: number, root: number): Float32Array {
  const modes = stringModes(sr, {
    root,
    length: 2.2,
    at: 0.28,
    bright: 700,
    t60: 2,
    t60High: 0.2,
    stiff: 5e-5,
    centre: 33,
    floor: 0.7,
    body: [
      [62, 18, 0.9],
      [100, 24, 0.8],
      [210, 60, 0.6],
    ],
  })
  const out = touched(ring(2.2, sr, modes), sr, root, {
    noise: [0.012, 700, 0.18],
    knock: [[98, 0.12, 0.18]],
  })
  // The finger slides off, and the note settles into its pitch.
  return level(fadeOut(out, sr, 0.6), sr, LOUD)
}

// Pianos

/** How stiff the strings of a grand are, by key. Low and high ones the most. */
const pianoStiffness = (root: number) =>
  Math.exp(0.0926 * root - 13.64) + Math.exp(-0.0847 * root - 5.9)

interface PianoOptions {
  bright: number
  t60: number
  t60High: number
  hammer: Touch
  length: number
  level: number
}

function piano(sr: number, root: number, o: PianoOptions): Float32Array {
  const f0 = midiToHz(root)
  const stiff = pianoStiffness(root)
  const random = noiseSource(root + 5)
  // Three strings a key, two in the bass and one at the very bottom.
  const strings = root < 34 ? [0] : root < 45 ? [-0.35, 0.4] : [-0.55, 0.05, 0.7]
  const t60 = o.t60 * 2 ** ((48 - root) / 20)
  const hammer = o.bright * 2 ** ((root - 60) / 30)
  const modes: Mode[] = []
  for (let k = 1; k < 80; k++) {
    const hz = k * f0 * Math.sqrt((1 + stiff * k * k) / (1 + stiff))
    if (hz > Math.min(sr * 0.46, 10000)) break
    // The hammer is at an eighth of the string and takes that overtone away.
    const struck = Math.abs(Math.sin((Math.PI * k) / 8.2)) + 0.03
    const soft = Math.exp(-hz / hammer) + 0.02 * Math.exp(-hz / (hammer * 3))
    const board = hz < 90 ? hz / 90 : 1
    const gain = (struck * soft * board * (1 + 0.25 * random())) / k ** 0.25
    const life = 1 / (1 / t60 + (hz / 2000) ** 1.3 / o.t60High)
    for (const cents of strings) {
      const own = hz * 2 ** ((cents * (1 + 0.3 * random())) / 1200)
      // First the strings swing together and spend their energy, then they sing on softly.
      modes.push({ hz: own, gain: (gain * 0.8) / strings.length, t60: life * 0.45 })
      modes.push({ hz: own, gain: (gain * 0.24) / strings.length, t60: life * 1.5 })
    }
  }
  const out = touched(ring(o.length, sr, modes), sr, root, o.hammer)
  return level(fadeOut(out, sr, o.length * 0.35), sr, o.level)
}

const pianoLength = (root: number) => Math.min(5, Math.max(1.2, 5.2 - (root - 40) * 0.07))

export const grandPiano = (sr: number, root: number) =>
  piano(sr, root, {
    bright: 1500,
    t60: 9,
    t60High: 1.5,
    length: pianoLength(root),
    level: LOUD,
    hammer: {
      noise: [0.008, 1100, 0.1],
      knock: [
        [82, 0.16, 0.07],
        [130, 0.12, 0.05],
        [240, 0.08, 0.04],
      ],
    },
  })

/** An upright with felt between hammers and strings, and its wood close to the ear. */
export const feltPiano = (sr: number, root: number) =>
  piano(sr, root, {
    bright: 520,
    t60: 5,
    t60High: 0.5,
    length: Math.min(3.6, pianoLength(root)),
    level: LOUD,
    hammer: {
      noise: [0.022, 620, 0.2],
      knock: [
        [95, 0.14, 0.14],
        [170, 0.1, 0.1],
      ],
    },
  })

export function harpsichord(sr: number, root: number): Float32Array {
  const modes = stringModes(sr, {
    root,
    length: 2.6,
    at: 0.09,
    bright: 7000,
    t60: 3.6,
    t60High: 1.5,
    stiff: 3e-5,
    centre: 55,
    spread: 2.2,
    floor: 0.7,
    body: [
      [240, 80, 0.8],
      [1800, 900, 0.5],
    ],
  })
  const octave = stringModes(sr, {
    root: root + 12,
    length: 2.6,
    at: 0.11,
    bright: 7000,
    t60: 2.4,
    t60High: 1.2,
    stiff: 3e-5,
    centre: 67,
    floor: 0.4,
  })
  const all = [...modes, ...octave.map((m) => ({ ...m, gain: m.gain * 0.55 }))]
  const out = touched(ring(2.6, sr, all), sr, root, { noise: [0.003, 4200, 0.18] })
  return level(fadeOut(out, sr, 0.6), sr, LOUD * 0.8)
}

// Harps and zithers

export function harp(sr: number, root: number): Float32Array {
  const modes = stringModes(sr, {
    root,
    length: 3.4,
    at: 0.38,
    bright: 1900,
    t60: 4.2,
    t60High: 0.6,
    stiff: 1e-5,
    centre: 60,
    floor: 0.7,
    spread: 0.7,
    body: [
      [180, 70, 0.7],
      [420, 160, 0.4],
    ],
  })
  const out = touched(ring(3.4, sr, modes), sr, root, { noise: [0.005, 1200, 0.1] })
  return level(fadeOut(out, sr, 0.9), sr, LOUD)
}

export function koto(sr: number, root: number): Float32Array {
  const modes = stringModes(sr, {
    root,
    length: 2.4,
    at: 0.06,
    bright: 4600,
    t60: 2.6,
    t60High: 0.7,
    stiff: 2e-5,
    centre: 62,
    floor: 0.45,
    spread: 2.4,
    body: [
      [320, 90, 0.8],
      [900, 250, 0.7],
      [2400, 900, 0.4],
    ],
  })
  const out = touched(ring(2.4, sr, modes), sr, root, {
    noise: [0.004, 3000, 0.28],
    knock: [[180, 0.08, 0.12]],
  })
  return level(fadeOut(out, sr, 0.6), sr, LOUD)
}

// Bars, tines and steel

/** Overtones as `[multiple of the pitch, level, share of the ringing time]`. */
type Partials = readonly (readonly [ratio: number, gain: number, life: number])[]

function struck(
  sr: number,
  root: number,
  length: number,
  t60: number,
  partials: Partials,
  touch: Touch,
) {
  const f0 = midiToHz(root)
  const modes = partials.map(([ratio, gain, life]) => ({ hz: f0 * ratio, gain, t60: t60 * life }))
  return touched(ring(length, sr, modes), sr, root, touch)
}

export function marimba(sr: number, root: number): Float32Array {
  const t60 = 1.5 * 2 ** ((55 - root) / 16)
  const out = struck(
    sr,
    root,
    1.6,
    t60,
    [
      [1, 1, 1],
      [3.98, 0.3, 0.22],
      [9.4, 0.11, 0.08],
      [1.004, 0.2, 1.3],
    ],
    {
      noise: [0.006, 900, 0.16],
    },
  )
  return level(fadeOut(out, sr, 0.4), sr, LOUD)
}

/** A metal bar over a tube with a fan that opens and closes five times a second. */
export function vibraphone(sr: number, root: number): Float32Array {
  const t60 = 6 * 2 ** ((60 - root) / 24)
  const out = struck(
    sr,
    root,
    4,
    t60,
    [
      [1, 1, 1],
      [4.01, 0.2, 0.3],
      [10.6, 0.07, 0.08],
    ],
    {
      noise: [0.003, 2400, 0.06],
    },
  )
  shape(out, sr, (t) => 1 - 0.32 * ramp(t, 0.3) * (0.5 - 0.5 * Math.cos(TAU * 5.1 * t)))
  return level(fadeOut(out, sr, 1), sr, LOUD)
}

export function kalimba(sr: number, root: number): Float32Array {
  const t60 = 1.9 * 2 ** ((65 - root) / 22)
  const out = struck(
    sr,
    root,
    2,
    t60,
    [
      [1, 1, 1],
      [1.003, 0.3, 1.2],
      [2, 0.09, 0.6],
      [5.9, 0.16, 0.12],
      [13.6, 0.05, 0.05],
    ],
    {
      noise: [0.006, 1700, 0.18],
      knock: [
        [190, 0.09, 0.18],
        [340, 0.06, 0.12],
      ],
    },
  )
  return level(fadeOut(out, sr, 0.5), sr, LOUD)
}

/** A tuned note in a steel drum. Its octave and twelfth wake up a moment later. */
export function steelPan(sr: number, root: number): Float32Array {
  const f0 = midiToHz(root)
  const t60 = 1.5 * 2 ** ((67 - root) / 26)
  const part = (ratio: number, gain: number, life: number, rise: number) => {
    const tone = ring(1.8, sr, [{ hz: f0 * ratio, gain, t60: t60 * life }])
    return rise ? shape(tone, sr, (t) => 1 - Math.exp(-t / rise)) : tone
  }
  const out = part(1, 1, 1, 0)
  mix(out, part(2.002, 0.75, 0.8, 0.02))
  mix(out, part(2.996, 0.34, 0.6, 0.03))
  mix(out, part(4.01, 0.2, 0.4, 0.02))
  mix(out, part(1.012, 0.16, 0.7, 0.05))
  touched(out, sr, root, { noise: [0.004, 2600, 0.12], knock: [[f0 * 1.52, 0.12, 0.08]] })
  return level(fadeOut(out, sr, 0.5), sr, LOUD)
}
