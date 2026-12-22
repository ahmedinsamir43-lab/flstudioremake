import { clearLane, DEFAULT_VELOCITY, findPattern, findTrack, setPatternBars } from '../core/commands'
import { chordInKey, chordsOfKey, voiceChord, type KeyChord, type Progression } from '../core/harmony'
import { keyLabel, pitchLabel } from '../core/music'
import {
  clipNotes,
  createNote,
  lastBefore,
  moveIntoKey,
  outsideKey,
  placeClip,
  placeFor,
  putNotes,
  quantizeNotes,
  removeNotes,
  resizeNotes,
  shiftNotes,
  strumNotes,
  strumOf,
  transposeInKey,
  transposeNotes,
  type NoteClip,
} from '../core/notes'
import {
  BARS_MAX,
  type Note,
  type Pattern,
  type Project,
  type TimeSignature,
  type Track,
} from '../core/schema'
import { clamp, patternTicks, ticksPerBar } from '../core/timing'
import { findSound } from '../library/catalog'
import { edit, useProject } from '../state/projectStore'
import { selectNotes, setRoll, useRoll } from '../state/rollStore'
import { useView, type Snap } from '../state/viewStore'
import { announce } from '../ui/hint'
import { engine } from './services'

/** What the user can do in the piano roll, for its buttons, menus and keys. */

const SNAP_TICKS: Record<Exclude<Snap, 'bar' | 'off'>, number> = {
  '1/2': 960,
  '1/4': 480,
  '1/8': 240,
  '1/16': 120,
  '1/32': 60,
  '1/8T': 160,
  '1/16T': 80,
}
/** Without snapping, notes still have to be long enough to be seen and heard. */
export const SHORTEST = 20

export const snapTicks = (snap: Snap, ts: TimeSignature) =>
  snap === 'off' ? 1 : snap === 'bar' ? ticksPerBar(ts) : SNAP_TICKS[snap]

export interface RollContext {
  project: Project
  pattern: Pattern
  track: Track
  notes: readonly Note[]
  /** Length of the pattern in ticks. */
  end: number
  snap: number
}

export function rollContext(): RollContext | null {
  const { project, patternId, trackId } = useProject.getState()
  const pattern = project && findPattern(project, patternId)
  const track = project && findTrack(project, trackId)
  if (!project || !pattern || !track) return null
  return {
    project,
    pattern,
    track,
    notes: pattern.lanes[track.id] ?? [],
    end: patternTicks(pattern, project.timeSignature),
    snap: snapTicks(useView.getState().snap, project.timeSignature),
  }
}

const NONE: readonly Note[] = []
const selected = ({ notes }: RollContext): readonly Note[] => {
  const { selection } = useRoll.getState()
  return selection.size ? notes.filter((n) => selection.has(n.id)) : NONE
}

/** Writes notes into the open lane. New ones are added, known ones replaced. */
export function writeNotes(label: string, notes: readonly Note[], mergeKey?: string): void {
  const context = rollContext()
  if (context) edit(label, (p) => putNotes(p, context.pattern.id, context.track.id, notes), mergeKey)
}

export function eraseNotes(ids: ReadonlySet<string>, mergeKey?: string): void {
  const context = rollContext()
  if (context)
    edit('delete notes', (p) => removeNotes(p, context.pattern.id, context.track.id, ids), mergeKey)
}

/** Lets the ear check an edit. While the beat runs, the beat does that. */
export function hearNotes(notes: readonly Pick<Note, 'pitch' | 'velocity' | 'duration'>[]): void {
  const context = rollContext()
  if (!context || engine.getState().status === 'playing') return
  for (const { pitch, velocity, duration } of notes.slice(0, 8)) {
    engine.strike(context.track.id, { pitch, velocity, duration: Math.min(duration, 480) })
  }
}

const count = (notes: readonly Note[] | number) => {
  const n = typeof notes === 'number' ? notes : notes.length
  return n === 1 ? '1 note' : `${n} notes`
}

export function selectAll(): void {
  const context = rollContext()
  if (context) selectNotes(context.notes.filter((n) => n.start < context.end).map((n) => n.id))
}

export function deleteSelected(): void {
  const { selection } = useRoll.getState()
  if (!selection.size) return
  eraseNotes(selection)
  announce(`Deleted ${count(selection.size)}`)
  selectNotes([])
}

/**
 * Backspace without a selection, as in a text: takes back the last note or
 * chord before the cursor and goes there.
 */
export function takeBack(): void {
  const context = rollContext()
  if (!context) return
  const { cursor } = useRoll.getState()
  const before = context.notes.filter((n) => n.start < cursor)
  if (!before.length) {
    announce('Nothing before the cursor')
    return
  }
  const start = Math.max(...before.map((n) => n.start))
  const last = before.filter((n) => n.start === start)
  eraseNotes(new Set(last.map((n) => n.id)))
  setRoll({ cursor: start, cursorPitch: last[0]!.pitch })
  announce(`Took back ${count(last)}`)
}

/** Home and End. The end is behind the last note, where the next one goes. */
export function jumpTo(place: 'start' | 'end'): void {
  const context = rollContext()
  if (!context) return
  const { notes, end, project } = context
  const behind = Math.max(0, ...notes.map((n) => n.start + n.duration))
  const cursor = place === 'start' ? 0 : Math.min(end, behind)
  selectNotes([])
  setRoll({ cursor })
  announce(`Cursor at ${where(cursor, project)}`)
}

/** Moves the selection, or the cursor if nothing is selected. */
export function nudge(steps: number, pitches: number, octave = false): void {
  const context = rollContext()
  if (!context) return
  const { end, project } = context
  const snap = Math.max(context.snap, SHORTEST)
  const { inKey } = useView.getState()
  const notes = selected(context)
  if (!notes.length) {
    const { cursor, cursorPitch } = useRoll.getState()
    const probe = [createNote({ start: 0, duration: 1, pitch: cursorPitch, velocity: 1 })]
    const moved = octave
      ? transposeNotes(probe, pitches * 12)
      : inKey
        ? transposeInKey(probe, pitches, project.key)
        : transposeNotes(probe, pitches)
    const next = {
      cursor: clamp(Math.round(cursor / snap + steps) * snap, 0, Math.max(0, end - snap)),
      cursorPitch: moved[0]!.pitch,
    }
    setRoll(next)
    announce(`Cursor at ${pitchLabel(next.cursorPitch, project.key)}, ${where(next.cursor, project)}`)
    return
  }
  let next: readonly Note[] = notes
  if (steps) next = shiftNotes(next, steps * snap, end)
  if (pitches) {
    next = octave
      ? transposeNotes(next, pitches * 12)
      : inKey
        ? transposeInKey(next, pitches, project.key)
        : transposeNotes(next, pitches)
  }
  writeNotes('move notes', next, `nudge-${[...useRoll.getState().selection].join()}`)
  if (pitches) hearNotes(next)
  setRoll({ cursor: Math.min(...next.map((n) => n.start)), cursorPitch: next[0]!.pitch })
}

const where = (tick: number, { timeSignature }: Project) => {
  const bar = Math.floor(tick / ticksPerBar(timeSignature))
  const beat = (tick - bar * ticksPerBar(timeSignature)) / ((480 * 4) / timeSignature.unit) + 1
  return `bar ${bar + 1}, beat ${Number(beat.toFixed(2))}`
}

const beatsLong = (ticks: number, { timeSignature }: Project) => {
  const beats = Number(((ticks * timeSignature.unit) / (4 * 480)).toFixed(2))
  return beats === 1 ? '1 beat' : `${beats} beats`
}

export const describeNote = (note: Note, project: Project) =>
  [
    pitchLabel(note.pitch, project.key),
    where(note.start, project),
    beatsLong(note.duration, project),
    `force ${note.velocity}`,
  ].join(', ')

export function stretchSelected(steps: number): void {
  const context = rollContext()
  if (!context) return
  const snap = Math.max(context.snap, SHORTEST)
  const notes = selected(context)
  if (notes.length)
    writeNotes('note length', resizeNotes(notes, steps * snap, snap, context.end), 'stretch-keys')
  else {
    const lengths = noteLengths(context.project.timeSignature)
    const { noteLength } = useRoll.getState()
    const next =
      steps > 0
        ? lengths.find(([ticks]) => ticks > noteLength)
        : lengths.findLast(([ticks]) => ticks < noteLength)
    if (!next) return
    setRoll({ noteLength: next[0] })
    announce(`New notes are ${next[1]} long`)
  }
}

/** Lengths a new note can have, shortest first. */
export const noteLengths = (ts: TimeSignature): readonly (readonly [number, string])[] => {
  const bar = ticksPerBar(ts)
  const shorter = (['1/32', '1/16', '1/8', '1/4', '1/2'] as const)
    .map((snap) => [SNAP_TICKS[snap], snap] as const)
    .filter(([ticks]) => ticks < bar)
  return [...shorter, [bar, '1 bar']]
}

/** Walks from note to note, for people who do not use a pointer. */
export function selectNeighbour(direction: 1 | -1): void {
  const context = rollContext()
  if (!context) return
  const inOrder = context.notes
    .filter((n) => n.start < context.end)
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch)
  if (!inOrder.length) return
  const { selection } = useRoll.getState()
  const at = inOrder.findIndex((n) => selection.has(n.id))
  const next =
    at === -1 ? (direction === 1 ? 0 : inOrder.length - 1) : clamp(at + direction, 0, inOrder.length - 1)
  const note = inOrder[next]!
  selectNotes([note.id])
  setRoll({ cursor: note.start, cursorPitch: note.pitch })
  hearNotes([note])
  announce(describeNote(note, context.project))
}

export function quantizeSelected(): void {
  const context = rollContext()
  if (!context) return
  const { end, pattern, track } = context
  if (context.snap < SHORTEST) {
    announce('Choose a snap first. It is the grid notes move to')
    return
  }
  const chosen = selected(context)
  const notes = chosen.length ? chosen : context.notes.filter((n) => n.start < end)
  const next = quantizeNotes(notes, context.snap, end)
  if (next.length === notes.length && next.every((n, i) => n.start === notes[i]!.start)) {
    announce('These notes are on the grid already')
    return
  }
  const old = new Set(notes.map((n) => n.id))
  edit('quantize', (p) =>
    putNotes(removeNotes(p, pattern.id, track.id, old), pattern.id, track.id, next),
  )
  announce(`Moved ${count(next)} to the grid`)
}

/** Turns chords into a strum downwards, then upwards, then back into a block. */
export function strumSelected(): void {
  const context = rollContext()
  if (!context) return
  const chosen = selected(context)
  const notes = chosen.length ? chosen : context.notes.filter((n) => n.start < context.end)
  const now = strumOf(notes)
  if (!now) {
    announce('There is no chord to strum here')
    return
  }
  const next = now === 'together' ? 'down' : now === 'down' ? 'up' : 'together'
  const strummed = strumNotes(notes, next)
  writeNotes('strum', strummed)
  announce(
    next === 'together'
      ? 'Chords play as one again'
      : `Chords are strummed ${next === 'down' ? 'from the low string' : 'from the high string'}`,
  )
}

/** Moves notes that are not in the key to the closest one that is. */
export function moveSelectedIntoKey(): void {
  const context = rollContext()
  if (!context) return
  const chosen = selected(context)
  const wrong = outsideKey(chosen.length ? chosen : context.notes, context.project.key)
  if (!wrong.length) {
    announce(`All notes are in ${keyLabel(context.project.key)}`)
    return
  }
  writeNotes('into key', moveIntoKey(wrong, context.project.key))
  announce(`Moved ${count(wrong)} into ${keyLabel(context.project.key)}`)
}

// Clipboard. Lives as long as the page and works across patterns and projects.

let clipboard: NoteClip | null = null

export function copyNotes(): void {
  const context = rollContext()
  if (!context) return
  const chosen = selected(context)
  const notes = chosen.length ? chosen : context.notes.filter((n) => n.start < context.end)
  if (!notes.length) return
  clipboard = clipNotes(notes, Math.max(context.snap, SHORTEST))
  announce(`Copied ${count(notes)}`)
}

export function cutNotes(): void {
  if (!useRoll.getState().selection.size) return
  copyNotes()
  eraseNotes(useRoll.getState().selection)
  selectNotes([])
}

function insertClip(label: string, clip: NoteClip, at: number): void {
  const context = rollContext()
  if (!context) return
  const notes = placeClip(clip, at, context.end)
  if (!notes.length) {
    announce('No room left here. Make the pattern longer or move the cursor back')
    return
  }
  writeNotes(label, notes)
  selectNotes(notes.map((n) => n.id))
  setRoll({ cursor: Math.min(at + clip.length, context.end) })
  announce(`Pasted ${count(notes)} at ${where(at, context.project)}`)
}

/** Pastes at the cursor, or behind the copied notes while the cursor is still on them. */
export function pasteNotes(): void {
  const context = rollContext()
  if (!context) return
  if (!clipboard) {
    announce('Copy some notes first')
    return
  }
  const { cursor } = useRoll.getState()
  const at = cursor > 0 ? cursor : placeFor(clipboard, context.notes)
  insertClip('paste notes', clipboard, at)
}

/** Repeats the selection right behind itself. */
export function duplicateSelected(): void {
  const context = rollContext()
  const notes = context && selected(context)
  if (!context || !notes?.length) return
  // Rounded to beats, so a phrase of three and a half beats still repeats in time.
  const clip = clipNotes(notes, Math.max(context.snap, SHORTEST))
  if (clip) insertClip('duplicate notes', clip, clip.start + clip.length)
}

// Writing notes and chords

/** The notes a click on `pitch` makes: itself, or a chord from the key on top of it. */
export function notesFor(pitch: number, project: Project): number[] {
  const { chordSize } = useView.getState()
  return chordSize === 1 ? [pitch] : chordInKey(pitch, project.key, chordSize).filter((p) => p <= 127)
}

/** Writes a note at the cursor and moves on, so a melody can be typed in. */
export function insertAtCursor(): void {
  const context = rollContext()
  if (!context) return
  const { cursorPitch, noteLength } = useRoll.getState()
  const notes = insertPitches(notesFor(cursorPitch, context.project), noteLength, {
    label: 'draw note',
  })
  hearNotes(notes)
}

/** Keys that go down within this many milliseconds are one chord. */
const TOGETHER = 100
/** The step that was typed last, for the other keys of its chord. */
let typed = { start: 0, next: -1, at: 0, down: 0, count: 0 }

/**
 * Writes what a key plays at the cursor and moves on. More keys pressed at the
 * same moment join in. `now` is when the finger did it, which can be a while ago
 * if the page was busy. Call the result when the key goes up.
 */
export function typeNotes(pitches: readonly number[], velocity: number, now: number): () => void {
  const { cursor, noteLength } = useRoll.getState()
  const joins = typed.down > 0 && now - typed.at < TOGETHER && cursor === typed.next
  if (!joins) typed = { start: cursor, next: -1, at: now, down: 0, count: typed.count + 1 }
  const step = typed
  const notes = insertPitches(pitches, noteLength, {
    label: 'typed notes',
    at: step.start,
    velocity,
    mergeKey: `typed-${step.count}`,
    keepOthers: true,
  })
  const { project } = useProject.getState()
  if (!notes.length || !project) return () => {}
  step.at = now
  step.next = useRoll.getState().cursor
  step.down++
  // Enter repeats the last note, and the arrows go on from it.
  setRoll({ cursorPitch: pitches[0]! })
  announce(describeNote(notes[0]!, project))
  return () => {
    step.down--
  }
}

/** Twice as many bars. The other tracks repeat, this one goes on with the next note. */
function grow(project: Project, pattern: Pattern, trackId: string, bars: number): Project {
  const known = new Set(pattern.lanes[trackId]?.map((n) => n.id))
  const longer = setPatternBars(project, pattern.id, bars)
  const copies = findPattern(longer, pattern.id)?.lanes[trackId]?.filter((n) => !known.has(n.id)) ?? []
  return removeNotes(longer, pattern.id, trackId, new Set(copies.map((n) => n.id)))
}

interface Insertion {
  label: string
  /** Left out, the notes go to the cursor. */
  at?: number
  velocity?: number
  mergeKey?: string
  /** Notes that start at the same place stay. Otherwise a chord replaces them. */
  keepOthers?: boolean
}

function insertPitches(
  pitches: readonly number[],
  duration: number,
  {
    label,
    at: start = useRoll.getState().cursor,
    velocity = DEFAULT_VELOCITY,
    mergeKey,
    keepOthers,
  }: Insertion,
): readonly Note[] {
  const context = rollContext()
  if (!context) return NONE
  const { pattern, track, project, notes: lane } = context
  const isFull = start >= context.end
  const bars = isFull ? pattern.bars * 2 : pattern.bars
  if (bars > BARS_MAX) {
    announce('The pattern is full. Move the cursor back to go on')
    return NONE
  }
  const end = bars * ticksPerBar(project.timeSignature)
  const length = Math.min(duration, end - start)
  const notes = pitches.map((pitch) =>
    createNote({ start, duration: length, pitch, velocity }),
  )
  const isReplaced = (n: Note) =>
    n.start === start && (pitches.includes(n.pitch) || (pitches.length > 1 && !keepOthers))
  const old = new Set(lane.filter(isReplaced).map((n) => n.id))
  edit(label, (p) => {
    const roomy = isFull ? grow(p, pattern, track.id, bars) : p
    return putNotes(removeNotes(roomy, pattern.id, track.id, old), pattern.id, track.id, notes)
  }, mergeKey)
  selectNotes([])
  setRoll({ cursor: start + length })
  return notes
}

/** Where chords of a track lie: near the pitch its sound was made for, but not in the mud. */
export const chordCentre = (track: Track) =>
  clamp(findSound(track.instrument.soundId)?.rootPitch ?? 60, 48, 67)

/** Writes a chord, voiced so that it follows the one before with small steps. */
export function insertChord(chord: KeyChord): void {
  const context = rollContext()
  if (!context) return
  const before = lastBefore(context.notes, useRoll.getState().cursor, context.end)
  const pitches = voiceChord(
    chord.root,
    chord.intervals,
    before.length > 2 ? before.map((n) => n.pitch) : [],
    chordCentre(context.track),
  )
  hearNotes(insertPitches(pitches, ticksPerBar(context.project.timeSignature), { label: 'chord' }))
  announce(`${chord.name} written`)
}

/**
 * Fills the pattern with a progression, one chord a bar. A pattern that is too
 * short for that gets longer first, and repeats what the other tracks play.
 */
export function insertProgression({ name, degrees }: Progression, size: 3 | 4): void {
  const context = rollContext()
  if (!context) return
  const { project, pattern, track } = context
  const chords = chordsOfKey(project.key, size)
  const bar = ticksPerBar(project.timeSignature)
  const bars = Math.max(pattern.bars, degrees.length)
  let before: number[] = []
  const notes = Array.from({ length: bars }, (_, i) => {
    const chord = chords[degrees[i % degrees.length]!]!
    before = voiceChord(chord.root, chord.intervals, before, chordCentre(track))
    return before.map((pitch) => createNote({ start: i * bar, duration: bar, pitch, velocity: 92 }))
  })
  edit('chord progression', (p) =>
    putNotes(
      clearLane(setPatternBars(p, pattern.id, bars), pattern.id, track.id),
      pattern.id,
      track.id,
      notes.flat(),
    ),
  )
  selectNotes([])
  setRoll({ cursor: 0 })
  if (engine.getState().status !== 'playing') void engine.play()
  announce(`${name}: ${degrees.map((d) => chords[d]!.name).join(', ')}`)
}
