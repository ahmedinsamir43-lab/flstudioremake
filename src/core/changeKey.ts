import { harmonyKey } from './harmony'
import { isInKey, SCALES, snapToKey } from './music'
import type { MusicalKey, Note, Project, Track } from './schema'

const mod12 = (n: number) => ((n % 12) + 12) % 12

export const isSameKey = (a: MusicalKey, b: MusicalKey) => a.root === b.root && a.scale === b.scale

/** Whether the chord on the root sounds bright. Decides between a minor and a major chord sample. */
export const hasMajorThird = (key: MusicalKey) => SCALES[key.scale].intervals.includes(4)

/**
 * The same note in another key. It keeps its place in the scale, so the third
 * stays the third, whether that is a minor or a major one over there. A note
 * outside of the old key was put there on purpose and only moves with the root.
 */
export function pitchInKey(pitch: number, from: MusicalKey, to: MusicalKey): number {
  const up = mod12(to.root - from.root)
  let moved = pitch + (up <= 6 ? up : up - 12)
  if (from.scale !== to.scale) {
    // Pentatonic scales leave out steps, so places are counted in the full scale.
    const place = SCALES[harmonyKey(from).scale].intervals.indexOf(mod12(moved - to.root))
    if (place !== -1) {
      const root = moved - mod12(moved - to.root)
      moved = root + SCALES[harmonyKey(to).scale].intervals[place]!
      if (!isInKey(moved, to)) moved = snapToKey(moved, to)
    }
  }
  if (moved < 0) return moved + 12
  return moved > 127 ? moved - 12 : moved
}

/** Where two notes of a chord end up on one pitch, the louder stays. */
function moveNotes(notes: readonly Note[], from: MusicalKey, to: MusicalKey): Note[] {
  const kept = new Map<string, Note>()
  for (const note of notes) {
    const pitch = pitchInKey(note.pitch, from, to)
    const place = `${note.start}:${pitch}`
    const rival = kept.get(place)
    if (!rival || note.velocity > rival.velocity) kept.set(place, { ...note, pitch })
  }
  return [...kept.values()]
}

/** Puts the whole song into another key. Drums stay as they are. */
export function changeKey(
  project: Project,
  key: MusicalKey,
  isPitched: (track: Track) => boolean,
): Project {
  if (isSameKey(project.key, key)) return project
  const pitched = new Set(project.tracks.filter(isPitched).map((track) => track.id))
  return {
    ...project,
    key,
    patterns: project.patterns.map((pattern) => ({
      ...pattern,
      lanes: Object.fromEntries(
        Object.entries(pattern.lanes).map(([id, notes]) => [
          id,
          pitched.has(id) ? moveNotes(notes, project.key, key) : notes,
        ]),
      ),
    })),
  }
}
