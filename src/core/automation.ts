import { EFFECT_INFO, specsOf, type ParamSpec } from './effects'
import { faderLevel, faderPlace } from './gain'
import { newId } from './id'
import {
  canSend,
  channelLabel,
  findChannel,
  findEffect,
  MASTER,
  setEffectParams,
  updateMaster,
  updateMixerChannel,
} from './mixer'
import {
  GAIN_MAX_DB,
  GAIN_MIN_DB,
  POINTS_MAX,
  type AutomationClip,
  type AutomationPoint,
  type AutomationTarget,
  type Project,
} from './schema'
import { audibleRows } from './song'
import { clamp } from './timing'

/**
 * Knobs that move with the song. A clip in the arrangement holds a curve for
 * one knob of the mixer. Behind the clip the knob stays where the curve ended,
 * and in front of the first clip it stands where the mixer has it.
 *
 * Curves are drawn as the knob travels, not in its units: a straight line for a
 * cutoff passes every octave in the same time.
 */

/** A knob, with the travel of a fader as a third kind. */
export type KnobSpec = Omit<ParamSpec, 'curve'> & { curve?: 'log' | 'fader' }

const VOLUME: KnobSpec = {
  label: 'Volume',
  hint: 'Volume of the channel',
  unit: 'db',
  min: GAIN_MIN_DB,
  max: GAIN_MAX_DB,
  initial: 0,
  step: 0.1,
  curve: 'fader',
}
const PAN: KnobSpec = {
  label: 'Pan',
  hint: 'Between left and right',
  unit: 'share',
  min: -1,
  max: 1,
  initial: 0,
  step: 0.01,
  origin: 0,
}

/** Switches and choices jump, and some knobs need new audio nodes. Those cannot be moved. */
export const canFollow = ({ unit, rebuilds }: ParamSpec) =>
  !rebuilds && unit !== 'choice' && unit !== 'switch'

export const sameTarget = (a: AutomationTarget, b: AutomationTarget) =>
  a.channelId === b.channelId && a.effectId === b.effectId && a.param === b.param

/** The knob that a clip moves. Null if it is gone, or cannot be moved. */
export function knobOf(project: Project, target: AutomationTarget): KnobSpec | null {
  const { channelId, effectId, param } = target
  if (effectId !== null) {
    const effect = findEffect(project, channelId, effectId)
    const spec = effect && specsOf(effect.type)[param]
    return spec && canFollow(spec) ? spec : null
  }
  if (channelId === MASTER) return param === 'gainDb' ? VOLUME : null
  if (!findChannel(project, channelId)) return null
  if (param === 'gainDb') return VOLUME
  if (param === 'pan') return PAN
  return findChannel(project, param)?.kind === 'return' && canSend(project, channelId, param)
    ? { ...VOLUME, label: channelLabel(project, param), hint: 'How much goes to the return' }
    : null
}

/** Every knob of a channel that can move with the song. */
export function targetsOf(
  project: Project,
  channelId: string,
): { target: AutomationTarget; label: string }[] {
  const found: { target: AutomationTarget; label: string }[] = []
  const offer = (effectId: string | null, param: string, before = '') => {
    const target = { channelId, effectId, param }
    const spec = knobOf(project, target)
    if (spec) found.push({ target, label: before ? `${before}: ${spec.label}` : spec.label })
  }
  offer(null, 'gainDb')
  offer(null, 'pan')
  for (const { id, kind } of project.mixer) if (kind === 'return') offer(null, id, 'Send')
  const owner = channelId === MASTER ? project.master : findChannel(project, channelId)
  for (const { id, type } of owner?.effects ?? []) {
    for (const param of Object.keys(specsOf(type))) offer(id, param, EFFECT_INFO[type].label)
  }
  return found
}

/** What a clip is called, like Pad filter cutoff. */
export function targetLabel(project: Project, target: AutomationTarget): string {
  const spec = knobOf(project, target)
  if (!spec) return 'Missing knob'
  const { channelId, effectId, param } = target
  const effect = effectId === null ? undefined : findEffect(project, channelId, effectId)
  const isSend = effectId === null && param !== 'gainDb' && param !== 'pan'
  return [
    channelLabel(project, channelId),
    ...(effect ? [EFFECT_INFO[effect.type].label.toLowerCase()] : []),
    ...(isSend ? ['to', spec.label] : [spec.label.toLowerCase()]),
  ].join(' ')
}

/** Where the mixer has a knob while nothing moves it. */
export function settingOf(project: Project, { channelId, effectId, param }: AutomationTarget): number {
  if (effectId !== null) {
    const effect = findEffect(project, channelId, effectId)
    return (effect?.params as Record<string, number> | undefined)?.[param] ?? 0
  }
  if (channelId === MASTER) return project.master.gainDb
  const channel = findChannel(project, channelId)
  if (!channel) return 0
  if (param === 'gainDb' || param === 'pan') return channel[param]
  return channel.sends[param] ?? GAIN_MIN_DB
}

function withSetting(project: Project, target: AutomationTarget, value: number): Project {
  const { channelId, effectId, param } = target
  if (effectId !== null) return setEffectParams(project, channelId, effectId, { [param]: value })
  if (channelId === MASTER) return updateMaster(project, { gainDb: value })
  if (param === 'gainDb' || param === 'pan') return updateMixerChannel(project, channelId, { [param]: value })
  // Also at the bottom, where setSend would take the way out and leave the graph to rebuild it.
  const sends = { ...findChannel(project, channelId)?.sends, [param]: value }
  return updateMixerChannel(project, channelId, { sends })
}

// Between a value and its place on the way of the knob, from 0 to 1

export function placeIn({ min, max, curve }: KnobSpec, value: number): number {
  if (curve === 'fader') return faderPlace(value)
  if (curve === 'log') return Math.log(clamp(value, min, max) / min) / Math.log(max / min)
  return (clamp(value, min, max) - min) / (max - min)
}

export function valueIn({ min, max, step = 0.01, curve }: KnobSpec, place: number): number {
  const at = clamp(place, 0, 1)
  const value =
    curve === 'fader' ? faderLevel(at) : curve === 'log' ? min * (max / min) ** at : min + at * (max - min)
  return Number(clamp(Math.round(value / step) * step, min, max).toFixed(4))
}

/** How far a segment has come after the share `t` of its length. A bend above 0 bulges upwards. */
function eased(t: number, bend: number, rises: boolean): number {
  if (!bend) return t
  const power = 2 ** (Math.abs(bend) * 3)
  return rises === bend > 0 ? 1 - (1 - t) ** power : t ** power
}

/** The place of the knob at a tick, counted as the points are. */
export function curveAt(spec: KnobSpec, points: readonly AutomationPoint[], at: number): number {
  const next = points.findIndex((p) => p.at > at)
  const after = points[next]
  const before = next === -1 ? points.at(-1) : points[next - 1]
  if (!before) return placeIn(spec, points[0]!.value)
  const from = placeIn(spec, before.value)
  if (!after) return from
  const to = placeIn(spec, after.value)
  return from + (to - from) * eased((at - before.at) / (after.at - before.at), before.bend, to > from)
}

const isAutomation = (clip: { type: string }): clip is AutomationClip => clip.type === 'automation'

export const hasAutomation = (project: Project) => project.arrangement.clips.some(isAutomation)

/** The clips of one knob that can act, in the order in which they start. */
function clipsFor(project: Project, target: AutomationTarget, rows: ReadonlySet<string>): AutomationClip[] {
  return project.arrangement.clips
    .filter((c): c is AutomationClip => isAutomation(c) && rows.has(c.rowId) && sameTarget(c.target, target))
    .sort((a, b) => a.start - b.start)
}

function valueFrom(spec: KnobSpec, clips: readonly AutomationClip[], tick: number): number | null {
  const clip = clips.findLast((c) => c.start <= tick)
  if (!clip) return null
  const at = Math.min(tick - clip.start, clip.length) + clip.offset
  const place = curveAt(spec, clip.points, at)
  // Not on the steps of the knob, or a slow move would be a staircase.
  return spec.curve === 'fader'
    ? faderLevel(place)
    : spec.curve === 'log'
      ? spec.min * (spec.max / spec.min) ** place
      : spec.min + place * (spec.max - spec.min)
}

/** Where a knob stands at a tick of the song, or null if nothing moves it by then. */
export function automationAt(project: Project, target: AutomationTarget, tick: number): number | null {
  const spec = knobOf(project, target)
  return spec && valueFrom(spec, clipsFor(project, target, audibleRows(project.arrangement)), tick)
}

export const isAutomated = (project: Project, target: AutomationTarget): boolean =>
  project.arrangement.clips.some((c) => isAutomation(c) && sameTarget(c.target, target))

/** The project with all knobs where the song has them at a tick. */
export function withAutomation(project: Project, tick: number): Project {
  const clips = project.arrangement.clips.filter(isAutomation)
  if (!clips.length) return project
  const rows = audibleRows(project.arrangement)
  const targets = clips.reduce<AutomationTarget[]>(
    (all, { target }) => (all.some((t) => sameTarget(t, target)) ? all : [...all, target]),
    [],
  )
  return targets.reduce((next, target) => {
    const spec = knobOf(project, target)
    if (!spec) return next
    // Always set, so that a send which the song opens later is there from the start.
    const value = valueFrom(spec, clipsFor(project, target, rows), tick) ?? settingOf(project, target)
    return withSetting(next, target, value)
  }, project)
}

// Commands

/** A flat line where the knob stands, so that nothing changes until it is bent. */
export function createAutomationClip(
  project: Project,
  target: AutomationTarget,
  rowId: string,
  start: number,
  length: number,
): AutomationClip {
  const value = settingOf(project, target)
  return {
    type: 'automation',
    id: newId(),
    rowId,
    start,
    length,
    offset: 0,
    target,
    points: [
      { at: 0, value, bend: 0 },
      { at: length, value, bend: 0 },
    ],
  }
}

function mapAutomation(
  project: Project,
  clipId: string,
  fn: (clip: AutomationClip) => AutomationClip,
): Project {
  const { arrangement } = project
  const index = arrangement.clips.findIndex((c) => c.id === clipId)
  const clip = arrangement.clips[index]
  if (!clip || !isAutomation(clip)) return project
  const next = fn(clip)
  return next === clip
    ? project
    : { ...project, arrangement: { ...arrangement, clips: arrangement.clips.with(index, next) } }
}

/** Moves a point or bends the line behind it. It cannot pass its neighbours. */
export const setPoint = (
  project: Project,
  clipId: string,
  index: number,
  patch: Partial<AutomationPoint>,
): Project =>
  mapAutomation(project, clipId, (clip) => {
    const { points } = clip
    const point = points[index]
    const spec = knobOf(project, clip.target)
    if (!point || !spec) return clip
    const next = { ...point, ...patch }
    next.at = Math.round(clamp(next.at, points[index - 1]?.at ?? -Infinity, points[index + 1]?.at ?? Infinity))
    next.value = clamp(next.value, spec.min, spec.max)
    next.bend = clamp(next.bend, -1, 1)
    return { ...clip, points: points.with(index, next) }
  })

/** Where a new point at a tick goes in the list. Behind others at the same tick. */
export const placeOfPoint = (points: readonly AutomationPoint[], at: number): number => {
  const next = points.findIndex((p) => p.at > at)
  return next === -1 ? points.length : next
}

/** A point on the line, or beside it if it comes with a value. */
export const insertPoint = (project: Project, clipId: string, at: number, value?: number): Project =>
  mapAutomation(project, clipId, (clip) => {
    const spec = knobOf(project, clip.target)
    if (!spec || clip.points.length >= POINTS_MAX) return clip
    const index = placeOfPoint(clip.points, at)
    const point = {
      at: Math.round(at),
      value: value ?? valueIn(spec, curveAt(spec, clip.points, at)),
      bend: clip.points[index - 1]?.bend ?? 0,
    }
    return { ...clip, points: clip.points.toSpliced(index, 0, point) }
  })

/** The last one stays, a curve needs something to go by. */
export const removePoint = (project: Project, clipId: string, index: number): Project =>
  mapAutomation(project, clipId, (clip) =>
    clip.points.length > 1 && clip.points[index]
      ? { ...clip, points: clip.points.toSpliced(index, 1) }
      : clip,
  )

/** A cut of the equalizer has a switch of its own. While that is off, nobody would hear the curve. */
export function switchOn(project: Project, { channelId, effectId, param }: AutomationTarget): Project {
  const params = effectId === null ? undefined : findEffect(project, channelId, effectId)?.params
  const name = `${param}On`
  return effectId !== null && params && (params as Record<string, number>)[name] === 0
    ? setEffectParams(project, channelId, effectId, { [name]: 1 })
    : project
}

/** Lets a clip move another knob. The curve keeps its shape. */
export const retarget = (project: Project, clipId: string, target: AutomationTarget): Project =>
  mapAutomation(switchOn(project, target), clipId, (clip) => {
    const to = knobOf(project, target)
    if (!to || sameTarget(clip.target, target)) return clip
    const from = knobOf(project, clip.target)
    const convert = (value: number) => (from ? valueIn(to, placeIn(from, value)) : settingOf(project, target))
    return { ...clip, target, points: clip.points.map((p) => ({ ...p, value: convert(p.value) })) }
  })

/** Whether a clip that comes from elsewhere finds its knob here. */
export const hasKnob = (project: Project, clip: AutomationClip) => knobOf(project, clip.target) !== null
