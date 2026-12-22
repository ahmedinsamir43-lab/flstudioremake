import { z } from 'zod'

/**
 * The project document. This is the single serialisable description of a song:
 * it is what gets saved, exported, undone and (later) edited by the assistant.
 * Nothing in here may depend on the UI, on React or on Web Audio.
 */

export const SCHEMA_VERSION = 2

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

const id = z.string().min(1).max(64)
const name = z.string().trim().min(1).max(80)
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
  bars: z.number().int().min(1).max(16),
  /** Notes per track id. A track without an entry is silent in this pattern. */
  lanes: z.record(id, z.array(noteSchema)),
  /** Grid per track id. Without an entry it is 16ths. */
  divisions: z.record(id, z.enum(DIVISIONS)),
})

/** Plays one library sound per note. More instrument types join this union. */
export const samplerSchema = z.object({
  type: z.literal('sampler'),
  soundId: id,
  /** Semitones on top of the note pitch. */
  tune: z.number().min(-24).max(24),
  /** Share of the sound that is played before it fades out, 0.02 to 1. */
  length: z.number().min(0.02).max(1),
  /** A new note cuts the ringing one, as an 808 should. */
  mono: z.boolean(),
})

export const instrumentSchema = z.discriminatedUnion('type', [samplerSchema])

export const trackSchema = z.object({
  id,
  name,
  instrument: instrumentSchema,
  channel: z.object({ gainDb, pan, mute: z.boolean(), solo: z.boolean() }),
  /** Tracks in one choke group cut each other, like closed and open hi-hat. */
  chokeGroup: z.string().max(32).nullable(),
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
  tracks: z.array(trackSchema).max(128),
  patterns: z.array(patternSchema).min(1).max(512),
  master: z.object({ gainDb }),
})

export type Note = z.infer<typeof noteSchema>
export type Division = (typeof DIVISIONS)[number]
export type Pattern = z.infer<typeof patternSchema>
export type Instrument = z.infer<typeof instrumentSchema>
export type Track = z.infer<typeof trackSchema>
export type TimeSignature = z.infer<typeof timeSignatureSchema>
export type MusicalKey = z.infer<typeof musicalKeySchema>
export type ScaleId = (typeof SCALE_IDS)[number]
export type Project = z.infer<typeof projectSchema>
