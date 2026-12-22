import { EFFECT_PRESETS, EFFECT_TYPES } from './effects'
import { keyLabel, noteName, SCALES } from './music'
import {
  describeCommands,
  ProposalError,
  readProposal,
  toQuarters,
  writeSteps,
  type NoteArgs,
  type PlainNote,
  type Proposal,
  type SoundFinder,
} from './proposal'
import type { MusicalKey, Project, TimeSignature } from './schema'
import { clipLength } from './song'
import { patternTicks, ticksPerBar } from './timing'

/**
 * A language model writes music here without the app ever talking to one. The app
 * puts a task into words, the user takes it to any AI chat they already have and
 * brings the answer back. So there is no key, no server and no bill, and nothing
 * leaves the browser that the user did not carry out themselves. The answer is
 * text from a stranger: readAnswer and applyProposal check all of it.
 */

/** The song in the words of the commands, so that notes can be sent back the way they came. */
export interface ProjectBrief {
  name: string
  bpm: number
  swing: number
  key: MusicalKey
  timeSignature: TimeSignature
  /** `track` and `pattern` are what the commands call them: the name, or the id if a name is there twice. */
  tracks: {
    track: string
    sound: string
    plays: 'drum' | 'melody'
    gainDb: number
    effects: string[]
  }[]
  /** Tracks that are silent in a pattern are left out. Drums on the grid are steps. */
  patterns: { pattern: string; bars: number; notes: Record<string, string | (PlainNote | NoteArgs)[]> }[]
  /** What plays where. Rows and bars count from 1. Recordings and curves are only there to be left alone. */
  song: {
    row: number
    pattern?: string
    other?: 'recording' | 'automation'
    bar: number
    bars: number
  }[]
  sections: { name: string; bar: number; bars: number }[]
}

/** What the commands can call each of them, by id. */
function namesOf(all: readonly { id: string; name: string }[]): Map<string, string> {
  const isAlone = (name: string) => all.filter((one) => one.name === name).length === 1
  return new Map(all.map(({ id, name }) => [id, isAlone(name) ? name : id]))
}

/** Exact to a fraction of a tick, without the endless digits of a third. */
const round = (quarters: number) => Math.round(quarters * 1e4) / 1e4

export function briefOf(project: Project, findSound: SoundFinder): ProjectBrief {
  const { name, bpm, swing, key, timeSignature, tracks, patterns, arrangement, mixer } = project
  const bars = (ticks: number) => ticks / ticksPerBar(timeSignature)
  const drums = new Set(tracks.filter((t) => !findSound(t.instrument.soundId)?.pitched).map((t) => t.id))
  const trackNames = namesOf(tracks)
  const patternNames = namesOf(patterns)
  return {
    name,
    bpm,
    swing,
    key,
    timeSignature,
    tracks: tracks.map(({ id, channelId, channel: { gainDb }, instrument: { soundId } }) => {
      const channel = mixer.find((c) => c.id === channelId)
      return {
        track: trackNames.get(id)!,
        sound: soundId,
        plays: drums.has(id) ? 'drum' : 'melody',
        gainDb: Math.round(gainDb * 10) / 10,
        effects: channel?.effects.map((effect) => effect.type) ?? [],
      }
    }),
    patterns: patterns.map((pattern) => {
      const end = patternTicks(pattern, timeSignature)
      const lanes = Object.entries(pattern.lanes).map(([trackId, notes]) => {
        const heard = notes.filter((n) => n.start < end).sort((a, b) => a.start - b.start)
        const steps = drums.has(trackId) && heard.length ? writeSteps(heard, end) : null
        return [
          trackNames.get(trackId),
          steps ??
            heard.map((note): PlainNote | NoteArgs => {
              const { pitch, velocity, repeat, chance } = note
              const start = round(toQuarters(note.start))
              const length = round(toQuarters(note.duration))
              if (repeat === 1 && chance === 100) return [start, length, pitch, velocity]
              return {
                start,
                length,
                pitch,
                velocity,
                ...(repeat > 1 && { repeat }),
                ...(chance < 100 && { chance }),
              }
            }),
        ] as const
      })
      return {
        pattern: patternNames.get(pattern.id)!,
        bars: pattern.bars,
        notes: Object.fromEntries(lanes.filter(([track, notes]) => track !== undefined && notes.length)),
      }
    }),
    song: arrangement.clips
      .map((clip) => ({
        row: arrangement.rows.findIndex((row) => row.id === clip.rowId) + 1,
        ...(clip.type === 'pattern'
          ? { pattern: patternNames.get(clip.patternId)! }
          : { other: clip.type === 'audio' ? ('recording' as const) : ('automation' as const) }),
        bar: round(bars(clip.start)) + 1,
        bars: round(bars(clipLength(project, clip))),
      }))
      .sort((a, b) => a.bar - b.bar || a.row - b.row),
    sections: arrangement.sections.map(({ name, start, length }) => ({
      name,
      bar: bars(start) + 1,
      bars: bars(length),
    })),
  }
}

export interface Task {
  /** What the user typed. */
  wish: string
  project: Project
  /** What is open on the screen. */
  patternId: string | null
  trackId: string | null
  /** What there is to choose from. */
  sounds: readonly { id: string; name: string; category: string; character: string }[]
  findSound: SoundFinder
}

/** Free chats forget the beginning of a text that is much longer than this. */
const NOTES_BUDGET = 16_000

/** The patterns, the open one first in line if there is not enough room for the notes of all. */
function describePatterns(brief: ProjectBrief, open: number): string {
  const full = brief.patterns.map((pattern) => JSON.stringify(pattern))
  let room = NOTES_BUDGET - (full[open]?.length ?? 0)
  return brief.patterns
    .map((pattern, index) => {
      if (index === open) return full[index]
      room -= full[index]!.length
      if (room >= 0) return full[index]
      const { notes, ...rest } = pattern
      return `${JSON.stringify({ ...rest, plays: Object.keys(notes) })} (its notes are left out here, so do not rewrite them)`
    })
    .join('\n')
}

const OPENING = 'You write music for BEATFORGE, a beat maker in the browser.'

/** Everything a chat needs to know that has never heard of this app. */
export function describeTask({ wish, project, patternId, trackId, sounds, findSound }: Task): string {
  const brief = briefOf(project, findSound)
  const { key, timeSignature } = project
  const bar = round(toQuarters(ticksPerBar(timeSignature)))
  const open = project.patterns.findIndex((p) => p.id === patternId)
  const pattern = brief.patterns[open]
  const track = brief.tracks[project.tracks.findIndex((t) => t.id === trackId)]
  const scale = SCALES[key.scale].intervals.map((i) => noteName(key.root + i, key)).join(' ')
  const categories = [...new Set(sounds.map((sound) => sound.category))]
  const lines = (all: readonly unknown[]) => all.map((one) => JSON.stringify(one)).join('\n') || 'none'

  return `${OPENING} You cannot send audio. You answer with commands, and the app turns them into tracks and notes that the user can hear and edit.

# What the user wants
${wish.trim()}

# How to answer
Answer with exactly one JSON code block and no other text:
\`\`\`json
{"summary":"One sentence for the user, in their language","commands":[{"command":"writeNotes","args":{"pattern":"Pattern 1","track":"Kick","notes":"9... ..7. 8... ...."}}]}
\`\`\`
The JSON has to be valid and complete. No comments, no "..." for parts left out. Keep it compact, with one command on each line.

# Commands
Each line is a command with its args. They are carried out in order.
${describeCommands()}

# Notes
- Times are in quarter notes from the start of the pattern: 1 is a beat, 0.5 an 8th, 0.25 a 16th, ${bar} a whole bar.
- Drums: use a string of steps, one character for each 16th. 1 to 9 is how hard it hits, . is silence, spaces do not count. A string that is shorter than the pattern repeats, so one bar is enough if all bars are alike.
- Melodies and bass: use [start, length, pitch, velocity], like [0,0.5,60,100]. Never use a string of steps for them.
- Risers, impacts, transitions, textures and crashes are long sounds. They need one hit, not many.
- For a roll on a drum, use an object like {"start":3.5,"length":0.5,"velocity":80,"repeat":4}. A writeNotes with "from" and "to" replaces only that part, so a roll can follow a string of steps.
- writeNotes replaces what the track plays in that pattern. "notes": [] makes it silent.

# What makes it good
- Use the tracks that are there. If a sound does not fit, give the track another one with setTrack. Add a track only for something that is missing.
- If the open pattern is empty, write into it. If it is not and the user wants something new, add a pattern. If the user wants a change, change only what they asked for.
- Write 2 or 4 bars, with something different at the end of the last one. Vary the velocities, so it does not sound like a machine.
- Stay in the key. Basses play between 28 and 48, and mostly the root of the chord, together with the kick. Chords have 3 or 4 notes with the same start.
- Give every track that you add a gainDb with setTrack. A kick is at about -3, basses at -5, snares at -6, hi-hats and melodies between -8 and -12.
- A pattern holds all tracks at once. A song is made of several patterns, one after the other in the same row of the arrangement. A pattern pushes away what is in its place, so do not put one over a recording or an automation. For an intro or a break, add a pattern with fewer tracks. Leave the arrangement alone unless the user wants a song.
- Leave setProject out unless the user asks for a tempo, a key or a style that needs another one.

# The song now
Tempo ${brief.bpm} BPM, swing ${brief.swing} percent, ${keyLabel(key)} (root ${key.root}, scale ${key.scale}: ${scale}), ${timeSignature.beats}/${timeSignature.unit}
Open pattern: ${pattern?.pattern ?? 'none'}${pattern && !Object.keys(pattern.notes).length ? ', empty' : ''}. Chosen track: ${track?.track ?? 'none'}
Tracks:
${lines(brief.tracks)}
Patterns, with the notes of each track:
${describePatterns(brief, open)}
Arrangement:
${lines(brief.song)}
Sections: ${brief.sections.length ? JSON.stringify(brief.sections) : 'none'}

# Sounds to choose from
${categories
  .map(
    (category) =>
      `${category}: ${sounds
        .filter((sound) => sound.category === category)
        .map(({ id, name, character }) => `${id} (${[name, character].filter(Boolean).join(', ')})`)
        .join('; ')}`,
  )
  .join('\n')}

# Effects and their presets
${EFFECT_TYPES.map((type) => `${type}: ${EFFECT_PRESETS[type].map((preset) => preset.name).join(', ')}`).join('\n')}
`
}

const withoutLastCommas = (text: string) => text.replace(/,(\s*[}\]])/g, '$1')
/** Chats are not always as strict as JSON is. Round quotes may also be meant, inside of a sentence. */
const REPAIRS: readonly ((text: string) => string)[] = [
  (text) => text,
  (text) => withoutLastCommas(text.replace(/\u00a0/g, ' ')),
  (text) => withoutLastCommas(text.replace(/\u00a0/g, ' ').replace(/[“”„]/g, '"')),
]

function parse(text: string): unknown {
  for (const repair of REPAIRS) {
    try {
      const found: unknown = JSON.parse(repair(text))
      if (typeof found === 'object' && found !== null && 'commands' in found) return found
    } catch {
      // The next one may be readable.
    }
  }
  return undefined
}

/** Finds the proposal in what was copied out of a chat, whatever else is around it. */
export function readAnswer(text: string): Proposal {
  // The clipboard still holds the task. It has an example in it that would even work.
  if (text.includes(OPENING)) {
    throw new ProposalError(
      'This is still the task. Send it to the chat first, then copy its answer',
      null,
      [],
    )
  }
  const first = text.indexOf('{')
  if (first < 0)
    throw new ProposalError(
      'There are no notes in this text. Copy the whole answer of the chat',
      null,
      [],
    )
  const blocks = [...text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((match) => match[1]!)
  for (const candidate of [...blocks, text.slice(first, text.lastIndexOf('}') + 1)]) {
    const found = parse(candidate)
    if (found !== undefined) return readProposal(found)
  }
  const count = (mark: string) => text.split(mark).length
  throw new ProposalError(
    count('{') > count('}')
      ? 'The answer stops in the middle. Ask the chat to write it again, a little shorter'
      : 'The answer is not valid JSON',
  )
}

/** What to tell the chat when its answer could not be used. It still knows the task. */
export const describeProblem = ({ command, problems }: ProposalError): string => {
  const place = command === null || problems.length > 1 ? '' : `Command ${command + 1}: `
  return `BEATFORGE could not use this answer:
${problems.map((problem) => `- ${place}${problem}`).join('\n')}
Send the whole answer again with this put right, as one JSON code block and no other text.`
}
