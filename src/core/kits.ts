import { createArrangement } from './arrangement'
import { addTrack, createPattern, setTrackSound, updateTrack, type SoundRef } from './commands'
import { newId } from './id'
import { copyEffects, createChannel, findChannel } from './mixer'
import type { MixerChannel, Project, Track } from './schema'

/**
 * A kit is a project without notes. That way it is checked, stored and lifted
 * to newer versions like any other project.
 */
export type Kit = Project

export const kitFromProject = (project: Project, name: string): Kit => ({
  ...project,
  id: newId(),
  name: name.trim().slice(0, 80) || project.name,
  createdAt: Date.now(),
  tracks: project.tracks.map(audible),
  patterns: [createPattern('Pattern 1')],
  arrangement: createArrangement(),
  // The channels of rows belong to the song, those of tracks to the kit.
  mixer: project.mixer
    .filter((c) => c.kind !== 'insert' || project.tracks.some((t) => t.channelId === c.id))
    .map((channel) => ({ ...channel, mute: false, solo: false })),
})

/** A new project that starts with the tracks of a kit. */
export const projectFromKit = (kit: Kit): Project => ({
  ...kit,
  id: newId(),
  tracks: kit.tracks.map((track) => ({ ...track, id: newId() })),
  patterns: [createPattern('Pattern 1')],
  arrangement: createArrangement(),
})

/** Mute and solo belong to a moment, not to a kit. */
const audible = (track: Track): Track => ({
  ...track,
  channel: { ...track.channel, mute: false, solo: false },
})

/**
 * What a track of a kit brings along from its mixer. Its sends go to the
 * returns of the same name, the groups of the kit stay behind.
 */
function channelFrom(kit: Kit, part: Track, project: Project, id: string): MixerChannel {
  const source = findChannel(kit, part.channelId)
  if (!source) return createChannel('insert', { id })
  const sends = Object.entries(source.sends).flatMap(([returnId, gainDb]) => {
    const name = findChannel(kit, returnId)?.name
    const target = project.mixer.find((c) => c.kind === 'return' && c.name === name)
    return target ? [[target.id, gainDb] as const] : []
  })
  const { name, color, gainDb, pan } = source
  // A compressor that listened to another channel listens to its own signal now.
  const effects = copyEffects(source.effects).map((e) => (e.type === 'compressor' ? { ...e, key: null } : e))
  return createChannel('insert', { id, name, color, gainDb, pan, sends: Object.fromEntries(sends), effects })
}

/** `category` is what a sound is used for, like `Kicks` or `Bass`. */
export type FindSound = (soundId: string) => (SoundRef & { category: string }) | undefined

/**
 * Puts a kit under the beat that is there. A track of the kit replaces the
 * sound of the track with the same name, or else of one with the same kind of
 * sound. The steps stay. Tracks the project lacks are added, others are left
 * alone.
 */
export function applyKit(project: Project, kit: Kit, find: FindSound): Project {
  const pairs = new Map<Track, Track>()
  const free = new Set(project.tracks)
  const match = (fits: (part: Track, track: Track) => boolean) => {
    for (const part of kit.tracks) {
      if (pairs.has(part)) continue
      const track = [...free].find((t) => fits(part, t))
      if (!track) continue
      pairs.set(part, track)
      free.delete(track)
    }
  }
  const kind = (track: Track) => find(track.instrument.soundId)?.category
  match((part, track) => part.name.toLowerCase() === track.name.toLowerCase())
  match((part, track) => kind(part) !== undefined && kind(part) === kind(track))

  let next = project
  for (const part of kit.tracks) {
    const track = pairs.get(part)
    const sound = find(part.instrument.soundId)
    if (!sound) continue
    if (!track) {
      const added = { ...audible(part), id: newId(), channelId: newId() }
      next = { ...next, mixer: [...next.mixer, channelFrom(kit, part, next, added.channelId)] }
      next = addTrack(next, added)
      continue
    }
    next = setTrackSound(next, track.id, sound, find(track.instrument.soundId))
    next = updateTrack(next, track.id, {
      instrument: part.instrument,
      chokeGroup: part.chokeGroup,
      channel: { ...track.channel, gainDb: part.channel.gainDb, pan: part.channel.pan },
    })
    // Effects come along, unless somebody has set up some for the track already.
    const { channelId } = track
    if (findChannel(next, channelId)?.effects.length) continue
    const { effects } = channelFrom(kit, part, next, channelId)
    if (effects.length) {
      next = { ...next, mixer: next.mixer.map((c) => (c.id === channelId ? { ...c, effects } : c)) }
    }
  }
  return next
}
