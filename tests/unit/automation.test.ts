import { describe, expect, it } from 'vitest'
import { moveClips, putClips, resizeClips, splitClips, updateRow } from '../../src/core/arrangement'
import {
  automationAt,
  createAutomationClip,
  curveAt,
  hasKnob,
  insertPoint,
  knobOf,
  placeIn,
  removePoint,
  retarget,
  setPoint,
  settingOf,
  targetLabel,
  targetsOf,
  valueIn,
  withAutomation,
} from '../../src/core/automation'
import { addTrack, createTrack, updateProject } from '../../src/core/commands'
import { createEffect } from '../../src/core/effects'
import { faderLevel, faderPlace } from '../../src/core/gain'
import { parseProject } from '../../src/core/migrations'
import { findChannel, findEffect, insertEffect, MASTER, removeChannel, removeEffect } from '../../src/core/mixer'
import type { AutomationClip, AutomationPoint, AutomationTarget, Project } from '../../src/core/schema'
import { songTicks } from '../../src/core/song'
import { drum, emptyProject } from './helpers'

const BAR = 1920
const point = (at: number, value: number, bend = 0): AutomationPoint => ({ at, value, bend })

/** One channel with a filter, and a clip of four bars that moves one of its knobs. */
function setup(param = 'pan', points = [point(0, -1), point(4 * BAR, 1)], start = 0) {
  let project = addTrack(emptyProject(), createTrack(drum()))
  const channelId = project.tracks[0]!.channelId
  const filter = createEffect('filter')
  project = insertEffect(project, channelId, filter)
  const returnId = project.mixer.find((c) => c.kind === 'return')!.id
  const target: AutomationTarget = {
    channelId,
    effectId: param === 'cutoff' ? filter.id : null,
    param: param === 'send' ? returnId : param,
  }
  const rowId = project.arrangement.rows[0]!.id
  const clip = { ...createAutomationClip(project, target, rowId, start, 4 * BAR), points }
  return { project: putClips(project, [clip]), channelId, filter, returnId, target, clip, rowId }
}
const clipsOf = (project: Project) =>
  project.arrangement.clips.filter((c): c is AutomationClip => c.type === 'automation')

describe('the place of a knob', () => {
  it('and its value are two ways to say the same', () => {
    const { project, target } = setup('cutoff')
    const cutoff = knobOf(project, target)!
    expect(placeIn(cutoff, cutoff.min)).toBe(0)
    expect(placeIn(cutoff, cutoff.max)).toBe(1)
    expect(valueIn(cutoff, placeIn(cutoff, 1000))).toBeCloseTo(1000, -1)
    for (const db of [-60, -24, -6, 0, 6]) expect(faderLevel(faderPlace(db))).toBeCloseTo(db)
  })

  it('stays on the way of the knob', () => {
    const { project, target } = setup()
    const pan = knobOf(project, target)!
    expect(valueIn(pan, 3)).toBe(1)
    expect(valueIn(pan, -3)).toBe(-1)
  })
})

describe('a curve', () => {
  const { project, target } = setup()
  const pan = knobOf(project, target)!

  it('goes straight from point to point and stays where it ends', () => {
    const points = [point(100, -1), point(200, 1)]
    expect([0, 100, 125, 150, 200, 900].map((at) => curveAt(pan, points, at))).toEqual([0, 0, 0.25, 0.5, 1, 1])
  })

  it('jumps where two points share a tick', () => {
    const points = [point(0, 0), point(100, 0), point(100, 1)]
    expect(curveAt(pan, points, 99)).toBeCloseTo(0.5)
    expect(curveAt(pan, points, 100)).toBe(1)
  })

  it('bulges upwards with a bend above zero, whether it rises or falls', () => {
    for (const [from, to] of [
      [-1, 1],
      [1, -1],
    ] as const) {
      const at = (bend: number) => curveAt(pan, [point(0, from, bend), point(100, to)], 50)
      expect(at(0.5)).toBeGreaterThan(0.6)
      expect(at(-0.5)).toBeLessThan(0.4)
      expect(at(0.5) + at(-0.5)).toBeCloseTo(1)
    }
  })

  it('passes every octave of a cutoff in the same time', () => {
    const { project, target } = setup('cutoff', [point(0, 200), point(4 * BAR, 3200)])
    expect([0, 1, 2, 3, 4].map((bar) => Math.round(automationAt(project, target, bar * BAR)!))).toEqual([
      200, 400, 800, 1600, 3200,
    ])
  })
})

describe('in the song', () => {
  it('a knob stands where the mixer has it until the first clip, and stays where a clip ends', () => {
    const { project, target } = setup('pan', [point(0, -1), point(4 * BAR, 1)], BAR)
    expect(automationAt(project, target, BAR - 1)).toBeNull()
    expect(automationAt(project, target, BAR)).toBe(-1)
    expect(automationAt(project, target, 3 * BAR)).toBeCloseTo(0)
    expect(automationAt(project, target, 40 * BAR)).toBe(1)
  })

  it('the clip that started last has the word', () => {
    const { project, target } = setup()
    const other = project.arrangement.rows[1]!.id
    const second = { ...createAutomationClip(project, target, other, BAR, BAR), points: [point(0, 0.5)] }
    const both = putClips(project, [second])
    expect(automationAt(both, target, BAR - 1)).toBeLessThan(-0.4)
    expect(automationAt(both, target, BAR)).toBeCloseTo(0.5)
    expect(automationAt(both, target, 9 * BAR)).toBeCloseTo(0.5)
  })

  it('a muted row does not move anything', () => {
    const { project, target, rowId } = setup()
    expect(automationAt(updateRow(project, rowId, { mute: true }), target, BAR)).toBeNull()
  })

  it('all kinds of knobs are set, and nothing else is touched', () => {
    for (const [param, value] of [
      ['gainDb', -12],
      ['pan', 0.5],
      ['send', -20],
      ['cutoff', 900],
    ] as const) {
      const { project, target, channelId } = setup(param, [point(0, value)])
      const moved = withAutomation(project, BAR)
      expect(settingOf(moved, target)).toBeCloseTo(value)
      expect(moved.tracks).toBe(project.tracks)
      expect(findChannel(moved, channelId)!.output).toBe(findChannel(project, channelId)!.output)
    }
    const { project } = setup()
    const target = { channelId: MASTER, effectId: null, param: 'gainDb' }
    const clip = createAutomationClip(project, target, project.arrangement.rows[1]!.id, 0, BAR)
    const quiet = putClips(project, [{ ...clip, points: [point(0, -9)] }])
    expect(withAutomation(quiet, 0).master.gainDb).toBeCloseTo(-9)
  })

  it('a send that opens later is there from the start', () => {
    const { project, channelId, returnId } = setup('send', [point(0, 0)], 2 * BAR)
    expect(findChannel(project, channelId)!.sends).toEqual({})
    expect(findChannel(withAutomation(project, 0), channelId)!.sends).toEqual({ [returnId]: -60 })
  })

  it('a project without curves stays the same object', () => {
    const project = emptyProject()
    expect(withAutomation(project, 5)).toBe(project)
  })

  it('a curve does not make the song longer', () => {
    expect(songTicks(setup().project)).toBe(0)
  })
})

describe('a clip', () => {
  it('begins as a flat line where the knob stands', () => {
    const { project, target } = setup('gainDb')
    const clip = createAutomationClip(project, target, 'r', 0, BAR)
    expect(clip.points.map((p) => p.value)).toEqual([0, 0])
  })

  it('keeps its curve when it is cut and opened again', () => {
    const { project, target, clip } = setup()
    const ids = new Set([clip.id])
    const before = automationAt(project, target, 3 * BAR)
    const cut = resizeClips(project, ids, 'start', 2 * BAR)
    expect(clipsOf(cut)[0]).toMatchObject({ start: 2 * BAR, length: 2 * BAR, offset: 2 * BAR })
    expect(automationAt(cut, target, 3 * BAR)).toBe(before)
    expect(resizeClips(cut, ids, 'start', -2 * BAR).arrangement).toEqual(project.arrangement)
    const longer = resizeClips(project, ids, 'end', BAR)
    expect(automationAt(longer, target, 3 * BAR)).toBe(before)
    expect(automationAt(longer, target, 5 * BAR)).toBe(1)
  })

  it('reaches further to the left than its first point', () => {
    const { project, target, clip } = setup('pan', [point(0, -1), point(4 * BAR, 1)], 2 * BAR)
    const longer = resizeClips(project, new Set([clip.id]), 'start', -BAR)
    expect(clipsOf(longer)[0]).toMatchObject({ start: BAR, offset: -BAR })
    expect(automationAt(longer, target, BAR)).toBe(-1)
    expect(automationAt(longer, target, 4 * BAR)).toBeCloseTo(0)
    expect(parseProject(JSON.parse(JSON.stringify(longer)))).toEqual(longer)
  })

  it('sounds the same in two parts, and moves with its curve', () => {
    const { project, target, clip } = setup()
    const values = (p: Project, by = 0) =>
      [0, 1, 2, 3].map((bar) => automationAt(p, target, (bar + by) * BAR + 7))
    const split = splitClips(project, new Set([clip.id]), 1.5 * BAR)
    expect(clipsOf(split)).toHaveLength(2)
    expect(values(split)).toEqual(values(project))
    const moved = moveClips(project, new Set([clip.id]), BAR, 0)
    expect(values(moved, 1)).toEqual(values(project))
  })

  it('stretches with the bars', () => {
    const { project, target } = setup()
    const waltz = updateProject(project, { timeSignature: { beats: 3, unit: 4 } })
    expect(automationAt(waltz, target, 3 * 1440)).toBeCloseTo(automationAt(project, target, 3 * BAR)!)
  })

  it('goes with the knob that it moves', () => {
    const { project, channelId, filter } = setup('cutoff', [point(0, 500)])
    expect(clipsOf(removeEffect(project, channelId, filter.id))).toEqual([])
    const send = setup('send', [point(0, -10)])
    expect(clipsOf(removeChannel(send.project, send.returnId))).toEqual([])
    const pan = setup()
    expect(clipsOf(removeEffect(pan.project, pan.channelId, pan.filter.id))).toHaveLength(1)
  })

  it('without a knob is dropped when a file is opened', () => {
    const { project, clip } = setup()
    expect(hasKnob(project, clip)).toBe(true)
    const lost = { ...clip, target: { ...clip.target, param: 'nothing' } }
    const broken = { ...project, arrangement: { ...project.arrangement, clips: [lost] } }
    expect(clipsOf(parseProject(JSON.parse(JSON.stringify(broken))))).toEqual([])
  })
})

describe('points', () => {
  it('are put on the line and change nothing', () => {
    const { project, target, clip } = setup()
    const more = insertPoint(project, clip.id, BAR)
    expect(clipsOf(more)[0]!.points.map((p) => p.value)).toEqual([-1, -0.5, 1])
    for (const bar of [0.5, 1, 2]) {
      expect(automationAt(more, target, bar * BAR)).toBeCloseTo(automationAt(project, target, bar * BAR)!)
    }
  })

  it('do not pass each other and keep to the knob', () => {
    const { project, clip } = setup()
    const three = insertPoint(project, clip.id, BAR)
    const point = (p: Project) => clipsOf(p)[0]!.points[1]!
    expect(point(setPoint(three, clip.id, 1, { at: 99 * BAR, value: 7 }))).toMatchObject({ at: 4 * BAR, value: 1 })
    expect(point(setPoint(three, clip.id, 1, { at: -5, bend: -3 }))).toMatchObject({ at: 0, bend: -1 })
  })

  it('can go until one is left', () => {
    const { project, clip } = setup()
    const one = removePoint(project, clip.id, 0)
    expect(clipsOf(one)[0]!.points).toHaveLength(1)
    expect(removePoint(one, clip.id, 0)).toBe(one)
  })
})

describe('targets', () => {
  it('are the knobs that can move, by name', () => {
    const { project, channelId } = setup()
    const labels = targetsOf(project, channelId).map((t) => t.label)
    expect(labels.slice(0, 4)).toEqual(['Volume', 'Pan', 'Send: Reverb', 'Send: Delay'])
    expect(labels).toContain('Filter: Cutoff')
    expect(targetsOf(project, MASTER).map((t) => t.label)).toEqual(['Volume'])
    for (const { target } of targetsOf(project, channelId)) expect(knobOf(project, target)).not.toBeNull()
  })

  it('say what a clip does', () => {
    expect(targetLabel(setup('gainDb').project, setup('gainDb').target)).toBe('Missing knob')
    const names = ['gainDb', 'send', 'cutoff'].map((param) => {
      const { project, target } = setup(param, [point(0, 500)])
      return targetLabel(project, target)
    })
    expect(names).toEqual(['kick volume', 'kick to Reverb', 'kick filter cutoff'])
  })

  it('can be changed, and the curve keeps its shape', () => {
    const { project, clip, channelId } = setup('pan', [point(0, -1), point(BAR, 0), point(2 * BAR, 1)])
    const volume = retarget(project, clip.id, { channelId, effectId: null, param: 'gainDb' })
    const values = clipsOf(volume)[0]!.points.map((p) => p.value)
    expect(values[0]).toBe(-60)
    expect(faderPlace(values[1]!)).toBeCloseTo(0.5, 2)
    expect(values[2]).toBe(6)
  })

  it('switch on what would not be heard otherwise', () => {
    const { project, clip, channelId } = setup()
    const eq = createEffect('eq')
    const target = { channelId, effectId: eq.id, param: 'highCut' }
    expect(eq.params.highCutOn).toBe(0)
    const next = retarget(insertEffect(project, channelId, eq), clip.id, target)
    expect(findEffect(next, channelId, eq.id)!.params).toMatchObject({ highCutOn: 1 })
    expect(clipsOf(next)[0]!.target).toEqual(target)
  })
})
