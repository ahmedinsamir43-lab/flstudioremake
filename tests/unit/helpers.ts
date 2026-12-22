import { addTrack, createPattern, createTrack, type SoundRef } from '../../src/core/commands'
import { SCHEMA_VERSION, type Project } from '../../src/core/schema'
import { setStep } from '../../src/core/steps'

export const drum = (id = 'kick'): SoundRef => ({ id, name: id, rootPitch: 60, pitched: false, color: 'ember' })
export const bass = (id = '808'): SoundRef => ({ id, name: id, rootPitch: 36, pitched: true, color: 'cobalt' })

export function emptyProject(patch: Partial<Project> = {}): Project {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: 'p1',
    name: 'Test',
    createdAt: 0,
    bpm: 120,
    timeSignature: { beats: 4, unit: 4 },
    key: { root: 9, scale: 'minor' },
    swing: 50,
    tracks: [],
    patterns: [createPattern('Pattern 1')],
    master: { gainDb: 0 },
    ...patch,
  }
}

/** A project with one drum track and hits on the given steps. */
export function drumProject(steps: number[], patch: Partial<Project> = {}) {
  const track = createTrack(drum())
  let project = addTrack(emptyProject(patch), track)
  const patternId = project.patterns[0]!.id
  for (const step of steps) {
    project = setStep(project, patternId, track.id, step, { velocity: 100, pitch: 60 })
  }
  return { project, patternId, trackId: track.id }
}
