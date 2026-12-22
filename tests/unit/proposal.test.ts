import { describe, expect, it, vi } from 'vitest'
import { demos } from '../../src/content/demos'
import { buildProject } from '../../src/content/recipe'
import { emptyRecipe, templates } from '../../src/content/templates'
import { ask, ASSISTANT_TASKS, briefOf, type Assistant } from '../../src/core/assistant'
import { songTicks } from '../../src/core/song'
import {
  applyProposal,
  COMMAND_NAMES,
  ProposalError,
  proposalJsonSchema,
  readProposal,
  type Proposal,
} from '../../src/core/proposal'
import type { Project } from '../../src/core/schema'
import { findSound } from '../../src/library/catalog'

const empty = () => buildProject(emptyRecipe)
const nightShift = () => buildProject(demos[0]!)

/** What an answer to "a dark trap beat with 808s and fast hi-hats" could be. */
const beat = {
  summary: 'Dark trap beat with a rolling hi-hat',
  commands: [
    { command: 'setProject', args: { bpm: 140, key: { root: 5, scale: 'harmonicMinor' } } },
    { command: 'addTrack', args: { as: 'hat', sound: 'factory.hat.needle' } },
    { command: 'addTrack', args: { as: 'low', sound: 'factory.808.scorch', name: 'Sub' } },
    { command: 'setTrack', args: { track: 'hat', gainDb: -8, pan: 0.2 } },
    { command: 'addEffect', args: { track: 'low', effect: 'distortion' } },
    { command: 'addPattern', args: { as: 'verse', name: 'Verse', bars: 2 } },
    {
      command: 'writeNotes',
      args: {
        pattern: 'verse',
        track: 'hat',
        notes: [
          { start: 0, length: 0.25, velocity: 100 },
          { start: 0.5, length: 0.5, velocity: 80, repeat: 3 },
        ],
      },
    },
    {
      command: 'writeNotes',
      args: { pattern: 'verse', track: 'low', notes: [{ start: 1 / 3, length: 1.5, pitch: 29, velocity: 110 }] },
    },
    { command: 'placePattern', args: { pattern: 'verse', bar: 5, bars: 8, row: 2 } },
    { command: 'addSection', args: { name: 'Verse', bar: 5, bars: 8, color: 'brass' } },
  ],
}

const apply = (project: Project, raw: unknown) => applyProposal(project, readProposal(raw), findSound)
const one = (command: string, args: object) => ({ summary: 'x', commands: [{ command, args }] })
/** The error it ends with. */
function failure(project: Project, raw: unknown): ProposalError {
  try {
    apply(project, raw)
  } catch (error) {
    if (error instanceof ProposalError) return error
    throw error
  }
  throw new Error('It went through')
}

describe('a proposal', () => {
  it('builds a beat out of nothing, which can be edited like any other', () => {
    const before = empty()
    const copy = structuredClone(before)
    const project = apply(before, JSON.parse(JSON.stringify(beat)))
    expect(before).toEqual(copy)
    expect(project).toMatchObject({ bpm: 140, key: { root: 5, scale: 'harmonicMinor' } })
    const [hat, low] = project.tracks.slice(-2)
    expect(low!.name).toBe('Sub')
    const channel = (id: string) => project.mixer.find((c) => c.id === id)!
    expect(channel(hat!.channelId)).toMatchObject({ gainDb: -8, pan: 0.2 })
    expect(channel(low!.channelId).effects.map((e) => e.type)).toEqual(['distortion'])
    const verse = project.patterns.at(-1)!
    expect(verse).toMatchObject({ name: 'Verse', bars: 2 })
    expect(verse.lanes[hat!.id]).toMatchObject([
      { start: 0, duration: 120, pitch: 60, repeat: 1 },
      { start: 240, duration: 240, repeat: 3 },
    ])
    // A third of a quarter note is a whole number of ticks again.
    expect(verse.lanes[low!.id]).toMatchObject([{ start: 160, duration: 720, pitch: 29 }])
    expect(project.arrangement.clips).toMatchObject([{ start: 4 * 1920, length: 8 * 1920, patternId: verse.id }])
    expect(project.arrangement.sections).toMatchObject([{ name: 'Verse', start: 4 * 1920 }])
    expect(songTicks(project)).toBe(12 * 1920)
  })

  it('writes into a part of a pattern and leaves the rest', () => {
    const project = nightShift()
    const [pattern, track] = [project.patterns[1]!, project.tracks[0]!]
    const before = pattern.lanes[track.id]!
    const args = { pattern: pattern.id, track: track.id, from: 1, to: 2, notes: [{ start: 1.5, length: 0.25, velocity: 90 }] }
    const after = apply(project, one('writeNotes', args)).patterns[1]!.lanes[track.id]!
    const outside = (notes: typeof before) => notes.filter((n) => n.start < 480 || n.start >= 960)
    expect(outside(after)).toEqual(outside(before))
    expect(after.filter((n) => n.start >= 480 && n.start < 960)).toMatchObject([{ start: 720, velocity: 90 }])
  })

  it('knows a note again that was only moved', () => {
    const project = nightShift()
    const [pattern, track] = [project.patterns[1]!, project.tracks[0]!]
    const note = pattern.lanes[track.id]![0]!
    const moved = { start: 0.01, length: 0.25, velocity: 90, was: note.id }
    const after = apply(project, one('writeNotes', { pattern: pattern.id, track: track.id, notes: [moved, { ...moved, start: 1 }] }))
    const ids = after.patterns[1]!.lanes[track.id]!.map((n) => n.id)
    expect(ids[0]).toBe(note.id)
    // Nobody can be the same note twice.
    expect(ids[1]).not.toBe(note.id)
  })
})

describe('a proposal that is wrong', () => {
  const project = nightShift()
  const [pattern, bell] = [project.patterns[0]!.id, project.tracks.find((t) => t.name === 'Bell')!.id]
  const note = { start: 0, length: 1, pitch: 60, velocity: 100 }

  it.each([
    ['is not one at all', 'a beat', /expected object/i, null],
    ['has no commands', { summary: 'x', commands: [] }, /commands/, null],
    ['uses a command that does not exist', one('deleteEverything', {}), /command/i, 0],
    ['brings arguments nobody asked for', one('setProject', { bpm: 120, volume: 3 }), /volume/, 0],
    ['is too fast', one('setProject', { bpm: 900 }), /bpm/, 0],
    ['invents a sound', one('addTrack', { as: 'a', sound: 'factory.kick.dream' }), /no sound "factory.kick.dream"/, 0],
    ['invents a track', one('writeNotes', { pattern, track: 'nobody', notes: [] }), /no track "nobody"/, 0],
    ['invents a preset', one('addEffect', { track: bell, effect: 'eq', preset: 'Magic' }), /no preset "Magic", only /, 0],
    ['leaves the pattern', one('writeNotes', { pattern, track: bell, notes: [{ ...note, start: 40 }] }), /outside/, 0],
    ['forgets the pitch of a melody', one('writeNotes', { pattern, track: bell, notes: [{ ...note, pitch: undefined }] }), /need a pitch/, 0],
    ['uses a row that is not there', one('placePattern', { pattern, bar: 1, row: 99 }), /only \d+ rows/, 0],
  ])('that %s is refused, with a reason', (_name, raw, message, command) => {
    const error = failure(project, raw)
    expect(error.message).toMatch(message)
    expect(error.command).toBe(command)
  })

  it('names the command, and changes nothing of what came before it', () => {
    const copy = structuredClone(project)
    const commands = [
      { command: 'setProject', args: { bpm: 100 } },
      { command: 'addTrack', args: { as: 'x', sound: 'factory.kick.anvil' } },
      { command: 'addTrack', args: { as: 'x', sound: 'factory.kick.anvil' } },
    ]
    const error = failure(project, { summary: 'x', commands })
    expect(error).toMatchObject({ command: 2, message: 'The name "x" is taken' })
    expect(project).toEqual(copy)
  })
})

describe('what an assistant is told', () => {
  it('is a song that can be sent back note for note', () => {
    for (const recipe of [...templates, ...demos]) {
      const project = buildProject(recipe)
      const brief = briefOf(project, findSound)
      expect(JSON.parse(JSON.stringify(brief))).toEqual(brief)
      const commands: Proposal['commands'] = brief.patterns.flatMap(({ id, notes }) =>
        Object.entries(notes).map(([track, lane]) => ({
          command: 'writeNotes' as const,
          args: { pattern: id, track, notes: lane },
        })),
      )
      if (!commands.length) continue
      const again = apply(project, { summary: 'The same', commands })
      expect(briefOf(again, findSound)).toEqual(brief)
    }
  })

  it('knows the arrangement in bars', () => {
    const { song, sections } = briefOf(nightShift(), findSound)
    expect(song[0]).toMatchObject({ row: 1, bar: 1 })
    expect(sections[0]).toEqual({ name: 'Intro', bar: 1, bars: 4 })
  })

  it('comes with a schema of the answer that has every command in it', () => {
    const schema = JSON.stringify(proposalJsonSchema())
    for (const name of COMMAND_NAMES) expect(schema).toContain(`"const":"${name}"`)
    expect(schema).toContain('Quarter notes after the start of the pattern')
    const drums = JSON.stringify(proposalJsonSchema(ASSISTANT_TASKS.drums.commands))
    expect(drums).not.toContain('"const":"setProject"')
  })
})

describe('asking', () => {
  const says = (...answers: unknown[]) => {
    const answer = vi.fn<Assistant['answer']>()
    for (const one of answers) answer.mockResolvedValueOnce(one)
    return { answer }
  }

  it('hands over the wish and the song, and returns what the song would be', async () => {
    const assistant = says(beatWithoutSong())
    const project = empty()
    const { proposal, project: next } = await ask(assistant, project, { task: 'beat', wish: 'Dark trap' }, findSound)
    expect(proposal.summary).toBe(beat.summary)
    expect(next.bpm).toBe(140)
    expect(project.bpm).not.toBe(140)
    expect(assistant.answer.mock.calls[0]![0]).toMatchObject({ wish: 'Dark trap', project: { bpm: project.bpm } })
  })

  it('gives one chance to correct a mistake, and says what it was', async () => {
    const wrong = one('addTrack', { as: 'a', sound: 'nope' })
    const assistant = says(wrong, beatWithoutSong())
    await ask(assistant, empty(), { task: 'beat', wish: 'x' }, findSound)
    expect(assistant.answer.mock.calls[1]![0].correction).toEqual({
      answer: wrong,
      problem: 'Command 1: There is no sound "nope"',
    })
    await expect(ask(says(wrong, wrong), empty(), { task: 'beat', wish: 'x' }, findSound)).rejects.toThrow(ProposalError)
  })

  it('does not let a drummer change the tempo', async () => {
    const answer = one('setProject', { bpm: 90 })
    await expect(ask(says(answer, answer), empty(), { task: 'drums', wish: 'x' }, findSound)).rejects.toThrow(ProposalError)
  })

  function beatWithoutSong() {
    const wanted: readonly string[] = ASSISTANT_TASKS.beat.commands
    return { ...beat, commands: beat.commands.filter((c) => wanted.includes(c.command)) }
  }
})
