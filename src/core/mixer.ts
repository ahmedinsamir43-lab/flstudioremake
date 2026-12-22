import {
  createEffect,
  EFFECT_PRESETS,
  initialParams,
  specsOf,
  type Effect,
  type EffectPreset,
  type EffectType,
} from './effects'
import { newId } from './id'
import {
  CHANNELS_MAX,
  EFFECTS_MAX,
  GAIN_MIN_DB,
  type Arrangement,
  type AutomationTarget,
  type MixerChannel,
  type Project,
  type TrackColor,
} from './schema'
import { clamp } from './timing'

/**
 * The mixer: where a sound goes on its way out, and how that is changed.
 *
 * There are three kinds of channels. An insert carries tracks and the
 * recordings of rows. A group carries other channels. A return gets a share of
 * many channels through their sends, which is how one reverb serves a whole
 * song. Everything ends in the master.
 *
 * What feeds what must never form a circle, because audio nodes in a circle
 * fall silent. Every command that connects something checks that.
 */

/** Stands for the master wherever a channel id is asked for. */
export const MASTER = 'master'

/** Where a send starts when it is switched on. */
export const SEND_START_DB = -12

export const createChannel = (
  kind: MixerChannel['kind'],
  patch: Partial<MixerChannel> = {},
): MixerChannel => ({
  id: newId(),
  kind,
  name: null,
  color: null,
  gainDb: 0,
  pan: 0,
  mute: false,
  solo: false,
  output: null,
  sends: {},
  effects: [],
  ...patch,
})

/** What a new project starts with, so that a send knob does something right away. */
export const createReturns = (): MixerChannel[] => [
  createChannel('return', {
    name: 'Reverb',
    color: 'violet',
    effects: [createEffect('reverb', { decay: 2.2, size: 0.6, predelay: 0.02, mix: 1 })],
  }),
  createChannel('return', {
    name: 'Delay',
    color: 'verdigris',
    effects: [createEffect('delay', { feedback: 0.4, mix: 1 })],
  }),
]

// Lookups

export const findChannel = (project: Project, id: string | null): MixerChannel | undefined =>
  project.mixer.find((c) => c.id === id)

export const effectsOf = (project: Project, channelId: string): readonly Effect[] =>
  channelId === MASTER ? project.master.effects : (findChannel(project, channelId)?.effects ?? [])

export const findEffect = (project: Project, channelId: string, effectId: string): Effect | undefined =>
  effectsOf(project, channelId).find((e) => e.id === effectId)

/** What an insert carries: the names and colours of its tracks and rows. */
export function sourcesOf(
  project: Project,
  channelId: string,
): { id: string; name: string; color: TrackColor }[] {
  const { rows, groups } = project.arrangement
  return [
    ...project.tracks.filter((t) => t.channelId === channelId),
    ...rows
      .filter((r) => r.channelId === channelId)
      .map(({ id, name, groupId }) => ({
        id,
        name,
        color: groups.find((g) => g.id === groupId)?.color ?? ('ash' as const),
      })),
  ]
}

/** An insert without a name of its own is called like what it carries. */
export function channelLabel(project: Project, channelId: string | null): string {
  if (channelId === null || channelId === MASTER) return 'Master'
  const channel = findChannel(project, channelId)
  if (channel?.name) return channel.name
  const [first, ...rest] = sourcesOf(project, channelId)
  if (!first) return 'Unused'
  return rest.length ? `${first.name} +${rest.length}` : first.name
}

export const channelColor = (project: Project, channel: MixerChannel): TrackColor =>
  channel.color ?? sourcesOf(project, channel.id)[0]?.color ?? 'ash'

/** Channels that feed something into others, each with the ids of where it goes. */
function targetsOf(project: Project): Map<string, Set<string>> {
  const targets = new Map(project.mixer.map((c) => [c.id, new Set<string>()]))
  for (const channel of [...project.mixer, { id: MASTER, effects: project.master.effects }]) {
    if ('output' in channel) {
      if (channel.output) targets.get(channel.id)!.add(channel.output)
      for (const id of Object.keys(channel.sends)) targets.get(channel.id)!.add(id)
    }
    // What ducks a channel has to be ready before it, just like what flows into it.
    for (const effect of channel.effects) {
      if (effect.type === 'compressor' && effect.key) targets.get(effect.key)?.add(channel.id)
    }
  }
  return targets
}

/** Whether something of `from` ends up in `to`. A channel reaches itself. */
export function reaches(project: Project, from: string, to: string): boolean {
  const targets = targetsOf(project)
  const seen = new Set<string>()
  const visit = (id: string): boolean => {
    if (id === to) return true
    if (seen.has(id)) return false
    seen.add(id)
    return [...(targets.get(id) ?? [])].some(visit)
  }
  return visit(from)
}

/** Everything that feeds a channel comes before it. */
export function inOrderOfFlow(project: Project): MixerChannel[] {
  const targets = targetsOf(project)
  const byId = new Map(project.mixer.map((c) => [c.id, c]))
  const done = new Set<string>()
  const backwards: MixerChannel[] = []
  const visit = (id: string) => {
    if (done.has(id)) return
    done.add(id)
    for (const target of targets.get(id) ?? []) visit(target)
    const channel = byId.get(id)
    if (channel) backwards.push(channel)
  }
  for (const { id } of project.mixer) visit(id)
  return backwards.reverse()
}

/**
 * Which connections are open. Solo keeps everything on the way from and to the
 * soloed channels: their reverb is heard, but not what others send into it.
 */
export function openPaths(project: Project): (from: MixerChannel, to: string | null) => boolean {
  const { mixer } = project
  if (!mixer.some((c) => c.solo)) return (from) => !from.mute
  const byId = new Map(mixer.map((c) => [c.id, c]))
  const isSolo = (channel: MixerChannel | undefined, depth = 0): boolean =>
    channel !== undefined &&
    depth <= mixer.length &&
    (channel.solo || (channel.output !== null && isSolo(byId.get(channel.output), depth + 1)))
  const solo = new Set(mixer.filter((c) => isSolo(c)).map((c) => c.id))
  const goesTo = (channel: MixerChannel) => [
    ...(channel.output ? [channel.output] : []),
    ...Object.keys(channel.sends),
  ]
  // Fed by a soloed channel, or by something that is.
  const behind = new Set(solo)
  // Feeds a soloed channel, or something that does.
  const before = new Set(solo)
  for (let grew = true; grew; ) {
    grew = false
    for (const channel of mixer) {
      for (const target of goesTo(channel)) {
        if (behind.has(channel.id) && !behind.has(target)) grew = Boolean(behind.add(target))
        if (before.has(target) && !before.has(channel.id)) grew = Boolean(before.add(channel.id))
      }
    }
  }
  return (from, to) => !from.mute && (behind.has(from.id) || (to !== null && before.has(to)))
}

/** Strips from left to right: a group stands before its members, returns come last. */
export function stripOrder(project: Project): MixerChannel[] {
  const { mixer, tracks, arrangement } = project
  const places = new Map<string, number>()
  const place = (id: string | null) => {
    if (id !== null && !places.has(id)) places.set(id, places.size)
  }
  for (const track of tracks) place(track.channelId)
  for (const row of arrangement.rows) place(row.channelId)
  for (const { id, kind } of mixer) if (kind === 'insert') place(id)
  const inserts = mixer
    .filter((c) => c.kind === 'insert')
    .sort((a, b) => places.get(a.id)! - places.get(b.id)!)
  const out: MixerChannel[] = []
  const placed = new Set<string>()
  const membersOf = (id: string | null) =>
    [...inserts, ...mixer.filter((c) => c.kind === 'group')].filter((c) => c.output === id)
  const add = (channel: MixerChannel) => {
    if (placed.has(channel.id)) return
    placed.add(channel.id)
    out.push(channel)
    if (channel.kind === 'group') membersOf(channel.id).forEach(add)
  }
  const groupOf = (channel: MixerChannel): MixerChannel => {
    const parent = mixer.find((c) => c.id === channel.output && c.kind === 'group')
    return parent && !placed.has(parent.id) ? groupOf(parent) : channel
  }
  for (const insert of inserts) add(groupOf(insert))
  // Groups nobody uses yet, and channels that go through a return.
  for (const channel of mixer) if (channel.kind === 'group') add(groupOf(channel))
  for (const channel of mixer) if (channel.kind === 'return') add(channel)
  return out
}

// Channels

const setMixer = (project: Project, mixer: MixerChannel[]): Project => ({ ...project, mixer })

function mapChannel(project: Project, id: string, fn: (c: MixerChannel) => MixerChannel): Project {
  let changed = false
  const mixer = project.mixer.map((channel) => {
    if (channel.id !== id) return channel
    const next = fn(channel)
    if (next !== channel) changed = true
    return next
  })
  return changed ? setMixer(project, mixer) : project
}

/** A track or a row points at a channel. This makes sure that it exists. */
export const ensureChannel = (project: Project, id: string): Project =>
  findChannel(project, id)
    ? project
    : setMixer(project, [...project.mixer, createChannel('insert', { id })])

/** A knob that is gone takes the clips along that move it. */
function dropAutomation({ arrangement }: Project, isGone: (target: AutomationTarget) => boolean): Arrangement {
  const clips = arrangement.clips.filter((c) => c.type !== 'automation' || !isGone(c.target))
  return clips.length === arrangement.clips.length ? arrangement : { ...arrangement, clips }
}

/** Lets nothing point at a channel that is gone. */
function forget(project: Project, id: string): Project {
  const listens = (effect: Effect) => effect.type === 'compressor' && effect.key === id
  const deafen = (effects: Effect[]) =>
    effects.some(listens)
      ? effects.map((e) => (listens(e) ? ({ ...e, key: null } as Effect) : e))
      : effects
  const gone = findChannel(project, id)
  return {
    ...project,
    arrangement: dropAutomation(project, (t) => t.channelId === id || t.param === id),
    master: { ...project.master, effects: deafen(project.master.effects) },
    mixer: project.mixer
      .filter((c) => c.id !== id)
      .map((channel) => ({
        ...channel,
        // Members of a group go where the group went.
        output: channel.output === id ? (gone?.output ?? null) : channel.output,
        sends: Object.fromEntries(Object.entries(channel.sends).filter(([to]) => to !== id)),
        effects: deafen(channel.effects),
      })),
  }
}

export const isUsed = (project: Project, id: string): boolean =>
  project.tracks.some((t) => t.channelId === id) ||
  project.arrangement.rows.some((r) => r.channelId === id)

/** Removes an insert that lost its last track or row. */
export const dropUnused = (project: Project, id: string | null): Project =>
  id !== null && findChannel(project, id)?.kind === 'insert' && !isUsed(project, id)
    ? forget(project, id)
    : project

/** Removes a group, a return or an insert that nobody uses. */
export function removeChannel(project: Project, id: string): Project {
  const channel = findChannel(project, id)
  return channel && !isUsed(project, id) ? forget(project, id) : project
}

export function addChannel(
  project: Project,
  kind: 'group' | 'return',
): { project: Project; channel: MixerChannel } | null {
  if (project.mixer.length >= CHANNELS_MAX) return null
  const base = kind === 'group' ? 'Group' : 'Return'
  const taken = new Set(project.mixer.map((c) => c.name))
  let name = base
  for (let n = 2; taken.has(name); n++) name = `${base} ${n}`
  const channel = createChannel(kind, { name, color: kind === 'group' ? 'cobalt' : 'plum' })
  return { project: setMixer(project, [...project.mixer, channel]), channel }
}

type ChannelPatch = Partial<Omit<MixerChannel, 'id' | 'kind' | 'output' | 'effects'>>

export const updateMixerChannel = (project: Project, id: string, patch: ChannelPatch): Project =>
  mapChannel(project, id, (channel) => ({ ...channel, ...patch }))

export const updateMaster = (project: Project, patch: Partial<Project['master']>): Project => ({
  ...project,
  master: { ...project.master, ...patch },
})

/** Whether a channel may flow into another one. Null is the master. */
export function canRoute(project: Project, id: string, to: string | null): boolean {
  if (to === null) return true
  return findChannel(project, to)?.kind === 'group' && !reaches(project, to, id)
}

export const routeChannel = (project: Project, id: string, output: string | null): Project =>
  canRoute(project, id, output)
    ? mapChannel(project, id, (c) => (c.output === output ? c : { ...c, output }))
    : project

export function canSend(project: Project, id: string, to: string): boolean {
  const from = findChannel(project, id)
  if (!from || from.kind === 'return') return false
  return findChannel(project, to)?.kind === 'return' && !reaches(project, to, id)
}

/** How much of a channel goes to a return. The bottom of the knob switches it off. */
export function setSend(project: Project, id: string, to: string, gainDb: number | null): Project {
  if (!canSend(project, id, to)) return project
  return mapChannel(project, id, (channel) => {
    const { [to]: before, ...others } = channel.sends
    if (gainDb === null || gainDb <= GAIN_MIN_DB)
      return before === undefined ? channel : { ...channel, sends: others }
    return { ...channel, sends: { ...channel.sends, [to]: gainDb } }
  })
}

/** Lets a track use another insert, or a new one of its own. Its old one goes if nobody needs it. */
export function assignTrack(project: Project, trackId: string, channelId: string | null): Project {
  const track = project.tracks.find((t) => t.id === trackId)
  const target = channelId ?? newId()
  if (!track || track.channelId === target) return project
  if (channelId !== null && findChannel(project, channelId)?.kind !== 'insert') return project
  const tracks = project.tracks.map((t) => (t.id === trackId ? { ...t, channelId: target } : t))
  return dropUnused(ensureChannel({ ...project, tracks }, target), track.channelId)
}

/** The same for the recordings of a row. */
export function assignRow(project: Project, rowId: string, channelId: string | null): Project {
  const row = project.arrangement.rows.find((r) => r.id === rowId)
  const target = channelId ?? newId()
  if (!row || row.channelId === target) return project
  if (channelId !== null && findChannel(project, channelId)?.kind !== 'insert') return project
  const rows = project.arrangement.rows.map((r) => (r.id === rowId ? { ...r, channelId: target } : r))
  const next = ensureChannel({ ...project, arrangement: { ...project.arrangement, rows } }, target)
  return dropUnused(next, row.channelId)
}

const isUntouched = (channel: MixerChannel) =>
  channel.gainDb === 0 &&
  channel.pan === 0 &&
  !channel.mute &&
  !channel.solo &&
  channel.name === null &&
  channel.output === null &&
  !channel.effects.length &&
  !Object.keys(channel.sends).length

/**
 * Rows get a channel with their first recording, and give it back with the
 * last one if nothing was set there. Rows with patterns do not need one, their
 * tracks have channels already.
 */
export function fitRowChannels(project: Project): Project {
  const { rows, clips } = project.arrangement
  const needs = new Set(clips.flatMap((c) => (c.type === 'audio' ? [c.rowId] : [])))
  const lacks = rows.filter((r) => r.channelId === null && needs.has(r.id))
  const spare = rows.filter((row) => {
    if (row.channelId === null || needs.has(row.id)) return false
    const channel = findChannel(project, row.channelId)
    return channel !== undefined && isUntouched(channel) && sourcesOf(project, channel.id).length === 1
  })
  if (!lacks.length && !spare.length) return project
  const fresh = new Map(lacks.map((row) => [row.id, newId()]))
  const gone = new Set(spare.map((row) => row.id))
  const channelFor = (row: (typeof rows)[number]) =>
    gone.has(row.id) ? null : (fresh.get(row.id) ?? row.channelId)
  let next: Project = {
    ...project,
    arrangement: { ...project.arrangement, rows: rows.map((r) => ({ ...r, channelId: channelFor(r) })) },
  }
  for (const id of fresh.values()) next = ensureChannel(next, id)
  for (const row of spare) next = dropUnused(next, row.channelId)
  return next
}

/** The same effects once more, for a channel that starts out as a copy. */
export const copyEffects = (effects: readonly Effect[]): Effect[] =>
  effects.map((effect) => ({ ...effect, id: newId() }))

// Effects. All of them work on the master as well.

function mapEffects(project: Project, channelId: string, fn: (effects: Effect[]) => Effect[]): Project {
  if (channelId === MASTER) {
    const effects = fn(project.master.effects)
    return effects === project.master.effects ? project : updateMaster(project, { effects })
  }
  return mapChannel(project, channelId, (channel) => {
    const effects = fn(channel.effects)
    return effects === channel.effects ? channel : { ...channel, effects }
  })
}

/** At the end of the chain, or at a place in it. */
export const insertEffect = (
  project: Project,
  channelId: string,
  effect: Effect,
  at = Infinity,
): Project =>
  mapEffects(project, channelId, (effects) =>
    effects.length >= EFFECTS_MAX ? effects : effects.toSpliced(Math.min(at, effects.length), 0, effect),
  )

export function removeEffect(project: Project, channelId: string, effectId: string): Project {
  const next = mapEffects(project, channelId, (effects) => {
    const rest = effects.filter((e) => e.id !== effectId)
    return rest.length === effects.length ? effects : rest
  })
  return next === project
    ? project
    : { ...next, arrangement: dropAutomation(next, (t) => t.effectId === effectId) }
}

export const moveEffect = (project: Project, channelId: string, effectId: string, to: number): Project =>
  mapEffects(project, channelId, (effects) => {
    const from = effects.findIndex((e) => e.id === effectId)
    const target = clamp(to, 0, effects.length - 1)
    if (from === -1 || from === target) return effects
    return effects.toSpliced(from, 1).toSpliced(target, 0, effects[from]!)
  })

const mapEffect = (project: Project, channelId: string, effectId: string, fn: (e: Effect) => Effect) =>
  mapEffects(project, channelId, (effects) => {
    const index = effects.findIndex((e) => e.id === effectId)
    if (index === -1) return effects
    const next = fn(effects[index]!)
    return next === effects[index] ? effects : effects.with(index, next)
  })

export const enableEffect = (project: Project, channelId: string, effectId: string, enabled: boolean) =>
  mapEffect(project, channelId, effectId, (e) => (e.enabled === enabled ? e : { ...e, enabled }))

/** Keeps a value inside what its knob allows. Unknown names are left out. */
function fitting(type: EffectType, params: Readonly<Record<string, number>>): Record<string, number> {
  const specs = specsOf(type)
  return Object.fromEntries(
    Object.entries(params).flatMap(([name, value]) => {
      const spec = specs[name]
      return spec ? [[name, clamp(value, spec.min, spec.max)]] : []
    }),
  )
}

export const setEffectParams = (
  project: Project,
  channelId: string,
  effectId: string,
  params: Readonly<Record<string, number>>,
): Project =>
  mapEffect(
    project,
    channelId,
    effectId,
    (effect) => ({ ...effect, params: { ...effect.params, ...fitting(effect.type, params) } }) as Effect,
  )

export const applyEffectPreset = (
  project: Project,
  channelId: string,
  effectId: string,
  preset: EffectPreset,
): Project =>
  mapEffect(
    project,
    channelId,
    effectId,
    (effect) => ({ ...effect, params: { ...initialParams(effect.type), ...preset.params } }) as Effect,
  )

/** Whether a compressor on one channel can listen to another one. */
export const canDuck = (project: Project, channelId: string, key: string): boolean =>
  key !== channelId && findChannel(project, key) !== undefined && !reaches(project, channelId, key)

/** Lets a compressor act whenever another channel is loud. Null goes back to its own signal. */
export function setEffectKey(
  project: Project,
  channelId: string,
  effectId: string,
  key: string | null,
): Project {
  if (key !== null && !canDuck(project, channelId, key)) return project
  return mapEffect(project, channelId, effectId, (effect) =>
    effect.type !== 'compressor' || effect.key === key ? effect : { ...effect, key },
  )
}

/** Puts a compressor on a channel that ducks under another one, ready to be heard. */
export function duckUnder(project: Project, channelId: string, key: string): Project {
  if (!canDuck(project, channelId, key)) return project
  const preset = EFFECT_PRESETS.compressor.find((p) => p.name === 'Duck under the kick')!
  const effect = { ...createEffect('compressor', preset.params), key }
  return insertEffect(project, channelId, effect)
}

// Files

/** Mends what points nowhere or in a circle. Files can come from anywhere. */
export function repairMixer(project: Project): Project {
  let next = project
  const kindOf = (id: string) => findChannel(next, id)?.kind
  for (const track of project.tracks) {
    if (kindOf(track.channelId) === 'insert') continue
    next = findChannel(next, track.channelId)
      ? {
          ...next,
          tracks: next.tracks.map((t) => (t.id === track.id ? { ...t, channelId: newId() } : t)),
        }
      : next
    next = ensureChannel(next, next.tracks.find((t) => t.id === track.id)!.channelId)
  }
  const { rows } = next.arrangement
  const isLost = (id: string | null) => id !== null && kindOf(id) !== 'insert'
  if (rows.some((r) => isLost(r.channelId))) {
    const mended = rows.map((r) => (isLost(r.channelId) ? { ...r, channelId: null } : r))
    next = { ...next, arrangement: { ...next.arrangement, rows: mended } }
  }

  // Every connection is taken off and put back on through the checks.
  const isSound = (channel: MixerChannel) =>
    (channel.output === null || kindOf(channel.output) === 'group') &&
    Object.keys(channel.sends).every((id) => channel.kind !== 'return' && kindOf(id) === 'return')
  const keys = [...next.mixer, { id: MASTER, effects: next.master.effects }].flatMap(({ id, effects }) =>
    effects.flatMap((e) => (e.type === 'compressor' && e.key ? [{ id, effect: e.id, key: e.key }] : [])),
  )
  const hasCircle = next.mixer.some((c) =>
    [...(targetsOf(next).get(c.id) ?? [])].some(
      (target) => target === c.id || reaches(next, target, c.id),
    ),
  )
  if (next.mixer.every(isSound) && keys.every(({ key }) => kindOf(key)) && !hasCircle) return next

  const wanted = next.mixer
  for (const { id, effect } of keys) next = setEffectKey(next, id, effect, null)
  next = setMixer(
    next,
    next.mixer.map((c) => ({ ...c, output: null, sends: {} })),
  )
  for (const { id, output, sends } of wanted) {
    next = routeChannel(next, id, output)
    for (const [to, gainDb] of Object.entries(sends)) next = setSend(next, id, to, gainDb)
  }
  for (const { id, effect, key } of keys) next = setEffectKey(next, id, effect, key)
  return next
}
