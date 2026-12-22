import { describe, expect, it } from 'vitest'
import { demos } from '../../src/content/demos'
import { buildProject } from '../../src/content/recipe'
import { emptyRecipe } from '../../src/content/templates'
import { songTicks } from '../../src/core/song'
import {
  applyProposal,
  COMMAND_NAMES,
  describeCommands,
  ProposalError,
  readProposal,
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
    expect(hat!.channel).toMatchObject({ gainDb: -8, pan: 0.2 })
    const strip = project.mixer.find((c) => c.id === low!.channelId)!
    expect(strip.effects.map((e) => e.type)).toEqual(['distortion'])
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

describe('the short forms of notes', () => {
  const write = (track: string, notes: unknown, more = {}) =>
    one('writeNotes', { pattern: 'Pattern 1', track, notes, ...more })
  const lane = (project: Project, name: string) =>
    project.patterns[0]!.lanes[project.tracks.find((t) => t.name === name)!.id]!

  it('reads steps, and repeats a line that is shorter than the pattern', () => {
    const longer = apply(empty(), one('setPattern', { pattern: 'Pattern 1', bars: 2 }))
    const notes = lane(apply(longer, write('Kick', '9... ..5.\n....|....')), 'Kick')
    expect(notes.map((n) => [n.start / 120, n.velocity])).toEqual([[0, 127], [6, 71], [16, 127], [22, 71]])
    const part = lane(apply(longer, write('Kick', '1111', { from: 7, to: 8 })), 'Kick')
    expect(part.map((n) => n.start / 120)).toEqual([28, 29, 30, 31])
    expect(lane(apply(longer, write('Kick', '-0-.')), 'Kick')).toEqual([])
  })

  it('reads plain notes, next to those that need more words', () => {
    const roll = { start: 3, length: 1, pitch: 60, velocity: 90, repeat: 4 }
    const project = apply(empty(), write('808', [[0, 1.5, 33, 110], roll]))
    expect(lane(project, '808')).toMatchObject([
      { start: 0, duration: 720, pitch: 33, velocity: 110, repeat: 1 },
      { start: 1440, duration: 480, pitch: 60, velocity: 90, repeat: 4 },
    ])
  })

  it('says what is wrong with them', () => {
    expect(failure(empty(), write('Kick', '9..x')).message).toMatch(/"x" is not a step/)
    expect(failure(empty(), write('Kick', '9...'.repeat(5))).message).toMatch(/20 steps do not fit, there is only room for 16/)
    expect(failure(empty(), write('808', '9...')).message).toMatch(/need a pitch/)
    expect(failure(empty(), write('808', [[0, 1, 33]])).message).toMatch(/notes\.0/)
    expect(failure(empty(), write('808', [[0, 1, 33, 300]])).message).toMatch(/notes\.0\.3.*127/)
  })
})

describe('the names in a proposal', () => {
  it('are those from before the first command, even if the sound and the name change on the way', () => {
    const project = apply(empty(), {
      summary: 'x',
      commands: [
        { command: 'setTrack', args: { track: 'Keys', sound: 'factory.piano.grand' } },
        { command: 'setPattern', args: { pattern: 'Pattern 1', name: 'Verse' } },
        { command: 'writeNotes', args: { pattern: 'Pattern 1', track: 'Keys', notes: [[0, 1, 60, 90]] } },
        { command: 'setTrack', args: { track: 'Grand Piano', gainDb: -9 } },
      ],
    })
    const piano = project.tracks.find((t) => t.name === 'Grand Piano')!
    expect(piano).toMatchObject({ instrument: { soundId: 'factory.piano.grand' }, channel: { gainDb: -9 } })
    expect(project.patterns[0]).toMatchObject({ name: 'Verse', lanes: { [piano.id]: [{ pitch: 60 }] } })
  })

  it('have to be clear', () => {
    const project = empty()
    project.tracks[1]!.name = 'Kick'
    const args = (track: string) => one('setTrack', { track, gainDb: -9 })
    expect(failure(project, args('Kick')).message).toMatch(/more than one track "Kick", use its id/)
    expect(apply(project, args(project.tracks[1]!.id)).tracks[1]!.channel.gainDb).toBe(-9)
  })
})

describe('the description of the commands', () => {
  const text = describeCommands()

  it('has every command in it, and what its values may be', () => {
    for (const name of COMMAND_NAMES) expect(text).toMatch(new RegExp(`^${name} \\{`, 'm'))
    expect(text).toContain('bpm?: number 40 to 240')
    expect(text).toContain('as: string /* a new name that later commands can use for it */')
    expect(text).toContain('[number 0 to 192 /* start */, number more than 0 to 192 /* length */')
    // Every kind of schema is known to it.
    expect(text).not.toMatch(/undefined|null|\[object/)
  })

  it('keeps to itself what is only for our own tools', () => {
    expect(text).not.toContain('was')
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

  it('says everything that is wrong at once', () => {
    const { message, problems } = failure(project, {
      summary: 'x',
      commands: [
        { command: 'setProject', args: { bpm: 900 } },
        { command: 'addTrack', args: { as: 'a' } },
        { command: 'writeNotes', args: { pattern, track: bell, notes: [{ ...note, velocity: 0 }] } },
      ],
    })
    expect(message).toMatch(/^args\.bpm: /)
    expect(problems).toHaveLength(3)
    expect(problems[1]).toMatch(/^Command 2, args\.sound: /)
    expect(problems[2]).toMatch(/^Command 3, args\.notes\.0\.velocity: /)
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
