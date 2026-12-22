import type { BassPatch, SynthPatch, Wave } from '../core/schema'

/**
 * Factory settings of the synthesizer. Written as differences to a plain saw,
 * so a patch only says what is special about it.
 */

type Oscillator = SynthPatch['oscillators'][number]

interface Spec {
  /** `[wave, octave, tune, level]` */
  a?: readonly [Wave, number?, number?, number?]
  b?: readonly [Wave, number?, number?, number?]
  noise?: number
  unison?: number
  detune?: number
  filter?: Partial<SynthPatch['filter']>
  envelope?: Partial<SynthPatch['envelope']>
  lfo?: Partial<SynthPatch['lfo']>
  /** Glide time in seconds. Makes the patch play one note at a time. */
  glide?: number
}

const oscillator = (spec: Spec['a'], level: number): Oscillator => {
  const [wave = 'saw', octave = 0, tune = 0, own = level] = spec ?? []
  return { wave, octave, tune, level: own }
}

export const patch = (spec: Spec = {}): SynthPatch => ({
  oscillators: [oscillator(spec.a, 0.8), oscillator(spec.b, spec.b ? 0.6 : 0)],
  noise: spec.noise ?? 0,
  unison: spec.unison ?? 1,
  detune: spec.detune ?? 15,
  filter: { type: 'low', cutoff: 6000, resonance: 0.1, sweep: 0, decay: 0.4, ...spec.filter },
  envelope: { attack: 0.005, decay: 0.3, sustain: 0.8, release: 0.2, ...spec.envelope },
  lfo: { target: 'pitch', rate: 5, depth: 0, ...spec.lfo },
  mono: spec.glide !== undefined,
  glide: spec.glide ?? 0,
})

export interface PatchEntry {
  id: string
  name: string
  category: 'Keys' | 'Pads' | 'Strings' | 'Leads' | 'Plucks' | 'Basses'
  character: string
  /** Where the patch feels at home. */
  rootPitch: number
  patch: SynthPatch
}

export const factoryPatches: readonly PatchEntry[] = [
  {
    id: 'hearth',
    name: 'Hearth',
    category: 'Keys',
    character: 'warm, round',
    rootPitch: 60,
    patch: patch({
      a: ['triangle'],
      b: ['sine', 1, 0, 0.35],
      filter: { cutoff: 2600, sweep: 1.4, decay: 0.35 },
      envelope: { attack: 0.004, decay: 1.4, sustain: 0.25, release: 0.35 },
    }),
  },
  {
    id: 'bellows-organ',
    name: 'Bellows Organ',
    category: 'Keys',
    character: 'full, steady',
    rootPitch: 60,
    patch: patch({
      a: ['square', 0, 0, 0.5],
      b: ['sine', 1, 0, 0.7],
      filter: { cutoff: 3200, resonance: 0 },
      envelope: { attack: 0.008, decay: 0.1, sustain: 1, release: 0.08 },
      lfo: { target: 'level', rate: 6.2, depth: 0.18 },
    }),
  },
  {
    id: 'clavis',
    name: 'Clavis',
    category: 'Keys',
    character: 'dry, funky',
    rootPitch: 60,
    patch: patch({
      a: ['square', 0, 0, 0.7],
      b: ['saw', 0, 0.05, 0.4],
      filter: { type: 'band', cutoff: 1100, resonance: 0.12, sweep: 1.1, decay: 0.2 },
      envelope: { attack: 0.002, decay: 0.9, sustain: 0.2, release: 0.06 },
    }),
  },

  {
    id: 'slow-heat',
    name: 'Slow Heat',
    category: 'Pads',
    character: 'wide, warm',
    rootPitch: 60,
    patch: patch({
      a: ['saw'],
      b: ['saw', -1, 0, 0.45],
      unison: 5,
      detune: 18,
      filter: { cutoff: 1500, resonance: 0.12, sweep: -1.2, decay: 2.4 },
      envelope: { attack: 0.55, decay: 1.2, sustain: 0.85, release: 1.4 },
      lfo: { target: 'filter', rate: 0.18, depth: 0.2 },
    }),
  },
  {
    id: 'glass-hall',
    name: 'Glass Hall',
    category: 'Pads',
    character: 'clear, airy',
    rootPitch: 60,
    patch: patch({
      a: ['triangle'],
      b: ['sine', 1, 0.07, 0.6],
      noise: 0.05,
      unison: 3,
      detune: 9,
      filter: { cutoff: 5200, resonance: 0.05 },
      envelope: { attack: 0.35, decay: 1, sustain: 0.8, release: 1.8 },
      lfo: { target: 'level', rate: 0.4, depth: 0.25 },
    }),
  },
  {
    id: 'smoke',
    name: 'Smoke',
    category: 'Pads',
    character: 'dark, breathing',
    rootPitch: 60,
    patch: patch({
      a: ['square', -1, 0, 0.5],
      b: ['saw', 0, 0.12, 0.5],
      noise: 0.12,
      unison: 3,
      detune: 22,
      filter: { cutoff: 620, resonance: 0.3 },
      envelope: { attack: 0.9, decay: 1.5, sustain: 0.8, release: 2 },
      lfo: { target: 'filter', rate: 0.22, depth: 0.35 },
    }),
  },

  {
    id: 'drawn-wire',
    name: 'Drawn Wire',
    category: 'Strings',
    character: 'section, bright',
    rootPitch: 60,
    patch: patch({
      a: ['saw'],
      b: ['saw', 1, 0, 0.25],
      unison: 5,
      detune: 12,
      filter: { cutoff: 3800, resonance: 0.05 },
      envelope: { attack: 0.16, decay: 0.8, sustain: 0.8, release: 0.55 },
      lfo: { target: 'pitch', rate: 5.2, depth: 0.12 },
    }),
  },
  {
    id: 'low-section',
    name: 'Low Section',
    category: 'Strings',
    character: 'cellos, dark',
    rootPitch: 48,
    patch: patch({
      a: ['saw'],
      b: ['saw', 0, 0.09, 0.6],
      unison: 3,
      detune: 11,
      filter: { cutoff: 1300, resonance: 0.08 },
      envelope: { attack: 0.22, decay: 0.8, sustain: 0.85, release: 0.6 },
      lfo: { target: 'pitch', rate: 4.6, depth: 0.1 },
    }),
  },

  {
    id: 'arc',
    name: 'Arc',
    category: 'Leads',
    character: 'bright, gliding',
    rootPitch: 72,
    patch: patch({
      a: ['saw'],
      b: ['square', -1, 0, 0.35],
      unison: 3,
      detune: 14,
      filter: { cutoff: 4800, resonance: 0.2, sweep: 0.8, decay: 0.3 },
      envelope: { attack: 0.01, decay: 0.4, sustain: 0.75, release: 0.18 },
      lfo: { target: 'pitch', rate: 5.6, depth: 0.14 },
      glide: 0.06,
    }),
  },
  {
    id: 'kettle',
    name: 'Kettle',
    category: 'Leads',
    character: 'whistle, soft',
    rootPitch: 72,
    patch: patch({
      a: ['sine'],
      b: ['triangle', 1, 0, 0.2],
      noise: 0.04,
      filter: { cutoff: 5000, resonance: 0 },
      envelope: { attack: 0.04, decay: 0.3, sustain: 0.9, release: 0.2 },
      lfo: { target: 'pitch', rate: 5, depth: 0.22 },
      glide: 0.09,
    }),
  },
  {
    id: 'white-heat',
    name: 'White Heat',
    category: 'Leads',
    character: 'huge, for drops',
    rootPitch: 72,
    patch: patch({
      a: ['saw'],
      b: ['saw', 1, 0, 0.35],
      noise: 0.03,
      unison: 7,
      detune: 32,
      filter: { cutoff: 9500, resonance: 0.05 },
      envelope: { attack: 0.004, decay: 0.5, sustain: 0.8, release: 0.3 },
    }),
  },

  {
    id: 'drip',
    name: 'Drip',
    category: 'Plucks',
    character: 'short, round',
    rootPitch: 60,
    patch: patch({
      a: ['saw'],
      b: ['square', 0, 0.06, 0.4],
      filter: { cutoff: 480, resonance: 0.25, sweep: 3.2, decay: 0.22 },
      envelope: { attack: 0.002, decay: 0.45, sustain: 0, release: 0.25 },
    }),
  },
  {
    id: 'spark',
    name: 'Spark',
    category: 'Plucks',
    character: 'wide, trance',
    rootPitch: 72,
    patch: patch({
      a: ['saw'],
      b: ['saw', 1, 0, 0.4],
      unison: 5,
      detune: 20,
      filter: { cutoff: 900, resonance: 0.15, sweep: 3.4, decay: 0.3 },
      envelope: { attack: 0.002, decay: 0.6, sustain: 0.05, release: 0.4 },
    }),
  },
  {
    id: 'pizz',
    name: 'Pizz',
    category: 'Plucks',
    character: 'plucked strings',
    rootPitch: 60,
    patch: patch({
      a: ['saw'],
      b: ['triangle', 0, 0, 0.6],
      unison: 3,
      detune: 10,
      filter: { cutoff: 700, resonance: 0.05, sweep: 2, decay: 0.12 },
      envelope: { attack: 0.003, decay: 0.28, sustain: 0, release: 0.2 },
    }),
  },

  {
    id: 'undertow',
    name: 'Undertow',
    category: 'Basses',
    character: 'deep, gliding',
    rootPitch: 36,
    patch: patch({
      a: ['sine'],
      b: ['triangle', 0, 0, 0.35],
      filter: { cutoff: 900, resonance: 0 },
      envelope: { attack: 0.004, decay: 0.6, sustain: 0.85, release: 0.12 },
      glide: 0.07,
    }),
  },
  {
    id: 'crank',
    name: 'Crank',
    category: 'Basses',
    character: 'acid, squelchy',
    rootPitch: 36,
    patch: patch({
      a: ['saw'],
      b: ['square', -1, 0, 0.35],
      filter: { cutoff: 260, resonance: 0.62, sweep: 3, decay: 0.24 },
      envelope: { attack: 0.002, decay: 0.4, sustain: 0.55, release: 0.06 },
      glide: 0.05,
    }),
  },
  {
    id: 'grinder',
    name: 'Grinder',
    category: 'Basses',
    character: 'wide, reese',
    rootPitch: 36,
    patch: patch({
      a: ['saw'],
      b: ['saw', 0, 0.16, 0.8],
      unison: 3,
      detune: 24,
      filter: { cutoff: 780, resonance: 0.15 },
      envelope: { attack: 0.006, decay: 0.5, sustain: 0.9, release: 0.14 },
      lfo: { target: 'filter', rate: 0.3, depth: 0.15 },
      glide: 0.04,
    }),
  },
]

export interface FactoryBass {
  id: string
  name: string
  character: string
  patch: BassPatch
}

const bass = (
  id: string,
  name: string,
  character: string,
  { envelope, ...spec }: Partial<Omit<BassPatch, 'envelope'>> & { envelope?: Partial<BassPatch['envelope']> },
): FactoryBass => ({
  id,
  name,
  character,
  patch: {
    tune: 0,
    punch: 0.5,
    drop: 0.06,
    click: 0.2,
    drive: 0.2,
    tone: 4000,
    gate: false,
    mono: true,
    glide: 0.08,
    ...spec,
    envelope: { attack: 0.002, decay: 1.6, sustain: 0, release: 0.12, ...envelope },
  },
})

/** Presets of the 808. The knobs make everything in between. */
export const factoryBasses: readonly FactoryBass[] = [
  bass('slide', 'Slide', 'clean, gliding', { glide: 0.12, drive: 0.12, click: 0.1 }),
  bass('hammer', 'Hammer', 'distorted, hard', { drive: 0.62, punch: 0.75, drop: 0.05, click: 0.45, tone: 5200, envelope: { decay: 1.3 } }),
  bass('redline', 'Redline', 'distorted, extreme', { drive: 1, punch: 0.6, click: 0.3, tone: 3200, envelope: { decay: 1.8 } }),
  bass('knock', 'Knock', 'short, punchy', { punch: 0.9, drop: 0.09, drive: 0.35, click: 0.5, glide: 0.04, envelope: { decay: 0.45 } }),
  bass('held', 'Held Sub', 'clean, holds the note', { punch: 0, click: 0, drive: 0.08, tone: 900, glide: 0.06, gate: true, envelope: { attack: 0.008, decay: 0.4, sustain: 0.9, release: 0.1 } }),
]
