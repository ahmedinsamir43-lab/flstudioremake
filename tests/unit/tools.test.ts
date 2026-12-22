import { describe, expect, it } from 'vitest'
import { demos } from '../../src/content/demos'
import { buildProject } from '../../src/content/recipe'
import { emptyRecipe, templates } from '../../src/content/templates'
import { isInKey } from '../../src/core/music'
import { applyProposal, readProposal } from '../../src/core/proposal'
import type { Note, Pattern, Project } from '../../src/core/schema'
import { patternTicks } from '../../src/core/timing'
import { runTool, ToolError, type ToolContext, type ToolId, type ToolOptions } from '../../src/core/tools'
import { findSound } from '../../src/library/catalog'
import { roleOf } from '../../src/library/roles'

const context = (project: Project, seed = 1, trackId = project.tracks[0]?.id ?? null, at = 0): ToolContext => ({
  project,
  pattern: project.patterns[at]!,
  trackId,
  roleOf,
  findSound,
  seed,
})
/** Runs a tool, sends the answer through the same check as any other, and carries it out. */
function run<Id extends ToolId>(id: Id, options: ToolOptions[Id], ctx: ToolContext) {
  const proposal = readProposal(JSON.parse(JSON.stringify(runTool(id, ctx, options))))
  const project = applyProposal(ctx.project, proposal, findSound)
  const pattern = project.patterns.find((p) => p.id === ctx.pattern.id)!
  return { proposal, project, pattern }
}
const everything = [emptyRecipe, ...templates, ...demos].map((recipe) => [recipe.name, buildProject(recipe)] as const)
const song = (name: string) => everything.find(([n]) => n === name)![1]
const lane = (pattern: Pattern, project: Project, name: string): readonly Note[] =>
  pattern.lanes[project.tracks.find((t) => t.name === name)!.id] ?? []
const plain = (notes: readonly Note[]) =>
  notes
    .map(({ start, duration, pitch, velocity, repeat, chance }) => [start, duration, pitch, velocity, repeat, chance])
    .sort((a, b) => a[0]! - b[0]! || a[2]! - b[2]!)

describe('every tool, on every template and every demo', () => {
  const jobs: { [Id in ToolId]: ToolOptions[Id][] } = {
    fill: [{ beats: 1 }, { beats: 2 }, { beats: 4 }],
    variation: [
      { amount: 1, scope: 'all' },
      { amount: 3, scope: 'all' },
    ],
    humanize: [{ amount: 3, scope: 'all' }],
    bassline: [{ rhythm: 'eighths' }, { rhythm: 'long' }],
  }
  const cases = everything.filter(([, p]) => p.patterns.some((q) => Object.values(q.lanes).some((l) => l.length)))

  it.each(cases)('%s', (_name, project) => {
    for (const at of project.patterns.keys()) {
      for (const [id, options] of Object.entries(jobs) as [ToolId, ToolOptions[ToolId][]][]) {
        for (const option of options) {
          for (let seed = 0; seed < 6; seed++) {
            const ctx = context(project, seed, null, at)
            const before = structuredClone(project)
            const { pattern, proposal } = run(id, option, ctx)
            // The song it starts from is not touched, and the same dice fall the same way.
            expect(project).toEqual(before)
            expect(runTool(id, ctx, option)).toEqual(runTool(id, ctx, option))
            expect(proposal.summary).not.toMatch(/undefined|NaN/)
            const end = patternTicks(pattern, project.timeSignature)
            for (const track of project.tracks) {
              const notes = pattern.lanes[track.id] ?? []
              const places = notes.filter((n) => n.start < end).map((n) => `${n.start} ${n.pitch}`)
              // Nothing plays twice at once, except where the song had that before.
              const own = ctx.pattern.lanes[track.id] ?? []
              const twice = own.length - new Set(own.map((n) => `${n.start} ${n.pitch}`)).size
              expect(places.length - new Set(places).size).toBeLessThanOrEqual(twice)
              // Who was in the key stays in the key.
              if (roleOf(track) === 'melody' && own.every((n) => isInKey(n.pitch, project.key)) && id !== 'humanize') {
                expect(notes.every((n) => isInKey(n.pitch, project.key))).toBe(true)
              }
            }
          }
        }
      }
    }
  })
})

describe('Fill', () => {
  it('only touches the end of the pattern, and only the drums', () => {
    const project = song('Trap')
    const pattern = project.patterns[0]!
    const from = patternTicks(pattern, project.timeSignature) - 960
    for (let seed = 0; seed < 10; seed++) {
      const { pattern: next } = run('fill', { beats: 2 }, context(project, seed))
      for (const track of project.tracks) {
        const [a, b] = [pattern, next].map((p) => p.lanes[track.id] ?? [])
        expect(plain(b!.filter((n) => n.start < from))).toEqual(plain(a!.filter((n) => n.start < from)))
        if (['bass', 'melody', 'other'].includes(roleOf(track))) expect(b).toEqual(a)
      }
      expect(next.lanes).not.toEqual(pattern.lanes)
    }
  })

  it('brings another figure every time', () => {
    const summaries = [0, 1, 2, 3].map((seed) => run('fill', { beats: 4 }, context(song('Trap'), seed)).proposal.summary)
    expect(new Set(summaries).size).toBe(4)
    expect(summaries[0]).toBe('Snare build over the last 4 beats')
  })

  it('says what is missing', () => {
    const project = song('Empty')
    const melodic = { ...project, tracks: project.tracks.filter((t) => ['bass', 'melody'].includes(roleOf(t))) }
    const wanted = new ToolError('A fill needs a snare, a clap or a hi-hat')
    expect(() => run('fill', { beats: 2 }, context(melodic))).toThrow(wanted)
  })
})

describe('Humanize', () => {
  it('moves notes a little, and leaves them what they are', () => {
    const project = song('House')
    const { pattern, proposal } = run('humanize', { amount: 2, scope: 'all' }, context(project))
    expect(proposal.summary).toMatch(/^\d+ notes moved by up to 10 ms$/)
    let moved = 0
    for (const track of project.tracks) {
      const before = project.patterns[0]!.lanes[track.id] ?? []
      const after = pattern.lanes[track.id] ?? []
      expect(after.map((n) => n.id).sort()).toEqual(before.map((n) => n.id).sort())
      for (const note of before) {
        const now = after.find((n) => n.id === note.id)!
        expect(now).toMatchObject({ pitch: note.pitch, repeat: note.repeat, chance: note.chance, duration: note.duration })
        expect(Math.abs(now.start - note.start)).toBeLessThanOrEqual(10)
        expect(Math.abs(now.velocity - note.velocity)).toBeLessThanOrEqual(12)
        if (now.start !== note.start) moved++
      }
    }
    expect(moved).toBeGreaterThan(10)
  })

  it('never carries a note over to the next step, however often it is used', () => {
    let project = song('House')
    for (let seed = 0; seed < 40; seed++) {
      project = run('humanize', { amount: 3, scope: 'all' }, context(project, seed)).project
    }
    const starts = Object.values(project.patterns[0]!.lanes).flat().map((n) => n.start)
    for (const start of starts) expect(Math.abs(start - Math.round(start / 120) * 120)).toBeLessThanOrEqual(42)
  })

  it('works on one track alone', () => {
    const project = song('House')
    const hat = project.tracks.find((t) => t.name === 'Closed Hi-Hat')!
    const { pattern } = run('humanize', { amount: 2, scope: 'track' }, context(project, 3, hat.id))
    for (const track of project.tracks) {
      const [a, b] = [project.patterns[0]!, pattern].map((p) => p.lanes[track.id])
      if (track === hat) expect(b).not.toEqual(a)
      else expect(b).toEqual(a)
    }
  })
})

describe('Variation', () => {
  it('changes more when asked for more, and keeps the first beat', () => {
    const project = song('Trap')
    const changes = ([1, 2, 3] as const).map((amount) => {
      const { pattern, proposal } = run('variation', { amount, scope: 'all' }, context(project, 5))
      for (const track of project.tracks) {
        const first = (p: Pattern) => (p.lanes[track.id] ?? []).filter((n) => n.start === 0).map((n) => n.start)
        expect(first(pattern).length).toBeGreaterThanOrEqual(first(project.patterns[0]!).length)
      }
      return Number(/(\d+) change/.exec(proposal.summary)![1])
    })
    expect(changes[0]).toBeLessThan(changes[1]!)
    expect(changes[1]).toBeLessThan(changes[2]!)
  })

  it('has nothing to say where nothing plays', () => {
    const tried = (scope: 'track' | 'all') => () => run('variation', { amount: 1, scope }, context(song('Empty')))
    expect(tried('track')).toThrow('This track has no notes here yet')
    expect(tried('all')).toThrow('There are no notes in this pattern yet')
  })
})

describe('Bassline', () => {
  /** F minor, D flat, A flat and E flat, half a bar each, and a kick on the beat. */
  const recipe = (tracks: Record<string, { name: string; sound: string }>, parts: Record<string, unknown>) =>
    buildProject({
      id: 'b', name: 'b', hint: '', bpm: 120, key: { root: 5, scale: 'minor' }, tracks,
      patterns: [{ name: 'p', bars: 2, parts: parts as never }],
    })
  const chords = [[0, [0, 3, 7]], [8, [-4, 0, 3]], [16, [3, 7, 10]], [24, [-2, 2, 5]]] as const
  const keys = { name: 'Keys', sound: 'factory.piano.grand' }
  const kick = { name: 'Kick', sound: 'factory.kick.anvil' }
  const bass = { name: 'Bass', sound: 'factory.808.core' }
  const harmony = chords.flatMap(([step, intervals]) => intervals.map((i) => [step, i, 7, 8]))

  it('finds the roots of the chords and starts each one on it', () => {
    const project = recipe({ keys, kick, bass }, { keys: harmony, kick: '8... 8... 8... 8... 8... 8... 8... 8...' })
    for (let seed = 0; seed < 20; seed++) {
      const { pattern, proposal } = run('bassline', { rhythm: 'kick' }, context(project, seed))
      expect(proposal.summary).toBe('F D♭ A♭ E♭, with the kick')
      const notes = lane(pattern, project, 'Bass')
      expect(notes).toHaveLength(8)
      const at = (start: number) => notes.find((n) => n.start === start)!.pitch % 12
      expect([0, 960, 1920, 2880].map(at)).toEqual([5, 1, 8, 3])
      expect(notes.every((n) => n.pitch >= 24 && n.pitch <= 60)).toBe(true)
      expect(notes.every((n) => isInKey(n.pitch, project.key))).toBe(true)
    }
  })

  it('stays at home under a melody without chords', () => {
    const { proposal } = run('bassline', { rhythm: 'long' }, context(song('Trap')))
    expect(proposal.summary).toMatch(/^A\b/)
  })

  it('brings its own track if there is no bass yet', () => {
    const project = recipe({ keys }, { keys: harmony })
    const { project: next, proposal } = run('bassline', { rhythm: 'long' }, context(project))
    expect(proposal.summary).toMatch(/, on a new track$/)
    expect(next.tracks.at(-1)!.name).toBe('Bass')
    expect(lane(next.patterns[0]!, next, 'Bass')).toHaveLength(4)
    expect(() => run('bassline', { rhythm: 'kick' }, context(project))).toThrow('There is no kick to follow')
  })
})
