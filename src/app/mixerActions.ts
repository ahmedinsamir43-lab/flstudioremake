import { createEffect, EFFECT_INFO, type Effect, type EffectType } from '../core/effects'
import {
  addChannel,
  assignTrack,
  channelLabel,
  copyEffects,
  effectsOf,
  findChannel,
  insertEffect,
  MASTER,
  moveEffect,
  removeChannel,
  removeEffect,
  routeChannel,
  stripOrder,
  updateMaster,
  updateMixerChannel,
} from '../core/mixer'
import { CHANNELS_MAX, EFFECTS_MAX, GAIN_MAX_DB, GAIN_MIN_DB, type MixerChannel } from '../core/schema'
import { clamp } from '../core/timing'
import { chosenChannel, selectChannel, setMixer, useMixer } from '../state/mixerStore'
import { edit, useProject } from '../state/projectStore'
import { announce } from '../ui/hint'
import { openView } from './keyActions'

/** What the user can do in the mixer. Buttons and keys all end up here. */

const current = () => {
  const { project, trackId } = useProject.getState()
  return project && { project, channelId: chosenChannel(project, trackId, useMixer.getState().picked) }
}

const roomFor = (channelId: string): boolean => {
  const { project } = useProject.getState()
  if (project && effectsOf(project, channelId).length < EFFECTS_MAX) return true
  announce(`A channel holds up to ${EFFECTS_MAX} effects`)
  return false
}

export function addEffect(channelId: string, type: EffectType): void {
  selectChannel(channelId)
  setMixer({ rack: true })
  if (!roomFor(channelId)) return
  const effect = createEffect(type)
  edit(`add ${EFFECT_INFO[type].label.toLowerCase()}`, (p) => insertEffect(p, channelId, effect))
  setMixer({ effectId: effect.id, band: 1 })
}

export function duplicateEffect(channelId: string, effect: Effect, index: number): void {
  if (!roomFor(channelId)) return
  const [copy] = copyEffects([effect])
  edit('duplicate effect', (p) => insertEffect(p, channelId, copy!, index + 1))
  setMixer({ effectId: copy!.id })
}

export function deleteEffect(channelId: string, effect: Effect): void {
  edit(`remove ${EFFECT_INFO[effect.type].label.toLowerCase()}`, (p) => removeEffect(p, channelId, effect.id))
  announce(`${EFFECT_INFO[effect.type].label} removed. Ctrl Z brings it back`)
}

export const sortEffect = (channelId: string, effectId: string, to: number, mergeKey?: string) =>
  edit('move effect', (p) => moveEffect(p, channelId, effectId, to), mergeKey)

/** A new group or return. A group can take a channel in right away. */
export function newChannel(kind: 'group' | 'return', memberId?: string): void {
  let made: MixerChannel | null = null
  edit(`new ${kind}`, (p) => {
    const result = addChannel(p, kind)
    if (!result) return p
    made = result.channel
    return memberId ? routeChannel(result.project, memberId, made.id) : result.project
  })
  if (made) selectChannel((made as MixerChannel).id)
  else announce(`A project holds up to ${CHANNELS_MAX} channels`)
}

export function deleteChannel(channelId: string): void {
  const { project } = useProject.getState()
  if (!project) return
  const name = channelLabel(project, channelId)
  edit('remove channel', (p) => removeChannel(p, channelId))
  announce(`${name} removed. Ctrl Z brings it back`)
}

/** Puts a track into another channel, or back into one of its own. */
export function moveToChannel(trackId: string, channelId: string | null): void {
  edit('mixer channel', (p) => assignTrack(p, trackId, channelId))
}

export function openInMixer(channelId: string, effectId?: string): void {
  selectChannel(channelId)
  setMixer({ rack: true, ...(effectId && { effectId }) })
  openView('mixer')
}

// Keys

export function selectNextChannel(by: 1 | -1): void {
  const state = current()
  if (!state) return
  const ids = [...stripOrder(state.project).map((c) => c.id), MASTER]
  const next = ids[clamp(ids.indexOf(state.channelId) + by, 0, ids.length - 1)]!
  selectChannel(next)
  document.querySelector(`[data-channel="${next}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

export function nudgeLevel(by: number): void {
  const state = current()
  if (!state) return
  const { project, channelId } = state
  const { gainDb } = channelId === MASTER ? project.master : findChannel(project, channelId)!
  const next = clamp(gainDb + by, GAIN_MIN_DB, GAIN_MAX_DB)
  edit(
    'volume',
    (p) =>
      channelId === MASTER
        ? updateMaster(p, { gainDb: next })
        : updateMixerChannel(p, channelId, { gainDb: next }),
    `level-key-${channelId}`,
  )
}
