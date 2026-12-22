import { create } from 'zustand'
import { findTrack } from '../core/commands'
import { findChannel, MASTER, sourcesOf } from '../core/mixer'
import type { Project } from '../core/schema'
import { selectTrack, useProject } from './projectStore'

/** What the mixer shows. Lasts as long as the page and is not part of a project. */
interface MixerState {
  /** The chosen channel, and which track was chosen at that time. */
  picked: { channelId: string; trackId: string | null } | null
  /** The effect whose knobs are out. */
  effectId: string | null
  /** The band of the equalizer that the knobs belong to. */
  band: number
  /** The effects of the chosen channel, beside the strips. */
  rack: boolean
}

export const useMixer = create<MixerState>()(() => ({
  picked: null,
  effectId: null,
  band: 1,
  rack: typeof window === 'undefined' || window.innerWidth >= 768,
}))

export const setMixer = (patch: Partial<MixerState>) => useMixer.setState(patch)

/** Whoever chooses another track somewhere finds its channel here. */
export function chosenChannel(
  project: Project,
  trackId: string | null,
  picked: MixerState['picked'],
): string {
  const isThere = picked && (picked.channelId === MASTER || findChannel(project, picked.channelId))
  if (isThere && picked.trackId === trackId) return picked.channelId
  return findTrack(project, trackId)?.channelId ?? MASTER
}

/** Chooses a channel, and with it its track, so keys and pads play what is being worked on. */
export function selectChannel(channelId: string): void {
  const { project, trackId } = useProject.getState()
  if (!project) return
  const sources = sourcesOf(project, channelId)
  const isIn = sources.some((s) => s.id === trackId)
  const track = isIn ? null : project.tracks.find((t) => t.channelId === channelId)
  if (track) selectTrack(track.id)
  setMixer({ picked: { channelId, trackId: track?.id ?? trackId } })
}
