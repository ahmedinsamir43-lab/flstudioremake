import { createArrangement } from '../../src/core/arrangement'
import { addTrack, createPattern, createTrack, type SoundRef } from '../../src/core/commands'
import { createReturns } from '../../src/core/mixer'
import type { SampleInfo } from '../../src/core/samples'
import { SCHEMA_VERSION, type Project } from '../../src/core/schema'
import { setStep } from '../../src/core/steps'

export const drum = (id = 'kick'): SoundRef => ({ id, name: id, rootPitch: 60, pitched: false, color: 'ember' })
export const bass = (id = '808'): SoundRef => ({ id, name: id, rootPitch: 36, pitched: true, color: 'cobalt' })

export const sampleInfo = (patch: Partial<SampleInfo> = {}): SampleInfo => ({
  id: 'own.a1',
  name: 'Attic Snare',
  category: 'Snares',
  pack: 'Attic',
  tags: [],
  license: 'recorded myself',
  pitched: false,
  root: 60,
  key: null,
  bpm: null,
  seconds: 0.4,
  peaks: [0.2, 1, 0.5],
  addedAt: 5,
  ...patch,
})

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
    arrangement: createArrangement(),
    mixer: createReturns(),
    master: { gainDb: 0, effects: [] },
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
