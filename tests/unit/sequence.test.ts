import { describe, expect, it } from 'vitest'
import { updateChannel } from '../../src/core/commands'
import type { Project } from '../../src/core/schema'
import { collectClicks, collectNotes, isAudible } from '../../src/core/sequence'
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
    const hidden = { id: 'x', start: 2400, duration: 120, pitch: 60, velocity: 100 }
    pattern.lanes[lane!]!.push(hidden)
    expect(play(project, 1920, 60)).toEqual([0])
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
