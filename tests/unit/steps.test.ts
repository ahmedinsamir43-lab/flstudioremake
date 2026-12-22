import { describe, expect, it } from 'vitest'
import { addTrack, createTrack, duplicatePattern, setPatternBars } from '../../src/core/commands'
import { laneGrid } from '../../src/core/grid'
import type { Project } from '../../src/core/schema'
import {
  addFreeHit,
  clearStep,
  copyLane,
  hasOffGridNotes,
  notesAtStep,
  pasteLane,
  quantizeLane,
  setDivision,
  setStep,
  updateStep,
} from '../../src/core/steps'
import { drum, drumProject, emptyProject } from './helpers'

const HIT = { velocity: 100, pitch: 60 }
const startsOf = (project: Project, trackId: string, pattern = 0) =>
  (project.patterns[pattern]!.lanes[trackId] ?? []).map((n) => n.start).sort((a, b) => a - b)

describe('steps', () => {
  it('places, updates and clears a hit', () => {
    const { project, patternId, trackId } = drumProject([4])
    const louder = updateStep(project, patternId, trackId, 4, { velocity: 127 })
    expect(notesAtStep(louder, patternId, trackId, 4)[0]?.velocity).toBe(127)
    expect(startsOf(louder, trackId)).toEqual([480])
    expect(startsOf(clearStep(louder, patternId, trackId, 4), trackId)).toEqual([])
  })

  it('returns the same project when nothing changes, so history stays clean', () => {
    const { project, patternId, trackId } = drumProject([4])
    expect(setStep(project, patternId, trackId, 4, HIT)).toBe(project)
    expect(clearStep(project, patternId, trackId, 5)).toBe(project)
    expect(setStep(project, patternId, trackId, 16, HIT)).toBe(project)
    expect(updateStep(project, patternId, 'nope', 4, { velocity: 1 })).toBe(project)
    expect(updateStep(project, patternId, trackId, 4, { repeat: 1, chance: 100, shift: 0 })).toBe(
      project,
    )
  })

  it('does not touch the project it was given', () => {
    const { project, patternId, trackId } = drumProject([0])
    const before = JSON.stringify(project)
    setStep(project, patternId, trackId, 1, { velocity: 500, pitch: 60 })
    expect(JSON.stringify(project)).toBe(before)
  })

  it('keeps every value in its range', () => {
    const { project, patternId, trackId } = drumProject([1])
    const wild = { velocity: 500, pitch: 300, repeat: 99, chance: 0, shift: 1000 }
    const [note] = notesAtStep(updateStep(project, patternId, trackId, 1, wild), patternId, trackId, 1)
    expect(note).toMatchObject({ velocity: 127, pitch: 127, repeat: 8, chance: 1, start: 168 })
  })
})

describe('timing of a step', () => {
  it('moves a hit off the grid and back, and it stays on its step', () => {
    const { project, patternId, trackId } = drumProject([4])
    const early = updateStep(project, patternId, trackId, 4, { shift: -30 })
    expect(startsOf(early, trackId)).toEqual([450])
    expect(notesAtStep(early, patternId, trackId, 4)).toHaveLength(1)
    // The value counts from the grid line, not from where the hit is now.
    expect(startsOf(updateStep(early, patternId, trackId, 4, { shift: -10 }), trackId)).toEqual([470])
    expect(startsOf(updateStep(early, patternId, trackId, 4, { shift: 0 }), trackId)).toEqual([480])
  })

  it('cannot move the first hit in front of the pattern', () => {
    const { project, patternId, trackId } = drumProject([0])
    expect(updateStep(project, patternId, trackId, 0, { shift: -30 })).toBe(project)
  })
})

describe('grids', () => {
  it('count the cells of a bar', () => {
    const { project, trackId } = drumProject([])
    const cells = (division: '1/16' | '1/32' | '1/8T' | '1/16T', beats: number, unit: 4 | 8) => {
      const pattern = { ...project.patterns[0]!, divisions: { [trackId]: division } }
      return laneGrid(pattern, trackId, { beats, unit } as Project['timeSignature']).cells
    }
    expect([cells('1/16', 4, 4), cells('1/32', 4, 4)]).toEqual([16, 32])
    expect([cells('1/8T', 4, 4), cells('1/16T', 4, 4)]).toEqual([12, 24])
    // No room for eighth triplets in an eighth pulse, so the finer grid shows them.
    expect(cells('1/8T', 7, 8)).toBe(21)
  })

  it('change without moving a note', () => {
    const { project, patternId, trackId } = drumProject([0, 1, 2, 3])
    const fine = setDivision(project, patternId, trackId, '1/32')
    expect(startsOf(fine, trackId)).toEqual([0, 120, 240, 360])
    expect(notesAtStep(fine, patternId, trackId, 6)[0]?.start).toBe(360)
    expect(setDivision(fine, patternId, trackId, '1/32')).toBe(fine)
  })

  it('place new hits on their own lines, as long as a cell', () => {
    const { project, patternId, trackId } = drumProject([])
    let next = setDivision(project, patternId, trackId, '1/16T')
    next = setStep(next, patternId, trackId, 5, HIT)
    expect(next.patterns[0]!.lanes[trackId]![0]).toMatchObject({ start: 400, duration: 80 })
  })

  it('edit all notes that share a coarse cell', () => {
    const { project, patternId, trackId } = drumProject([])
    let next = setDivision(project, patternId, trackId, '1/32')
    for (const step of [2, 3]) next = setStep(next, patternId, trackId, step, HIT)
    next = setDivision(next, patternId, trackId, '1/16')
    // 180 is right between two lines and goes to the later one.
    expect(notesAtStep(next, patternId, trackId, 1).map((n) => n.start)).toEqual([120])
    expect(notesAtStep(next, patternId, trackId, 2).map((n) => n.start)).toEqual([180])
    const free = addFreeHit(next, patternId, trackId, 130, HIT)
    const quiet = updateStep(free, patternId, trackId, 1, { velocity: 20 })
    expect(notesAtStep(quiet, patternId, trackId, 1).map((n) => n.velocity)).toEqual([20, 20])
    expect(startsOf(clearStep(quiet, patternId, trackId, 1), trackId)).toEqual([180])
  })
})

describe('quantize', () => {
  it('moves hits to the closest line of the lane', () => {
    const { project, patternId, trackId } = drumProject([])
    let next = project
    for (const start of [7, 110, 260]) next = addFreeHit(next, patternId, trackId, start, HIT)
    expect(hasOffGridNotes(next, next.patterns[0]!, trackId)).toBe(true)
    const straight = quantizeLane(next, patternId, trackId)
    expect(startsOf(straight, trackId)).toEqual([0, 120, 240])
    expect(quantizeLane(straight, patternId, trackId)).toBe(straight)
    const triplets = quantizeLane(setDivision(next, patternId, trackId, '1/8T'), patternId, trackId)
    expect(startsOf(triplets, trackId)).toEqual([0, 160, 320])
  })

  it('wraps a hit just before the end to the first beat and keeps the louder one', () => {
    const { project, patternId, trackId } = drumProject([0])
    let next = addFreeHit(project, patternId, trackId, 1910, { velocity: 120, pitch: 60 })
    next = addFreeHit(next, patternId, trackId, 5, { velocity: 90, pitch: 64 })
    const notes = quantizeLane(next, patternId, trackId).patterns[0]!.lanes[trackId]!
    expect(notes.map((n) => [n.start, n.pitch, n.velocity])).toEqual([
      [0, 60, 120],
      [0, 64, 90],
    ])
  })

  it('leaves notes alone that a shorter pattern hides', () => {
    const { project, patternId, trackId } = drumProject([0])
    let next = setPatternBars(project, patternId, 2)
    next = addFreeHit(next, patternId, trackId, 2000, HIT)
    next = addFreeHit(setPatternBars(next, patternId, 1), patternId, trackId, 130, HIT)
    expect(startsOf(quantizeLane(next, patternId, trackId), trackId)).toEqual([0, 120, 1920, 2000])
  })
})

describe('copy and paste', () => {
  it('carries the notes with all their values and the grid to another track', () => {
    const start = drumProject([])
    const target = createTrack(drum('hat'))
    let project = addTrack(start.project, target)
    project = setDivision(project, start.patternId, start.trackId, '1/32')
    project = setStep(project, start.patternId, start.trackId, 3, { ...HIT, repeat: 2, chance: 40 })
    project = setStep(project, start.patternId, target.id, 9, HIT)
    const clip = copyLane(project, start.patternId, start.trackId)!
    const next = pasteLane(project, start.patternId, target.id, clip)
    const lane = next.patterns[0]!.lanes
    expect(lane[target.id]).toHaveLength(1)
    expect(lane[target.id]![0]).toMatchObject({ start: 180, repeat: 2, chance: 40 })
    expect(lane[target.id]![0]!.id).not.toBe(lane[start.trackId]![0]!.id)
    expect(next.patterns[0]!.divisions[target.id]).toBe('1/32')
  })

  it('repeats in a longer pattern and is cut in a shorter one', () => {
    const { project, patternId, trackId } = drumProject([0, 12])
    const copy = duplicatePattern(project, patternId)!
    const long = setPatternBars(copy.project, copy.pattern.id, 2)
    const clip = copyLane(long, patternId, trackId)!
    const pasted = pasteLane(long, copy.pattern.id, trackId, clip)
    expect(startsOf(pasted, trackId, 1)).toEqual([0, 1440, 1920, 3360])
    const wide = { ...clip, length: 3840, notes: [{ ...clip.notes[0]!, start: 2000 }] }
    expect(startsOf(pasteLane(project, patternId, trackId, wide), trackId)).toEqual([])
  })

  it('can set one pitch for all notes', () => {
    const { project, patternId, trackId } = drumProject([0, 4])
    const next = pasteLane(project, patternId, trackId, copyLane(project, patternId, trackId)!, 36)
    expect(next.patterns[0]!.lanes[trackId]!.map((n) => n.pitch)).toEqual([36, 36])
  })

  it('has nothing to copy from an unknown pattern', () => {
    expect(copyLane(emptyProject(), 'nope', 'x')).toBeNull()
  })
})
