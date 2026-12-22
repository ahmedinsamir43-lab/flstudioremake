import { channelLabel, findChannel, inOrderOfFlow, MASTER, openPaths, stripOrder } from './mixer'
import type { MixerChannel, Pattern, Project } from './schema'
import { collectNotes } from './sequence'
import { collectAudio, collectSong } from './song'
import { patternTicks } from './timing'

/**
 * One channel of the mixer at a time, for a mix somewhere else. A stem is what
 * is heard with that channel on solo: with its effects, its group and its reverb,
 * but without the effects of the master, so that all stems together are the mix again.
 */

/** A part of the song, or one pass of a pattern. */
export type Range = { pattern: Pattern } | { from: number; to: number }

export interface Stem {
  channelId: string
  name: string
  kind: MixerChannel['kind']
}

/** The channels that sound in a range, from left to right, and the groups that carry them. */
export function stemsOf(project: Project, range: Range): Stem[] {
  const sources =
    'pattern' in range
      ? collectNotes(project, range.pattern, 0, patternTicks(range.pattern, project.timeSignature)).map(
          (n) => n.track.channelId,
        )
      : [
          ...collectSong(project, range.from, range.to).map((n) => n.track.channelId),
          ...collectAudio(project, range.from, range.to).map((a) => a.channelId),
        ]
  const isOpen = openPaths(project)
  const sounding = new Set<string | null>(sources)
  for (const channel of inOrderOfFlow(project)) {
    const { id, output, sends } = channel
    const isHeard = [output, ...Object.keys(sends)].some((to) => isOpen(channel, to))
    if (!sounding.has(id)) continue
    if (!isHeard) sounding.delete(id)
    else if (output !== null && isOpen(channel, output)) sounding.add(output)
  }
  return stripOrder(project)
    .filter((c) => c.kind !== 'return' && sounding.has(c.id))
    .map((c) => ({ channelId: c.id, name: channelLabel(project, c.id), kind: c.kind }))
}

/** The project with nothing but one channel, and as few notes as that needs. */
export function stemProject(project: Project, channelId: string): Project {
  const { mixer } = project
  const needed = new Set<string>()
  const keysOf = (channel: MixerChannel | undefined) =>
    (channel?.effects ?? []).flatMap((e) => (e.type === 'compressor' && e.key !== null ? [e.key] : []))
  /** Everything that flows into a channel, and everything its compressors listen to. */
  const need = (id: string) => {
    if (needed.has(id)) return
    needed.add(id)
    for (const channel of mixer) if (channel.output === id || channel.sends[id] !== undefined) need(channel.id)
    keysOf(findChannel(project, id)).forEach(need)
  }
  need(channelId)
  // On its way out it passes others, which may be ducked as well.
  const passed = new Set<string>()
  const pass = (id: string | null) => {
    const channel = id === null ? undefined : findChannel(project, id)
    if (!channel || passed.has(channel.id)) return
    passed.add(channel.id)
    keysOf(channel).forEach(need)
    ;[channel.output, ...Object.keys(channel.sends)].forEach(pass)
  }
  pass(channelId)

  const { arrangement, tracks } = project
  const channelOf = new Map(arrangement.rows.map((row) => [row.id, row.channelId]))
  const isNeeded = (id: string | null | undefined) => id !== null && id !== undefined && needed.has(id)
  // A closed hi-hat cuts the open one short, also where only the open one is heard.
  const chokes = new Set(tracks.filter((t) => isNeeded(t.channelId)).map((t) => t.chokeGroup))
  chokes.delete(null)
  return {
    ...project,
    tracks: tracks.filter((track) => isNeeded(track.channelId) || chokes.has(track.chokeGroup)),
    arrangement: {
      ...arrangement,
      clips: arrangement.clips.filter((c) => {
        if (c.type === 'audio') return isNeeded(channelOf.get(c.rowId))
        return c.type !== 'automation' || c.target.channelId !== MASTER || c.target.effectId === null
      }),
    },
    mixer: mixer.map((c) => ({ ...c, solo: c.id === channelId })),
    // Its fader works the same on each of them as on all together. Effects do not.
    master: { ...project.master, effects: [] },
  }
}
