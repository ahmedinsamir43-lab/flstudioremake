import { describe, expect, it } from 'vitest'
import { createTrack, addTrack, findPattern, renameTrack, duplicateTrack } from '../../src/core/commands'
import {
  clipNotes,
  createNote,
  moveIntoKey,
  outsideKey,
  placeClip,
  placeFor,
  putNotes,
  quantizeNotes,
  removeNotes,
  resizeNotes,
  roomFor,
  shiftNotes,
  strumNotes,
  strumOf,
  transposeInKey,
  transposeNotes,
} from '../../src/core/notes'
import { parseProject } from '../../src/core/migrations'
import type { MusicalKey } from '../../src/core/schema'
import { bass, emptyProject } from './helpers'

const END = 1920
const A_MINOR: MusicalKey = { root: 9, scale: 'minor' }

const note = (start: number, pitch: number, duration = 120, velocity = 100) =>
  createNote({ start, duration, pitch, velocity })
const places = (notes: readonly { start: number; pitch: number; duration: number }[]) =>
  notes.map((n) => [n.start, n.pitch, n.duration])

function melodyProject() {
  const track = createTrack(bass())
  const project = addTrack(emptyProject(), track)
  return { project, patternId: project.patterns[0]!.id, trackId: track.id }
}

describe('notes in a lane', () => {
  it('are added, replaced by id and removed', () => {
    const { project, patternId, trackId } = melodyProject()
    const lane = (p: typeof project) => findPattern(p, patternId)!.lanes[trackId] ?? []
    const [a, b] = [note(0, 60), note(480, 64)]
    const both = putNotes(project, patternId, trackId, [a, b])
    expect(lane(both)).toEqual([a, b])
    const moved = putNotes(both, patternId, trackId, [{ ...a, pitch: 62 }])
    expect(lane(moved)).toEqual([{ ...a, pitch: 62 }, b])
    expect(lane(removeNotes(moved, patternId, trackId, new Set([a.id])))).toEqual([b])
  })

  it('return the same project when nothing changes, so history stays clean', () => {
    const { project, patternId, trackId } = melodyProject()
    const a = note(0, 60)
    const one = putNotes(project, patternId, trackId, [a])
    expect(putNotes(one, patternId, trackId, [])).toBe(one)
    expect(putNotes(one, patternId, trackId, [{ ...a }])).toBe(one)
    expect(removeNotes(one, patternId, trackId, new Set(['nobody']))).toBe(one)
  })
})

describe('moving a group', () => {
  it('stops as one at both ends of the pattern', () => {
    const group = [note(240, 60), note(480, 64, 240)]
    expect(places(shiftNotes(group, -1000, END))).toEqual([
      [0, 60, 120],
      [240, 64, 240],
    ])
    expect(places(shiftNotes(group, 5000, END))).toEqual([
      [1440, 60, 120],
      [1680, 64, 240],
    ])
  })

  it('stops as one at the highest and lowest key', () => {
    expect(transposeNotes([note(0, 120), note(0, 124)], 12).map((n) => n.pitch)).toEqual([123, 127])
    expect(transposeNotes([note(0, 3), note(0, 9)], -12).map((n) => n.pitch)).toEqual([0, 6])
  })

  it('climbs the scale instead of the keys when it stays in key', () => {
    const chord = [note(0, 57), note(0, 60), note(0, 64)]
    // A minor, one step up is B diminished.
    expect(transposeInKey(chord, 1, A_MINOR).map((n) => n.pitch)).toEqual([59, 62, 65])
    expect(transposeInKey(chord, 7, A_MINOR).map((n) => n.pitch)).toEqual([69, 72, 76])
  })
})

describe('length', () => {
  it('changes for all, but never below the grid or past the end', () => {
    const group = [note(0, 60, 120), note(1800, 64, 60)]
    expect(resizeNotes(group, 240, 120, END).map((n) => n.duration)).toEqual([360, 120])
    expect(resizeNotes(group, -500, 60, END).map((n) => n.duration)).toEqual([60, 60])
  })

  it('of a new note ends where the next one on that key begins', () => {
    const lane = [note(480, 60), note(240, 61)]
    expect(roomFor(lane, 0, 60, END)).toBe(480)
    expect(roomFor(lane, 600, 60, END)).toBe(1320)
  })
})

describe('quantize', () => {
  it('moves starts to the grid, keeps lengths and wraps the end to the first beat', () => {
    const played = [note(7, 60, 200), note(230, 62, 200), note(1900, 64, 100)]
    expect(places(quantizeNotes(played, 120, END))).toEqual([
      [0, 60, 200],
      [240, 62, 200],
      [0, 64, 100],
    ])
  })

  it('keeps the louder of two notes that meet', () => {
    const meeting = [note(5, 60, 120, 80), note(115, 60, 120, 110), note(118, 60, 120, 90)]
    const result = quantizeNotes(meeting, 120, END)
    expect(result.map((n) => [n.start, n.velocity])).toEqual([
      [0, 80],
      [120, 110],
    ])
  })
})

describe('the key', () => {
  it('finds what is outside and moves only that', () => {
    const lane = [note(0, 57), note(120, 58), note(240, 61)]
    expect(outsideKey(lane, A_MINOR).map((n) => n.pitch)).toEqual([58, 61])
    expect(moveIntoKey(lane, A_MINOR).map((n) => n.pitch)).toEqual([57, 60])
  })
})

describe('copy and paste', () => {
  it('keeps the shape and rounds the length up to the grid', () => {
    const clip = clipNotes([note(250, 60, 100), note(400, 64, 100)], 120)!
    expect(clip.length % 120).toBe(0)
    const pasted = placeClip(clip, 960, END)
    expect(pasted[1]!.start - pasted[0]!.start).toBe(150)
    expect(new Set(pasted.map((n) => n.id)).size).toBe(2)
  })

  it('drops what does not fit and cuts what sticks out', () => {
    const clip = clipNotes([note(0, 60, 240), note(480, 64, 480)], 120)!
    const pasted = placeClip(clip, 1440, END)
    expect(pasted.every((n) => n.start + n.duration <= END)).toBe(true)
    expect(placeClip(clip, END, END)).toEqual([])
  })

  it('puts the copy behind the original', () => {
    const lane = [note(0, 60, 480), note(480, 64, 480)]
    expect(placeFor(clipNotes(lane, 120)!, lane)).toBe(960)
  })

  it('has nothing to copy from nothing', () => {
    expect(clipNotes([], 120)).toBeNull()
  })
})

describe('names', () => {
  it('stay within the limit, so a copy of a long one can still be opened', () => {
    const { project, trackId } = melodyProject()
    const long = renameTrack(project, trackId, 'x'.repeat(80))
    const { project: copied } = duplicateTrack(long, trackId)!
    expect(copied.tracks[1]!.name).toHaveLength(77)
    expect(() => parseProject(copied)).not.toThrow()
  })
})

describe('strumming', () => {
  const chord = [note(0, 48, 480), note(0, 52, 480), note(0, 55, 480)]

  it('spreads a chord from either side and keeps its end', () => {
    const down = strumNotes(chord, 'down')
    expect(places(down)).toEqual([[0, 48, 480], [12, 52, 468], [24, 55, 456]]) // prettier-ignore
    const up = strumNotes(down, 'up')
    expect(places(up)).toEqual([[0, 55, 480], [12, 52, 468], [24, 48, 456]]) // prettier-ignore
    expect([chord, down, up].map(strumOf)).toEqual(['together', 'down', 'up'])
    expect(places(strumNotes(up, 'together')).sort()).toEqual(places(chord).sort())
  })

  it('leaves melodies alone, and chords that follow each other apart', () => {
    const melody = [note(0, 60, 60), note(60, 62, 60), note(120, 64, 60)]
    expect(strumOf(melody)).toBeNull()
    expect(places(strumNotes(melody, 'down'))).toEqual(places(melody))
    const two = strumNotes([...chord, ...shiftNotes(chord, 480, 960)], 'down')
    expect(two.map((n) => n.start)).toEqual([0, 12, 24, 480, 492, 504])
  })
})
