import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { demos } from '../../src/content/demos'
import { buildProject } from '../../src/content/recipe'
import { emptyRecipe, templates } from '../../src/content/templates'
import { pitchInKey } from '../../src/core/changeKey'
import { updateProject } from '../../src/core/commands'
import { isInKey, SCALES } from '../../src/core/music'
import { SCALE_IDS, type MusicalKey, type Project } from '../../src/core/schema'
import { findMelodyTrack, isPitchedTrack, moveToKey } from '../../src/library/songKey'
import { closeProject, edit, openProject, tryOut, undo, useProject } from '../../src/state/projectStore'

const A_MINOR: MusicalKey = { root: 9, scale: 'minor' }
const recipes = [emptyRecipe, ...templates, ...demos]
const everyKey = Array.from({ length: 12 }, (_, root) =>
  SCALE_IDS.map((scale): MusicalKey => ({ root, scale })),
).flat()
const lanesOf = (project: Project, pitched: boolean) =>
  project.tracks
    .filter((track) => isPitchedTrack(track) === pitched)
    .flatMap((track) => project.patterns.map((pattern) => pattern.lanes[track.id] ?? []))

describe('a note in another key', () => {
  it('keeps its place in the scale', () => {
    // A C E, the chord of A minor, becomes D F sharp A.
    const triad = [57, 60, 64].map((p) => pitchInKey(p, A_MINOR, { root: 2, scale: 'major' }))
    expect(triad).toEqual([62, 66, 69])
    expect(pitchInKey(67, A_MINOR, { root: 9, scale: 'harmonicMinor' })).toBe(68)
  })
  it('takes the short way to the new root', () => {
    expect(pitchInKey(57, A_MINOR, { root: 4, scale: 'minor' })).toBe(52)
    expect(pitchInKey(57, A_MINOR, { root: 0, scale: 'minor' })).toBe(60)
  })
  it('stays outside of the key when it was put there', () => {
    expect(pitchInKey(63, A_MINOR, { root: 11, scale: 'minor' })).toBe(65)
  })
  it('never leaves the keyboard', () => {
    for (const to of everyKey) {
      for (const pitch of [0, 1, 126, 127]) {
        const moved = pitchInKey(pitch, A_MINOR, to)
        expect(moved).toBeGreaterThanOrEqual(0)
        expect(moved).toBeLessThanOrEqual(127)
      }
    }
  })
})

describe.each(recipes.map((r) => [r.name, r] as const))('%s in every key', (_name, recipe) => {
  const project = buildProject(recipe)
  it('has no wrong note, and the same drums', () => {
    for (const key of everyKey) {
      const moved = moveToKey(project, key)
      const wrong = lanesOf(moved, true)
        .flat()
        .filter((n) => !isInKey(n.pitch, key))
      expect(wrong, `${key.root} ${key.scale}`).toEqual([])
      expect(lanesOf(moved, false)).toEqual(lanesOf(project, false))
    }
  })
  it('loses no note on the way to a scale of seven notes', () => {
    const count = (p: Project) => lanesOf(p, true).flat().length
    for (const key of everyKey) {
      if (SCALES[key.scale].intervals.length < 7) continue
      expect(count(moveToKey(project, key))).toBe(count(project))
    }
  })
})

it('chord samples change with the third of the key', () => {
  const house = buildProject(templates.find((t) => t.id === 'house')!)
  const chord = (p: Project) => p.tracks.find((t) => t.name === 'Chord')!.instrument.soundId
  const major = moveToKey(house, { root: 5, scale: 'major' })
  expect(chord(major)).toBe('factory.stab.major')
  expect(chord(moveToKey(major, { root: 5, scale: 'dorian' }))).toBe('factory.stab.minor')
  expect(chord(moveToKey(house, { root: 7, scale: 'phrygian' }))).toBe('factory.stab.minor')
})

it('finds the track for a melody', () => {
  expect(findMelodyTrack(buildProject(emptyRecipe))?.name).toBe('Keys')
  const trap = buildProject(templates[0]!)
  expect(findMelodyTrack(trap)?.name).toBe('Bell')
  expect(findMelodyTrack({ ...trap, tracks: trap.tracks.slice(0, 7) })?.name).toBe('808')
  expect(findMelodyTrack({ ...trap, tracks: trap.tracks.slice(0, 3) })).toBeUndefined()
})

describe('choosing a key', () => {
  const original = buildProject(templates[0]!)
  const project = () => useProject.getState().project!
  const chooseKey = (key: MusicalKey) => tryOut('key', (p) => moveToKey(p, key), 'key')
  beforeEach(() => openProject(original))
  afterEach(closeProject)

  it('does not pile up while keys are tried out', () => {
    const target: MusicalKey = { root: 0, scale: 'minor' }
    for (const root of [2, 7, 11, 4]) chooseKey({ root, scale: 'majorPentatonic' })
    chooseKey(target)
    expect(project()).toEqual(moveToKey(original, target))
    expect(undo()).toBe('key')
    expect(project()).toBe(original)
  })
  it('leaves nothing behind on the way back', () => {
    chooseKey({ root: 2, scale: 'minorPentatonic' })
    chooseKey(original.key)
    expect(project()).toBe(original)
    expect(useProject.getState().past).toHaveLength(0)
  })
  it('starts from the edited song after an edit', () => {
    chooseKey({ root: 2, scale: 'minor' })
    edit('tempo', (p) => updateProject(p, { bpm: 99 }))
    chooseKey({ root: 3, scale: 'minor' })
    expect(project().bpm).toBe(99)
    expect(useProject.getState().past).toHaveLength(3)
  })
})
