import { isInKey, noteName, SCALES, snapToKey, stepInKey } from './music'
import type { MusicalKey, ScaleId } from './schema'

/**
 * Chords for people who do not want to think about chords, and names for those
 * who do. Everything here is ordinary theory in tables, nothing is generated.
 */

export interface ChordType {
  /** Behind the root note, like the m in Am. */
  suffix: string
  intervals: readonly number[]
}

export const CHORD_TYPES: readonly ChordType[] = [
  { suffix: '', intervals: [0, 4, 7] }, // Major
  { suffix: 'm', intervals: [0, 3, 7] }, // Minor
  { suffix: '5', intervals: [0, 7] }, // Power chord
  { suffix: 'sus2', intervals: [0, 2, 7] }, // Suspended second
  { suffix: 'sus4', intervals: [0, 5, 7] }, // Suspended fourth
  { suffix: '°', intervals: [0, 3, 6] }, // Diminished
  { suffix: '+', intervals: [0, 4, 8] }, // Augmented
  { suffix: 'maj7', intervals: [0, 4, 7, 11] }, // Major seventh
  { suffix: 'm7', intervals: [0, 3, 7, 10] }, // Minor seventh
  { suffix: '7', intervals: [0, 4, 7, 10] }, // Seventh
  { suffix: 'm7♭5', intervals: [0, 3, 6, 10] }, // Half-diminished
  { suffix: '°7', intervals: [0, 3, 6, 9] }, // Diminished seventh
  { suffix: 'm(maj7)', intervals: [0, 3, 7, 11] }, // Minor major seventh
  { suffix: '+maj7', intervals: [0, 4, 8, 11] }, // Augmented major seventh
  { suffix: 'add9', intervals: [0, 4, 7, 14] }, // Added ninth
  { suffix: 'madd9', intervals: [0, 3, 7, 14] }, // Minor added ninth
  { suffix: 'maj9', intervals: [0, 4, 7, 11, 14] }, // Major ninth
  { suffix: 'm9', intervals: [0, 3, 7, 10, 14] }, // Minor ninth
]

const mod12 = (n: number) => ((n % 12) + 12) % 12

/** Pentatonic scales have gaps where chords need notes, so their full scale steps in. */
const FULL_SCALE: Partial<Record<ScaleId, ScaleId>> = {
  majorPentatonic: 'major',
  minorPentatonic: 'minor',
}
export const harmonyKey = (key: MusicalKey): MusicalKey => ({
  ...key,
  scale: FULL_SCALE[key.scale] ?? key.scale,
})

const typeOf = (intervals: readonly number[]) =>
  CHORD_TYPES.find(
    (type) =>
      type.intervals.length === intervals.length && type.intervals.every((v, i) => v === intervals[i]),
  )

/** A chord on a note of the key, built from the notes of the key. `size` 3 is a triad. */
export function chordInKey(pitch: number, key: MusicalKey, size = 3): number[] {
  const full = harmonyKey(key)
  const root = snapToKey(pitch, full)
  return Array.from({ length: size }, (_, i) => (i === 0 ? root : stepInKey(root, i * 2, full)))
}

export interface KeyChord {
  /** 0 is the chord on the root of the key. */
  degree: number
  /** Pitch class. */
  root: number
  intervals: readonly number[]
  name: string
  /** As musicians count them: upper case is major, lower case is minor. */
  numeral: string
}

const NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII']

/** The seven chords that belong to a key. */
export function chordsOfKey(key: MusicalKey, size = 3): KeyChord[] {
  const full = harmonyKey(key)
  return SCALES[full.scale].intervals.map((interval, degree) => {
    const pitch = 60 + key.root + interval
    const pitches = chordInKey(pitch, full, size)
    const intervals = pitches.map((p) => p - pitch)
    const minorThird = intervals[1] === 3
    const mark = intervals[2] === 6 ? '°' : intervals[2] === 8 ? '+' : ''
    const numeral = NUMERALS[degree]!
    return {
      degree,
      root: mod12(pitch),
      intervals,
      name: `${noteName(pitch, key)}${typeOf(intervals)?.suffix ?? ''}`,
      numeral: `${minorThird ? numeral.toLowerCase() : numeral}${mark}`,
    }
  })
}

const isMinor = (key: MusicalKey) => SCALES[harmonyKey(key).scale].intervals[2] === 3

/** Where a chord usually wants to go, the strongest pull first. */
const NEXT = {
  major: [
    [4, 3, 5],
    [4, 6],
    [5, 3],
    [4, 0, 1],
    [0, 5],
    [3, 1, 4],
    [0, 2],
  ],
  minor: [
    [5, 3, 6],
    [4, 0],
    [5, 3, 6],
    [4, 0, 6],
    [0, 5],
    [2, 6, 3],
    [2, 0, 5],
  ],
} as const

/**
 * Whether a chord rests on a perfect fifth. The others, diminished and augmented,
 * belong to the key as well, but sound like a mistake to whoever did not mean them.
 */
const isStable = (degree: number, key: MusicalKey) => {
  const { intervals } = SCALES[harmonyKey(key).scale]
  return mod12(intervals[(degree + 4) % 7]! - intervals[degree]!) === 7
}

export const chordsAfter = (degree: number, key: MusicalKey): readonly number[] =>
  (NEXT[isMinor(key) ? 'minor' : 'major'][degree] ?? []).filter((next) => isStable(next, key))

export interface Progression {
  name: string
  degrees: readonly number[]
}

const PROGRESSIONS: Record<'major' | 'minor', readonly Progression[]> = {
  major: [
    { name: 'Anthem', degrees: [0, 4, 5, 3] },
    { name: 'Fifties', degrees: [0, 5, 3, 4] },
    { name: 'Lift', degrees: [5, 3, 0, 4] },
    { name: 'Late night', degrees: [1, 4, 0, 5] },
    { name: 'Open road', degrees: [3, 4, 2, 5] },
    { name: 'Two chords', degrees: [0, 3] },
    { name: 'Sundown', degrees: [0, 6, 3, 0] },
    { name: 'Front porch', degrees: [0, 6] },
  ],
  minor: [
    { name: 'Night drive', degrees: [0, 5, 2, 6] },
    { name: 'Stairs down', degrees: [0, 6, 5, 4] },
    { name: 'Tension', degrees: [0, 3, 5, 4] },
    { name: 'Soul', degrees: [0, 3, 6, 2] },
    { name: 'Rising', degrees: [5, 6, 0, 0] },
    { name: 'Two chords', degrees: [0, 5] },
    { name: 'Drama', degrees: [0, 5, 3, 4] },
    { name: 'Strut', degrees: [0, 3] },
    { name: 'Dorian road', degrees: [0, 2, 3, 0] },
    { name: 'Shadow', degrees: [0, 1] },
    { name: 'Dark stairs', degrees: [0, 2, 1, 0] },
  ],
}
const PROGRESSIONS_SHOWN = 6

/** Progressions whose chords all stand firm in this key. */
export const progressionsFor = (key: MusicalKey): readonly Progression[] =>
  PROGRESSIONS[isMinor(key) ? 'minor' : 'major']
    .filter(({ degrees }) => degrees.every((degree) => isStable(degree, key)))
    .slice(0, PROGRESSIONS_SHOWN)

/**
 * Puts a chord where the hand already is: of all inversions the one whose notes
 * lie closest to the chord before, or to `centre` if there is none.
 */
export function voiceChord(
  root: number,
  intervals: readonly number[],
  before: readonly number[],
  centre = 60,
): number[] {
  const target = before.length ? before : [centre]
  const middle = target.reduce((sum, p) => sum + p, 0) / target.length
  let best: number[] = []
  let bestCost = Infinity
  for (let octave = -2; octave <= 2; octave++) {
    const base = Math.round((middle - root) / 12 + octave) * 12 + root
    let pitches = intervals.map((i) => base + i)
    for (let turn = 0; turn < intervals.length; turn++) {
      const cost =
        pitches.reduce((sum, p) => sum + Math.min(...target.map((t) => Math.abs(p - t))), 0) +
        Math.abs(pitches.reduce((sum, p) => sum + p, 0) / pitches.length - middle) +
        // Without a chord before it, a chord stands on its root.
        (before.length ? 0 : turn * 12)
      if (cost < bestCost && pitches[0]! >= 0 && pitches.at(-1)! <= 127) {
        best = pitches
        bestCost = cost
      }
      pitches = [...pitches.slice(1), pitches[0]! + 12].sort((a, b) => a - b)
    }
  }
  return best
}

export interface NamedChord {
  name: string
  /** Pitch class. */
  root: number
  intervals: readonly number[]
}

/** The name of what sounds together, or null if it is not a common chord. */
export function nameChord(pitches: readonly number[], key: MusicalKey): NamedChord | null {
  if (!pitches.length) return null
  const bass = mod12(Math.min(...pitches))
  const classes = [...new Set(pitches.map(mod12))]
  if (classes.length < 2) return null
  // The lowest note is the most likely root.
  const roots = [bass, ...classes.filter((c) => c !== bass)]
  for (const root of roots) {
    const found = CHORD_TYPES.find((type) => {
      const wanted = new Set(type.intervals.map((i) => mod12(root + i)))
      return wanted.size === classes.length && classes.every((c) => wanted.has(c))
    })
    if (!found) continue
    const name = `${noteName(root, key)}${found.suffix}`
    return {
      name: root === bass ? name : `${name}/${noteName(bass, key)}`,
      root,
      intervals: found.intervals,
    }
  }
  return null
}

const ROLES: Record<number, string> = {
  0: 'root',
  2: 'ninth',
  3: 'third',
  4: 'third',
  5: 'fourth',
  6: 'fifth',
  7: 'fifth',
  8: 'fifth',
  9: 'seventh',
  10: 'seventh',
  11: 'seventh',
}

/** What a note does over a chord: "third of A♭", "outside F minor", "not in A♭". */
export function describeOver(pitch: number, chord: NamedChord | null, key: MusicalKey): string {
  if (!isInKey(pitch, harmonyKey(key))) {
    return `outside ${noteName(key.root, key)} ${SCALES[key.scale].label}`
  }
  if (!chord) return ''
  const interval = mod12(pitch - chord.root)
  const inside = chord.intervals.some((i) => mod12(i) === interval)
  const name = chord.name.split('/')[0]!
  return inside ? `the ${ROLES[interval] ?? 'colour'} of ${name}` : `a passing note over ${name}`
}
