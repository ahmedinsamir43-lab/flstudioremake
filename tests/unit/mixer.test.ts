import { describe, expect, it } from 'vitest'
import { createAudioClip, putClips, removeClips, removeRow } from '../../src/core/arrangement'
import { addTrack, createTrack, duplicateTrack, removeTrack } from '../../src/core/commands'
import {
  createEffect,
  delaySeconds,
  EFFECT_PRESETS,
  EFFECT_TYPES,
  initialParams,
  presetOf,
  specsOf,
} from '../../src/core/effects'
import { applyKit, kitFromProject, projectFromKit } from '../../src/core/kits'
import { parseProject } from '../../src/core/migrations'
import {
  addChannel,
  applyEffectPreset,
  assignTrack,
  canDuck,
  channelLabel,
  duckUnder,
  effectsOf,
  findChannel,
  inOrderOfFlow,
  insertEffect,
  MASTER,
  moveEffect,
  openPaths,
  removeChannel,
  repairMixer,
  routeChannel,
  setEffectKey,
  setEffectParams,
  setSend,
  stripOrder,
  updateMixerChannel,
} from '../../src/core/mixer'
import { effectSchema, type MixerChannel, type Project } from '../../src/core/schema'
import { bass, drum, emptyProject } from './helpers'

function setup(names = ['kick', 'snare', 'pad']) {
  let project = emptyProject()
  for (const name of names)
    project = addTrack(project, createTrack(name === 'pad' ? bass(name) : drum(name)))
  const id = (label: string) => project.mixer.find((c) => channelLabel(project, c.id) === label)!.id
  return { project, id }
}
const group = (project: Project) => {
  const { project: next, channel } = addChannel(project, 'group')!
  return { next, id: channel.id }
}
const labels = (project: Project, channels: readonly MixerChannel[]) =>
  channels.map((c) => channelLabel(project, c.id))

describe('channels', () => {
  it('come and go with their tracks', () => {
    const { project, id } = setup()
    expect(labels(project, stripOrder(project))).toEqual(['kick', 'snare', 'pad', 'Reverb', 'Delay'])
    const without = removeTrack(project, project.tracks[1]!.id)
    expect(findChannel(without, id('snare'))).toBeUndefined()
    expect(without.mixer).toHaveLength(4)
  })

  it('a copy of a track gets a copy of its channel', () => {
    const { project, id } = setup()
    const loud = insertEffect(
      updateMixerChannel(project, id('kick'), { gainDb: -3 }),
      id('kick'),
      createEffect('eq'),
    )
    const { project: next, track } = duplicateTrack(loud, loud.tracks[0]!.id)!
    const copy = findChannel(next, track.channelId)!
    expect(copy.gainDb).toBe(-3)
    expect(copy.effects.map((e) => e.type)).toEqual(['eq'])
    expect(copy.effects[0]!.id).not.toBe(findChannel(next, id('kick'))!.effects[0]!.id)
  })

  it('tracks can share one, and get one of their own again', () => {
    const { project, id } = setup()
    const [, snare] = project.tracks
    const shared = assignTrack(project, snare!.id, id('kick'))
    expect(channelLabel(shared, id('kick'))).toBe('kick +1')
    expect(findChannel(shared, id('snare'))).toBeUndefined()
    const apart = assignTrack(shared, snare!.id, null)
    expect(labels(apart, stripOrder(apart)).slice(0, 3)).toEqual(['kick', 'snare', 'pad'])
    expect(assignTrack(project, snare!.id, id('Reverb'))).toBe(project)
  })

  it('rows get one with their first recording and give it back untouched', () => {
    const { project } = setup([])
    const [row] = project.arrangement.rows
    const clip = createAudioClip('own.a', 2, row!.id, 0)
    const filled = putClips(project, [clip])
    const { channelId } = filled.arrangement.rows[0]!
    expect(channelLabel(filled, channelId)).toBe('Row 1')
    const emptied = removeClips(filled, new Set([clip.id]))
    expect(emptied.arrangement.rows[0]!.channelId).toBeNull()
    expect(emptied.mixer).toHaveLength(2)
    // One that somebody has worked on stays.
    const worked = insertEffect(filled, channelId!, createEffect('reverb'))
    expect(findChannel(removeClips(worked, new Set([clip.id])), channelId)).toBeDefined()
    expect(findChannel(removeRow(worked, row!.id), channelId)).toBeUndefined()
  })
})

describe('routing', () => {
  it('never forms a circle', () => {
    const { project, id } = setup()
    const a = group(project)
    const b = group(a.next)
    let next = routeChannel(b.next, a.id, b.id)
    expect(routeChannel(next, b.id, a.id)).toBe(next)
    expect(routeChannel(next, a.id, a.id)).toBe(next)
    next = routeChannel(next, id('kick'), a.id)
    // A group cannot make one of its members duck, the member feeds it.
    expect(canDuck(next, id('kick'), b.id)).toBe(false)
    expect(canDuck(next, b.id, id('kick'))).toBe(true)
    // The kick ducks the pad, so the pad cannot duck the kick.
    next = duckUnder(next, id('pad'), id('kick'))
    expect(canDuck(next, id('kick'), id('pad'))).toBe(false)
  })

  it('sends go to returns only, and the bottom switches them off', () => {
    const { project, id } = setup()
    const sent = setSend(project, id('kick'), id('Reverb'), -10)
    expect(findChannel(sent, id('kick'))!.sends).toEqual({ [id('Reverb')]: -10 })
    expect(findChannel(setSend(sent, id('kick'), id('Reverb'), -60), id('kick'))!.sends).toEqual({})
    expect(setSend(project, id('kick'), id('snare'), -10)).toBe(project)
    expect(setSend(project, id('Delay'), id('Reverb'), -10)).toBe(project)
  })

  it('lists what feeds a channel before the channel', () => {
    const { project, id } = setup()
    const drums = group(project)
    let next = routeChannel(routeChannel(drums.next, id('kick'), drums.id), id('snare'), drums.id)
    next = setSend(duckUnder(next, id('pad'), id('kick')), drums.id, id('Reverb'), -12)
    const order = inOrderOfFlow(next).map((c) => c.id)
    const before = (a: string, b: string) => order.indexOf(a) < order.indexOf(b)
    expect(before(id('kick'), drums.id)).toBe(true)
    expect(before(drums.id, id('Reverb'))).toBe(true)
    expect(before(id('kick'), id('pad'))).toBe(true)
    expect(labels(next, stripOrder(next))).toEqual(['Group', 'kick', 'snare', 'pad', 'Reverb', 'Delay'])
  })

  it('removing a group sends its members where the group went', () => {
    const { project, id } = setup()
    const inner = group(project)
    const outer = group(inner.next)
    let next = routeChannel(routeChannel(outer.next, inner.id, outer.id), id('kick'), inner.id)
    next = removeChannel(next, inner.id)
    expect(findChannel(next, id('kick'))!.output).toBe(outer.id)
    expect(removeChannel(next, id('kick'))).toBe(next)
  })

  it('removing a channel silences sends and compressors that knew it', () => {
    const { project, id } = setup()
    let next = setSend(duckUnder(project, id('pad'), id('kick')), id('pad'), id('Reverb'), -6)
    next = duckUnder(next, MASTER, id('kick'))
    next = removeChannel(removeTrack(next, next.tracks[0]!.id), id('Reverb'))
    expect(findChannel(next, id('pad'))).toMatchObject({ sends: {}, effects: [{ key: null }] })
    expect(next.master.effects).toMatchObject([{ key: null }])
  })
})

describe('solo and mute', () => {
  const { project, id } = setup()
  const drums = group(project)
  let base = routeChannel(routeChannel(drums.next, id('kick'), drums.id), id('snare'), drums.id)
  for (const name of ['kick', 'pad']) base = setSend(base, id(name), id('Reverb'), -12)
  const open = (next: Project, from: string, to: string | null) =>
    openPaths(next)(findChannel(next, from)!, to)

  it('a muted channel sends nothing anywhere', () => {
    const next = updateMixerChannel(base, id('kick'), { mute: true })
    expect(open(next, id('kick'), drums.id)).toBe(false)
    expect(open(next, id('kick'), id('Reverb'))).toBe(false)
    expect(open(next, id('snare'), drums.id)).toBe(true)
  })

  it('solo keeps the way out and its own reverb, not that of others', () => {
    const next = updateMixerChannel(base, id('kick'), { solo: true })
    expect(open(next, id('kick'), drums.id)).toBe(true)
    expect(open(next, id('kick'), id('Reverb'))).toBe(true)
    expect(open(next, drums.id, null)).toBe(true)
    expect(open(next, id('Reverb'), null)).toBe(true)
    expect(open(next, id('snare'), drums.id)).toBe(false)
    expect(open(next, id('pad'), null)).toBe(false)
    expect(open(next, id('pad'), id('Reverb'))).toBe(false)
  })

  it('solo on a group is solo for its members, on a return only the wet sound', () => {
    const members = updateMixerChannel(base, drums.id, { solo: true })
    expect(open(members, id('kick'), id('Reverb'))).toBe(true)
    expect(open(members, id('snare'), drums.id)).toBe(true)
    expect(open(members, id('pad'), null)).toBe(false)
    const wet = updateMixerChannel(base, id('Reverb'), { solo: true })
    expect(open(wet, id('pad'), id('Reverb'))).toBe(true)
    expect(open(wet, id('pad'), null)).toBe(false)
    expect(open(wet, drums.id, null)).toBe(false)
  })
})

describe('effects', () => {
  it.each(EFFECT_TYPES)('%s has sound initial settings and presets', (type) => {
    const effect = createEffect(type)
    expect(effectSchema.parse(effect)).toEqual(effect)
    const names = EFFECT_PRESETS[type].map((p) => p.name)
    expect(new Set(names).size).toBe(names.length)
    for (const preset of EFFECT_PRESETS[type]) {
      const next = { ...effect, params: { ...initialParams(type), ...preset.params } } as typeof effect
      expect(effectSchema.parse(next)).toEqual(next)
      expect(Object.keys(preset.params).every((name) => name in specsOf(type))).toBe(true)
      expect(presetOf(next)).toBe(preset)
    }
  })

  it('a file may lack knobs, but not go beyond them', () => {
    const { params, ...effect } = createEffect('delay')
    expect(effectSchema.parse({ ...effect, params: { time: 2 } })).toMatchObject({
      params: { ...params, time: 2 },
    })
    expect(effectSchema.safeParse({ ...effect, params: { feedback: 2 } }).success).toBe(false)
    expect(effectSchema.safeParse({ ...effect, type: 'vocoder', params }).success).toBe(false)
  })

  it('are added, sorted and set on channels and on the master', () => {
    const { project, id } = setup()
    for (const channel of [id('kick'), MASTER]) {
      const [eq, limiter] = [createEffect('eq'), createEffect('limiter')]
      let next = insertEffect(insertEffect(project, channel, eq), channel, limiter)
      next = moveEffect(next, channel, limiter.id, 0)
      expect(effectsOf(next, channel).map((e) => e.type)).toEqual(['limiter', 'eq'])
      next = setEffectParams(next, channel, limiter.id, { ceiling: -90, nonsense: 1 })
      expect(effectsOf(next, channel)[0]!.params).toEqual({ ...limiter.params, ceiling: -24 })
      next = applyEffectPreset(next, channel, eq.id, EFFECT_PRESETS.eq[1]!)
      expect(presetOf(effectsOf(next, channel)[1]!)?.name).toBe('Kick punch')
    }
  })

  it('delays follow the tempo unless they are free', () => {
    expect(delaySeconds({ time: 7, free: 0.35 }, 120)).toBe(0.5)
    expect(delaySeconds({ time: 6, free: 0.35 }, 120)).toBe(0.375)
    expect(delaySeconds({ time: 10, free: 0.35 }, 120)).toBe(0.35)
  })
})

describe('files', () => {
  it('mends connections that lead nowhere or in a circle', () => {
    const { project, id } = setup()
    const a = group(project)
    const b = group(a.next)
    const broken = {
      ...b.next,
      mixer: b.next.mixer.map((c) =>
        c.id === a.id
          ? { ...c, output: b.id }
          : c.id === b.id
            ? { ...c, output: a.id }
            : c.id === id('kick')
              ? { ...c, output: 'gone', sends: { gone: -3, [id('Reverb')]: -6 } }
              : c,
      ),
      tracks: b.next.tracks.map((t, i) => (i === 2 ? { ...t, channelId: 'lost' } : t)),
    }
    const mended = repairMixer(broken)
    expect(findChannel(mended, id('kick'))).toMatchObject({
      output: null,
      sends: { [id('Reverb')]: -6 },
    })
    expect(findChannel(mended, 'lost')).toMatchObject({ kind: 'insert' })
    const outputs = [a.id, b.id].map((c) => findChannel(mended, c)!.output)
    expect(outputs.filter((output) => output !== null)).toHaveLength(1)
    expect(repairMixer(mended)).toBe(mended)
    expect(parseProject(JSON.parse(JSON.stringify(broken)))).toEqual(mended)
  })

  it('opens version 5 with an insert per track and per row with recordings', () => {
    const { project } = setup(['kick', 'snare'])
    const [, row] = project.arrangement.rows
    const filled = putClips(project, [createAudioClip('own.a', 2, row!.id, 0)])
    const old = JSON.parse(
      JSON.stringify({ ...filled, schemaVersion: 5, master: { gainDb: -2 } }),
    )
    delete old.mixer
    for (const part of [...old.tracks, ...old.arrangement.rows]) delete part.channelId
    const next = parseProject(old)
    expect(labels(next, stripOrder(next))).toEqual(['kick', 'snare', 'Row 2', 'Reverb', 'Delay'])
    expect(next.master).toEqual({ gainDb: -2, effects: [] })
    expect(next.mixer.every((c) => !Object.keys(c.sends).length)).toBe(true)
  })
})

describe('kits', () => {
  const find = (id: string) => ({ ...drum(id), category: id })

  it('bring their effects and sends along', () => {
    const { project, id } = setup(['kick', 'snare'])
    let source = insertEffect(project, id('snare'), createEffect('reverb'))
    source = setSend(source, id('snare'), id('Delay'), -9)
    source = updateMixerChannel(duckUnder(source, id('snare'), id('kick')), id('snare'), { solo: true })
    const kit = kitFromProject(source, 'Mine')
    expect(kit.mixer.some((c) => c.solo)).toBe(false)

    const { project: target } = setup(['kick'])
    const next = applyKit(target, kit, find)
    const snare = findChannel(next, next.tracks[1]!.channelId)!
    expect(snare.effects.map((e) => e.type)).toEqual(['reverb', 'compressor'])
    expect(snare.effects[1]).toMatchObject({ key: null })
    const delay = next.mixer.find((c) => c.name === 'Delay')!
    expect(snare.sends).toEqual({ [delay.id]: -9 })
    expect(repairMixer(next)).toBe(next)
    expect(projectFromKit(kit).tracks.every((t) => findChannel(kit, t.channelId))).toBe(true)
  })

  it('leave effects alone that are there already', () => {
    const { project, id } = setup(['kick'])
    const kit = kitFromProject(insertEffect(project, id('kick'), createEffect('distortion')), 'Mine')
    const own = setup(['kick'])
    const worked = insertEffect(own.project, own.id('kick'), createEffect('eq'))
    expect(effectsOf(applyKit(own.project, kit, find), own.id('kick')).map((e) => e.type)).toEqual([
      'distortion',
    ])
    expect(effectsOf(applyKit(worked, kit, find), own.id('kick')).map((e) => e.type)).toEqual(['eq'])
  })
})

it('a key can be taken off again', () => {
  const { project, id } = setup()
  const next = duckUnder(project, id('pad'), id('kick'))
  const [effect] = effectsOf(next, id('pad'))
  expect(effect).toMatchObject({ type: 'compressor', key: id('kick') })
  expect(effectsOf(setEffectKey(next, id('pad'), effect!.id, null), id('pad'))[0]).toMatchObject({
    key: null,
  })
})
