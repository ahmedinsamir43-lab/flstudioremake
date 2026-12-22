import type { MusicalKey, ScaleId } from './schema'

const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const
const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'] as const
/** For keys without a signature: the spelling people use when no key is asked for. */
const MIXED = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'] as const

export const SCALES: Record<ScaleId, { label: string; intervals: readonly number[] }> = {
  major: { label: 'major', intervals: [0, 2, 4, 5, 7, 9, 11] },
  minor: { label: 'minor', intervals: [0, 2, 3, 5, 7, 8, 10] },
  harmonicMinor: { label: 'harmonic minor', intervals: [0, 2, 3, 5, 7, 8, 11] },
  dorian: { label: 'dorian', intervals: [0, 2, 3, 5, 7, 9, 10] },
  phrygian: { label: 'phrygian', intervals: [0, 1, 3, 5, 7, 8, 10] },
  mixolydian: { label: 'mixolydian', intervals: [0, 2, 4, 5, 7, 9, 10] },
  majorPentatonic: { label: 'major pentatonic', intervals: [0, 2, 4, 7, 9] },
  minorPentatonic: { label: 'minor pentatonic', intervals: [0, 3, 5, 7, 10] },
}

const mod12 = (n: number) => ((n % 12) + 12) % 12

/** Semitones from the root up to the major key with the same signature. */
const PARENT_MAJOR: Record<ScaleId, number> = {
  major: 0,
  minor: 3,
  harmonicMinor: 3,
  dorian: 10,
  phrygian: 8,
  mixolydian: 5,
  majorPentatonic: 0,
  minorPentatonic: 3,
}
const FLAT_SIGNATURES = [1, 3, 5, 8, 10]

/** Name of a pitch class as the key spells it: D♭ in F minor, but C♯ in A major. */
export function noteName(pitch: number, key: MusicalKey): string {
  const pc = mod12(pitch)
  // The raised seventh leads up to the root, so it is a sharp even in flat keys.
  if (key.scale === 'harmonicMinor' && pc === mod12(key.root - 1)) return SHARPS[pc]!
  const parent = mod12(key.root + PARENT_MAJOR[key.scale])
  // Six sharps or six flats: F♯ major is as common as E♭ minor.
  const flat = FLAT_SIGNATURES.includes(parent) || (parent === 6 && key.root !== 6)
  return (parent === 0 ? MIXED : flat ? FLATS : SHARPS)[pc]!
}

export const keyLabel = (key: MusicalKey) =>
  `${noteName(key.root, key)} ${SCALES[key.scale].label}`

/** Whether two keys are made of the same notes, like A minor and C major. */
export const sharesNotes = (a: MusicalKey, b: MusicalKey) =>
  mod12(a.root + PARENT_MAJOR[a.scale]) === mod12(b.root + PARENT_MAJOR[b.scale])

/** MIDI 60 is C4. */
export const pitchLabel = (pitch: number, key: MusicalKey) =>
  `${noteName(pitch, key)}${Math.floor(pitch / 12) - 1}`

export const isInKey = (pitch: number, key: MusicalKey) =>
  SCALES[key.scale].intervals.includes(mod12(pitch - key.root))

/** Closest pitch that belongs to the key. On a tie the lower one wins. */
export function snapToKey(pitch: number, key: MusicalKey): number {
  for (let distance = 0; distance < 12; distance++) {
    if (isInKey(pitch - distance, key)) return pitch - distance
    if (isInKey(pitch + distance, key)) return pitch + distance
  }
  return pitch
}

/** The key's root note that lies closest to a sound's own pitch. */
export function rootNear(pitch: number, key: MusicalKey): number {
  const up = mod12(key.root - pitch)
  return up <= 6 ? pitch + up : pitch + up - 12
}

/** Moves a pitch by steps of the scale. A pitch outside of it first goes to the next one inside. */
export function stepInKey(pitch: number, steps: number, key: MusicalKey): number {
  const direction = Math.sign(steps)
  let at = pitch
  for (let left = Math.abs(steps); left > 0; left--) {
    do at += direction
    while (!isInKey(at, key))
  }
  return at
}

/** How many scale steps lie between two pitches, negative on the way down. */
export function stepsBetween(from: number, to: number, key: MusicalKey): number {
  const direction = Math.sign(to - from)
  let steps = 0
  for (let at = from; at !== to; ) {
    at += direction
    if (isInKey(at, key)) steps += direction
  }
  return steps
}
