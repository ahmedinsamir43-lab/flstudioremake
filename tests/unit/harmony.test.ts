import { describe, expect, it } from 'vitest'
import {
  chordInKey,
  chordsAfter,
  chordsOfKey,
  describeOver,
  nameChord,
  progressionsFor,
  voiceChord,
} from '../../src/core/harmony'
import { isInKey, stepInKey, stepsBetween } from '../../src/core/music'
import { SCALE_IDS, type MusicalKey } from '../../src/core/schema'

const C_MAJOR: MusicalKey = { root: 0, scale: 'major' }
const F_MINOR: MusicalKey = { root: 5, scale: 'minor' }

describe('steps of a scale', () => {
  it('skip what is outside', () => {
    expect(stepInKey(60, 1, C_MAJOR)).toBe(62)
    expect(stepInKey(64, 1, C_MAJOR)).toBe(65)
    expect(stepInKey(60, -1, C_MAJOR)).toBe(59)
  })
  it('are counted in both directions', () => {
    expect(stepsBetween(60, 72, C_MAJOR)).toBe(7)
    expect(stepsBetween(67, 60, C_MAJOR)).toBe(-4)
    expect(stepInKey(67, stepsBetween(67, 60, C_MAJOR), C_MAJOR)).toBe(60)
  })
})

describe('chords of a key', () => {
  it('have the names and numbers from the textbook', () => {
    expect(chordsOfKey(C_MAJOR).map((c) => c.name)).toEqual(['C', 'Dm', 'Em', 'F', 'G', 'Am', 'B°'])
    expect(chordsOfKey(C_MAJOR).map((c) => c.numeral)).toEqual([
      'I',
      'ii',
      'iii',
      'IV',
      'V',
      'vi',
      'vii°',
    ])
    expect(chordsOfKey(F_MINOR).map((c) => c.name)).toEqual(['Fm', 'G°', 'A♭', 'B♭m', 'Cm', 'D♭', 'E♭'])
    expect(chordsOfKey(C_MAJOR, 4).map((c) => c.name)[4]).toBe('G7')
  })

  it('are seven nameable chords inside the key, in every key and scale', () => {
    for (const scale of SCALE_IDS) {
      for (let root = 0; root < 12; root++) {
        for (const size of [3, 4]) {
          const key = { root, scale }
          const chords = chordsOfKey(key, size)
          expect(chords).toHaveLength(7)
          for (const chord of chords) {
            expect(chord.intervals).toHaveLength(size)
            const pitches = chord.intervals.map((i) => 60 + chord.root + i)
            expect(nameChord(pitches, key), `${chord.name} in ${root} ${scale}`).not.toBeNull()
          }
        }
      }
    }
  })

  it('build on the note that was clicked', () => {
    expect(chordInKey(62, C_MAJOR)).toEqual([62, 65, 69])
    expect(chordInKey(61, C_MAJOR)[0]).toBe(60)
  })
})

describe('what comes next', () => {
  it('leaves out chords that sound like a mistake, in every key', () => {
    for (const scale of SCALE_IDS) {
      const key = { root: 9, scale }
      const chords = chordsOfKey(key)
      const firm = (degree: number) => !/[°+]/.test(chords[degree]!.name)
      const progressions = progressionsFor(key)
      expect(progressions.length, scale).toBeGreaterThanOrEqual(4)
      expect(progressions.every(({ degrees }) => degrees.every(firm))).toBe(true)
      for (const { degree } of chords) {
        const next = chordsAfter(degree, key)
        expect(next.length, `after ${chords[degree]!.name} in ${scale}`).toBeGreaterThan(0)
        expect(next.every(firm)).toBe(true)
      }
    }
    // Night drive needs the major chord on the third step, which harmonic minor does not have.
    expect(progressionsFor({ root: 9, scale: 'harmonicMinor' }).map((p) => p.name)).toContain('Drama')
    expect(progressionsFor({ root: 9, scale: 'minor' })[0]!.name).toBe('Night drive')
  })

  it('only suggests chords that exist, and never the same one', () => {
    for (const key of [C_MAJOR, F_MINOR]) {
      for (let degree = 0; degree < 7; degree++) {
        const next = chordsAfter(degree, key)
        expect(next.length).toBeGreaterThan(0)
        expect(next.every((d) => d >= 0 && d < 7 && d !== degree)).toBe(true)
      }
      for (const { degrees } of progressionsFor(key)) {
        expect(degrees.every((d) => d >= 0 && d < 7)).toBe(true)
      }
    }
  })
})

describe('voicing', () => {
  it('starts on the root and then moves the hand as little as possible', () => {
    const am = voiceChord(9, [0, 3, 7], [])
    expect(am[0]! % 12).toBe(9)
    const f = voiceChord(5, [0, 4, 7], am)
    // A minor to F major shares two notes, only one moves.
    expect(f.filter((p) => am.includes(p))).toHaveLength(2)
  })
  it('keeps every chord playable, wherever the last one was', () => {
    for (const before of [
      [0, 3, 7],
      [120, 123, 127],
    ]) {
      const chord = voiceChord(2, [0, 4, 7, 11], before)
      expect(chord).toHaveLength(4)
      expect(chord.every((p) => p >= 0 && p <= 127)).toBe(true)
    }
  })
})

describe('naming', () => {
  it('knows inversions and leaves clusters alone', () => {
    expect(nameChord([60, 64, 67], C_MAJOR)?.name).toBe('C')
    expect(nameChord([64, 67, 72], C_MAJOR)?.name).toBe('C/E')
    expect(nameChord([60], C_MAJOR)).toBeNull()
    expect(nameChord([60, 61, 62, 63], C_MAJOR)).toBeNull()
  })
  it('says what a note does over a chord', () => {
    const c = nameChord([60, 64, 67], C_MAJOR)
    expect(describeOver(76, c, C_MAJOR)).toBe('the third of C')
    expect(describeOver(74, c, C_MAJOR)).toBe('a passing note over C')
    expect(describeOver(73, c, C_MAJOR)).toBe('outside C major')
    expect(isInKey(73, C_MAJOR)).toBe(false)
  })
})
