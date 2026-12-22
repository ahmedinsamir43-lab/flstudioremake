import { describe, expect, it } from 'vitest'
import { demos } from '../../src/content/demos'
import { buildProject, chord, readPart } from '../../src/content/recipe'
import { emptyRecipe, templates } from '../../src/content/templates'
import { isInKey } from '../../src/core/music'
import { parseProject } from '../../src/core/migrations'
import { laneGrid } from '../../src/core/grid'
import { patternTicks } from '../../src/core/timing'
import { findSound } from '../../src/library/catalog'

const recipes = [emptyRecipe, ...templates, ...demos]

describe.each(recipes.map((r) => [r.name, r] as const))('%s', (_name, recipe) => {
  const project = buildProject(recipe)

  it('is a valid project', () => {
    expect(parseProject(JSON.parse(JSON.stringify(project)))).toEqual(project)
  })

  it('fills its bars exactly', () => {
    recipe.patterns.forEach((source, i) => {
      for (const part of Object.values(source.parts)) {
        const { grid, length } = readPart(part)
        const pattern = { ...project.patterns[i]!, divisions: { x: grid } }
        if (length !== null) expect(length).toBe(laneGrid(pattern, 'x', project.timeSignature).cells)
      }
    })
    for (const pattern of project.patterns) {
      const end = patternTicks(pattern, project.timeSignature)
      const ends = Object.values(pattern.lanes).flatMap((notes) => notes.map((n) => n.start + n.duration))
      expect(Math.max(0, ...ends)).toBeLessThanOrEqual(end)
    }
  })

  it('plays tonal parts in its own key', () => {
    for (const track of project.tracks) {
      if (!findSound(track.instrument.soundId)?.pitched) continue
      for (const pattern of project.patterns) {
        const wrong = (pattern.lanes[track.id] ?? []).filter((n) => !isInKey(n.pitch, project.key))
        expect(wrong.map((n) => `${track.name} ${pattern.name} ${n.start / 120}:${n.pitch}`)).toEqual([])
      }
    }
  })
})

describe('readPart', () => {
  it('reads force, rolls and chance', () => {
    const { grid, hits, length } = readPart("9.7'' .4?.5'?")
    expect(grid).toBe('1/16')
    expect(length).toBe(7)
    expect(hits.map((h) => [h.step, h.force, h.repeat, h.chance])).toEqual([
      [0, 9, 1, 100],
      [2, 7, 3, 100],
      [4, 4, 1, 50],
      [6, 5, 2, 50],
    ])
  })
  it('holds chords for as long as they say', () => {
    const { hits } = readPart([...chord(8, 4, 6, [0, 7]), [12, 3, 5]])
    expect(hits.map((h) => [h.step, h.interval, h.length])).toEqual([
      [8, 0, 4],
      [8, 7, 4],
      [12, 3, 1],
    ])
  })
  it('refuses what it does not know', () => {
    expect(() => readPart('9..x')).toThrow('Cannot read x')
    expect(() => readPart("'...")).toThrow()
  })
})
