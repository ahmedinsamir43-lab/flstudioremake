import { describe, expect, it } from 'vitest'
import { demos } from '../../src/content/demos'
import { buildProject } from '../../src/content/recipe'
import { emptyRecipe, templates } from '../../src/content/templates'
import { briefOf, describeProblem, describeTask, readAnswer } from '../../src/core/assistant'
import { applyProposal, ProposalError, readProposal, type Proposal } from '../../src/core/proposal'
import type { Project } from '../../src/core/schema'
import { factorySounds, findSound } from '../../src/library/catalog'

const nightShift = () => buildProject(demos[0]!)
const task = (project: Project, wish = 'Make it darker', patternId = project.patterns[0]!.id) =>
  describeTask({ wish, project, patternId, trackId: project.tracks[0]!.id, sounds: factorySounds, findSound })

describe('the song in words', () => {
  it('can be sent back note for note', () => {
    for (const recipe of [...templates, ...demos]) {
      const project = buildProject(recipe)
      const brief = briefOf(project, findSound)
      expect(JSON.parse(JSON.stringify(brief))).toEqual(brief)
      const commands: Proposal['commands'] = brief.patterns.flatMap(({ pattern, notes }) =>
        Object.entries(notes).map(([track, lane]) => ({
          command: 'writeNotes' as const,
          args: { pattern, track, notes: lane },
        })),
      )
      const again = applyProposal(project, readProposal({ summary: 'The same', commands }), findSound)
      expect(briefOf(again, findSound)).toEqual(brief)
      const plain = ({ patterns }: Project) =>
        patterns.map(({ lanes }) =>
          Object.entries(lanes).map(([track, notes]) => [
            track,
            notes.map(({ start, pitch, velocity, repeat, chance }) => [start, pitch, velocity, repeat, chance]),
          ]),
        )
      expect(plain(again)).toEqual(plain(project))
    }
  })

  it('writes drums as steps, unless they are more than hits on the grid', () => {
    const { patterns } = briefOf(nightShift(), findSound)
    const verse = patterns.find((p) => p.pattern === 'Verse')!
    expect(verse.notes['Kick']).toMatch(/^([.1-9]{4} ?){8}$/)
    expect(verse.notes['Closed Hi-Hat']).toContainEqual(expect.objectContaining({ repeat: 2 }))
    expect(verse.notes['808']).toContainEqual([0, 0.25, 41, 127])
  })

  it('uses ids where names are not enough', () => {
    const project = nightShift()
    project.tracks[1]!.name = project.tracks[0]!.name
    const { tracks } = briefOf(project, findSound)
    expect(tracks.slice(0, 2).map((t) => t.track)).toEqual(project.tracks.slice(0, 2).map((t) => t.id))
    expect(tracks[2]!.track).toBe(project.tracks[2]!.name)
  })

  it('knows the arrangement in bars', () => {
    const { song, sections } = briefOf(nightShift(), findSound)
    expect(song[0]).toEqual({ row: 1, pattern: 'Intro', bar: 1, bars: 4 })
    expect(sections[0]).toEqual({ name: 'Intro', bar: 1, bars: 4 })
  })
})

describe('the task for the chat', () => {
  it('has everything in it that a chat needs which has never heard of this app', () => {
    const text = task(nightShift(), '  Mach es dunkler  ')
    expect(text).toContain('# What the user wants\nMach es dunkler\n')
    expect(text).toContain('146 BPM')
    expect(text).toContain('F harmonic minor (root 5, scale harmonicMinor: F G A♭ B♭ C D♭ E)')
    expect(text).toContain('Open pattern: Intro. Chosen track: Kick')
    for (const { id } of factorySounds) expect(text).toContain(id)
    expect(text).toContain('reverb: Room, Plate')
    expect(text).not.toMatch(/undefined|\[object|NaN/)
  })

  it('says when there is nothing yet', () => {
    const text = task(buildProject(emptyRecipe))
    expect(text).toContain('Open pattern: Pattern 1, empty')
    expect(text).toContain('Arrangement:\nnone\nSections: none')
  })

  it('has an example that would work', () => {
    const example = /```json\n(.*)\n```/.exec(task(buildProject(emptyRecipe)))![1]!
    const project = applyProposal(buildProject(emptyRecipe), readAnswer(example), findSound)
    expect(Object.values(project.patterns[0]!.lanes)[0]!.length).toBeGreaterThan(2)
  })

  it('stays short enough for a free chat, however long the song is', () => {
    const project = nightShift()
    const [, verse] = project.patterns
    const copies = Array.from({ length: 40 }, (_, i) => ({ ...verse!, id: `p${i}`, name: `Part ${i + 1}` }))
    const text = task({ ...project, patterns: [...project.patterns, ...copies] }, 'More', 'p39')
    expect(text.length).toBeLessThan(40_000)
    const line = (name: string) => text.split('\n').find((l) => l.startsWith(`{"pattern":"${name}"`))!
    // The open one is always told in full.
    expect(line('Part 40')).toContain('"notes":{')
    expect(line('Part 39')).toMatch(/"plays":\[.*its notes are left out/)
  })
})

describe('the answer of the chat', () => {
  const answer: Proposal = {
    summary: 'Slower “and” darker',
    commands: [{ command: 'setProject', args: { bpm: 120 } }],
  }
  const json = JSON.stringify(answer)

  it.each([
    ['alone', json],
    ['in a code block', `\`\`\`json\n${json}\n\`\`\``],
    ['with talk around it', `Here you go {hope you like it}\n\n\`\`\`json\n${json}\n\`\`\`\nWant more {drums}?`],
    ['with talk around it and no code block', `Klar, hier ist er:\n${json}\nViel Spaß!`],
    ['written nicely, with commas too many', JSON.stringify(answer, null, 2).replace(/([}\]"\d])\n/g, '$1,\n')],
    ['with the word of the copy button before it', `json\nCopy code\n${json}`],
  ])('is found %s', (_name, text) => {
    expect(readAnswer(text)).toEqual(answer)
  })

  it('is found with round quotes', () => {
    const round = '{“summary”: “Darker”, “commands”: [{“command”: “setProject”, “args”: {“bpm”: 120}}]}'
    expect(readAnswer(round)).toMatchObject({ summary: 'Darker', commands: answer.commands })
  })

  it.each([
    ['is only talk', 'I am sorry, I cannot make music', /no notes in this text/],
    ['is something else', '{"tracks":[1,2,3]}', /not valid|not the/],
    ['was cut off', `\`\`\`json\n${json.slice(0, -4)}`, /stops in the middle/],
    ['is the task itself', task(nightShift()), /still the task/],
    ['has a wrong value', json.replace('120', '900'), /bpm/],
  ])('that %s is refused, with a reason', (_name, text, message) => {
    const read = () => readAnswer(text)
    expect(read).toThrow(ProposalError)
    expect(read).toThrow(message)
  })

  it('that is wrong gets a reply with everything that has to be put right', () => {
    const reply = describeProblem(new ProposalError('There is no sound "x"', 2))
    expect(reply).toContain('- Command 3: There is no sound "x"\n')
    const several = describeProblem(new ProposalError('bpm: too fast', 0, ['Command 1, bpm: too fast', 'Command 4, bars: too long']))
    expect(several).toContain('- Command 1, bpm: too fast\n- Command 4, bars: too long\n')
  })
})
