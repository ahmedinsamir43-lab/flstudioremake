import { SCALES } from './music'
import {
  applyProposal,
  ProposalError,
  proposalJsonSchema,
  readProposal,
  toQuarters,
  type CommandName,
  type NoteArgs,
  type Proposal,
  type SoundFinder,
} from './proposal'
import type { MusicalKey, Project, TimeSignature } from './schema'
import { patternTicks, ticksPerBar } from './timing'

/**
 * Where a language model can be plugged in. There is none yet, and the app says
 * nothing about one. This is the contract: what it is told, what it may answer,
 * and what happens with the answer. The connection itself belongs on a server,
 * because a key in the browser is a key for everybody.
 */

/** What an assistant can be asked for, and the commands that this needs. */
export const ASSISTANT_TASKS = {
  beat: {
    purpose: 'Build a beat: tempo, key, sounds, and patterns for drums, bass and melody',
    commands: [
      'setProject',
      'addTrack',
      'setTrack',
      'addEffect',
      'addPattern',
      'setPattern',
      'writeNotes',
    ],
  },
  melody: {
    purpose: 'Write or change melodies, chords and basslines in the key of the song',
    commands: ['addTrack', 'addPattern', 'writeNotes'],
  },
  drums: {
    purpose: 'Write or change drum patterns',
    commands: ['addTrack', 'addPattern', 'writeNotes'],
  },
  arrangement: {
    purpose: 'Turn patterns into a song with parts and transitions',
    commands: ['addPattern', 'writeNotes', 'placePattern', 'addSection'],
  },
} as const satisfies Record<string, { purpose: string; commands: readonly CommandName[] }>
export type AssistantTask = keyof typeof ASSISTANT_TASKS

/** The song in the words of the commands, so that notes can be sent back the way they came. */
export interface ProjectBrief {
  name: string
  bpm: number
  swing: number
  key: MusicalKey & { label: string }
  timeSignature: TimeSignature
  tracks: { id: string; name: string; sound: string; melodic: boolean }[]
  /** Notes by track id. Tracks that are silent are left out. */
  patterns: { id: string; name: string; bars: number; notes: Record<string, NoteArgs[]> }[]
  /** Which pattern plays where. Rows and bars count from 1. */
  song: { row: number; pattern: string; bar: number; bars: number }[]
  sections: { name: string; bar: number; bars: number }[]
}

export function briefOf(project: Project, findSound: SoundFinder): ProjectBrief {
  const { name, bpm, swing, key, timeSignature, tracks, patterns, arrangement } = project
  const bars = (ticks: number) => ticks / ticksPerBar(timeSignature)
  return {
    name,
    bpm,
    swing,
    key: { ...key, label: SCALES[key.scale].label },
    timeSignature,
    tracks: tracks.map(({ id, name, instrument: { soundId } }) => ({
      id,
      name,
      sound: soundId,
      melodic: findSound(soundId)?.pitched ?? false,
    })),
    patterns: patterns.map((pattern) => {
      const end = patternTicks(pattern, timeSignature)
      const lanes = Object.entries(pattern.lanes).map(([trackId, notes]) => {
        const heard = notes.filter((n) => n.start < end).sort((a, b) => a.start - b.start)
        return [
          trackId,
          heard.map(
            ({ start, duration, pitch, velocity, repeat, chance }): NoteArgs => ({
              start: toQuarters(start),
              length: toQuarters(duration),
              pitch,
              velocity,
              ...(repeat > 1 && { repeat }),
              ...(chance < 100 && { chance }),
            }),
          ),
        ] as const
      })
      return {
        id: pattern.id,
        name: pattern.name,
        bars: pattern.bars,
        notes: Object.fromEntries(lanes.filter(([, notes]) => notes.length)),
      }
    }),
    song: arrangement.clips
      .filter((clip) => clip.type === 'pattern')
      .map((clip) => ({
        row: arrangement.rows.findIndex((row) => row.id === clip.rowId) + 1,
        pattern: clip.patternId,
        bar: bars(clip.start) + 1,
        bars: bars(clip.length),
      }))
      .sort((a, b) => a.bar - b.bar || a.row - b.row),
    sections: arrangement.sections.map(({ name, start, length }) => ({
      name,
      bar: bars(start) + 1,
      bars: bars(length),
    })),
  }
}

export interface AssistantRequest {
  task: AssistantTask
  /** Same as in ASSISTANT_TASKS, for the prompt. */
  purpose: string
  /** What the user typed. */
  wish: string
  project: ProjectBrief
  /** What is open on the screen. */
  patternId: string | null
  trackId: string | null
  /** What there is to choose from. */
  sounds: readonly { id: string; name: string; category: string; character: string }[]
  /** JSON Schema of the answer. */
  answer: unknown
  /** What was wrong with the answer before, for another try. */
  correction?: { answer: unknown; problem: string }
}

/** The one thing a connection has to do. What it returns is checked, whatever it is. */
export interface Assistant {
  answer(request: AssistantRequest, signal?: AbortSignal): Promise<unknown>
}

export interface Suggestion {
  proposal: Proposal
  /** What the project would be. Nothing has happened to the real one yet. */
  project: Project
}

/** Asks, checks the answer, and lets the assistant correct itself once. */
export async function ask(
  assistant: Assistant,
  project: Project,
  {
    task,
    wish,
    patternId = null,
    trackId = null,
    sounds = [],
  }: Pick<AssistantRequest, 'task' | 'wish'> &
    Partial<Pick<AssistantRequest, 'patternId' | 'trackId' | 'sounds'>>,
  findSound: SoundFinder,
  signal?: AbortSignal,
): Promise<Suggestion> {
  const { purpose, commands } = ASSISTANT_TASKS[task]
  const request: AssistantRequest = {
    task,
    purpose,
    wish,
    project: briefOf(project, findSound),
    patternId,
    trackId,
    sounds,
    answer: proposalJsonSchema(commands),
  }
  const check = (raw: unknown): Suggestion => {
    const proposal = readProposal(raw, commands)
    return { proposal, project: applyProposal(project, proposal, findSound) }
  }
  const first = await assistant.answer(request, signal)
  try {
    return check(first)
  } catch (error) {
    if (!(error instanceof ProposalError)) throw error
    signal?.throwIfAborted()
    const place = error.command === null ? '' : `Command ${error.command + 1}: `
    const correction = { answer: first, problem: `${place}${error.message}` }
    return check(await assistant.answer({ ...request, correction }, signal))
  }
}
