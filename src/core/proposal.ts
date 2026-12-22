import { z } from 'zod'
import { addSection, createPatternClip, putClips } from './arrangement'
import {
  addPattern,
  addTrack,
  createTrack,
  defaultPitch,
  findPattern,
  findTrack,
  mapLane,
  renamePattern,
  renameTrack,
  setPatternBars,
  updateProject,
  type SoundRef,
} from './commands'
import { createEffect, EFFECT_PRESETS, EFFECT_TYPES } from './effects'
import { insertEffect, updateMixerChannel } from './mixer'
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
 * and the result is checked once more. The tools in tools.ts already work this
 * way, and a language model can later do the same.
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
const track = ref.describe('Id of a track, or the "as" of an addTrack before this')
const pattern = ref.describe('Id of a pattern, or the "as" of an addPattern before this')
const as = ref.describe('A name for it that later commands of this proposal can use')
const moment = z.number().min(0).max(LONGEST)
const bar = z.number().int().min(1).max(2000).describe('Counted from 1')

const noteArgs = z.strictObject({
  start: moment.describe('Quarter notes after the start of the pattern'),
  length: z.number().positive().max(LONGEST).describe('Quarter notes'),
  pitch: z
    .number()
    .int()
    .min(0)
    .max(127)
    .optional()
    .describe('MIDI note, 60 is C4. Drums do not need one'),
  velocity: z.number().int().min(1).max(127),
  repeat: z
    .number()
    .int()
    .min(1)
    .max(REPEAT_MAX)
    .optional()
    .describe('Hits within the length, for rolls'),
  chance: z
    .number()
    .int()
    .min(1)
    .max(CHANCE_MAX)
    .optional()
    .describe('Percent of the passes in which it plays'),
  was: ref
    .optional()
    .describe('Id of the note that this one replaces, if it is only a little different'),
})
export type NoteArgs = z.infer<typeof noteArgs>

/** The project as it is so far, and what the names stand for. */
interface Draft {
  project: Project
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

function trackOf({ project, names }: Draft, wanted: string) {
  const found = findTrack(project, names.get(wanted) ?? wanted)
  if (!found) throw new ProposalError(`There is no track "${wanted}"`)
  return found
}

function patternOf({ project, names }: Draft, wanted: string) {
  const found = findPattern(project, names.get(wanted) ?? wanted)
  if (!found) throw new ProposalError(`There is no pattern "${wanted}"`)
  return found
}

function remember({ names, project }: Draft, given: string, id: string) {
  if (names.has(given) || findTrack(project, given) || findPattern(project, given)) {
    throw new ProposalError(`The name "${given}" is taken`)
  }
  names.set(given, id)
}

/** Everything an assistant can do. What is not in here, it cannot do. */
export const COMMANDS = {
  setProject: command(
    'Changes the tempo, the swing, the key or the time signature of the whole project',
    z.strictObject({
      bpm: z.number().min(BPM_MIN).max(BPM_MAX).optional(),
      swing: z.number().min(SWING_MIN).max(SWING_MAX).optional().describe('50 is straight'),
      key: musicalKeySchema.optional(),
      timeSignature: timeSignatureSchema.optional(),
    }),
    ({ project }, args) => updateProject(project, defined(args)),
  ),

  addTrack: command(
    'Adds a track that plays a sound of the library',
    z.strictObject({ as, sound: ref.describe('Id of a sound'), name: name.optional() }),
    (draft, args) => {
      const sound = draft.findSound(args.sound)
      if (!sound) throw new ProposalError(`There is no sound "${args.sound}"`)
      if (draft.project.tracks.length >= TRACKS_MAX) throw new ProposalError('There are too many tracks')
      const created = createTrack(sound, args.name)
      remember(draft, args.as, created.id)
      return addTrack(draft.project, created)
    },
  ),

  setTrack: command(
    'Names a track, or changes how loud it is and where it sits between left and right',
    z.strictObject({
      track,
      name: name.optional(),
      gainDb: z.number().min(GAIN_MIN_DB).max(GAIN_MAX_DB).optional(),
      pan: z.number().min(-1).max(1).optional().describe('-1 is left, 1 is right'),
    }),
    (draft, { track, name, ...patch }) => {
      const { id, channelId } = trackOf(draft, track)
      const named = name === undefined ? draft.project : renameTrack(draft.project, id, name)
      return updateMixerChannel(named, channelId, defined(patch))
    },
  ),

  addEffect: command(
    'Puts an effect at the end of the mixer channel of a track',
    z.strictObject({
      track,
      effect: z.enum(EFFECT_TYPES),
      preset: z.string().max(NAME_MAX).optional().describe('Name of a preset of this effect'),
    }),
    (draft, args) => {
      const { channelId } = trackOf(draft, args.track)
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
      remember(draft, args.as, added.pattern.id)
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
      const { id } = patternOf(draft, args.pattern)
      const named = args.name === undefined ? draft.project : renamePattern(draft.project, id, args.name)
      return args.bars === undefined ? named : setPatternBars(named, id, args.bars)
    },
  ),

  writeNotes: command(
    'Replaces the notes of a track in a pattern, or in a part of it. No notes means silence there',
    z.strictObject({
      pattern,
      track,
      from: moment.optional().describe('Quarter notes. Notes that start before it stay'),
      to: moment.optional().describe('Quarter notes. Notes that start there or later stay'),
      notes: z.array(noteArgs).max(NOTES_MAX),
    }),
    (draft, args) => {
      const { project } = draft
      const target = patternOf(draft, args.pattern)
      const player = trackOf(draft, args.track)
      const length = patternTicks(target, project.timeSignature)
      const from = toTicks(args.from ?? 0)
      const to = args.to === undefined ? length : Math.min(length, toTicks(args.to))
      const sound = draft.findSound(player.instrument.soundId)
      const lane = target.lanes[player.id] ?? []
      const known = new Set(lane.map((n) => n.id))
      const notes = args.notes.map((given): Note => {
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
      bars: z.number().int().min(1).max(500).optional().describe('Without it, once through the pattern'),
      row: z
        .number()
        .int()
        .min(1)
        .max(128)
        .optional()
        .describe('Counted from 1. What is there makes room'),
    }),
    (draft, args) => {
      const { project } = draft
      const row = project.arrangement.rows[(args.row ?? 1) - 1]
      if (!row) throw new ProposalError(`There are only ${project.arrangement.rows.length} rows`)
      const size = ticksPerBar(project.timeSignature)
      const clip = createPatternClip(
        project,
        patternOf(draft, args.pattern),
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

const schemaFor = (names: readonly CommandName[]) => {
  const variants = names.map((name) =>
    z
      .strictObject({ command: z.literal(name), args: COMMANDS[name].args })
      .describe(COMMANDS[name].description),
  )
  return z.strictObject({
    summary: z.string().trim().min(1).max(200),
    commands: z
      .array(z.discriminatedUnion('command', variants as [(typeof variants)[0], ...typeof variants]))
      .min(1)
      .max(COMMANDS_MAX),
  })
}

/** What an answer has to look like, in the form that language models are told such things. */
export const proposalJsonSchema = (names: readonly CommandName[] = COMMAND_NAMES) =>
  z.toJSONSchema(schemaFor(names))

/** Takes anything and returns a proposal, or says what is wrong with it. */
export function readProposal(raw: unknown, names: readonly CommandName[] = COMMAND_NAMES): Proposal {
  const result = schemaFor(names).safeParse(raw)
  if (result.success) return result.data as Proposal
  const { path, message } = result.error.issues[0]!
  const index = path[0] === 'commands' && typeof path[1] === 'number' ? path[1] : null
  const place = (index === null ? path : path.slice(2)).join('.')
  throw new ProposalError(place ? `${place}: ${message}` : message, index)
}

/** Carries a proposal out. The project it starts from stays as it is, also if something is wrong. */
export function applyProposal(
  project: Project,
  { commands }: Proposal,
  findSound: SoundFinder,
): Project {
  const draft: Draft = { project, names: new Map(), findSound }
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
