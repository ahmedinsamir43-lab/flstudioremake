import { duplicatePattern, findPattern, uniqueName } from './commands'
import { newId } from './id'
import { dropUnused, fitRowChannels } from './mixer'
import {
  ROWS_MAX,
  type Arrangement,
  type AudioClip,
  type Clip,
  type Pattern,
  type PatternClip,
  type Project,
  type Row,
  type RowGroup,
  type Section,
  type TrackColor,
} from './schema'
import { clipEnd, clipLength } from './song'
import { clamp, patternTicks, secondsToTicks, ticksPerBar, ticksToSeconds } from './timing'

/**
 * Edits of the arrangement, as pure functions like those in commands.ts.
 *
 * Clips on one row never overlap. Whatever is put somewhere makes room for
 * itself: what lies there is cut or goes away. Dragging starts from the same
 * project with every move of the pointer, so nothing is lost until the button
 * goes up.
 */

/** Shortest clip in ticks, a 64th. */
export const CLIP_MIN = 30

/** The parts songs are usually made of, and how many bars they often have. */
export const SECTION_KINDS: readonly { name: string; color: TrackColor; bars: number }[] = [
  { name: 'Intro', color: 'cobalt', bars: 4 },
  { name: 'Verse', color: 'moss', bars: 8 },
  { name: 'Chorus', color: 'ember', bars: 8 },
  { name: 'Bridge', color: 'violet', bars: 4 },
  { name: 'Outro', color: 'ash', bars: 4 },
]

const change = (project: Project, patch: Partial<Arrangement>): Project => ({
  ...project,
  arrangement: { ...project.arrangement, ...patch },
})

// Rows

export const createRow = (name: string): Row => ({
  id: newId(),
  name,
  groupId: null,
  channelId: null,
  mute: false,
  solo: false,
})

export const createArrangement = (rows = 6): Arrangement => ({
  rows: Array.from({ length: rows }, (_, i) => createRow(`Row ${i + 1}`)),
  groups: [],
  clips: [],
  sections: [],
  loop: null,
})

export function addRow(project: Project, name?: string): { project: Project; row: Row } | null {
  const { rows } = project.arrangement
  if (rows.length >= ROWS_MAX) return null
  const taken = rows.map((r) => r.name)
  let number = rows.length + 1
  while (taken.includes(`Row ${number}`)) number++
  const row = createRow(name ? uniqueName(name, taken) : `Row ${number}`)
  return { project: change(project, { rows: [...rows, row] }), row }
}

/** A group without rows goes away. */
function tidy(project: Project): Project {
  const { rows, groups } = project.arrangement
  const used = new Set(rows.map((r) => r.groupId))
  const kept = groups.filter((g) => used.has(g.id))
  return kept.length === groups.length ? project : change(project, { groups: kept })
}

/** Takes its clips along. The last row stays, an arrangement always has somewhere to put things. */
export function removeRow(project: Project, rowId: string): Project {
  const { rows, clips } = project.arrangement
  const row = rows.find((r) => r.id === rowId)
  if (rows.length <= 1 || !row) return project
  const next = change(project, {
    rows: rows.filter((r) => r.id !== rowId),
    clips: clips.filter((c) => c.rowId !== rowId),
  })
  return dropUnused(tidy(next), row.channelId)
}

export const updateRow = (project: Project, rowId: string, patch: Partial<Omit<Row, 'id'>>): Project =>
  change(project, {
    rows: project.arrangement.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
  })

/** Moves a row. Between two rows of a group it joins them, away from its group it leaves. */
export function moveRow(project: Project, rowId: string, to: number): Project {
  const { rows } = project.arrangement
  const from = rows.findIndex((r) => r.id === rowId)
  const row = rows[from]
  const target = clamp(to, 0, rows.length - 1)
  if (!row || target === from) return project
  const rest = rows.toSpliced(from, 1)
  const above = rest[target - 1]?.groupId ?? null
  const below = rest[target]?.groupId ?? null
  const groupId =
    above === below ? above : row.groupId === above || row.groupId === below ? row.groupId : null
  return tidy(change(project, { rows: rest.toSpliced(target, 0, { ...row, groupId }) }))
}

// Groups

/** Puts rows below each other, where the first of them is, and gives them a head. */
export function groupRows(
  project: Project,
  rowIds: readonly string[],
  color: TrackColor = 'cobalt',
): { project: Project; group: RowGroup } | null {
  const { rows, groups } = project.arrangement
  const wanted = new Set(rowIds)
  const chosen = rows.filter((r) => wanted.has(r.id))
  const [first] = chosen
  if (!first) return null
  const group: RowGroup = {
    id: newId(),
    name: uniqueName(
      'Group',
      groups.map((g) => g.name),
    ),
    color,
    folded: false,
    mute: false,
    solo: false,
  }
  const members = chosen.map((row) => ({ ...row, groupId: group.id }))
  const rest = rows.filter((r) => !wanted.has(r.id))
  let at = rows.slice(0, rows.indexOf(first)).filter((r) => !wanted.has(r.id)).length
  // Not into the middle of another group.
  while (at > 0 && rest[at]?.groupId && rest[at]?.groupId === rest[at - 1]?.groupId) at++
  const next = change(project, { rows: rest.toSpliced(at, 0, ...members), groups: [...groups, group] })
  return { project: tidy(next), group }
}

/** Puts a row at the end of a group. */
export function joinGroup(project: Project, rowId: string, groupId: string): Project {
  const { rows } = project.arrangement
  const row = rows.find((r) => r.id === rowId)
  if (!row || row.groupId === groupId) return project
  const rest = rows.filter((r) => r.id !== rowId)
  const last = rest.findLastIndex((r) => r.groupId === groupId)
  if (last === -1) return project
  return tidy(change(project, { rows: rest.toSpliced(last + 1, 0, { ...row, groupId }) }))
}

/** Takes a row out of its group and puts it below. */
export function leaveGroup(project: Project, rowId: string): Project {
  const { rows } = project.arrangement
  const row = rows.find((r) => r.id === rowId)
  if (!row?.groupId) return project
  const last = rows.findLastIndex((r) => r.groupId === row.groupId)
  // One less, because the row is taken out before it is put in again.
  return tidy(
    change(project, {
      rows: rows.filter((r) => r.id !== rowId).toSpliced(last, 0, { ...row, groupId: null }),
    }),
  )
}

export const ungroup = (project: Project, groupId: string): Project =>
  tidy(
    change(project, {
      rows: project.arrangement.rows.map((r) => (r.groupId === groupId ? { ...r, groupId: null } : r)),
    }),
  )

export const updateGroup = (
  project: Project,
  groupId: string,
  patch: Partial<Omit<RowGroup, 'id'>>,
): Project =>
  change(project, {
    groups: project.arrangement.groups.map((g) => (g.id === groupId ? { ...g, ...patch } : g)),
  })

// Clips

export function createPatternClip(
  project: Project,
  pattern: Pattern,
  rowId: string,
  start: number,
): PatternClip {
  return {
    type: 'pattern',
    id: newId(),
    rowId,
    start,
    length: patternTicks(pattern, project.timeSignature),
    patternId: pattern.id,
    offset: 0,
  }
}

export const createAudioClip = (
  soundId: string,
  seconds: number,
  rowId: string,
  start: number,
): AudioClip => ({
  type: 'audio',
  id: newId(),
  rowId,
  start,
  soundId,
  whole: seconds,
  offset: 0,
  seconds,
  gainDb: 0,
  fadeIn: 0,
  fadeOut: 0,
})

const wrap = (value: number, size: number) => ((value % size) + size) % size

/** Fades that no longer fit get shorter. */
function fitFades(clip: AudioClip): AudioClip {
  const total = clip.fadeIn + clip.fadeOut
  if (total <= clip.seconds) return clip
  const share = clip.seconds / total
  return { ...clip, fadeIn: clip.fadeIn * share, fadeOut: clip.fadeOut * share }
}

/** Lets a clip begin at another tick while what it plays stays where it is. */
function withStart(project: Project, clip: Clip, start: number): Clip {
  const by = start - clip.start
  if (clip.type === 'pattern') {
    const pattern = findPattern(project, clip.patternId)
    const size = pattern ? patternTicks(pattern, project.timeSignature) : clip.length
    return { ...clip, start, length: clip.length - by, offset: wrap(clip.offset + by, size) }
  }
  if (clip.type === 'automation')
    return { ...clip, start, length: clip.length - by, offset: clip.offset + by }
  const seconds = ticksToSeconds(by, project.bpm)
  return fitFades({
    ...clip,
    start,
    offset: Math.max(0, clip.offset + seconds),
    seconds: clip.seconds - seconds,
  })
}

function withEnd(project: Project, clip: Clip, end: number): Clip {
  const length = end - clip.start
  if (clip.type !== 'audio') return { ...clip, length }
  const seconds = Math.min(ticksToSeconds(length, project.bpm), clip.whole - clip.offset)
  return fitFades({ ...clip, seconds })
}

/** What is left of a clip outside of a stretch: nothing, one piece or two. */
function without(project: Project, clip: Clip, from: number, to: number): Clip[] {
  const end = clipEnd(project, clip)
  if (clip.start >= to || end <= from) return [clip]
  const pieces: Clip[] = []
  if (clip.start < from) pieces.push(withEnd(project, clip, from))
  if (end > to) pieces.push(withStart(project, pieces.length ? { ...clip, id: newId() } : clip, to))
  return pieces.filter((piece) => clipLength(project, piece) >= CLIP_MIN)
}

/** Lays clips on top. What was there before makes room. Clips with a known id move. */
export function putClips(project: Project, clips: readonly Clip[]): Project {
  if (!clips.length) return project
  const ids = new Set(clips.map((c) => c.id))
  let all = project.arrangement.clips.filter((c) => !ids.has(c.id))
  for (const clip of clips) {
    const end = clipEnd(project, clip)
    const others = all.flatMap((other) =>
      other.rowId === clip.rowId ? without(project, other, clip.start, end) : [other],
    )
    all = [...others, clip]
  }
  return fitRowChannels(change(project, { clips: all }))
}

export function removeClips(project: Project, ids: ReadonlySet<string>): Project {
  const clips = project.arrangement.clips.filter((c) => !ids.has(c.id))
  return clips.length === project.arrangement.clips.length ? project : fitRowChannels(change(project, { clips }))
}

const chosen = (project: Project, ids: ReadonlySet<string>) =>
  project.arrangement.clips.filter((c) => ids.has(c.id))

/**
 * Moves clips together. They stop at the first and last row and at the start of
 * the song, so that they keep their places relative to each other.
 */
function shifted(project: Project, clips: readonly Clip[], ticks: number, rows: number): Clip[] {
  const order = project.arrangement.rows.map((r) => r.id)
  const places = clips.map((c) => order.indexOf(c.rowId))
  const byRows = clamp(rows, -Math.min(...places), order.length - 1 - Math.max(...places))
  const byTicks = Math.max(ticks, -Math.min(...clips.map((c) => c.start)))
  if (!byRows && !byTicks) return [...clips]
  return clips.map((clip, i) => ({
    ...clip,
    start: clip.start + byTicks,
    rowId: order[places[i]! + byRows]!,
  }))
}

export function moveClips(project: Project, ids: ReadonlySet<string>, ticks: number, rows = 0): Project {
  const clips = chosen(project, ids)
  if (!clips.length) return project
  const next = shifted(project, clips, ticks, rows)
  return next.every((clip, i) => clip === clips[i]) ? project : putClips(project, next)
}

/** Lays copies next to the originals. `newIds` says what the copy of a clip is called. */
export function copyClips(
  project: Project,
  newIds: ReadonlyMap<string, string>,
  ticks: number,
  rows = 0,
): Project {
  const clips = chosen(project, new Set(newIds.keys()))
  if (!clips.length) return project
  const copies = shifted(project, clips, ticks, rows).map((c) => ({ ...c, id: newIds.get(c.id)! }))
  return putClips(project, copies)
}

/** Pulls one end of the clips. Patterns go on repeating, recordings end where they end. */
export function resizeClips(
  project: Project,
  ids: ReadonlySet<string>,
  edge: 'start' | 'end',
  ticks: number,
): Project {
  const clips = chosen(project, ids)
  if (!clips.length || !ticks) return project
  return putClips(
    project,
    clips.map((clip) => {
      const end = clipEnd(project, clip)
      if (edge === 'end') return withEnd(project, clip, Math.max(clip.start + CLIP_MIN, end + ticks))
      const first =
        clip.type === 'audio' ? clip.start - Math.floor(secondsToTicks(clip.offset, project.bpm)) : 0
      return withStart(project, clip, clamp(clip.start + ticks, Math.max(0, first), end - CLIP_MIN))
    }),
  )
}

const noFade = (clip: Clip, which: 'fadeIn' | 'fadeOut'): Clip =>
  clip.type === 'audio' ? { ...clip, [which]: 0 } : clip

/** Cuts clips in two at a tick. Those that do not reach over it stay whole. */
export function splitClips(project: Project, ids: ReadonlySet<string>, at: number): Project {
  const parts = chosen(project, ids).flatMap((clip) => {
    if (at - clip.start < CLIP_MIN || clipEnd(project, clip) - at < CLIP_MIN) return []
    // No fades at the cut, the sound goes on on the other side.
    return [
      withEnd(project, noFade(clip, 'fadeOut'), at),
      withStart(project, noFade({ ...clip, id: newId() }, 'fadeIn'), at),
    ]
  })
  return putClips(project, parts)
}

export const updateAudioClips = (
  project: Project,
  ids: ReadonlySet<string>,
  patch: Partial<Pick<AudioClip, 'gainDb' | 'fadeIn' | 'fadeOut'>>,
): Project =>
  change(project, {
    clips: project.arrangement.clips.map((clip) => {
      if (clip.type !== 'audio' || !ids.has(clip.id)) return clip
      const next = { ...clip, ...patch }
      // The fade that is being turned pushes the other one away.
      const [turned, other] =
        patch.fadeIn === undefined ? (['fadeOut', 'fadeIn'] as const) : (['fadeIn', 'fadeOut'] as const)
      const length = Math.min(next[turned], clip.seconds)
      return { ...next, [turned]: length, [other]: Math.min(next[other], clip.seconds - length) }
    }),
  })

/** Gives clips a pattern of their own, so that an edit there leaves the others alone. */
export function makeUnique(
  project: Project,
  ids: ReadonlySet<string>,
): { project: Project; patternIds: string[] } {
  let next = project
  const copies = new Map<string, string>()
  for (const clip of chosen(project, ids)) {
    if (clip.type !== 'pattern' || copies.has(clip.patternId)) continue
    const result = duplicatePattern(next, clip.patternId)
    if (!result) continue
    next = result.project
    copies.set(clip.patternId, result.pattern.id)
  }
  if (!copies.size) return { project, patternIds: [] }
  const clips = next.arrangement.clips.map((clip) =>
    clip.type === 'pattern' && ids.has(clip.id)
      ? { ...clip, patternId: copies.get(clip.patternId) ?? clip.patternId }
      : clip,
  )
  return { project: change(next, { clips }), patternIds: [...copies.values()] }
}

/** All patterns one after the other on a row, as a start for a new song. */
export function layOutPatterns(project: Project, rowId: string): Project {
  let start = 0
  const clips = project.patterns
    .filter((p) => Object.values(p.lanes).some((notes) => notes.length))
    .map((pattern) => {
      const clip = createPatternClip(project, pattern, rowId, start)
      start += clip.length
      return clip
    })
  return putClips(project, clips)
}

// Time

type Span = { start: number; end: number }
const endOf = (section: Section) => section.start + section.length
const inOrder = (sections: readonly Section[]) => [...sections].sort((a, b) => a.start - b.start)

/** Moves everything from a tick on to the right. Clips that lie across it are cut. */
export function insertTime(project: Project, at: number, ticks: number): Project {
  const all = new Set(project.arrangement.clips.map((c) => c.id))
  const cut = splitClips(project, all, at)
  const { clips, sections, loop } = cut.arrangement
  const move = (tick: number) => (tick >= at ? tick + ticks : tick)
  return change(cut, {
    clips: clips.map((c) => (c.start >= at ? { ...c, start: c.start + ticks } : c)),
    sections: sections.map((s) => {
      const start = move(s.start)
      return { ...s, start, length: (endOf(s) > at ? endOf(s) + ticks : endOf(s)) - start }
    }),
    loop: loop && { start: move(loop.start), end: loop.end > at ? loop.end + ticks : loop.end },
  })
}

/** Takes a stretch out of the song. What comes after it moves up. */
export function removeTime(project: Project, { start, end }: Span): Project {
  const gone = end - start
  const move = (tick: number) => (tick >= end ? tick - gone : Math.min(tick, start))
  const { sections, loop } = project.arrangement
  const clips = project.arrangement.clips.flatMap((clip) =>
    without(project, clip, start, end).map((c) =>
      c.start >= end ? { ...c, start: c.start - gone } : c,
    ),
  )
  const nextLoop = loop && { start: move(loop.start), end: move(loop.end) }
  return change(project, {
    clips,
    sections: sections.flatMap((s) => {
      const length = move(endOf(s)) - move(s.start)
      return length > 0 ? [{ ...s, start: move(s.start), length }] : []
    }),
    loop: nextLoop && nextLoop.end > nextLoop.start ? nextLoop : null,
  })
}

export function setLoop(project: Project, loop: Span | null): Project {
  const now = project.arrangement.loop
  if (now?.start === loop?.start && now?.end === loop?.end) return project
  return change(project, {
    loop: loop && loop.end > loop.start ? { start: loop.start, end: loop.end } : null,
  })
}

// Sections

/** Puts a section where there is room: at a tick, or behind the section that is already there. */
export function addSection(
  project: Project,
  { name, color, bars }: { name: string; color: TrackColor; bars: number },
  at?: number,
): { project: Project; section: Section } {
  const { sections } = project.arrangement
  const last = sections.at(-1)
  let start = at ?? (last ? endOf(last) : 0)
  for (const other of sections) if (other.start <= start && start < endOf(other)) start = endOf(other)
  const next = sections.find((s) => s.start >= start)
  const length = Math.min(bars * ticksPerBar(project.timeSignature), (next?.start ?? Infinity) - start)
  const section: Section = { id: newId(), name, color, start, length }
  // No room at all between two sections: this one goes to the end.
  if (length <= 0) return addSection(project, { name, color, bars }, endOf(last!))
  return { project: change(project, { sections: inOrder([...sections, section]) }), section }
}

export const updateSection = (
  project: Project,
  id: string,
  patch: Partial<Pick<Section, 'name' | 'color'>>,
): Project =>
  change(project, {
    sections: project.arrangement.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)),
  })

/** Moves the ends of a section. It stops at its neighbours. */
export function placeSection(project: Project, id: string, { start, end }: Span): Project {
  const { sections } = project.arrangement
  const index = sections.findIndex((s) => s.id === id)
  const section = sections[index]
  if (!section) return project
  const before = index > 0 ? endOf(sections[index - 1]!) : 0
  const after = sections[index + 1]?.start ?? Infinity
  const isMove = end - start === section.length
  const from = isMove ? clamp(start, before, after - section.length) : Math.max(start, before)
  const to = isMove ? from + section.length : Math.min(end, after)
  if (to <= from || (from === section.start && to === endOf(section))) return project
  return change(project, {
    sections: sections.with(index, { ...section, start: from, length: to - from }),
  })
}

export const removeSection = (project: Project, id: string): Project =>
  change(project, { sections: project.arrangement.sections.filter((s) => s.id !== id) })

/** Copies a section with everything in it right behind itself. What follows makes room. */
export function duplicateSection(project: Project, id: string): Project {
  const section = project.arrangement.sections.find((s) => s.id === id)
  if (!section) return project
  const { start, length } = section
  const end = start + length
  const inside = project.arrangement.clips.flatMap((clip) => {
    if (clip.start >= end || clipEnd(project, clip) <= start) return []
    const late = clip.start < start ? withStart(project, clip, start) : clip
    const piece = clipEnd(project, late) > end ? withEnd(project, late, end) : late
    return [{ ...piece, id: newId(), start: piece.start + length }]
  })
  const roomy = insertTime(project, end, length)
  // The time was inserted at the very end of the section, which must not get longer by that.
  const sections = inOrder([...roomy.arrangement.sections, { ...section, id: newId(), start: end }])
  return putClips(change(roomy, { sections }), inside)
}

/** Removes a section and everything in it, so the song gets shorter. */
export const cutSection = (project: Project, id: string): Project => {
  const section = project.arrangement.sections.find((s) => s.id === id)
  return section ? removeTime(project, { start: section.start, end: endOf(section) }) : project
}
