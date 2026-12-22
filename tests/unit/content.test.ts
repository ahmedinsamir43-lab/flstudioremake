import { describe, expect, it } from 'vitest'
import { demos } from '../../src/content/demos'
import { buildProject } from '../../src/content/recipe'
import { emptyRecipe, templates } from '../../src/content/templates'
import { isInKey } from '../../src/core/music'
import { parseProject } from '../../src/core/migrations'
import { patternTicks } from '../../src/core/timing'
import { findSound } from '../../src/library/catalog'

const recipes = [emptyRecipe, ...templates, ...demos]

describe.each(recipes.map((r) => [r.name, r] as const))('%s', (_name, recipe) => {
  const project = buildProject(recipe)

  it('is a valid project', () => {
    expect(parseProject(JSON.parse(JSON.stringify(project)))).toEqual(project)
  })

  it('fills its bars exactly', () => {
    for (const pattern of recipe.patterns) {
      for (const part of Object.values(pattern.parts)) {
        if (typeof part === 'string') {
          expect(part.replaceAll(' ', '')).toHaveLength(pattern.bars * 16)
        }
      }
    }
    for (const pattern of project.patterns) {
      const end = patternTicks(pattern, project.timeSignature)
      const starts = Object.values(pattern.lanes).flatMap((notes) => notes.map((n) => n.start))
      expect(Math.max(0, ...starts)).toBeLessThan(end)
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
