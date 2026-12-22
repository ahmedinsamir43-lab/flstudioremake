import { changeKey, hasMajorThird } from '../core/changeKey'
import { setTrackSound } from '../core/commands'
import type { MusicalKey, Project, Track } from '../core/schema'
import { chordTwin, findSound } from './catalog'

/** What a key means for a song depends on its sounds: drums have none, chord samples are bound to one. */

export const isPitchedTrack = (track: Track) => findSound(track.instrument.soundId)?.pitched ?? false

/** A song in another key: the notes move, and chord samples change between minor and major. */
export function moveToKey(project: Project, key: MusicalKey): Project {
  let next = changeKey(project, key, isPitchedTrack)
  if (hasMajorThird(project.key) === hasMajorThird(key)) return next
  for (const track of project.tracks) {
    const sound = findSound(track.instrument.soundId)
    const twin = sound && chordTwin(sound)
    if (twin) next = setTrackSound(next, track.id, twin, sound)
  }
  return next
}

/** The track to write a melody on. Basses only when there is nothing else. */
export function findMelodyTrack(project: Project): Track | undefined {
  const pitched = project.tracks.filter(isPitchedTrack)
  return pitched.find((t) => findSound(t.instrument.soundId)?.group !== 'bass') ?? pitched[0]
}
