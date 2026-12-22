import { describe, expect, it } from 'vitest'
import {
  addRow,
  addSection,
  copyClips,
  createAudioClip,
  createPatternClip,
  cutSection,
  duplicateSection,
  groupRows,
  insertTime,
  layOutPatterns,
  makeUnique,
  moveClips,
  moveRow,
  placeSection,
  putClips,
  removeRow,
  removeTime,
  resizeClips,
  SECTION_KINDS,
  setLoop,
  splitClips,
  ungroup,
  updateAudioClips,
  updateGroup,
  updateRow,
} from '../../src/core/arrangement'
import { addPattern, removePattern, soundIdsOf, updateProject } from '../../src/core/commands'
import { createNote, putNotes } from '../../src/core/notes'
import type { Clip, Project } from '../../src/core/schema'
import {
  audibleRows,
  clipEnd,
  collectAudio,
  collectSong,
  collectSongHeld,
  patternPosition,
  songCycle,
  songTicks,
} from '../../src/core/song'
import { setStep } from '../../src/core/steps'
import { drumProject } from './helpers'

const BAR = 1920
const [INTRO, VERSE] = SECTION_KINDS as [(typeof SECTION_KINDS)[number], (typeof SECTION_KINDS)[number]]
const ids = (...clips: Clip[]) => new Set(clips.map((c) => c.id))

/** A one bar pattern with hits on steps 0 and 8, and rows to put it on. */
function setup(patch: Partial<Project> = {}) {
  const { project, trackId, patternId } = drumProject([0, 8], patch)
  const [a, b, c] = project.arrangement.rows.map((r) => r.id) as [string, string, string]
  const clip = (rowId: string, bar: number, bars = 1, offset = 0) => ({
    ...createPatternClip(project, project.patterns[0]!, rowId, bar * BAR),
    length: bars * BAR,
    offset,
  })
  return { project, trackId, patternId, a, b, c, clip }
}
/** What lies on a row, as bars from and to. */
const row = (project: Project, rowId: string) =>
  project.arrangement.clips
    .filter((c) => c.rowId === rowId)
    .sort((x, y) => x.start - y.start)
    .map((c) => [c.start / BAR, clipEnd(project, c) / BAR])
const heard = (project: Project, from: number, to: number) =>
  collectSong(project, from, to).map((n) => from + n.offset)

describe('clips', () => {
  it('make room for themselves, without a trace where they lie', () => {
    const { project, a, b, clip } = setup()
    const long = putClips(project, [clip(a, 0, 8), clip(b, 0, 8)])
    const cut = putClips(long, [clip(a, 2, 2)])
    expect(row(cut, a)).toEqual([
      [0, 2],
      [2, 4],
      [4, 8],
    ])
    expect(row(cut, b)).toEqual([[0, 8]])
    expect(row(putClips(cut, [clip(a, 1, 7)]), a)).toEqual([
      [0, 1],
      [1, 8],
    ])
    // Every clip has a name of its own, also the piece behind a gap.
    expect(new Set(cut.arrangement.clips.map((c) => c.id)).size).toBe(4)
  })

  it('go on playing at the right place behind a cut', () => {
    const { project, a, clip } = setup()
    const whole = clip(a, 0, 4)
    const before = putClips(project, [whole])
    const after = splitClips(before, ids(whole), BAR * 1.5)
    expect(row(after, a)).toEqual([
      [0, 1.5],
      [1.5, 4],
    ])
    expect(after.arrangement.clips.map((c) => c.offset)).toEqual([0, BAR / 2])
    expect(heard(after, 0, BAR * 4)).toEqual(heard(before, 0, BAR * 4))
    // Outside of a clip there is nothing to cut.
    expect(splitClips(before, ids(whole), BAR * 9)).toBe(before)
  })

  it('move together and stop at the edges', () => {
    const { project, a, b, c, clip } = setup()
    const [one, two] = [clip(a, 1), clip(b, 3)]
    const start = putClips(project, [one, two])
    const moved = moveClips(start, ids(one, two), -BAR * 5, 1)
    expect(row(moved, b)).toEqual([[0, 1]])
    expect(row(moved, c)).toEqual([[2, 3]])
    expect(row(moveClips(start, ids(one, two), 0, -4), a)).toEqual([[1, 2]])
    expect(moveClips(start, ids(one, two), 0, -4)).toBe(start)
    expect(row(moveClips(start, ids(one, two), 0, 99), project.arrangement.rows.at(-1)!.id)).toEqual([
      [3, 4],
    ])
  })

  it('are copied under the names they are given', () => {
    const { project, a, clip } = setup()
    const one = clip(a, 0, 2)
    const copied = copyClips(putClips(project, [one]), new Map([[one.id, 'copy']]), BAR * 2)
    expect(row(copied, a)).toEqual([
      [0, 2],
      [2, 4],
    ])
    expect(copied.arrangement.clips.map((c) => c.id)).toEqual([one.id, 'copy'])
  })

  it('repeat their pattern when they are pulled longer, on either side', () => {
    const { project, a, clip } = setup()
    const one = clip(a, 2)
    const start = putClips(project, [one])
    const longer = resizeClips(start, ids(one), 'end', BAR * 2)
    expect(heard(longer, 0, BAR * 9)).toEqual([2, 2.5, 3, 3.5, 4, 4.5].map((bar) => bar * BAR))
    const earlier = resizeClips(start, ids(one), 'start', -BAR / 2)
    expect(earlier.arrangement.clips[0]).toMatchObject({ start: BAR * 1.5, offset: BAR / 2 })
    expect(heard(earlier, 0, BAR * 9)).toEqual([1.5, 2, 2.5].map((bar) => bar * BAR))
    // Never shorter than nothing, and never before the song.
    expect(resizeClips(start, ids(one), 'end', -BAR * 9).arrangement.clips[0]).toMatchObject({
      length: 30,
    })
    expect(resizeClips(start, ids(one), 'start', -BAR * 9).arrangement.clips[0]).toMatchObject({
      start: 0,
    })
  })

  it('that touch do not end up on top of each other when both are pulled', () => {
    const { project, a, clip } = setup()
    const [one, two] = [clip(a, 0, 2), clip(a, 2, 2)]
    const pulled = resizeClips(putClips(project, [one, two]), ids(one, two), 'end', BAR)
    expect(row(pulled, a)).toEqual([
      [0, 2],
      [2, 5],
    ])
  })

  it('get a pattern of their own on request', () => {
    const { project, a, patternId, clip } = setup()
    const [one, two, three] = [clip(a, 0), clip(a, 1), clip(a, 2)]
    const { project: next, patternIds } = makeUnique(
      putClips(project, [one, two, three]),
      ids(two, three),
    )
    expect(patternIds).toHaveLength(1)
    const used = next.arrangement.clips.map((c) => c.type === 'pattern' && c.patternId)
    expect(used).toEqual([patternId, patternIds[0], patternIds[0]])
    expect(heard(next, 0, BAR * 3)).toHaveLength(6)
  })

  it('go away with their pattern', () => {
    const { project, a, patternId, clip } = setup()
    const { project: two, pattern } = addPattern(project)
    const placed = putClips(two, [clip(a, 0), createPatternClip(two, pattern, a, BAR)])
    expect(row(removePattern(placed, patternId), a)).toEqual([[1, 2]])
  })

  it('lay out all patterns that have notes', () => {
    const { project, a, trackId } = setup()
    let next = addPattern(project, 2).project
    next = addPattern(next, 4).project
    next = setStep(next, next.patterns[2]!.id, trackId, 0, { velocity: 100, pitch: 60 })
    expect(row(layOutPatterns(next, a), a)).toEqual([
      [0, 1],
      [1, 5],
    ])
  })
})

describe('audio clips', () => {
  // 120 BPM: a bar takes two seconds.
  const audio = () => {
    const base = setup()
    const clip = createAudioClip('own.song', 8, base.a, BAR)
    return { ...base, clip, start: putClips(base.project, [clip]) }
  }

  it('are as long as their recording at any tempo', () => {
    const { start, a } = audio()
    expect(row(start, a)).toEqual([[1, 5]])
    expect(row(updateProject(start, { bpm: 60 }), a)).toEqual([[1, 3]])
    expect(soundIdsOf(start)).toContain('own.song')
  })

  it('cannot be pulled past the ends of the recording', () => {
    const { start, clip, a } = audio()
    expect(row(resizeClips(start, ids(clip), 'end', BAR), a)).toEqual([[1, 5]])
    expect(row(resizeClips(start, ids(clip), 'start', -BAR), a)).toEqual([[1, 5]])
    const shorter = resizeClips(start, ids(clip), 'start', BAR)
    expect(shorter.arrangement.clips[0]).toMatchObject({ start: 2 * BAR, offset: 2, seconds: 6 })
    expect(row(resizeClips(shorter, ids(clip), 'start', -BAR * 2), a)).toEqual([[1, 5]])
  })

  it('are cut without a gap and keep their fades at the outer ends', () => {
    const { start, clip } = audio()
    const faded = updateAudioClips(start, ids(clip), { fadeIn: 1, fadeOut: 2 })
    const [front, back] = splitClips(faded, ids(clip), BAR * 3).arrangement.clips
    expect(front).toMatchObject({ offset: 0, seconds: 4, fadeIn: 1, fadeOut: 0 })
    expect(back).toMatchObject({ offset: 4, seconds: 4, fadeIn: 0, fadeOut: 2 })
  })

  it('have room for their fades', () => {
    const { start, clip } = audio()
    const turned = updateAudioClips(updateAudioClips(start, ids(clip), { fadeIn: 6 }), ids(clip), {
      fadeOut: 5,
    })
    expect(turned.arrangement.clips[0]).toMatchObject({ fadeIn: 3, fadeOut: 5 })
    const short = resizeClips(turned, ids(clip), 'end', -BAR * 2).arrangement.clips[0]
    expect(short).toMatchObject({ fadeIn: 1.5, fadeOut: 2.5 })
  })

  it('are found wherever the song starts', () => {
    const { start, clip } = audio()
    const { channelId } = start.arrangement.rows.find((r) => r.id === clip.rowId)!
    expect(channelId).not.toBeNull()
    expect(collectAudio(start, 0, BAR)).toEqual([])
    expect(collectAudio(start, BAR - 60, BAR + 60)).toEqual([{ clip, channelId, offset: 60, into: 0 }])
    expect(collectAudio(start, BAR * 3, BAR * 3 + 60)).toEqual([
      { clip, channelId, offset: 0, into: BAR * 2 },
    ])
    expect(collectAudio(start, BAR * 5, BAR * 6)).toEqual([])
  })
})

describe('collectSong', () => {
  it.each([1, 37, 60, 5000])('plays every note once with windows of %d ticks', (size) => {
    const { project, a, b, clip } = setup({ swing: 63 })
    const song = putClips(project, [clip(a, 0, 3, 480), clip(b, 1, 2)])
    const all = heard(song, 0, BAR * 4)
    const pieces: number[] = []
    for (let from = 0; from < BAR * 4; from += size)
      pieces.push(...heard(song, from, Math.min(from + size, BAR * 4)))
    expect(pieces).toHaveLength(all.length)
    pieces.forEach((tick, i) => expect(tick).toBeCloseTo(all[i]!, 6))
  })

  it('lets a note end with its clip, and join in the middle', () => {
    const { project, a, trackId, patternId, clip } = setup()
    const long = createNote({ start: 480, duration: 1440, pitch: 48, velocity: 90 })
    const lone = { ...project.patterns[0]!, lanes: {} }
    const chord = putNotes({ ...project, patterns: [lone] }, patternId, trackId, [long])
    const song = putClips(chord, [{ ...clip(a, 1, 1.5) }])
    expect(collectSong(song, 0, BAR * 4).map((n) => [n.offset, n.length])).toEqual([
      [BAR + 480, 1440],
      [BAR * 2 + 480, 480],
    ])
    expect(collectSongHeld(song, BAR + 960).map((n) => n.length)).toEqual([960])
    expect(collectSongHeld(song, BAR * 2 + 600).map((n) => n.length)).toEqual([360])
    // A clip that starts behind the beginning of a note does not play the rest of it.
    const late = putClips(chord, [clip(a, 1, 1, 960)])
    expect(collectSong(late, 0, BAR * 1.5)).toEqual([])
    expect(collectSongHeld(late, BAR + 100)).toEqual([])
  })

  it('rolls the dice anew in every clip, but always the same way', () => {
    const { project, patternId, trackId, a, clip } = setup()
    const maybe = { ...createNote({ start: 0, duration: 120, pitch: 60, velocity: 90 }), chance: 50 }
    const lone = { ...project, patterns: [{ ...project.patterns[0]!, lanes: {} }] }
    const song = putClips(putNotes(lone, patternId, trackId, [maybe]), [
      ...Array.from({ length: 32 }, (_, bar) => clip(a, bar)),
    ])
    const played = heard(song, 0, BAR * 32)
    expect(played.length).toBeGreaterThan(6)
    expect(played.length).toBeLessThan(26)
    expect(heard(song, 0, BAR * 32)).toEqual(played)
  })

  it('knows where a pattern is while the song plays', () => {
    const { project, patternId, a, clip } = setup()
    const song = putClips(project, [clip(a, 2, 2, 480)])
    expect(patternPosition(song, patternId, 0)).toBeNull()
    expect(patternPosition(song, patternId, BAR * 2)).toBe(480)
    expect(patternPosition(song, patternId, BAR * 3 + 1500)).toBe(60)
    expect(patternPosition(song, patternId, BAR * 4)).toBeNull()
  })
})

describe('length of the song', () => {
  it('ends with the bar in which the last clip ends', () => {
    const { project, a, clip } = setup()
    expect(songTicks(project)).toBe(0)
    expect(songCycle(project)).toBeNull()
    expect(songTicks(putClips(project, [clip(a, 2, 1.25)]))).toBe(BAR * 4)
    // A recording that is a few milliseconds too long does not add a bar.
    expect(songTicks(putClips(project, [createAudioClip('x', 8.04, a, 0)]))).toBe(BAR * 4)
    expect(songTicks(putClips(project, [createAudioClip('x', 0.01, a, 0)]))).toBe(BAR)
  })

  it('stays in the same bars when the time signature changes', () => {
    const { project, a, clip } = setup()
    let song = putClips(project, [clip(a, 4, 2)])
    song = setLoop(addSection(song, VERSE, BAR * 4).project, { start: BAR * 4, end: BAR * 6 })
    const { arrangement } = updateProject(song, { timeSignature: { beats: 3, unit: 4 } })
    expect(arrangement.clips[0]).toMatchObject({ start: 1440 * 4, length: 1440 * 2 })
    expect(arrangement.sections[0]).toMatchObject({ start: 1440 * 4, length: 1440 * 8 })
    expect(arrangement.loop).toEqual({ start: 1440 * 4, end: 1440 * 6 })
  })
})

describe('rows and groups', () => {
  it('are heard or not like tracks', () => {
    const { project, a, b, c } = setup()
    const solo = updateRow(updateRow(project, a, { solo: true }), b, { mute: true, solo: true })
    expect([...audibleRows(solo.arrangement)]).toEqual([a])
    const { project: grouped, group } = groupRows(project, [b, c])!
    expect([...audibleRows(updateGroup(grouped, group.id, { solo: true }).arrangement)]).toEqual([b, c])
    const muted = updateGroup(updateRow(grouped, b, { solo: true }), group.id, { mute: true })
    expect([...audibleRows(muted.arrangement)]).toEqual([])
  })

  it('stand together in their group, and leave it when they are moved away', () => {
    const { project, a, b, c } = setup()
    const order = (p: Project) =>
      p.arrangement.rows.slice(0, 4).map((r) => `${r.name.slice(4)}${r.groupId ? '*' : ''}`)
    const { project: grouped, group } = groupRows(project, [a, c])!
    expect(order(grouped)).toEqual(['1*', '3*', '2', '4'])
    expect(order(moveRow(grouped, b, 1))).toEqual(['1*', '2*', '3*', '4'])
    expect(order(moveRow(grouped, c, 2))).toEqual(['1*', '2', '3', '4'])
    expect(order(ungroup(grouped, group.id))).toEqual(['1', '3', '2', '4'])
    // Without rows there is no group.
    expect(removeRow(removeRow(grouped, a), c).arrangement.groups).toEqual([])
  })

  it('take their clips along, but the last one stays', () => {
    const { project, a, b, clip } = setup()
    const placed = putClips(project, [clip(a, 0), clip(b, 0)])
    expect(removeRow(placed, a).arrangement.clips).toHaveLength(1)
    let left = placed
    for (const { id } of project.arrangement.rows) left = removeRow(left, id)
    expect(left.arrangement.rows).toHaveLength(1)
    expect(addRow(left)!.row.name).toBe('Row 2')
  })
})

describe('sections', () => {
  const bars = (project: Project) =>
    project.arrangement.sections.map((s) => [s.name, s.start / BAR, (s.start + s.length) / BAR])

  it('follow each other and never overlap', () => {
    const { project } = setup()
    const one = addSection(project, INTRO)
    const two = addSection(one.project, VERSE)
    expect(bars(two.project)).toEqual([
      ['Intro', 0, 4],
      ['Verse', 4, 12],
    ])
    // Asked for in the middle of one, the next starts behind it, and fits into the gap.
    const apart = placeSection(two.project, two.section.id, { start: BAR * 6, end: BAR * 14 })
    expect(bars(addSection(apart, VERSE, BAR).project)[1]).toEqual(['Verse', 4, 6])
    expect(bars(addSection(two.project, INTRO, BAR).project).at(-1)).toEqual(['Intro', 12, 16])
    const pulled = placeSection(two.project, two.section.id, { start: 0, end: BAR * 10 })
    expect(bars(pulled)[1]).toEqual(['Verse', 4, 10])
    expect(bars(placeSection(two.project, two.section.id, { start: 0, end: BAR * 8 }))[1]).toEqual([
      'Verse',
      4,
      12,
    ])
  })

  it('are copied with everything in them, and what follows makes room', () => {
    const { project, a, b, clip } = setup()
    let song = putClips(project, [clip(a, 0, 6), clip(b, 4, 2)])
    song = addSection(addSection(song, INTRO).project, VERSE).project
    const doubled = duplicateSection(song, song.arrangement.sections[0]!.id)
    expect(bars(doubled)).toEqual([
      ['Intro', 0, 4],
      ['Intro', 4, 8],
      ['Verse', 8, 16],
    ])
    expect(row(doubled, a)).toEqual([
      [0, 4],
      [4, 8],
      [8, 10],
    ])
    expect(row(doubled, b)).toEqual([[8, 10]])
    // And back again.
    const back = cutSection(doubled, doubled.arrangement.sections[1]!.id)
    expect(bars(back)).toEqual(bars(song))
    expect(heard(back, 0, BAR * 9)).toEqual(heard(song, 0, BAR * 9))
  })

  it('and the loop follow time that is put in or taken out', () => {
    const { project, a, clip } = setup()
    let song = addSection(putClips(project, [clip(a, 0, 4)]), INTRO).project
    song = setLoop(song, { start: BAR * 2, end: BAR * 4 })
    const longer = insertTime(song, BAR, BAR * 2)
    expect(row(longer, a)).toEqual([
      [0, 1],
      [3, 6],
    ])
    expect(bars(longer)).toEqual([['Intro', 0, 6]])
    expect(longer.arrangement.loop).toEqual({ start: BAR * 4, end: BAR * 6 })
    const shorter = removeTime(longer, { start: BAR, end: BAR * 3 })
    expect(row(shorter, a)).toEqual([
      [0, 1],
      [1, 4],
    ])
    expect(shorter.arrangement.loop).toEqual(song.arrangement.loop)
    expect(removeTime(song, { start: BAR, end: BAR * 5 }).arrangement.loop).toBeNull()
  })
})
