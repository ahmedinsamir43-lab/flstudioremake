import { describe, expect, it } from 'vitest'
import {
  addPattern,
  addTrack,
  createTrack,
  duplicatePattern,
  duplicateTrack,
  moveTrack,
  removePattern,
  removeTrack,
  setChokeGroup,
  setPatternBars,
  renameTrack,
  setTrackSound,
} from '../../src/core/commands'
import { setDivision, setStep, updateStep } from '../../src/core/steps'
import { isInKey, keyLabel, noteName, pitchLabel, rootNear, SCALES, snapToKey } from '../../src/core/music'
import { bass, drum, drumProject, emptyProject } from './helpers'

const stepsOf = (project: ReturnType<typeof emptyProject>, trackId: string, pattern = 0) =>
  (project.patterns[pattern]!.lanes[trackId] ?? []).map((n) => n.start / 120).sort((a, b) => a - b)

describe('pattern length', () => {
  it('repeats the groove when it grows and hides notes when it shrinks', () => {
    const { project, patternId, trackId } = drumProject([0, 6])
    const long = setPatternBars(project, patternId, 4)
    expect(stepsOf(long, trackId)).toEqual([0, 6, 16, 22, 32, 38, 48, 54])
    const ids = long.patterns[0]!.lanes[trackId]!.map((n) => n.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('brings hidden notes back instead of overwriting them', () => {
    const { project, patternId, trackId } = drumProject([0])
    const two = setStep(setPatternBars(project, patternId, 2), patternId, trackId, 20, {
      velocity: 90,
      pitch: 60,
    })
    const short = setPatternBars(two, patternId, 1)
    const restored = setPatternBars(short, patternId, 2)
    expect(stepsOf(restored, trackId)).toEqual([0, 16, 20])
  })
})

describe('patterns', () => {
  it('duplicates with new ids and a free name, next to the original', () => {
    const { project, patternId, trackId } = drumProject([0, 8])
    const more = addPattern(project).project
    const copy = duplicatePattern(more, patternId)!
    expect(copy.project.patterns.map((p) => p.name)).toEqual(['Pattern 1', 'Pattern 3', 'Pattern 2'])
    expect(stepsOf(copy.project, trackId, 1)).toEqual([0, 8])
    const [a, b] = copy.project.patterns
    expect(a!.lanes[trackId]![0]!.id).not.toBe(b!.lanes[trackId]![0]!.id)
  })

  it('never removes the last pattern', () => {
    const project = emptyProject()
    expect(removePattern(project, project.patterns[0]!.id)).toBe(project)
  })
})

describe('tracks', () => {
  it('gives a second track with the same name a number', () => {
    let project = emptyProject()
    for (let i = 0; i < 3; i++) project = addTrack(project, createTrack(drum('Kick')))
    expect(project.tracks.map((t) => t.name)).toEqual(['Kick', 'Kick 2', 'Kick 3'])
  })

  it('takes its notes and grid along when it is removed', () => {
    const { project, patternId, trackId } = drumProject([0])
    const next = removeTrack(setDivision(project, patternId, trackId, '1/32'), trackId)
    expect(next.tracks).toHaveLength(0)
    expect(next.patterns[0]).toMatchObject({ lanes: {}, divisions: {} })
  })

  it('duplicates with its steps in all patterns, right below', () => {
    const start = drumProject([0, 4])
    let project = addTrack(start.project, createTrack(drum('snare')))
    project = setDivision(project, start.patternId, start.trackId, '1/32')
    project = duplicatePattern(project, start.patternId)!.project
    const { project: next, track } = duplicateTrack(project, start.trackId)!
    expect(next.tracks.map((t) => t.name)).toEqual(['kick', 'kick 2', 'snare'])
    for (const pattern of [0, 1]) {
      expect(stepsOf(next, track.id, pattern)).toEqual([0, 4])
      expect(next.patterns[pattern]!.divisions[track.id]).toBe('1/32')
    }
    const ids = next.patterns.flatMap((p) => Object.values(p.lanes).flat().map((n) => n.id))
    expect(new Set(ids).size).toBe(8)
  })

  it('moves to another place and stops at the ends', () => {
    let project = emptyProject()
    for (const id of ['a', 'b', 'c']) project = addTrack(project, createTrack(drum(id)))
    const names = (p: typeof project) => p.tracks.map((t) => t.name).join('')
    const [a, b] = project.tracks
    expect(names(moveTrack(project, a!.id, 2))).toBe('bca')
    expect(names(moveTrack(project, b!.id, 0))).toBe('bac')
    expect(names(moveTrack(project, b!.id, 99))).toBe('acb')
    expect(moveTrack(project, a!.id, -1)).toBe(project)
  })

  it('sets the choke group and leaves an equal one alone', () => {
    const { project, trackId } = drumProject([])
    const next = setChokeGroup(project, trackId, 'a')
    expect(next.tracks[0]!.chokeGroup).toBe('a')
    expect(setChokeGroup(next, trackId, 'a')).toBe(next)
  })

  it('moves notes to the key when a drum becomes an 808, and back', () => {
    const { project, trackId } = drumProject([0])
    const low = setTrackSound(project, trackId, bass(), drum())
    // Project key is A minor, the 808 sits on C2. The closest A is A1.
    expect(low.patterns[0]!.lanes[trackId]![0]!.pitch).toBe(33)
    expect(low.tracks[0]!.instrument).toMatchObject({ soundId: '808', mono: true })
    const back = setTrackSound(low, trackId, drum('snare'), bass())
    expect(back.patterns[0]!.lanes[trackId]![0]!.pitch).toBe(60)
  })

  it('renames a track whose name only said what the old sound was', () => {
    const { project, trackId } = drumProject([0])
    const kick = { ...drum(), category: 'Kicks' }
    const guitar = { ...bass('Steel Guitar'), category: 'Guitars' }
    const nameAfter = (name: string, next = guitar) =>
      setTrackSound(renameTrack(project, trackId, name), trackId, next, kick).tracks[0]!.name
    expect(nameAfter('Kick')).toBe('Steel Guitar')
    expect(nameAfter('My boom')).toBe('My boom')
    expect(nameAfter('Kick', { ...drum('Felt'), category: 'Kicks', pitched: false })).toBe('Kick')
  })

  it('keeps a bassline when one 808 replaces another', () => {
    const { project, patternId, trackId } = drumProject([0])
    const low = setTrackSound(project, trackId, bass(), drum())
    const played = updateStep(low, patternId, trackId, 0, { pitch: 40 })
    const swapped = setTrackSound(played, trackId, bass('dirty'), bass())
    expect(swapped.patterns[0]!.lanes[trackId]![0]!.pitch).toBe(40)
  })
})

describe('music theory', () => {
  const aMinor = { root: 9, scale: 'minor' } as const
  it('knows what is in key', () => {
    expect([57, 59, 60, 62, 64, 65, 67].every((p) => isInKey(p, aMinor))).toBe(true)
    expect(isInKey(58, aMinor)).toBe(false)
    expect(snapToKey(58, aMinor)).toBe(57)
    expect(snapToKey(60, aMinor)).toBe(60)
  })
  it('finds the closest root', () => {
    expect(rootNear(36, aMinor)).toBe(33)
    expect(rootNear(36, { root: 2, scale: 'minor' })).toBe(38)
    expect(pitchLabel(33, aMinor)).toBe('A1')
    expect(pitchLabel(60, aMinor)).toBe('C4')
  })
  it.each([
    [5, 'minor', 'F G A♭ B♭ C D♭ E♭'],
    [5, 'harmonicMinor', 'F G A♭ B♭ C D♭ E'],
    [9, 'harmonicMinor', 'A B C D E F G♯'],
    [2, 'harmonicMinor', 'D E F G A B♭ C♯'],
    [9, 'major', 'A B C♯ D E F♯ G♯'],
    [1, 'minor', 'C♯ D♯ E F♯ G♯ A B'],
    [1, 'major', 'D♭ E♭ F G♭ A♭ B♭ C'],
    [7, 'dorian', 'G A B♭ C D E F'],
    [4, 'phrygian', 'E F G A B C D'],
    [2, 'mixolydian', 'D E F♯ G A B C'],
  ] as const)('spells the notes of %i %s as %s', (root, scale, spelled) => {
    const names = SCALES[scale].intervals.map((i) => noteName(root + i, { root, scale }))
    expect(names.join(' ')).toBe(spelled)
  })
  it('names keys the usual way', () => {
    expect(keyLabel({ root: 3, scale: 'minor' })).toBe('E♭ minor')
    expect(keyLabel({ root: 6, scale: 'major' })).toBe('F♯ major')
    expect(keyLabel({ root: 10, scale: 'minorPentatonic' })).toBe('B♭ minor pentatonic')
  })
})
