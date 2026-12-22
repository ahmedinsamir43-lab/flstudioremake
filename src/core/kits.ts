import { createArrangement } from './arrangement'
import { addTrack, createPattern, setTrackSound, updateTrack, type SoundRef } from './commands'
import { newId } from './id'
import type { Project, Track } from './schema'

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
      next = addTrack(next, { ...audible(part), id: newId() })
      continue
    }
    next = setTrackSound(next, track.id, sound, find(track.instrument.soundId))
    next = updateTrack(next, track.id, {
      instrument: part.instrument,
      chokeGroup: part.chokeGroup,
      channel: { ...track.channel, gainDb: part.channel.gainDb, pan: part.channel.pan },
    })
  }
  return next
}
