import { findTrack } from './commands'
import { laneGrid } from './grid'
import { chordsOfKey } from './harmony'
import { noteName, stepInKey } from './music'
import {
  toQuarters,
  type NoteArgs,
  type Proposal,
  type ProposedCommand,
  type SoundFinder,
} from './proposal'
import {
  PPQ,
  REPEAT_MAX,
  TICKS_PER_STEP as STEP,
  type Note,
  type Pattern,
  type Project,
  type Track,
} from './schema'
import { clamp, patternTicks, ticksPerBar } from './timing'

/**
 * Tools that write notes by fixed rules and a dice. There is nothing clever about
 * them, and the app does not claim so. They are pure functions: the same seed
 * gives the same notes. Each one answers with a proposal, just like an assistant.
 */

/** What a track does in a beat. */
export type Role =
  | 'kick'
  | 'snare'
  | 'clap'
  | 'hat'
  | 'open'
  | 'cymbal'
  | 'percussion'
  | 'bass'
  | 'melody'
  | 'other'

export interface ToolContext {
  project: Project
  pattern: Pattern
  /** The track that is chosen. */
  trackId: string | null
  roleOf: (track: Track) => Role
  findSound: SoundFinder
  /** Another number throws the dice again. */
  seed: number
}

/** The tool cannot do anything here, and the message says why. */
export class ToolError extends Error {}

export type Scope = 'track' | 'all'
/** Little, some, a lot. */
export type Amount = 1 | 2 | 3

export interface ToolOptions {
  fill: { beats: 1 | 2 | 4 }
  variation: { amount: Amount; scope: Scope }
  humanize: { amount: Amount; scope: Scope }
  bassline: { rhythm: 'kick' | 'eighths' | 'long' }
}
export type ToolId = keyof ToolOptions

// Dice

/** Mulberry32: small, quick, and the same in every browser. */
function dice(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
  return {
    next,
    /** Whole numbers, both ends included. */
    between: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!,
    chance: (share: number) => next() < share,
  }
}
type Dice = ReturnType<typeof dice>

// Notes

/** Close to 1 and 127, but never beyond. */
const force = (velocity: number) => clamp(Math.round(velocity), 1, 127)

const toArgs = ({ id, start, duration, pitch, velocity, repeat, chance }: Note): NoteArgs => ({
  start: toQuarters(start),
  length: toQuarters(duration),
  pitch,
  velocity,
  ...(repeat > 1 && { repeat }),
  ...(chance < 100 && { chance }),
  ...(id && { was: id }),
})

const writeNotes = (
  pattern: Pattern,
  track: Track,
  notes: readonly NoteArgs[],
  range: { from?: number; to?: number } = {},
): ProposedCommand => ({
  command: 'writeNotes',
  args: { pattern: pattern.id, track: track.id, ...range, notes: [...notes] },
})

/** The notes of a track that are heard, in the order in which they come. */
function heard({ project, pattern }: ToolContext, track: Track): Note[] {
  const end = patternTicks(pattern, project.timeSignature)
  return (pattern.lanes[track.id] ?? [])
    .filter((n) => n.start < end)
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch)
}

/** The tracks a tool works on, with their notes. */
function lanesIn(context: ToolContext, scope: Scope): { track: Track; notes: Note[] }[] {
  const { project, trackId } = context
  const tracks = scope === 'all' ? project.tracks : project.tracks.filter((t) => t.id === trackId)
  const lanes = tracks
    .map((track) => ({ track, notes: heard(context, track) }))
    .filter(({ notes }) => notes.length)
  if (lanes.length) return lanes
  throw new ToolError(
    scope === 'all' ? 'There are no notes in this pattern yet' : 'This track has no notes here yet',
  )
}

const counted = (count: number, thing: string) => `${count} ${thing}${count === 1 ? '' : 's'}`

// Fill

type Hit = [step: number, velocity: number, repeat?: number]
interface Figure {
  name: string
  needs: readonly Role[]
  /** Everything else on the drums falls silent as well. */
  alone: boolean
  play: (steps: number, dice: Dice) => Partial<Record<Role, Hit[]>>
}

const DRUMS: readonly Role[] = ['kick', 'snare', 'clap', 'hat', 'open', 'cymbal', 'percussion']
const range = (length: number) => Array.from({ length }, (_, i) => i)
/** From one force to another over a number of steps. */
const rising = (from: number, to: number, step: number, steps: number) =>
  from + ((to - from) * step) / Math.max(1, steps - 1)

const FIGURES: readonly Figure[] = [
  {
    name: 'Snare build',
    needs: ['snare'],
    alone: true,
    play: (steps, { pick }) => ({
      kick: [[0, 112]],
      // Eighths first, then twice as fast.
      snare: range(steps)
        .filter((s) => s >= steps / 2 || s % 2 === 0)
        .map((s): Hit => [s, rising(58, 120, s, steps), s === steps - 1 ? pick([2, 3]) : 1]),
    }),
  },
  {
    name: 'Broken beat',
    needs: ['kick', 'snare'],
    alone: false,
    play: (steps, { next, between }) => {
      const kick: Hit[] = [[0, 118]]
      const snare: Hit[] = [[steps - 1, 116]]
      for (const s of range(steps).slice(1, -1)) {
        const roll = next()
        if (roll < 0.38) kick.push([s, between(88, 112)])
        else if (roll < 0.76) snare.push([s, between(84, 116)])
      }
      return { kick, snare }
    },
  },
  {
    name: 'Stop and pickup',
    needs: ['snare'],
    alone: true,
    play: (steps, { between }) => {
      const pickup = Math.min(steps - 1, between(2, 3))
      return {
        kick: [[0, 118]],
        snare: range(pickup).map((i): Hit => [steps - pickup + i, rising(86, 120, i, pickup)]),
      }
    },
  },
  {
    name: 'Hi-hat run',
    needs: ['hat'],
    alone: false,
    play: (steps, { pick }) => ({
      open: [],
      hat: range(steps).map((s): Hit => {
        const left = steps - s
        return [s, rising(62, 112, s, steps), left === 1 ? 4 : left <= steps / 2 ? pick([1, 2, 3]) : 1]
      }),
    }),
  },
  {
    name: 'Run down the drums',
    needs: ['snare', 'percussion'],
    alone: true,
    play: (steps, { between }) => {
      const parts: Record<'snare' | 'percussion' | 'kick', Hit[]> = {
        snare: [],
        percussion: [],
        kick: [],
      }
      const order = ['snare', 'percussion', 'kick'] as const
      for (const s of range(steps))
        parts[order[Math.floor((s / steps) * 3)]!].push([s, between(96, 118)])
      return parts
    },
  },
]

function fill(context: ToolContext, { beats }: ToolOptions['fill']): Proposal {
  const { project, pattern, roleOf, seed } = context
  const drums = project.tracks.filter((t) => DRUMS.includes(roleOf(t)))
  /** One that is already in use goes first. A clap is a snare if there is no other. */
  const trackFor = (role: Role): Track | undefined => {
    const all = drums.filter((t) => roleOf(t) === role)
    const found = all.find((t) => heard(context, t).length) ?? all[0]
    return found ?? (role === 'snare' ? trackFor('clap') : undefined)
  }
  const possible = FIGURES.filter(({ needs }) => needs.every(trackFor))
  // One after the other, so that asking again never brings the same one twice in a row.
  const figure = possible[seed % possible.length]
  if (!figure) throw new ToolError('A fill needs a snare, a clap or a hi-hat')

  const end = patternTicks(pattern, project.timeSignature)
  const from = end - Math.min(ticksPerBar(project.timeSignature), beats * PPQ)
  const parts = Object.entries(figure.play((end - from) / STEP, dice(seed))) as [Role, Hit[]][]
  const played = new Map(
    parts.flatMap(([role, hits]) => {
      const track = trackFor(role)
      return track ? [[track.id, hits] as const] : []
    }),
  )
  // Snare and clap hit together, so both make room for either.
  const busy = new Set(parts.flatMap(([role]) => (role === 'snare' ? [role, 'clap'] : [role])))
  const commands = drums
    .filter((t) => figure.alone || played.has(t.id) || busy.has(roleOf(t)))
    .map((track) =>
      writeNotes(
        pattern,
        track,
        (played.get(track.id) ?? []).map(([step, velocity, repeat = 1]) => ({
          start: toQuarters(from + step * STEP),
          length: toQuarters(STEP),
          velocity: force(velocity),
          ...(repeat > 1 && { repeat }),
        })),
        { from: toQuarters(from) },
      ),
    )
  return {
    summary: `${figure.name} over the last ${counted((end - from) / PPQ, 'beat')}`,
    commands,
  }
}

// Humanize

const LOOSE = { 1: 5, 2: 10, 3: 18 } as const
const UNEVEN = { 1: 6, 2: 12, 3: 20 } as const
/** Further off, a note would belong to the next step. */
const REACH = 0.35

function humanize(context: ToolContext, { amount, scope }: ToolOptions['humanize']): Proposal {
  const { project, pattern, roleOf, seed } = context
  const { next } = dice(seed)
  /** From -1 to 1, mostly around the middle, as with hands. */
  const sway = () => next() + next() - 1
  const lanes = lanesIn(context, scope)
  const end = patternTicks(pattern, project.timeSignature)
  let count = 0
  const commands = lanes.map(({ track, notes }) => {
    const { cellTicks } = laneGrid(pattern, track.id, project.timeSignature)
    // The kick carries the beat. If it staggers, everything does.
    const loose = LOOSE[amount] * (roleOf(track) === 'kick' ? 0.4 : 1)
    const moved = notes.map((note) => {
      count++
      const place = Math.round(note.start / cellTicks) * cellTicks
      const off = clamp(note.start - place + sway() * loose, -REACH * cellTicks, REACH * cellTicks)
      return toArgs({
        ...note,
        start: clamp(Math.round(place + off), 0, end - 1),
        velocity: force(note.velocity + sway() * UNEVEN[amount]),
      })
    })
    return writeNotes(pattern, track, moved)
  })
  const milliseconds = Math.round((LOOSE[amount] * 60_000) / project.bpm / PPQ)
  return { summary: `${counted(count, 'note')} moved by up to ${milliseconds} ms`, commands }
}

// Variation

/** Changes one thing about a lane, or returns null if there is nothing it can do. */
type Twist = (notes: readonly Note[], dice: Dice, context: ToolContext) => Note[] | null

/** New notes have no id yet. */
const fresh = (note: Partial<Note> & Pick<Note, 'start' | 'pitch' | 'velocity'>): Note => ({
  id: '',
  duration: STEP,
  repeat: 1,
  chance: 100,
  ...note,
})
/** The first note is what makes a listener recognise a pattern, so it stays. */
const free = (notes: readonly Note[]) => notes.filter((n) => n.start > 0)
const offBeat = (note: Note) => note.start % PPQ !== 0
const replace = (notes: readonly Note[], from: Note, ...to: Note[]) =>
  notes.flatMap((n) => (n === from ? to : [n]))
/** Steps with nothing on them. */
const gaps = (notes: readonly Note[], { project, pattern }: ToolContext) =>
  range(patternTicks(pattern, project.timeSignature) / STEP)
    .map((step) => step * STEP)
    .filter((at) => !notes.some((n) => Math.abs(n.start - at) < STEP / 2))

const roll: Twist = (notes, { pick }) => {
  const plain = notes.filter((n) => n.repeat === 1 && n.duration >= STEP / 2)
  if (!plain.length) return null
  const note = pick(plain)
  return replace(notes, note, { ...note, repeat: Math.min(REPEAT_MAX, pick([2, 2, 3, 4])) })
}
const drop: Twist = (notes, { pick }) => {
  const loose = free(notes).filter(offBeat)
  if (!loose.length || notes.length < 4) return null
  return replace(notes, pick(loose))
}
/** A soft hit right beside a loud one. */
const ghost: Twist = (notes, { pick, between }, context) => {
  const near = gaps(notes, context).filter((at) =>
    notes.some((n) => Math.abs(n.start - at) <= STEP * 1.5),
  )
  if (!near.length) return null
  return [...notes, fresh({ start: pick(near), pitch: notes[0]!.pitch, velocity: between(34, 56) })]
}
const push: Twist = (notes, { pick }, context) => {
  const room = gaps(notes, context)
  const moves = free(notes).flatMap((note) =>
    room.filter((at) => Math.abs(at - note.start) <= STEP * 1.5).map((start) => ({ note, start })),
  )
  if (!moves.length) return null
  const { note, start } = pick(moves)
  return replace(notes, note, { ...note, start })
}
const extra: Twist = (notes, { pick, between }, context) => {
  const room = gaps(notes, context).filter((at) => at % PPQ !== 0)
  if (!room.length) return null
  return [...notes, fresh({ start: pick(room), pitch: notes[0]!.pitch, velocity: between(80, 104) })]
}

/** Notes that start together, in order. */
const chordsIn = (notes: readonly Note[]): Note[][] =>
  [...new Set(notes.map((n) => n.start))]
    .sort((a, b) => a - b)
    .map((start) => notes.filter((n) => n.start === start))
const isFree = (notes: readonly Note[], start: number, pitch: number) =>
  pitch >= 12 && pitch <= 115 && !notes.some((n) => n.start === start && n.pitch === pitch)

const octave: Twist = (notes, { pick }) => {
  const moves = free(notes).flatMap((note) =>
    [12, -12].filter((by) => isFree(notes, note.start, note.pitch + by)).map((by) => ({ note, by })),
  )
  if (!moves.length) return null
  const { note, by } = pick(moves)
  return replace(notes, note, { ...note, pitch: note.pitch + by })
}
const neighbour: Twist = (notes, { pick }, { project }) => {
  const moves = free(notes).flatMap((note) =>
    [-2, -1, 1, 2]
      .map((steps) => stepInKey(note.pitch, steps, project.key))
      .filter((pitch) => isFree(notes, note.start, pitch))
      .map((pitch) => ({ note, pitch })),
  )
  if (!moves.length) return null
  const { note, pitch } = pick(moves)
  return replace(notes, note, { ...note, pitch })
}
/** Two notes in a row change places. */
const swap: Twist = (notes, { pick }) => {
  const line = chordsIn(notes).filter((chord) => chord.length === 1 && chord[0]!.start > 0)
  const pairs = line.flatMap(([a], i) => {
    const b = line[i + 1]?.[0]
    return a && b && a.pitch !== b.pitch ? [[a, b] as const] : []
  })
  if (!pairs.length) return null
  const [a, b] = pick(pairs)
  return notes.map((n) => (n === a ? { ...a, pitch: b.pitch } : n === b ? { ...b, pitch: a.pitch } : n))
}
/** A long note becomes two short ones. */
const split: Twist = (notes, { pick }) => {
  const long = notes.filter((n) => n.repeat === 1 && n.duration >= 2 * STEP)
  if (!long.length) return null
  const note = pick(long)
  const half = Math.max(STEP, Math.round(note.duration / 2 / STEP) * STEP)
  const second = { ...note, id: '', start: note.start + half, duration: note.duration - half }
  if (!isFree(notes, second.start, second.pitch)) return null
  return replace(
    notes,
    note,
    { ...note, duration: half },
    { ...second, velocity: force(note.velocity * 0.88) },
  )
}
/** The lowest note of a chord goes to the top, or the other way round. */
const invert: Twist = (notes, { pick }) => {
  const moves = chordsIn(notes)
    .filter((chord) => chord.length > 1)
    .flatMap((chord) => {
      const sorted = [...chord].sort((a, b) => a.pitch - b.pitch)
      const [low, high] = [sorted[0]!, sorted.at(-1)!]
      return [
        { note: low, pitch: low.pitch + 12 },
        { note: high, pitch: high.pitch - 12 },
      ].filter(({ note, pitch }) => isFree(notes, note.start, pitch))
    })
  if (!moves.length) return null
  const { note, pitch } = pick(moves)
  return replace(notes, note, { ...note, pitch })
}

/** What may happen to a lane. Something that is named twice happens twice as often. */
function twistsFor(role: Role, notes: readonly Note[]): readonly Twist[] {
  switch (role) {
    case 'hat':
      return [roll, roll, drop, ghost]
    case 'kick':
      return [push, extra, drop]
    case 'snare':
    case 'clap':
      return [ghost]
    case 'open':
    case 'cymbal':
      return [push, drop]
    case 'percussion':
      return [push, ghost, drop]
    case 'bass':
      return [octave, split, push]
    case 'melody':
      return chordsIn(notes).some((chord) => chord.length > 1)
        ? [invert, invert, split]
        : [neighbour, neighbour, swap, split, drop]
    case 'other':
      return []
  }
}

const SHARE = { 1: 0.08, 2: 0.2, 3: 0.4 } as const

function variation(context: ToolContext, { amount, scope }: ToolOptions['variation']): Proposal {
  const { pattern, roleOf, seed } = context
  const thrower = dice(seed)
  let count = 0
  const commands = lanesIn(context, scope).flatMap(({ track, notes }) => {
    const twists = twistsFor(roleOf(track), notes)
    if (!twists.length) return []
    let lane: readonly Note[] = notes
    let changes = 0
    const wanted = Math.max(1, Math.round(notes.length * SHARE[amount]))
    for (let tries = 0; tries < wanted * 4 && changes < wanted; tries++) {
      const next = thrower.pick(twists)(lane, thrower, context)
      if (!next) continue
      lane = next
      changes++
    }
    count += changes
    return changes ? [writeNotes(pattern, track, lane.map(toArgs))] : []
  })
  if (!commands.length) {
    throw new ToolError(
      scope === 'all'
        ? 'There is nothing here that could be varied'
        : 'This track has nothing that could be varied',
    )
  }
  return {
    summary: `${counted(count, 'change')} on ${counted(commands.length, 'track')}`,
    commands,
  }
}

// Bassline

/** Pitch class of the chord that fits best to what sounds in each stretch. Null where nothing does. */
function rootsOf(
  context: ToolContext,
  tracks: readonly Track[],
): { start: number; end: number; root: number }[] {
  const { project, pattern, roleOf } = context
  const lanes = tracks.filter((t) => roleOf(t) === 'melody').map((t) => heard(context, t))
  const chords = lanes.flatMap((lane) =>
    chordsIn(lane)
      .filter((c) => c.length > 1)
      .flat(),
  )
  // Chords say more about the harmony than a melody on top of them.
  const notes = chords.length ? chords : lanes.flat()
  const end = patternTicks(pattern, project.timeSignature)
  const bar = ticksPerBar(project.timeSignature)
  const size = bar % (2 * PPQ) === 0 && bar / 2 >= PPQ ? bar / 2 : bar
  const candidates = chordsOfKey(project.key)
  const found: { start: number; end: number; root: number }[] = []
  for (let start = 0; start < end; start += size) {
    const sounding = notes
      .map((n) => ({
        ...n,
        share: Math.min(n.start + n.duration, start + size) - Math.max(n.start, start),
      }))
      .filter((n) => n.share > 0)
    // The lowest note of a chord is likely its root. In a melody it says nothing.
    const lowest = chords.length ? Math.min(...sounding.map((n) => n.pitch)) : null
    const scores = candidates.map(({ root, intervals }) => {
      // Where it is a close call, the home chord wins, and one with a plain fifth.
      const likely = (root === project.key.root ? 0.15 : 0) + (intervals[2] === 7 ? 0.25 : 0)
      return sounding.reduce((sum, { pitch, share }) => {
        const interval = (((pitch - root) % 12) + 12) % 12
        const fits = intervals.some((i) => i % 12 === interval) ? 1 : -0.7
        return sum + share * (fits + likely + (pitch === lowest && interval === 0 ? 0.6 : 0))
      }, 0)
    })
    const last = found.at(-1)
    const root = sounding.length
      ? candidates[scores.indexOf(Math.max(...scores))]!.root
      : (last?.root ?? project.key.root)
    if (last?.root === root) last.end = start + size
    else found.push({ start, end: start + size, root })
  }
  return found
}

/** A track without a bass gets this one. */
const BASS_SOUND = 'factory.808.core'

function bassline(context: ToolContext, { rhythm }: ToolOptions['bassline']): Proposal {
  const { project, pattern, roleOf, findSound, trackId, seed } = context
  const { chance, pick } = dice(seed)
  const isBass = (t: Track | undefined) => t !== undefined && roleOf(t) === 'bass'
  const chosen = findTrack(project, trackId)
  const track = isBass(chosen) ? chosen : project.tracks.find(isBass)
  const sound = findSound(track?.instrument.soundId ?? BASS_SOUND)
  if (!sound) throw new ToolError('The sound of the bass is missing')

  const others = project.tracks.filter((t) => t !== track)
  const roots = rootsOf(context, others)
  const kicks = [
    ...new Set(
      others.filter((t) => roleOf(t) === 'kick').flatMap((t) => heard(context, t).map((n) => n.start)),
    ),
  ].sort((a, b) => a - b)
  if (rhythm === 'kick' && !kicks.length) {
    throw new ToolError('There is no kick to follow in this pattern. Choose another rhythm')
  }
  const end = patternTicks(pattern, project.timeSignature)
  const onsets =
    rhythm === 'kick'
      ? kicks
      : rhythm === 'eighths'
        ? range(end / (2 * STEP)).map((i) => i * 2 * STEP)
        : roots.map((r) => r.start)

  /** In the octave that suits the sound. */
  const pitchOf = (root: number) => {
    const up = (((root - sound.rootPitch) % 12) + 12) % 12
    return sound.rootPitch + (up > 6 ? up - 12 : up)
  }
  const notes = onsets.map((start, i): NoteArgs => {
    const index = roots.findLastIndex((r) => r.start <= start + STEP / 2)
    const chord = roots[index]!
    const root = pitchOf(chord.root)
    const until = Math.min(onsets[i + 1] ?? end, chord.end > start ? chord.end : end)
    const isFirst = i === 0 || onsets[i - 1]! < chord.start
    const ahead = roots[index + 1]
    const isLast = ahead !== undefined && (onsets[i + 1] ?? end) >= ahead.start
    let pitch = root
    if (rhythm !== 'long' && !isFirst) {
      // A step towards the next chord, or a jump, but the chord always starts on its root.
      if (isLast && chance(0.45)) pitch = stepInKey(pitchOf(ahead.root), pick([1, -1]), project.key)
      else if (chance(0.22)) pitch = root + 12
    }
    const length = Math.max(STEP / 2, until - start)
    return {
      start: toQuarters(start),
      // With a little air, so that the same note twice is heard twice.
      length: toQuarters(
        rhythm === 'eighths' ? Math.round(length * 0.85) : Math.max(STEP / 2, length - STEP / 4),
      ),
      pitch: clamp(pitch, 0, 127),
      velocity: isFirst ? 112 : start % PPQ === 0 ? 102 : 92,
    }
  })
  const names = roots.map((r) => noteName(r.root, project.key))
  const shown = names.length > 6 ? `${names.slice(0, 6).join(' ')} …` : names.join(' ')
  const summary = `${shown}${rhythm === 'kick' ? ', with the kick' : ''}`
  if (track) return { summary, commands: [writeNotes(pattern, track, notes)] }
  return {
    summary: `${summary}, on a new track`,
    commands: [
      { command: 'addTrack', args: { as: 'new bass', sound: BASS_SOUND, name: 'Bass' } },
      { command: 'writeNotes', args: { pattern: pattern.id, track: 'new bass', notes } },
    ],
  }
}

const TOOLS: { [Id in ToolId]: (context: ToolContext, options: ToolOptions[Id]) => Proposal } = {
  fill,
  variation,
  humanize,
  bassline,
}

export const runTool = <Id extends ToolId>(
  id: Id,
  context: ToolContext,
  options: ToolOptions[Id],
): Proposal => TOOLS[id](context, options)
