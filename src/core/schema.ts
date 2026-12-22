import { z } from 'zod'
import { EFFECT_TYPES, initialParams, specsOf, type Effect, type EffectType } from './effects'

/**
 * The project document. This is the single serialisable description of a song:
 * it is what gets saved, exported, undone and (later) edited by the assistant.
 * Nothing in here may depend on the UI, on React or on Web Audio.
 */

export const SCHEMA_VERSION = 7

/** Ticks per quarter note. All musical positions are integers on this grid. */
export const PPQ = 480
export const TICKS_PER_STEP = PPQ / 4

export const BPM_MIN = 40
export const BPM_MAX = 240
export const SWING_MIN = 50
export const SWING_MAX = 75
export const REPEAT_MAX = 8
/** Percent. */
export const CHANCE_MAX = 100
/** Characters in the name of a project, track or pattern. */
export const NAME_MAX = 80
export const TRACKS_MAX = 128
export const PATTERNS_MAX = 512
/** Bars in a pattern. */
export const BARS_MAX = 16
export const ROWS_MAX = 128
export const CLIPS_MAX = 8192
/** Points on the curve of one automation clip. */
export const POINTS_MAX = 1024
export const SECTIONS_MAX = 256
export const CHANNELS_MAX = 512
/** In one channel. */
export const EFFECTS_MAX = 16
export const GAIN_MIN_DB = -60
export const GAIN_MAX_DB = 6

export const SCALE_IDS = [
  'major',
  'minor',
  'harmonicMinor',
  'dorian',
  'phrygian',
  'mixolydian',
  'majorPentatonic',
  'minorPentatonic',
] as const

/** Grids a lane can have. T is for triplets: three in the time of two. */
export const DIVISIONS = ['1/16', '1/32', '1/8T', '1/16T'] as const

/** Named after what they look like in a forge. The UI knows the shades. */
export const TRACK_COLORS = [
  'rust',
  'ember',
  'brass',
  'moss',
  'verdigris',
  'cobalt',
  'indigo',
  'violet',
  'plum',
  'ash',
] as const

export const WAVES = ['sine', 'triangle', 'saw', 'square'] as const
export const FILTER_TYPES = ['low', 'band', 'high'] as const
export const LFO_TARGETS = ['pitch', 'filter', 'level'] as const

const id = z.string().min(1).max(64)
const name = z.string().trim().min(1).max(NAME_MAX)
const gainDb = z.number().min(GAIN_MIN_DB).max(GAIN_MAX_DB)
const pan = z.number().min(-1).max(1)

/**
 * A note. The step sequencer is an editor for notes that sit on the 16th grid,
 * the piano roll will be a free editor for the same notes.
 */
export const noteSchema = z.object({
  id,
  start: z.number().int().min(0),
  duration: z.number().int().min(1),
  /** MIDI note number. Drums sit on the root pitch of their sound. */
  pitch: z.number().int().min(0).max(127),
  velocity: z.number().int().min(1).max(127),
  /** Hits that share the duration evenly. 1 is a plain note, more is a roll. */
  repeat: z.number().int().min(1).max(REPEAT_MAX),
  /** Percent of the passes through the pattern in which the note plays. */
  chance: z.number().int().min(1).max(CHANCE_MAX),
})

export const patternSchema = z.object({
  id,
  name,
  /** What its clips look like in the arrangement. */
  color: z.enum(TRACK_COLORS),
  bars: z.number().int().min(1).max(BARS_MAX),
  /** Notes per track id. A track without an entry is silent in this pattern. */
  lanes: z.record(id, z.array(noteSchema)),
  /** Grid per track id. Without an entry it is 16ths. */
  divisions: z.record(id, z.enum(DIVISIONS)),
})

const share = z.number().min(0).max(1)
/** Envelope times in seconds. */
const time = z.number().min(0.001).max(8)
/** Seconds that may also be none at all. */
const pause = z.number().min(0).max(8)

const envelopeSchema = z.object({ attack: time, decay: time, sustain: share, release: time })
/** Semitones on top of the note pitch, cents behind the point. */
const tune = z.number().min(-24).max(24)
/** Seconds from one pitch to the next. Only in mono. */
const glide = z.number().min(0).max(1)

/** A stretch of a recording. Shares of its whole length, so it does not matter how it is stored. */
const spanSchema = z
  .object({ start: share, end: share })
  .refine(({ start, end }) => start < end, 'The end has to come after the start')

/** Plays one recording per note. The recording itself is never changed. */
export const samplerSchema = z.object({
  type: z.literal('sampler'),
  soundId: id,
  tune,
  /** Share of the region that is played before it fades out, 0.02 to 1. */
  length: z.number().min(0.02).max(1),
  /** A new note cuts the ringing one, as an 808 should. */
  mono: z.boolean(),
  /** Notes end the sound. Without it every hit rings to the end of the sound. */
  gate: z.boolean(),
  /** What is left of the recording after cutting both ends. */
  region: spanSchema,
  /** Repeats while a note is held. Null uses the loop a sound brings along, if it has one. */
  loop: spanSchema.nullable(),
  reverse: z.boolean(),
  /** Decibels on top of the recording. */
  gainDb: z.number().min(-36).max(36),
  fadeIn: pause,
  fadeOut: pause,
  envelope: envelopeSchema,
  glide,
})

/** A drum machine bass: one sine that falls into its pitch, driven as hard as you like. */
export const bassSchema = z.object({
  type: z.literal('bass808'),
  /** The library preset it started from. The values below are free of it. */
  soundId: id,
  tune,
  /** How far above its pitch a note starts. */
  punch: share,
  /** Seconds it takes to fall from there. */
  drop: z.number().min(0.005).max(0.5),
  /** The short tick at the very start. */
  click: share,
  drive: share,
  /** Hertz above which the driven sound is cut. */
  tone: z.number().min(80).max(18000),
  envelope: envelopeSchema,
  /** Whether a note ends when it ends. If not, it dies away as slowly as its decay says. */
  gate: z.boolean(),
  mono: z.boolean(),
  glide,
})

const oscillatorSchema = z.object({
  wave: z.enum(WAVES),
  octave: z.number().int().min(-3).max(3),
  /** Semitones, cents behind the point. */
  tune: z.number().min(-12).max(12),
  level: share,
})

/** Polyphonic subtractive synthesizer. The values are what its knobs show. */
export const synthSchema = z.object({
  type: z.literal('synth'),
  /** The library patch it started from. The values below are free of it. */
  soundId: id,
  oscillators: z.tuple([oscillatorSchema, oscillatorSchema]),
  noise: share,
  /** Copies of both oscillators, spread over `detune` cents and the stereo field. */
  unison: z.number().int().min(1).max(7),
  detune: z.number().min(0).max(100),
  filter: z.object({
    type: z.enum(FILTER_TYPES),
    cutoff: z.number().min(40).max(18000),
    resonance: share,
    /** Octaves above (or below) the cutoff at which a note starts. */
    sweep: z.number().min(-5).max(5),
    /** How long it takes to come back. */
    decay: time,
  }),
  envelope: envelopeSchema,
  lfo: z.object({
    target: z.enum(LFO_TARGETS),
    rate: z.number().min(0.05).max(20),
    depth: share,
  }),
  mono: z.boolean(),
  glide,
})

/** What turns notes into sound. More instrument types join this union. */
export const instrumentSchema = z.discriminatedUnion('type', [
  samplerSchema,
  synthSchema,
  bassSchema,
])

export const trackSchema = z.object({
  id,
  name,
  color: z.enum(TRACK_COLORS),
  instrument: instrumentSchema,
  /** How loud the track is before it reaches the mixer. */
  channel: z.object({ gainDb, pan, mute: z.boolean(), solo: z.boolean() }),
  /** The insert of the mixer it goes through. Several tracks may share one. */
  channelId: id,
  /** Tracks in one choke group cut each other, like closed and open hi-hat. */
  chokeGroup: z.string().max(32).nullable(),
})

const tick = z.number().int().min(0)
const onRow = { id, rowId: id, start: tick }

/** Plays a pattern, over and over if the clip is longer than the pattern. */
export const patternClipSchema = z.object({
  type: z.literal('pattern'),
  ...onRow,
  length: tick.min(1),
  patternId: id,
  /** Ticks into the pattern at which the clip starts. */
  offset: tick,
})

/**
 * Plays a recording once. What belongs to the recording is in seconds, so that
 * another tempo does not cut its end off.
 */
export const audioClipSchema = z.object({
  type: z.literal('audio'),
  ...onRow,
  soundId: id,
  /** Length of the whole recording. */
  whole: z.number().positive(),
  /** Seconds into the recording at which the clip starts, and how many it plays. */
  offset: z.number().min(0),
  seconds: z.number().positive(),
  gainDb: z.number().min(-36).max(36),
  fadeIn: z.number().min(0),
  fadeOut: z.number().min(0),
})

/** A knob of the mixer. */
export const automationTargetSchema = z.object({
  /** A channel, or `master`. */
  channelId: id,
  /** Null for what every channel has: its volume, its pan and its sends. */
  effectId: id.nullable(),
  /** `gainDb`, `pan`, the return that a send goes to, or the name of a knob of the effect. */
  param: z.string().min(1).max(64),
})

export const automationPointSchema = z.object({
  /** Ticks after the origin of the curve. */
  at: z.number().int(),
  /** In the unit of the knob. */
  value: z.number(),
  /** How the line to the next point bulges, 0 is straight. */
  bend: z.number().min(-1).max(1),
})

/** Moves a knob along a curve. See automation.ts. */
export const automationClipSchema = z.object({
  type: z.literal('automation'),
  ...onRow,
  length: tick.min(1),
  /** Ticks from the origin of the curve to the start of the clip. Cutting a clip keeps its points. */
  offset: z.number().int(),
  target: automationTargetSchema,
  /** In the order in which they come. */
  points: z.array(automationPointSchema).min(1).max(POINTS_MAX),
})

export const clipSchema = z.discriminatedUnion('type', [
  patternClipSchema,
  audioClipSchema,
  automationClipSchema,
])

/** A line of the arrangement. Any clip can lie on any row. */
export const rowSchema = z.object({
  id,
  name,
  /** Rows of one group stand below each other. */
  groupId: id.nullable(),
  /** The insert its recordings go through. Rows without recordings have none. */
  channelId: id.nullable(),
  mute: z.boolean(),
  solo: z.boolean(),
})

export const rowGroupSchema = z.object({
  id,
  name,
  color: z.enum(TRACK_COLORS),
  folded: z.boolean(),
  mute: z.boolean(),
  solo: z.boolean(),
})

/** A part of the song like a verse. Sections never overlap. */
export const sectionSchema = z.object({
  id,
  name,
  color: z.enum(TRACK_COLORS),
  start: tick,
  length: tick.min(1),
})

export const arrangementSchema = z.object({
  rows: z.array(rowSchema).min(1).max(ROWS_MAX),
  groups: z.array(rowGroupSchema).max(ROWS_MAX),
  /** Clips on one row never overlap. */
  clips: z.array(clipSchema).max(CLIPS_MAX),
  /** In the order in which they play. */
  sections: z.array(sectionSchema).max(SECTIONS_MAX),
  /** What repeats while the loop is on. Null is the whole song. */
  loop: z
    .object({ start: tick, end: tick })
    .refine(({ start, end }) => start < end, 'The end has to come after the start')
    .nullable(),
})

/**
 * The knobs of an effect. One that a file does not know yet gets its initial
 * value, so an effect can gain knobs without a new version of the format.
 */
const paramsSchema = (type: EffectType) =>
  z.object(
    Object.fromEntries(
      Object.entries(specsOf(type)).map(([name, { min, max, unit }]) => {
        const value = unit === 'choice' || unit === 'switch' ? z.number().int() : z.number()
        return [name, value.min(min).max(max).default(initialParams(type)[name as never])]
      }),
    ),
  )

const effectVariant = (type: EffectType) =>
  z.object({
    id,
    type: z.literal(type),
    enabled: z.boolean(),
    params: paramsSchema(type),
    ...(type === 'compressor' && { key: id.nullable().default(null) }),
  })

const [firstEffect, ...otherEffects] = EFFECT_TYPES
/** Which knobs an effect has is said in effects.ts. This checks files against it. */
export const effectSchema = z.discriminatedUnion('type', [
  effectVariant(firstEffect),
  ...otherEffects.map(effectVariant),
]) as unknown as z.ZodType<Effect>

const effectsSchema = z.array(effectSchema).max(EFFECTS_MAX)

export const mixerChannelSchema = z.object({
  id,
  kind: z.enum(['insert', 'group', 'return']),
  /** Null takes the name and the colour of what it carries. */
  name: name.nullable(),
  color: z.enum(TRACK_COLORS).nullable(),
  gainDb,
  pan,
  mute: z.boolean(),
  solo: z.boolean(),
  /** The group it flows into. Null is the master. */
  output: id.nullable(),
  /** How much goes to which return, in decibels. Taken behind the fader. */
  sends: z.record(id, gainDb),
  effects: effectsSchema,
})

export const timeSignatureSchema = z.object({
  beats: z.number().int().min(2).max(12),
  unit: z.union([z.literal(4), z.literal(8)]),
})

export const musicalKeySchema = z.object({
  /** Pitch class, 0 is C. */
  root: z.number().int().min(0).max(11),
  scale: z.enum(SCALE_IDS),
})

export const projectSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id,
  name,
  createdAt: z.number().int().min(0),
  bpm: z.number().min(BPM_MIN).max(BPM_MAX),
  timeSignature: timeSignatureSchema,
  key: musicalKeySchema,
  /** MPC style: 50 is straight, 66.7 is a triplet feel. */
  swing: z.number().min(SWING_MIN).max(SWING_MAX),
  tracks: z.array(trackSchema).max(TRACKS_MAX),
  patterns: z.array(patternSchema).min(1).max(PATTERNS_MAX),
  arrangement: arrangementSchema,
  mixer: z.array(mixerChannelSchema).max(CHANNELS_MAX),
  master: z.object({ gainDb, effects: effectsSchema }),
})

export type Note = z.infer<typeof noteSchema>
export type Division = (typeof DIVISIONS)[number]
export type Pattern = z.infer<typeof patternSchema>
export type PatternClip = z.infer<typeof patternClipSchema>
export type AudioClip = z.infer<typeof audioClipSchema>
export type AutomationClip = z.infer<typeof automationClipSchema>
export type AutomationTarget = z.infer<typeof automationTargetSchema>
export type AutomationPoint = z.infer<typeof automationPointSchema>
export type Clip = z.infer<typeof clipSchema>
export type Row = z.infer<typeof rowSchema>
export type RowGroup = z.infer<typeof rowGroupSchema>
export type Section = z.infer<typeof sectionSchema>
export type MixerChannel = z.infer<typeof mixerChannelSchema>
export type Arrangement = z.infer<typeof arrangementSchema>
export type Instrument = z.infer<typeof instrumentSchema>
export type SamplerInstrument = z.infer<typeof samplerSchema>
export type SynthInstrument = z.infer<typeof synthSchema>
export type BassInstrument = z.infer<typeof bassSchema>
export type Envelope = z.infer<typeof envelopeSchema>
/** A stretch of a recording, in shares of its length. */
export type Span = z.infer<typeof spanSchema>
/** The settings of a synthesizer, without where they came from. */
export type SynthPatch = Omit<SynthInstrument, 'type' | 'soundId'>
export type BassPatch = Omit<BassInstrument, 'type' | 'soundId'>
/** What a sound that is not a recording sets its instrument to. */
export type Preset = Omit<SynthInstrument, 'soundId'> | Omit<BassInstrument, 'soundId'>
export type Wave = (typeof WAVES)[number]
export type TrackColor = (typeof TRACK_COLORS)[number]
export type Track = z.infer<typeof trackSchema>
export type TimeSignature = z.infer<typeof timeSignatureSchema>
export type MusicalKey = z.infer<typeof musicalKeySchema>
export type ScaleId = (typeof SCALE_IDS)[number]
export type Project = z.infer<typeof projectSchema>
