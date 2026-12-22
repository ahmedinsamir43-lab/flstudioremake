import { describe, expect, it } from 'vitest'
import { findPattern, updateChannel } from '../../src/core/commands'
import { createNote, putNotes } from '../../src/core/notes'
import type { Project } from '../../src/core/schema'
import { collectClicks, collectHeld, collectNotes, isAudible, playsInPass } from '../../src/core/sequence'
import { setDivision, setStep, updateStep } from '../../src/core/steps'
import { drumProject } from './helpers'

/** Absolute ticks of everything that sounds, collected window by window. */
function play(project: Project, until: number, windowSize: number): number[] {
  const ticks: number[] = []
  for (let from = 0; from < until; from += windowSize) {
    const events = collectNotes(project, project.patterns[0]!, from, Math.min(from + windowSize, until))
    ticks.push(...events.map((e) => from + e.offset))
  }
  return ticks
}

describe('collectNotes', () => {
  it('places steps on the 16th grid and repeats the pattern', () => {
    const { project } = drumProject([0, 4, 15])
    expect(play(project, 1920 * 2, 60)).toEqual([0, 480, 1800, 1920, 2400, 3720])
  })

  it.each([1, 37, 60, 480, 5000])(
    'plays each note exactly once per loop with windows of %d ticks',
    (size) => {
      const { project } = drumProject([0, 3, 7, 11, 15], { swing: 63 })
      const expected = play(project, 1920 * 3, 1920 * 3)
      expect(expected).toHaveLength(15)
      const actual = play(project, 1920 * 3, size)
      expect(actual).toHaveLength(15)
      actual.forEach((tick, i) => expect(tick).toBeCloseTo(expected[i]!, 6))
    },
  )

  it('treats the end of a window as open, so a note on the edge is not doubled', () => {
    const { project } = drumProject([1])
    const pattern = project.patterns[0]!
    expect(collectNotes(project, pattern, 60, 120)).toHaveLength(0)
    expect(collectNotes(project, pattern, 120, 180)).toHaveLength(1)
  })

  it('applies swing to the off-beat only', () => {
    const { project } = drumProject([0, 1, 2, 3], { swing: 75 })
    expect(play(project, 480, 60)).toEqual([0, 180, 240, 420])
  })

  it('keeps notes beyond the end of a shortened pattern silent', () => {
    const { project } = drumProject([0])
    const pattern = project.patterns[0]!
    const [lane] = Object.keys(pattern.lanes)
    const [note] = pattern.lanes[lane!]!
    pattern.lanes[lane!]!.push({ ...note!, id: 'x', start: 2400 })
    expect(play(project, 1920, 60)).toEqual([0])
  })
})

describe('rolls', () => {
  it('splits the length of a note evenly', () => {
    const { project, patternId, trackId } = drumProject([4])
    const rolled = updateStep(project, patternId, trackId, 4, { repeat: 3 })
    expect(play(rolled, 1920, 60)).toEqual([480, 520, 560])
    const parts = collectNotes(rolled, rolled.patterns[0]!, 0, 1920).map((e) => e.part)
    expect(parts).toEqual([0, 1, 2])
  })

  it.each([1, 7, 60, 1920])('are complete across the loop with windows of %d ticks', (size) => {
    const { project, patternId, trackId } = drumProject([15])
    let late = updateStep(project, patternId, trackId, 15, { repeat: 4, shift: 48 })
    late = { ...late, swing: 66 }
    const expected = play(late, 1920 * 2, 1920 * 2)
    expect(expected).toHaveLength(7) // The last hit of the second pass is outside.
    const actual = play(late, 1920 * 2, size)
    actual.forEach((tick, i) => expect(tick).toBeCloseTo(expected[i]!, 6))
    expect(actual).toHaveLength(7)
  })
})

describe('triplets', () => {
  it('ignore the swing that the other lanes follow', () => {
    const { project, patternId, trackId } = drumProject([], { swing: 66 })
    let next = setDivision(project, patternId, trackId, '1/8T')
    for (const cell of [0, 1, 2, 3]) {
      next = setStep(next, patternId, trackId, cell, { velocity: 100, pitch: 60 })
    }
    expect(play(next, 1920, 60)).toEqual([0, 160, 320, 480])
  })
})

describe('chance', () => {
  const pass = (id: string, chance: number, passes = 2000) =>
    Array.from({ length: passes }, (_, i) => playsInPass({ id, chance }, i))

  it.each([10, 35, 50, 90])('plays %d percent of the time', (chance) => {
    for (const id of ['a', 'b7', 'n3kQ']) {
      const share = pass(id, chance).filter(Boolean).length / 20
      expect(Math.abs(share - chance)).toBeLessThan(4)
    }
  })

  it('always plays at 100 and is the same every time it is asked', () => {
    expect(pass('a', 100).every(Boolean)).toBe(true)
    expect(pass('a', 50)).toEqual(pass('a', 50))
    expect(pass('a', 50)).not.toEqual(pass('b', 50))
  })

  it('is not a simple alternation', () => {
    const plays = pass('a', 50)
    const changes = plays.filter((p, i) => i > 0 && p !== plays[i - 1]).length
    expect(Math.abs(changes / 2000 - 0.5)).toBeLessThan(0.05)
  })

  it('decides once for a whole roll', () => {
    const { project, patternId, trackId } = drumProject([0])
    const maybe = updateStep(project, patternId, trackId, 0, { repeat: 4, chance: 50 })
    for (let bar = 0; bar < 40; bar++) {
      const hits = collectNotes(maybe, maybe.patterns[0]!, bar * 1920, (bar + 1) * 1920)
      expect([0, 4]).toContain(hits.length)
    }
  })
})

describe('collectClicks', () => {
  it('accents the first beat of each bar', () => {
    const { project } = drumProject([], { timeSignature: { beats: 3, unit: 4 } })
    const clicks = collectClicks(project, 0, 480 * 4)
    expect(clicks.map((c) => c.accent)).toEqual([true, false, false, true])
    expect(clicks.map((c) => c.offset)).toEqual([0, 480, 960, 1440])
  })
})

describe('isAudible', () => {
  it('follows mute and solo', () => {
    const a = drumProject([])
    const b = drumProject([])
    const project = { ...a.project, tracks: [...a.project.tracks, ...b.project.tracks] }
    const audible = (p: Project) => p.tracks.map((t) => isAudible(p, t))
    expect(audible(project)).toEqual([true, true])
    expect(audible(updateChannel(project, a.trackId, { mute: true }))).toEqual([false, true])
    const solo = updateChannel(project, a.trackId, { solo: true })
    expect(audible(solo)).toEqual([true, false])
    expect(audible(updateChannel(solo, a.trackId, { mute: true }))).toEqual([false, false])
  })
})

describe('length of notes', () => {
  const lengths = (project: Project, patternId: string) =>
    collectNotes(project, findPattern(project, patternId)!, 0, 1920).map((e) => Math.round(e.length))

  it('is handed on, follows swing and is shared by a roll', () => {
    const { project, patternId, trackId } = drumProject([0, 1], { swing: 66 })
    // The first 16th of a pair gets longer, the second shorter.
    expect(lengths(project, patternId)).toEqual([158, 82])
    const rolled = updateStep(project, patternId, trackId, 0, { repeat: 2 })
    expect(lengths(rolled, patternId)).toEqual([79, 79, 82])
  })

  it('lets a start in the middle pick up what is still held', () => {
    const { project, patternId, trackId } = drumProject([])
    const long = createNote({ start: 0, duration: 960, pitch: 60, velocity: 100 })
    const short = createNote({ start: 0, duration: 120, pitch: 64, velocity: 100 })
    const next = putNotes(project, patternId, trackId, [long, short])
    const held = collectHeld(next, findPattern(next, patternId)!, 480)
    expect(held.map((e) => [e.note.id, e.length])).toEqual([[long.id, 480]])
    expect(collectHeld(next, findPattern(next, patternId)!, 0)).toEqual([])
    expect(collectHeld(next, findPattern(next, patternId)!, 960)).toEqual([])
  })
})
