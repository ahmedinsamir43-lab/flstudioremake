import { newId } from './id'

/**
 * What effects there are, what their knobs do and which presets they come with.
 * Everything about a knob stands here once: the schema checks files against it,
 * the screen draws it and automation moves it. How it sounds is in src/audio/effects.
 */

export type Unit = 'db' | 'hertz' | 'seconds' | 'share' | 'ratio' | 'octaves' | 'choice' | 'switch'

export interface ParamSpec {
  label: string
  hint: string
  unit: Unit
  min: number
  max: number
  initial: number
  step?: number
  /** `log` gives every octave the same room on the knob. */
  curve?: 'log'
  /** Where the arc of the knob starts, if not at the bottom. */
  origin?: number
  /** What the whole numbers from 0 on stand for. */
  choices?: readonly string[]
  /** A turn needs new audio nodes, so it cannot follow automation. */
  rebuilds?: true
}

const db = (label: string, hint: string, min: number, max: number, initial: number): ParamSpec => ({
  label,
  hint,
  unit: 'db',
  min,
  max,
  initial,
  step: 0.1,
  ...(min < 0 && max > 0 && { origin: 0 }),
})
const hertz = (label: string, hint: string, min: number, max: number, initial: number): ParamSpec => ({
  label,
  hint,
  unit: 'hertz',
  min,
  max,
  initial,
  step: 0.1,
  curve: 'log',
})
const seconds = (label: string, hint: string, min: number, max: number, initial: number): ParamSpec => ({
  label,
  hint,
  unit: 'seconds',
  min,
  max,
  initial,
  step: 0.0001,
  curve: 'log',
})
const share = (label: string, hint: string, initial: number, max = 1): ParamSpec => ({
  label,
  hint,
  unit: 'share',
  min: 0,
  max,
  initial,
  step: 0.01,
})
const toggle = (label: string, hint: string, initial: 0 | 1): ParamSpec => ({
  label,
  hint,
  unit: 'switch',
  min: 0,
  max: 1,
  initial,
  step: 1,
})
const choice = (label: string, hint: string, choices: readonly string[], initial = 0): ParamSpec => ({
  label,
  hint,
  unit: 'choice',
  min: 0,
  max: choices.length - 1,
  initial,
  step: 1,
  choices,
})
const quality = (label: string, initial = 1): ParamSpec => ({
  label,
  hint: 'How narrow the band is',
  unit: 'ratio',
  min: 0.1,
  max: 18,
  initial,
  step: 0.01,
  curve: 'log',
})
const rebuilds = (spec: ParamSpec): ParamSpec => ({ ...spec, rebuilds: true })
const mix = (initial: number) => share('Mix', 'How much of the effect is heard', initial)

/** Lengths a delay can have, in quarter notes. The last one is set in milliseconds. */
export const DELAY_LENGTHS = [
  ['1/32', 1 / 8],
  ['1/16', 1 / 4],
  ['1/8T', 1 / 3],
  ['1/16D', 3 / 8],
  ['1/8', 1 / 2],
  ['1/4T', 2 / 3],
  ['1/8D', 3 / 4],
  ['1/4', 1],
  ['1/4D', 3 / 2],
  ['1/2', 2],
  ['Free', null],
] as const

export const SHAPES = ['Warm', 'Clip', 'Fold', 'Crush'] as const
export const FILTER_SHAPES = ['Low-pass', 'High-pass', 'Band-pass', 'Notch'] as const

/** The names are part of project files. Labels may change, these may not. */
export const EFFECT_PARAMS = {
  eq: {
    lowCutOn: toggle('Low cut', 'Take away everything below the low cut', 0),
    lowCut: hertz('Low cut', 'Below this it gets quiet', 20, 2000, 30),
    lowCutQ: quality('Low cut Q', 0.7),
    low: hertz('Low', 'Below this the bass is turned up or down', 30, 1000, 100),
    lowGain: db('Low gain', 'Bass', -18, 18, 0),
    lowMid: hertz('Low mid', 'Centre of the lower band', 40, 12000, 350),
    lowMidGain: db('Low mid gain', 'Body and mud', -18, 18, 0),
    lowMidQ: quality('Low mid Q'),
    highMid: hertz('High mid', 'Centre of the upper band', 100, 18000, 2500),
    highMidGain: db('High mid gain', 'Presence and bite', -18, 18, 0),
    highMidQ: quality('High mid Q'),
    high: hertz('High', 'Above this the treble is turned up or down', 1000, 18000, 8000),
    highGain: db('High gain', 'Treble and air', -18, 18, 0),
    highCutOn: toggle('High cut', 'Take away everything above the high cut', 0),
    highCut: hertz('High cut', 'Above this it gets quiet', 200, 20000, 16000),
    highCutQ: quality('High cut Q', 0.7),
  },
  compressor: {
    threshold: db('Threshold', 'Everything louder than this is turned down', -60, 0, -18),
    ratio: {
      label: 'Ratio',
      hint: 'How hard it is turned down: at 4 a peak four decibels over comes out one over',
      unit: 'ratio',
      min: 1,
      max: 20,
      initial: 4,
      step: 0.1,
      curve: 'log',
    },
    attack: seconds(
      'Attack',
      'How long it takes to act. Slow lets the punch through',
      0.0001,
      0.2,
      0.01,
    ),
    release: seconds('Release', 'How long it takes to let go', 0.01, 2, 0.15),
    knee: { ...db('Knee', 'How gently it begins around the threshold', 0, 24, 6) },
    gain: db('Gain', 'Makes up for what was taken away', -12, 24, 0),
    mix: mix(1),
  },
  reverb: {
    decay: rebuilds(seconds('Decay', 'How long the room rings', 0.1, 12, 2)),
    size: rebuilds(share('Size', 'From a closet to a hall', 0.5)),
    damp: rebuilds(hertz('Damp', 'What the walls swallow: lower is darker', 500, 18000, 7000)),
    predelay: {
      ...seconds(
        'Pre-delay',
        'Pause before the room answers. Keeps the sound itself clear',
        0,
        0.25,
        0.015,
      ),
      curve: undefined,
      step: 0.001,
    },
    lowCut: hertz('Low cut', 'Keeps the bass out of the room', 20, 1000, 180),
    width: rebuilds(share('Width', 'How far the room spreads', 1)),
    mix: mix(0.25),
  },
  delay: {
    time: choice(
      'Time',
      'How far apart the echoes are. They follow the tempo',
      DELAY_LENGTHS.map(([label]) => label),
      6,
    ),
    free: seconds('Free time', 'Time between echoes, if it is set to Free', 0.02, 2, 0.35),
    feedback: share('Feedback', 'How many echoes come back', 0.35, 0.95),
    pingPong: rebuilds(toggle('Ping-pong', 'Echoes jump from side to side', 1)),
    lowCut: hertz('Low cut', 'Every echo loses what is below', 20, 2000, 200),
    highCut: hertz('High cut', 'Every echo loses what is above', 300, 18000, 6000),
    mix: mix(0.25),
  },
  distortion: {
    shape: rebuilds(choice('Shape', 'How the wave is bent', SHAPES)),
    drive: db('Drive', 'How hard it is pushed', 0, 40, 12),
    tone: hertz('Tone', 'Takes the fizz off the top', 300, 20000, 12000),
    level: db('Level', 'Loudness of the result', -24, 12, 0),
    mix: mix(1),
  },
  filter: {
    shape: rebuilds(choice('Shape', 'What it lets through', FILTER_SHAPES)),
    cutoff: hertz('Cutoff', 'Where it starts to take away', 30, 20000, 1200),
    resonance: share('Resonance', 'Lifts what is right at the cutoff', 0.2),
    steep: rebuilds(toggle('24 dB', 'Twice as steep', 1)),
    depth: {
      label: 'LFO depth',
      hint: 'How far the cutoff swings by itself',
      unit: 'octaves',
      min: 0,
      max: 4,
      initial: 0,
      step: 0.01,
    },
    rate: { ...hertz('LFO rate', 'How fast it swings', 0.05, 20, 0.5), step: 0.01 },
  },
  chorus: {
    rate: { ...hertz('Rate', 'How fast the copies drift', 0.05, 8, 0.6), step: 0.01 },
    depth: share('Depth', 'How far they drift', 0.4),
    spread: share('Spread', 'How far apart they stand', 1),
    mix: mix(0.5),
  },
  width: {
    width: share('Width', 'Below 100 % narrower, above it wider', 1, 2),
    monoBelow: {
      label: 'Mono below',
      hint: 'Keeps the bass in the middle, where clubs and phones need it',
      unit: 'hertz',
      min: 0,
      max: 500,
      initial: 0,
      step: 5,
    },
  },
  limiter: {
    gain: db('Gain', 'Pushes into the ceiling. Louder, up to a point', 0, 24, 0),
    ceiling: db('Ceiling', 'Nothing gets louder than this', -24, 0, -1),
    release: seconds('Release', 'How long it takes to let go', 0.01, 1, 0.08),
  },
} satisfies Record<string, Record<string, ParamSpec>>

export type EffectType = keyof typeof EFFECT_PARAMS
export type ParamsOf<T extends EffectType> = Record<keyof (typeof EFFECT_PARAMS)[T] & string, number>

/** In the order in which they are offered. */
export const EFFECT_TYPES = [
  'eq',
  'compressor',
  'reverb',
  'delay',
  'distortion',
  'filter',
  'chorus',
  'width',
  'limiter',
] as const satisfies readonly EffectType[]

export const EFFECT_INFO: Record<EffectType, { label: string; hint: string }> = {
  eq: { label: 'Equalizer', hint: 'Turn single frequencies up or down' },
  compressor: { label: 'Compressor', hint: 'Evens out loudness, or ducks under the kick' },
  reverb: { label: 'Reverb', hint: 'Puts the sound into a room' },
  delay: { label: 'Delay', hint: 'Echoes in time with the song' },
  distortion: { label: 'Distortion', hint: 'Dirt, warmth and overtones' },
  filter: { label: 'Filter', hint: 'Takes away highs or lows, also swinging' },
  chorus: { label: 'Chorus', hint: 'Drifting copies that make it wide and soft' },
  width: { label: 'Stereo width', hint: 'Narrower or wider, with the bass in the middle' },
  limiter: { label: 'Limiter', hint: 'Stops peaks at a ceiling' },
}

type EffectOf<T extends EffectType> = {
  id: string
  type: T
  enabled: boolean
  params: ParamsOf<T>
} & (T extends 'compressor'
  ? {
      /** The channel that makes it duck. Null listens to what it turns down. */
      key: string | null
    }
  : unknown)

export type Effect = { [T in EffectType]: EffectOf<T> }[EffectType]
export type EffectWith<T extends EffectType> = Extract<Effect, { type: T }>

/** The knobs of an effect without the knowledge which effect it is. */
export const specsOf = (type: EffectType): Readonly<Record<string, ParamSpec>> => EFFECT_PARAMS[type]

export const initialParams = <T extends EffectType>(type: T): ParamsOf<T> =>
  Object.fromEntries(
    Object.entries(specsOf(type)).map(([name, spec]) => [name, spec.initial]),
  ) as ParamsOf<T>

export function createEffect<T extends EffectType>(
  type: T,
  params: Partial<ParamsOf<T>> = {},
): EffectWith<T> {
  const effect = { id: newId(), type, enabled: true, params: { ...initialParams(type), ...params } }
  return (type === 'compressor' ? { ...effect, key: null } : effect) as unknown as EffectWith<T>
}

export interface EffectPreset {
  name: string
  /** What differs from the initial settings. */
  params: Readonly<Record<string, number>>
}

const define = <T extends EffectType>(
  _type: T,
  presets: Record<string, Partial<ParamsOf<T>>>,
): readonly EffectPreset[] =>
  Object.entries(presets).map(([name, params]) => ({ name, params: params as Record<string, number> }))

const TIME = Object.fromEntries(DELAY_LENGTHS.map(([label], i) => [label, i])) as Record<
  (typeof DELAY_LENGTHS)[number][0],
  number
>

export const EFFECT_PRESETS: Record<EffectType, readonly EffectPreset[]> = {
  eq: define('eq', {
    Flat: {},
    'Kick punch': {
      low: 60,
      lowGain: 3,
      lowMid: 320,
      lowMidGain: -5,
      lowMidQ: 1.2,
      highMid: 3500,
      highMidGain: 3,
    },
    '808 weight': {
      low: 55,
      lowGain: 2.5,
      lowMid: 250,
      lowMidGain: -3,
      highMid: 900,
      highMidGain: 2.5,
      highCutOn: 1,
      highCut: 9000,
    },
    'Snare crack': {
      lowCutOn: 1,
      lowCut: 100,
      lowMid: 200,
      lowMidGain: 2,
      highMid: 4500,
      highMidGain: 4,
      highGain: 2,
    },
    'Hats clean': { lowCutOn: 1, lowCut: 400, highMid: 3000, highMidGain: -2, high: 10000, highGain: 2 },
    'Room for vocals': { lowMid: 300, lowMidGain: -2, highMid: 2500, highMidGain: -4, highMidQ: 0.7 },
    Air: { lowCutOn: 1, lowCut: 40, high: 11000, highGain: 5 },
    Telephone: { lowCutOn: 1, lowCut: 500, highCutOn: 1, highCut: 3200, highMid: 1400, highMidGain: 5 },
  }),
  compressor: define('compressor', {
    Gentle: { threshold: -20, ratio: 2, attack: 0.02, release: 0.2, knee: 12, gain: 3 },
    'Drum glue': { threshold: -18, ratio: 3, attack: 0.03, release: 0.12, gain: 4 },
    'Snappy drums': { threshold: -24, ratio: 5, attack: 0.025, release: 0.06, gain: 7 },
    'Even bass': { threshold: -22, ratio: 6, attack: 0.012, release: 0.18, knee: 8, gain: 7 },
    'Duck under the kick': { threshold: -34, ratio: 8, attack: 0.001, release: 0.16, knee: 6 },
    'Pumping pads': { threshold: -40, ratio: 14, attack: 0.001, release: 0.32, knee: 3 },
    Parallel: { threshold: -36, ratio: 10, attack: 0.002, release: 0.08, gain: 12, mix: 0.4 },
  }),
  reverb: define('reverb', {
    Room: { decay: 0.6, size: 0.2, damp: 9000, predelay: 0.004, mix: 0.2 },
    Plate: { decay: 1.6, size: 0.35, damp: 12000, predelay: 0.01, lowCut: 250, mix: 0.25 },
    Hall: { decay: 3.2, size: 0.8, damp: 6000, predelay: 0.03, mix: 0.3 },
    'Dark hall': { decay: 4.5, size: 0.9, damp: 1800, predelay: 0.03, lowCut: 120, mix: 0.35 },
    'Snare tail': { decay: 0.9, size: 0.4, damp: 8000, predelay: 0.012, lowCut: 350, mix: 0.3 },
    Endless: { decay: 10, size: 1, damp: 4000, predelay: 0.05, lowCut: 250, mix: 0.45 },
  }),
  delay: define('delay', {
    'Dotted eighth': {},
    Slapback: { time: TIME.Free, free: 0.11, feedback: 0.08, pingPong: 0, highCut: 5000, mix: 0.3 },
    'Quarter echo': { time: TIME['1/4'], feedback: 0.45, mix: 0.25 },
    'Triplet bounce': { time: TIME['1/4T'], feedback: 0.4, mix: 0.3 },
    'Dark dub': {
      time: TIME['1/4D'],
      feedback: 0.65,
      pingPong: 0,
      lowCut: 250,
      highCut: 1500,
      mix: 0.35,
    },
    'Wide shimmer': { time: TIME['1/16D'], feedback: 0.55, lowCut: 900, highCut: 12000, mix: 0.25 },
  }),
  distortion: define('distortion', {
    'Tape warmth': { drive: 8, tone: 9000 },
    '808 grit': { drive: 16, tone: 4000, level: 0, mix: 0.7 },
    'Hard clip': { shape: 1, drive: 14, tone: 14000, level: -2 },
    'Broken speaker': { shape: 1, drive: 30, tone: 2800, level: -3 },
    Foldback: { shape: 2, drive: 12, tone: 8000, level: -1, mix: 0.6 },
    'Old sampler': { shape: 3, drive: 14, tone: 7500, level: 0 },
  }),
  filter: define('filter', {
    'Low-pass': {},
    Open: { cutoff: 20000, resonance: 0.1 },
    'Under water': { cutoff: 380, resonance: 0.25 },
    'High-pass': { shape: 1, cutoff: 350, resonance: 0.1 },
    Radio: { shape: 2, cutoff: 1500, resonance: 0.25, steep: 0 },
    'Slow sweep': { cutoff: 900, resonance: 0.35, depth: 1.8, rate: 0.12 },
    Wobble: { cutoff: 500, resonance: 0.45, depth: 2.2, rate: 4 },
  }),
  chorus: define('chorus', {
    Soft: {},
    Wide: { rate: 0.35, depth: 0.55, mix: 0.6 },
    Shimmer: { rate: 1.6, depth: 0.25, mix: 0.5 },
    Seasick: { rate: 0.8, depth: 1, mix: 0.7 },
  }),
  width: define('width', {
    Untouched: {},
    Mono: { width: 0 },
    'Bass in the middle': { monoBelow: 140 },
    Wider: { width: 1.4, monoBelow: 120 },
    'Very wide': { width: 1.8, monoBelow: 200 },
  }),
  limiter: define('limiter', {
    'Catch peaks': {},
    Louder: { gain: 4, ceiling: -0.5 },
    Loud: { gain: 8, ceiling: -0.3, release: 0.05 },
    Smashed: { gain: 16, ceiling: -0.5, release: 0.03 },
  }),
}

/** The preset an effect is set to right now, or null once a knob was turned. */
export const presetOf = ({ type, params }: Effect): EffectPreset | null =>
  EFFECT_PRESETS[type].find((preset) => {
    const wanted: Record<string, number> = { ...initialParams(type), ...preset.params }
    return Object.entries(params).every(([name, value]) => wanted[name] === value)
  }) ?? null

/** Seconds between two echoes. */
export function delaySeconds(
  { time, free }: Pick<ParamsOf<'delay'>, 'time' | 'free'>,
  bpm: number,
): number {
  const quarters = DELAY_LENGTHS[time]?.[1] ?? null
  return quarters === null ? free : (quarters * 60) / bpm
}
