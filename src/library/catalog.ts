import type { SoundRef } from '../core/commands'
import type { TrackColor } from '../core/schema'
import * as drums from './dsp/drums'
import * as fx from './dsp/effects'
import * as tonal from './dsp/tonal'
import { factoryInstruments } from './instruments'
import { factoryPatches } from './patches'

export const GROUPS = {
  drums: 'Drums',
  bass: 'Bass',
  band: 'Instruments',
  melodic: 'Melodic',
  synth: 'Synthesizer',
  fx: 'FX',
} as const
export type GroupId = keyof typeof GROUPS

/** What a recipe gives back: the samples, and the part that repeats if the sound can be held. */
export interface Rendered {
  data: Float32Array
  /** Start and end in samples. */
  loop?: readonly [number, number]
}

/**
 * Where the audio of a sound comes from. Drums and one-shots are rendered once
 * from code. Instruments have several zones, each rendered at its own pitch, so
 * no note has to be stretched far. Patches are played live by the synthesizer. Sample packs and
 * imported files (phase 4) add `{ kind: 'url' }` and `{ kind: 'stored' }` here
 * and one branch in the sample bank.
 */
export type SoundSource =
  | { kind: 'code'; zones: readonly number[]; render: (sampleRate: number, root: number) => Rendered }
  | { kind: 'patch' }

export interface Sound extends SoundRef {
  group: GroupId
  category: string
  /** What it sounds like, in a word or two. Also searched. */
  character: string
  source: SoundSource
  /** Seconds a sample takes to die away once its key goes up. */
  release?: number
  /** Soft notes are duller, as on an instrument that is played softly. */
  dynamic?: boolean
}

export interface SoundPack {
  id: string
  name: string
  license: string
  sounds: readonly Sound[]
}

/** Drums are unpitched, their note always sits on C4. */
export const DRUM_PITCH = 60

const code = (render: (sr: number) => Float32Array, root = DRUM_PITCH): SoundSource => ({
  kind: 'code',
  zones: [root],
  render: (sr) => ({ data: render(sr) }),
})

/** Colour of a new track. Drums are warm, basses blue, melodies violet. */
const COLORS: Record<string, TrackColor> = {
  Kicks: 'ember',
  Snares: 'brass',
  Claps: 'brass',
  'Hi-hats': 'verdigris',
  Cymbals: 'verdigris',
  Percussion: 'moss',
  Rims: 'moss',
  '808': 'cobalt',
  'Sub bass': 'cobalt',
  'Synth bass': 'cobalt',
  'Electric bass': 'cobalt',
  'Acoustic bass': 'cobalt',
  Basses: 'cobalt',
  Bells: 'indigo',
  Pads: 'indigo',
  Plucks: 'plum',
  Strings: 'plum',
  Guitars: 'plum',
  Harps: 'plum',
  Brass: 'rust',
  Voices: 'rust',
  Woodwinds: 'indigo',
  Mallets: 'indigo',
  Piano: 'violet',
  Organs: 'violet',
  Leads: 'rust',
  'Electric piano': 'violet',
  Keys: 'violet',
  'Chord stabs': 'violet',
}
const colorOf = (category: string): TrackColor => COLORS[category] ?? 'ash'

const drum =
  (category: string) =>
  (id: string, name: string, character: string, render: (sr: number) => Float32Array): Sound => ({
    id: `factory.${id}`,
    name,
    character,
    group: 'drums',
    category,
    rootPitch: DRUM_PITCH,
    pitched: false,
    color: colorOf(category),
    source: code(render),
  })

const pitched =
  (group: GroupId, category: string) =>
  (
    id: string,
    name: string,
    character: string,
    rootPitch: number,
    render: (sr: number, root: number) => Float32Array,
  ): Sound => ({
    id: `factory.${id}`,
    name,
    character,
    group,
    category,
    rootPitch,
    pitched: true,
    color: colorOf(category),
    source: code((sr) => render(sr, rootPitch), rootPitch),
  })

const effect = (
  id: string,
  category: string,
  name: string,
  character: string,
  render: (sr: number) => Float32Array,
): Sound => ({ ...drum(category)(id, name, character, render), group: 'fx' })

const kick = drum('Kicks')
const snare = drum('Snares')
const clap = drum('Claps')
const hat = drum('Hi-hats')
const perc = drum('Percussion')
const rim = drum('Rims')
const cymbal = drum('Cymbals')
const b808 = pitched('bass', '808')
const sub = pitched('bass', 'Sub bass')
const synthBass = pitched('bass', 'Synth bass')
const electricBass = pitched('bass', 'Electric bass')
const keys = pitched('melodic', 'Electric piano')
const bells = pitched('melodic', 'Bells')
const plucks = pitched('melodic', 'Plucks')
const stabs = pitched('melodic', 'Chord stabs')

const factorySounds: Sound[] = [
  kick('kick.anvil', 'Anvil', 'punchy', (sr) =>
    drums.kick(sr, { body: 50, punch: 190, snap: 0.028, length: 0.42, click: 0.35, drive: 2.2 }),
  ),
  kick('kick.sledge', 'Sledge', 'deep, long', (sr) =>
    drums.kick(sr, { body: 42, punch: 130, snap: 0.045, length: 0.8, click: 0.18, drive: 1.7 }),
  ),
  kick('kick.cellar', 'Cellar', 'dusty', (sr) =>
    drums.kick(sr, {
      body: 62,
      punch: 110,
      snap: 0.02,
      length: 0.26,
      click: 0.2,
      drive: 3,
      dust: 0.4,
      cutoff: 3800,
    }),
  ),
  kick('kick.piston', 'Piston', 'club', (sr) =>
    drums.kick(sr, { body: 48, punch: 260, snap: 0.032, length: 0.5, click: 0.5, drive: 2.6 }),
  ),
  kick('kick.press', 'Press', 'hard, driven', (sr) =>
    drums.kick(sr, { body: 46, punch: 300, snap: 0.036, length: 0.55, click: 0.6, drive: 6.5 }),
  ),
  kick('kick.felt', 'Felt', 'soft, short', (sr) =>
    drums.kick(sr, {
      body: 56,
      punch: 90,
      snap: 0.024,
      length: 0.24,
      click: 0.08,
      drive: 1.3,
      cutoff: 2400,
    }),
  ),

  snare('snare.rivet', 'Rivet', 'snappy', (sr) =>
    drums.snare(sr, {
      tone: 195,
      toneLength: 0.16,
      noiseLength: 0.24,
      wires: 0.72,
      bright: 4200,
      drive: 2.4,
    }),
  ),
  snare('snare.crate', 'Crate', 'dusty', (sr) =>
    drums.snare(sr, {
      tone: 172,
      toneLength: 0.2,
      noiseLength: 0.22,
      wires: 0.6,
      bright: 2600,
      drive: 3.4,
      dust: true,
    }),
  ),
  snare('snare.tin', 'Tin', 'high, tight', (sr) =>
    drums.snare(sr, {
      tone: 285,
      toneLength: 0.11,
      noiseLength: 0.17,
      wires: 0.6,
      bright: 5600,
      drive: 2.8,
    }),
  ),
  snare('snare.plate', 'Plate', 'wide, club', (sr) =>
    drums.snare(sr, {
      tone: 182,
      toneLength: 0.14,
      noiseLength: 0.36,
      wires: 0.82,
      bright: 3600,
      drive: 1.9,
    }),
  ),
  snare('snare.leather', 'Leather', 'warm, soft', (sr) =>
    drums.snare(sr, {
      tone: 160,
      toneLength: 0.2,
      noiseLength: 0.18,
      wires: 0.42,
      bright: 2200,
      drive: 1.4,
    }),
  ),

  clap('clap.crew', 'Crew', 'full', (sr) =>
    drums.clap(sr, { centre: 1250, spread: 0.0105, tail: 0.24 }),
  ),
  clap('clap.tight', 'Tight', 'dry', (sr) =>
    drums.clap(sr, { centre: 1600, spread: 0.0075, tail: 0.11, hands: 3 }),
  ),
  clap('clap.hall', 'Hall', 'long tail', (sr) =>
    drums.clap(sr, { centre: 1080, spread: 0.012, tail: 0.5, hands: 5 }),
  ),

  hat('hat.needle', 'Needle', 'closed, thin', (sr) =>
    drums.hat(sr, { length: 0.075, pitch: 1.35, air: 0.35, cutoff: 7800 }),
  ),
  hat('hat.shear', 'Shear', 'closed, metal', (sr) =>
    drums.hat(sr, { length: 0.11, pitch: 1, air: 0.15, cutoff: 6400 }),
  ),
  hat('hat.chalk', 'Chalk', 'closed, soft', (sr) =>
    drums.hat(sr, { length: 0.085, pitch: 0.9, air: 0.8, cutoff: 5200 }),
  ),
  hat('hat.sizzle', 'Sizzle', 'open, bright', (sr) =>
    drums.hat(sr, { length: 0.42, pitch: 1.1, air: 0.35, cutoff: 6800 }),
  ),
  hat('hat.furnace', 'Furnace', 'open, rough', (sr) =>
    drums.hat(sr, { length: 0.62, pitch: 0.92, air: 0.6, cutoff: 5200 }),
  ),

  perc('perc.grain', 'Grain', 'shaker', (sr) => drums.shaker(sr, 0.1, 6800)),
  perc('perc.gravel', 'Gravel', 'long shaker', (sr) => drums.shaker(sr, 0.17, 4600)),
  perc('perc.skin-low', 'Low Skin', 'conga', (sr) => drums.membrane(sr, 178, 0.32, 0.22, 0.35)),
  perc('perc.skin-high', 'High Skin', 'conga', (sr) => drums.membrane(sr, 288, 0.2, 0.18, 0.5)),
  perc('perc.floor', 'Floor', 'tom', (sr) => drums.membrane(sr, 98, 0.5, 0.45, 0.25)),
  perc('perc.bell', 'Stock Bell', 'cowbell', (sr) => drums.cowbell(sr, 562, 0.3)),
  perc('perc.snap', 'Snap', 'fingers', (sr) => drums.snap(sr)),

  rim('rim.nail', 'Nail', 'sharp', (sr) => drums.rim(sr, 1720, 0.07)),
  rim('rim.block', 'Block', 'wooden', (sr) => drums.rim(sr, 840, 0.11)),

  cymbal('cymbal.crash', 'Sheet', 'crash', (sr) => drums.cymbal(sr, 2.1, 1.25, 0)),
  cymbal('cymbal.ride', 'Saw Blade', 'ride', (sr) => drums.cymbal(sr, 1.1, 1.5, 0.5)),

  b808('808.core', 'Core', 'clean, long', 36, (sr, root) =>
    tonal.bass808(sr, { root, length: 1.9, drive: 1.5, punch: 1.6, cutoff: 3000 }),
  ),
  b808('808.scorch', 'Scorch', 'distorted', 36, (sr, root) =>
    tonal.bass808(sr, { root, length: 1.6, drive: 6, punch: 2, cutoff: 4200 }),
  ),
  b808('808.stub', 'Stub', 'short, tight', 36, (sr, root) =>
    tonal.bass808(sr, { root, length: 0.6, drive: 2.4, punch: 2.2, cutoff: 3200 }),
  ),
  sub('sub.deep', 'Deep', 'pure sine', 36, (sr, root) => tonal.subBass(sr, root, 1.2, 0)),
  sub('sub.warm', 'Warm', 'rounded', 36, (sr, root) => tonal.subBass(sr, root, 0.9, 1)),
  synthBass('bass.hinge', 'Hinge', 'plucked saw', 36, (sr, root) =>
    tonal.synthBass(sr, root, 0.45, 0.003, 2400),
  ),
  synthBass('bass.grind', 'Grind', 'wide, detuned', 36, (sr, root) =>
    tonal.synthBass(sr, root, 1.1, 0.008, 1500),
  ),
  synthBass('bass.log', 'Log Drum', 'amapiano', 48, (sr, root) => tonal.logDrum(sr, root, 0.7)),
  electricBass('bass.finger', 'Finger', 'round', 36, (sr, root) =>
    tonal.string(sr, root, 1.4, 0.35, 900),
  ),

  keys('keys.tine', 'Tine', 'mellow', 60, (sr, root) =>
    tonal.fmTone(sr, root, 1.6, 14, 0.5, 0.35),
  ),
  keys('keys.reed', 'Reed', 'growling', 60, (sr, root) => tonal.fmTone(sr, root, 1.3, 1, 2.2, 0.9)),
  bells('bell.struck', 'Struck Bar', 'glassy', 72, (sr, root) => tonal.bell(sr, root, 1.8, 0.8)),
  bells('bell.music-box', 'Music Box', 'small, dark', 72, (sr, root) =>
    tonal.bell(sr, root, 0.9, 0.35),
  ),
  plucks('pluck.wire', 'Wire', 'string', 60, (sr, root) => tonal.string(sr, root, 1.2, 0.2, 5200)),
  plucks('pluck.nylon', 'Nylon', 'soft string', 60, (sr, root) =>
    tonal.string(sr, root, 0.9, 0.45, 1700),
  ),
  stabs('stab.minor', 'Minor Ninth', 'warm chord', 57, (sr, root) =>
    tonal.chordStab(sr, root, [0, 3, 7, 10, 14], 0.7, 2200),
  ),
  stabs('stab.major', 'Major Seventh', 'bright chord', 57, (sr, root) =>
    tonal.chordStab(sr, root, [0, 4, 7, 11], 0.7, 2600),
  ),

  ...factoryInstruments.map(
    ({ id, zones, render, ...entry }): Sound => ({
      ...entry,
      id: `factory.${id}`,
      pitched: true,
      color: colorOf(entry.category),
      dynamic: true,
      source: { kind: 'code', zones, render },
    }),
  ),

  ...factoryPatches.map(
    ({ id, patch, ...entry }): Sound => ({
      ...entry,
      id: `factory.synth.${id}`,
      group: 'synth',
      pitched: true,
      color: colorOf(entry.category),
      patch,
      source: { kind: 'patch' },
    }),
  ),

  effect('fx.bellows', 'Risers', 'Bellows', '2 seconds', (sr) => fx.riser(sr, 2)),
  effect('fx.drop-hammer', 'Impacts', 'Drop Hammer', 'low boom', (sr) => fx.impact(sr)),
  effect('fx.quench', 'Transitions', 'Quench', 'falling hiss', (sr) => fx.quench(sr, 1.8)),
  effect('fx.run-out', 'Textures', 'Run-out Groove', 'vinyl crackle', (sr) => fx.vinyl(sr, 2.5)),
]

export const factoryPack: SoundPack = {
  id: 'factory',
  name: 'BEATFORGE Factory',
  license: 'Synthesised from the code in this repository, no third-party samples',
  sounds: factorySounds,
}

const packs: readonly SoundPack[] = [factoryPack]
export const allSounds: readonly Sound[] = packs.flatMap((pack) => pack.sounds)

const byId = new Map(allSounds.map((sound) => [sound.id, sound]))
export const findSound = (id: string): Sound | undefined => byId.get(id)

export interface CategoryNode {
  group: GroupId
  category: string
  sounds: Sound[]
}

export const categories: readonly CategoryNode[] = allSounds.reduce<CategoryNode[]>((nodes, sound) => {
  const node = nodes.find((n) => n.group === sound.group && n.category === sound.category)
  if (node) node.sounds.push(sound)
  else nodes.push({ group: sound.group, category: sound.category, sounds: [sound] })
  return nodes
}, [])

/** Chord samples have their third baked in, so there is one of each for minor and major. */
const CHORD_TWINS: Record<string, string> = {
  'factory.stab.minor': 'factory.stab.major',
  'factory.stab.major': 'factory.stab.minor',
}
export const chordTwin = (sound: Sound) => findSound(CHORD_TWINS[sound.id] ?? '')

/** Every word has to match somewhere in name, category, group or character. */
export function searchSounds(query: string): Sound[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return allSounds.filter((sound) => {
    const text =
      `${sound.name} ${sound.category} ${GROUPS[sound.group]} ${sound.character}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

/** The next or previous sound in the same category, wrapping around. */
export function neighbourSound(id: string, direction: 1 | -1): Sound | undefined {
  const sound = findSound(id)
  const siblings = categories.find(
    (n) => n.group === sound?.group && n.category === sound?.category,
  )?.sounds
  if (!sound || !siblings) return undefined
  return siblings[(siblings.indexOf(sound) + direction + siblings.length) % siblings.length]
}
