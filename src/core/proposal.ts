import { z } from 'zod'
import { addSection, createPatternClip, putClips } from './arrangement'
import {
  addPattern,
  addTrack,
  createTrack,
  defaultPitch,
  mapLane,
  renamePattern,
  renameTrack,
  setPatternBars,
  setTrackSound,
  updateChannel,
  updateProject,
  type SoundRef,
} from './commands'
import { createEffect, EFFECT_PRESETS, EFFECT_TYPES } from './effects'
import { insertEffect } from './mixer'
import { createNote } from './notes'
import {
  BARS_MAX,
  BPM_MAX,
  BPM_MIN,
  CHANCE_MAX,
  EFFECTS_MAX,
  GAIN_MAX_DB,
  GAIN_MIN_DB,
  musicalKeySchema,
  NAME_MAX,
  PATTERNS_MAX,
  PPQ,
  projectSchema,
  REPEAT_MAX,
  SWING_MAX,
  SWING_MIN,
  TICKS_PER_STEP,
  timeSignatureSchema,
  TRACK_COLORS,
  TRACKS_MAX,
  type Note,
  type Project,
} from './schema'
import { patternTicks, ticksPerBar } from './timing'

/**
 * How an assistant changes a song: not with audio, but with commands on the same
 * patterns, notes and clips that people edit. A proposal is plain JSON, whoever
 * writes it, so nothing in here trusts it. It is checked, carried out on a copy,
 * and the result is checked once more. The tools in tools.ts work this way, and so
 * does an answer that somebody brings from an AI chat, see assistant.ts.
 *
 * Times are in quarter notes, 0.25 is a 16th. That is easier to get right than
 * ticks, and exact enough to come back to the same tick.
 */

/** Finds a sound of the library by its id. */
export type SoundFinder = (id: string) => SoundRef | undefined

export class ProposalError extends Error {
  constructor(
    message: string,
    /** Which command it is about, counted from 0. Null is the proposal as a whole. */
    readonly command: number | null = null,
    /** Everything that is wrong with it. Empty if it is not the fault of whoever wrote it. */
    readonly problems: readonly string[] = [message],
  ) {
    super(message)
  }
}

export const toTicks = (quarters: number) => Math.round(quarters * PPQ)
export const toQuarters = (ticks: number) => ticks / PPQ

const COMMANDS_MAX = 200
const NOTES_MAX = 2048
/** Quarter notes in the longest pattern there can be. */
const LONGEST = BARS_MAX * 12

const name = z.string().trim().min(1).max(NAME_MAX)
const ref = z.string().min(1).max(NAME_MAX)
const track = ref.describe('name or id of a track, or the "as" of an addTrack before this')
const pattern = ref.describe('name or id of a pattern, or the "as" of an addPattern before this')
const as = ref.describe('a new name that later commands can use for it')
const moment = z.number().min(0).max(LONGEST)
const bar = z.number().int().min(1).max(2000).describe('counted from 1')

const velocity = z.number().int().min(1).max(127)

const noteArgs = z.strictObject({
  start: moment.describe('quarter notes after the start of the pattern'),
  length: z.number().positive().max(LONGEST).describe('quarter notes'),
  pitch: z
    .number()
    .int()
    .min(0)
    .max(127)
    .optional()
    .describe('MIDI note, 60 is C4. Drums do not need one'),
  velocity,
  repeat: z
    .number()
    .int()
    .min(1)
    .max(REPEAT_MAX)
    .optional()
    .describe('hits within the length, for rolls'),
  chance: z
    .number()
    .int()
    .min(1)
    .max(CHANCE_MAX)
    .optional()
    .describe('percent of the passes in which it plays'),
  /** Id of the note that this one replaces, if it is only a little different. For our own tools. */
  was: ref.optional().meta({ internal: true }),
})
export type NoteArgs = z.infer<typeof noteArgs>

/** A plain note, as short as it gets. A language model writes hundreds of them. */
const plainNote = z.tuple([
  noteArgs.shape.start.describe('start'),
  noteArgs.shape.length.describe('length'),
  z.number().int().min(0).max(127).describe('pitch'),
  velocity.describe('velocity'),
])
export type PlainNote = z.infer<typeof plainNote>
const noteForms = z.array(z.union([plainNote, noteArgs])).max(NOTES_MAX)
/** One character for each 16th, like the patterns that people send each other. */
const steps = z.string().max(4 * NOTES_MAX)

/** Reads steps like `9..5 ..7.`. A line that is shorter than its place is repeated. */
function readSteps(line: string, from: number, to: number): NoteArgs[] {
  const marks = [...line.replace(/[\s|]/g, '')]
  const odd = marks.find((mark) => !/[-.0-9]/.test(mark))
  if (odd !== undefined) {
    throw new ProposalError(`"${odd}" is not a step. Use 1 to 9 for hits and . for silence`)
  }
  const room = Math.ceil((to - from) / TICKS_PER_STEP)
  if (marks.length > room) {
    throw new ProposalError(`${marks.length} steps do not fit, there is only room for ${room}`)
  }
  if (!marks.length) return []
  return Array.from({ length: room }, (_, step) => ({ step, force: Number(marks[step % marks.length]) }))
    .filter(({ force }) => force > 0)
    .map(({ step, force }) => ({
      start: toQuarters(from + step * TICKS_PER_STEP),
      length: toQuarters(TICKS_PER_STEP),
      velocity: velocityOf(force),
    }))
}

const velocityOf = (force: number) => Math.round((force / 9) * 127)

/** The other way round, for notes that are nothing but hits on the 16ths. Null if they are more than that. */
export function writeSteps(notes: readonly Note[], ticks: number): string | null {
  const steps = Array.from({ length: Math.ceil(ticks / TICKS_PER_STEP) }, () => '.')
  for (const { start, velocity, repeat, chance } of notes) {
    const step = start / TICKS_PER_STEP
    if (steps[step] !== '.' || repeat > 1 || chance < 100) return null
    steps[step] = String(Math.max(1, Math.round((velocity / 127) * 9)))
  }
  return steps.join('').replace(/....(?=.)/g, '$& ')
}

/** The project as it is so far, and what the names stand for. */
interface Draft {
  /** The song before the first command. */
  readonly base: Project
  project: Project
  /** What the proposal calls the things it adds. */
  names: Map<string, string>
  findSound: SoundFinder
}

interface Command<Args extends z.ZodType> {
  description: string
  args: Args
  run: (draft: Draft, args: z.infer<Args>) => Project
}
const command = <Args extends z.ZodType>(
  description: string,
  args: Args,
  run: Command<Args>['run'],
): Command<Args> => ({ description, args, run })

/**
 * What a proposal calls it itself comes first, then ids, then names. A name from
 * before the first command stays good, even if the track has got another sound and
 * with it another name since. Language models go on using the one they know.
 */
function named<K extends 'track' | 'pattern'>(
  { base, project, names }: Draft,
  kind: K,
  wanted: string,
): Project[`${K}s`][number] {
  const listOf = (from: Project): readonly Project[`${K}s`][number][] => from[`${kind}s`]
  const byId = (id: string | undefined) => listOf(project).find((one) => one.id === id)
  const byName = (from: Project) => listOf(from).filter((one) => one.name === wanted)
  const before = byName(base)
  const alike = before.length ? before : byName(project)
  const found =
    byId(names.get(`${kind} ${wanted}`) ?? wanted) ??
    (alike.length === 1 ? byId(alike[0]!.id) : undefined)
  if (found) return found
  throw new ProposalError(
    alike.length
      ? `There is more than one ${kind} "${wanted}", use its id`
      : `There is no ${kind} "${wanted}"`,
  )
}

function soundOf({ findSound }: Draft, wanted: string): SoundRef {
  const found = findSound(wanted)
  if (!found) throw new ProposalError(`There is no sound "${wanted}"`)
  return found
}

function remember({ names }: Draft, kind: 'track' | 'pattern', given: string, id: string) {
  if (names.has(`${kind} ${given}`)) throw new ProposalError(`The name "${given}" is taken`)
  names.set(`${kind} ${given}`, id)
}

/** Everything an assistant can do. What is not in here, it cannot do. */
export const COMMANDS = {
  setProject: command(
    'Changes the tempo, the swing, the key or the time signature of the whole project',
    z.strictObject({
      bpm: z.number().min(BPM_MIN).max(BPM_MAX).optional(),
      swing: z.number().min(SWING_MIN).max(SWING_MAX).optional().describe('50 is straight'),
      key: musicalKeySchema.optional().describe('root counts semitones up from C'),
      timeSignature: timeSignatureSchema.optional(),
    }),
    ({ project }, args) => updateProject(project, defined(args)),
  ),

  addTrack: command(
    'Adds a track that plays a sound of the library',
    z.strictObject({ as, sound: ref.describe('id of a sound'), name: name.optional() }),
    (draft, args) => {
      const sound = soundOf(draft, args.sound)
      if (draft.project.tracks.length >= TRACKS_MAX) throw new ProposalError('There are too many tracks')
      const created = createTrack(sound, args.name)
      remember(draft, 'track', args.as, created.id)
      return addTrack(draft.project, created)
    },
  ),

  setTrack: command(
    'Gives a track another sound or name, or changes how loud it is and where it sits between left and right',
    z.strictObject({
      track,
      sound: ref.optional().describe('id of a sound. The notes stay'),
      name: name.optional(),
      gainDb: z.number().min(GAIN_MIN_DB).max(GAIN_MAX_DB).optional(),
      pan: z.number().min(-1).max(1).optional().describe('-1 is left, 1 is right'),
    }),
    (draft, { track, sound, name, ...patch }) => {
      const { id, instrument } = named(draft, 'track', track)
      let { project } = draft
      if (sound !== undefined) {
        project = setTrackSound(project, id, soundOf(draft, sound), draft.findSound(instrument.soundId))
      }
      if (name !== undefined) project = renameTrack(project, id, name)
      return updateChannel(project, id, defined(patch))
    },
  ),

  addEffect: command(
    'Puts an effect at the end of the mixer channel of a track',
    z.strictObject({
      track,
      effect: z.enum(EFFECT_TYPES),
      preset: z.string().max(NAME_MAX).optional().describe('name of a preset of this effect'),
    }),
    (draft, args) => {
      const { channelId } = named(draft, 'track', args.track)
      const presets = EFFECT_PRESETS[args.effect]
      const preset = presets.find((p) => p.name === args.preset)
      if (args.preset !== undefined && !preset) {
        const known = presets.map((p) => p.name).join(', ')
        throw new ProposalError(`The ${args.effect} has no preset "${args.preset}", only ${known}`)
      }
      const next = insertEffect(draft.project, channelId, createEffect(args.effect, preset?.params))
      if (next === draft.project)
        throw new ProposalError(`A channel holds at most ${EFFECTS_MAX} effects`)
      return next
    },
  ),

  addPattern: command(
    'Adds an empty pattern',
    z.strictObject({ as, name: name.optional(), bars: z.number().int().min(1).max(BARS_MAX) }),
    (draft, args) => {
      if (draft.project.patterns.length >= PATTERNS_MAX)
        throw new ProposalError('There are too many patterns')
      const added = addPattern(draft.project, args.bars)
      remember(draft, 'pattern', args.as, added.pattern.id)
      return args.name === undefined
        ? added.project
        : renamePattern(added.project, added.pattern.id, args.name)
    },
  ),

  setPattern: command(
    'Names a pattern or changes how long it is. A longer one repeats what it has',
    z.strictObject({
      pattern,
      name: name.optional(),
      bars: z.number().int().min(1).max(BARS_MAX).optional(),
    }),
    (draft, args) => {
      const { id } = named(draft, 'pattern', args.pattern)
      const project =
        args.name === undefined ? draft.project : renamePattern(draft.project, id, args.name)
      return args.bars === undefined ? project : setPatternBars(project, id, args.bars)
    },
  ),

  writeNotes: command(
    'Replaces the notes of a track in a pattern, or in a part of it. No notes means silence there',
    z.strictObject({
      pattern,
      track,
      from: moment.optional().describe('quarter notes. Notes that start before it stay'),
      to: moment.optional().describe('quarter notes. Notes that start there or later stay'),
      notes: z.union([steps.describe('steps, for drums'), noteForms]),
    }),
    (draft, args) => {
      const { project } = draft
      const target = named(draft, 'pattern', args.pattern)
      const player = named(draft, 'track', args.track)
      const length = patternTicks(target, project.timeSignature)
      const from = toTicks(args.from ?? 0)
      const to = args.to === undefined ? length : Math.min(length, toTicks(args.to))
      const sound = draft.findSound(player.instrument.soundId)
      const lane = target.lanes[player.id] ?? []
      const known = new Set(lane.map((n) => n.id))
      const written =
        typeof args.notes === 'string'
          ? readSteps(args.notes, from, to)
          : args.notes.map((note): NoteArgs => {
              if (!Array.isArray(note)) return note
              const [start, length, pitch, velocity] = note
              return { start, length, pitch, velocity }
            })
      const notes = written.map((given): Note => {
        const start = toTicks(given.start)
        if (start < from || start >= to) {
          throw new ProposalError(`A note at ${given.start} is outside of what is being written`)
        }
        if (given.pitch === undefined && sound?.pitched) {
          throw new ProposalError(`"${player.name}" plays melodies, its notes need a pitch`)
        }
        const note = createNote({
          start,
          duration: Math.max(1, toTicks(given.length)),
          pitch: given.pitch ?? (sound ? defaultPitch(sound, project.key) : 60),
          velocity: given.velocity,
        })
        return {
          ...note,
          ...defined({ repeat: given.repeat, chance: given.chance }),
          // It stays the same note for everything that remembers notes, such as their chance.
          ...(given.was !== undefined && known.delete(given.was) && { id: given.was }),
        }
      })
      const replaced = new Set(notes.map((n) => n.id))
      return mapLane(project, target.id, player.id, (own) => [
        ...own.filter((n) => (n.start < from || n.start >= to) && !replaced.has(n.id)),
        ...notes,
      ])
    },
  ),

  placePattern: command(
    'Lets a pattern play in the arrangement. It repeats if it is shorter than its bars',
    z.strictObject({
      pattern,
      bar,
      bars: z.number().int().min(1).max(500).optional().describe('without it, once through the pattern'),
      row: z
        .number()
        .int()
        .min(1)
        .max(128)
        .optional()
        .describe('counted from 1. What is there makes room'),
    }),
    (draft, args) => {
      const { project } = draft
      const row = project.arrangement.rows[(args.row ?? 1) - 1]
      if (!row) throw new ProposalError(`There are only ${project.arrangement.rows.length} rows`)
      const size = ticksPerBar(project.timeSignature)
      const clip = createPatternClip(
        project,
        named(draft, 'pattern', args.pattern),
        row.id,
        (args.bar - 1) * size,
      )
      return putClips(project, [
        { ...clip, ...(args.bars !== undefined && { length: args.bars * size }) },
      ])
    },
  ),

  addSection: command(
    'Marks a part of the arrangement, like a verse. It moves behind one that is already there',
    z.strictObject({
      name,
      bar,
      bars: z.number().int().min(1).max(500),
      color: z.enum(TRACK_COLORS).optional(),
    }),
    ({ project }, { name, bar, bars, color = 'ash' }) =>
      addSection(project, { name, color, bars }, (bar - 1) * ticksPerBar(project.timeSignature)).project,
  ),
}

/** Without the keys that were left out, so that they do not wipe out what is there. */
function defined<T extends object>(value: T): { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as never
}

export type CommandName = keyof typeof COMMANDS
export const COMMAND_NAMES = Object.keys(COMMANDS) as CommandName[]

export type ProposedCommand = {
  [Name in CommandName]: { command: Name; args: z.infer<(typeof COMMANDS)[Name]['args']> }
}[CommandName]

export interface Proposal {
  /** One line for the user: what it is and what it does. */
  summary: string
  commands: ProposedCommand[]
}

const variants = COMMAND_NAMES.map((name) =>
  z.strictObject({ command: z.literal(name), args: COMMANDS[name].args }),
)
const proposalSchema = z.strictObject({
  summary: z.string().trim().min(1).max(600),
  commands: z
    .array(z.discriminatedUnion('command', variants as [(typeof variants)[0], ...typeof variants]))
    .min(1)
    .max(COMMANDS_MAX),
})

type Json = Partial<z.core.JSONSchema.BaseSchema>

/** A schema as TypeScript would write it. That is a third as long, and just as clear. */
function typeOf(schema: Json): string {
  const plain = plainTypeOf(schema)
  return schema.description === undefined ? plain : `${plain} /* ${schema.description} */`
}
function plainTypeOf(schema: Json): string {
  const { type, enum: choices, minimum, maximum, exclusiveMinimum } = schema
  if (schema.const !== undefined) return JSON.stringify(schema.const)
  if (choices) return choices.map((one) => JSON.stringify(one)).join(' | ')
  const either = schema.anyOf ?? schema.oneOf
  if (either) return either.map((one) => typeOf(one as Json)).join(' | ')
  if (schema.prefixItems) return `[${schema.prefixItems.map((one) => typeOf(one as Json)).join(', ')}]`
  if (type === 'array') return `(${typeOf(schema.items as Json)})[]`
  if (type === 'object') {
    const fields = Object.entries(schema.properties ?? {})
      .filter(([, value]) => !(value as { internal?: boolean }).internal)
      .map(
        ([key, value]) => `${key}${schema.required?.includes(key) ? '' : '?'}: ${typeOf(value as Json)}`,
      )
    return `{ ${fields.join(', ')} }`
  }
  if (type !== 'number' && type !== 'integer') return String(type)
  const least = exclusiveMinimum === undefined ? minimum : `more than ${exclusiveMinimum}`
  return `${type} ${least} to ${maximum}`
}

/** All commands in words that a language model understands. Made from the schema, so it is never out of date. */
export const describeCommands = (): string =>
  COMMAND_NAMES.map(
    (name) =>
      `${name} ${typeOf(z.toJSONSchema(COMMANDS[name].args) as Json)}\n  ${COMMANDS[name].description}.`,
  ).join('\n')

const PROBLEMS_SHOWN = 8

/** Takes anything and returns a proposal, or says what is wrong with it. */
export function readProposal(raw: unknown): Proposal {
  const result = proposalSchema.safeParse(raw)
  if (result.success) return result.data as Proposal
  const found = result.error.issues.flatMap(explain).map(({ path, message }) => {
    const index = path[0] === 'commands' && typeof path[1] === 'number' ? path[1] : null
    const place = (index === null ? path : path.slice(2)).join('.')
    return { index, message: place ? `${place}: ${message}` : message }
  })
  const { index, message } = found[0]!
  const all = found
    .slice(0, PROBLEMS_SHOWN)
    .map((one) => (one.index === null ? one.message : `Command ${one.index + 1}, ${one.message}`))
  throw new ProposalError(message, index, all)
}

/** Where a value may have several forms, the closest one says best what is wrong with it. */
function explain(issue: z.core.$ZodIssue): { path: readonly PropertyKey[]; message: string }[] {
  if (issue.code !== 'invalid_union' || !issue.errors.length) return [issue]
  const deepest = (issues: readonly z.core.$ZodIssue[]) => Math.max(...issues.map((i) => i.path.length))
  const closest = issue.errors.reduce((best, one) => (deepest(one) > deepest(best) ? one : best))
  return closest.flatMap(explain).map((one) => ({ ...one, path: [...issue.path, ...one.path] }))
}

/** Carries a proposal out. The project it starts from stays as it is, also if something is wrong. */
export function applyProposal(
  project: Project,
  { commands }: Proposal,
  findSound: SoundFinder,
): Project {
  const draft: Draft = { base: project, project, names: new Map(), findSound }
  commands.forEach(({ command, args }, index) => {
    try {
      draft.project = COMMANDS[command].run(draft, args as never)
    } catch (error) {
      if (error instanceof ProposalError) throw new ProposalError(error.message, index)
      throw error
    }
  })
  const result = projectSchema.safeParse(draft.project)
  if (!result.success) throw new ProposalError(z.prettifyError(result.error))
  return draft.project
}
