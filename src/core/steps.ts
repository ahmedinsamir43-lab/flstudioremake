import { findPattern, flattenPitch, mapLane, mapPattern } from './commands'
import { cellOf, isOffGrid, laneGrid, notesByCell } from './grid'
import { newId } from './id'
import { CHANCE_MAX, REPEAT_MAX, type Division, type Note, type Pattern, type Project } from './schema'
import { clamp, patternTicks } from './timing'

/**
 * Edits of the step sequencer. A step is a cell of the lane's own grid, see
 * grid.ts. Usually it holds one note, but it can hold several, for example
 * 32nds that are looked at through a 16th grid. Edits then apply to all of them.
 */

export interface StepValue {
  velocity: number
  pitch: number
  repeat?: number
  chance?: number
}

export interface StepPatch extends Partial<StepValue> {
  /** Ticks before (negative) or after the grid line. */
  shift?: number
}

/** How far a hit may be moved off the grid, as a share of a cell. */
export const SHIFT_RANGE = 0.4

export function notesAtStep(project: Project, patternId: string, trackId: string, step: number): Note[] {
  const pattern = findPattern(project, patternId)
  const notes = pattern?.lanes[trackId]
  if (!pattern || !notes) return []
  return notesByCell(notes, laneGrid(pattern, trackId, project.timeSignature)).get(step) ?? []
}

function patchNote(note: Note, patch: Partial<StepValue>, move: number, end: number): Note {
  const next: Note = {
    ...note,
    // The first note cannot be early, there is nothing before the pattern.
    start: clamp(note.start + move, 0, end - 1),
    velocity: clamp(Math.round(patch.velocity ?? note.velocity), 1, 127),
    pitch: clamp(Math.round(patch.pitch ?? note.pitch), 0, 127),
    repeat: clamp(Math.round(patch.repeat ?? note.repeat), 1, REPEAT_MAX),
    chance: clamp(Math.round(patch.chance ?? note.chance), 1, CHANCE_MAX),
  }
  const same = (Object.keys(next) as (keyof Note)[]).every((key) => next[key] === note[key])
  return same ? note : next
}

/** Changes the hits on a step. An empty step stays empty. */
export function updateStep(
  project: Project,
  patternId: string,
  trackId: string,
  step: number,
  { shift, ...patch }: StepPatch,
): Project {
  const pattern = findPattern(project, patternId)
  const first = notesAtStep(project, patternId, trackId, step)[0]
  if (!pattern || !first) return project
  const grid = laneGrid(pattern, trackId, project.timeSignature)
  const end = patternTicks(pattern, project.timeSignature)
  const reach = grid.cellTicks * SHIFT_RANGE
  // Chords keep their shape, the lowest note goes where the pitch says.
  const rise = patch.pitch === undefined ? 0 : patch.pitch - first.pitch
  const move =
    shift === undefined
      ? 0
      : step * grid.cellTicks + Math.round(clamp(shift, -reach, reach)) - first.start
  return mapLane(project, patternId, trackId, (notes) => {
    let changed = false
    const next = notes.map((note) => {
      if (note.start >= end || cellOf(note, grid) !== step) return note
      const patched = patchNote(note, { ...patch, pitch: note.pitch + rise }, move, end)
      if (patched !== note) changed = true
      return patched
    })
    return changed ? next : notes
  })
}

/** Puts one hit on a step. Hits that are already there are updated in place. */
export function setStep(
  project: Project,
  patternId: string,
  trackId: string,
  step: number,
  value: StepValue,
): Project {
  const pattern = findPattern(project, patternId)
  if (!pattern) return project
  const grid = laneGrid(pattern, trackId, project.timeSignature)
  if (step < 0 || step >= grid.cells) return project
  if (notesAtStep(project, patternId, trackId, step).length) {
    return updateStep(project, patternId, trackId, step, value)
  }
  const start = step * grid.cellTicks
  const blank: Note = {
    id: newId(),
    start,
    duration: grid.cellTicks,
    pitch: 0,
    velocity: 1,
    repeat: 1,
    chance: CHANCE_MAX,
  }
  return mapLane(project, patternId, trackId, (notes) => [
    ...notes,
    patchNote(blank, value, 0, start + 1),
  ])
}

export function clearStep(project: Project, patternId: string, trackId: string, step: number): Project {
  const gone = new Set(notesAtStep(project, patternId, trackId, step))
  if (!gone.size) return project
  return mapLane(project, patternId, trackId, (notes) => notes.filter((n) => !gone.has(n)))
}

/** Writes a hit exactly where it was played, without looking at the grid. */
export function addFreeHit(
  project: Project,
  patternId: string,
  trackId: string,
  start: number,
  value: StepValue,
): Project {
  const pattern = findPattern(project, patternId)
  if (!pattern) return project
  const grid = laneGrid(pattern, trackId, project.timeSignature)
  const end = patternTicks(pattern, project.timeSignature)
  const note: Note = {
    id: newId(),
    start: clamp(Math.round(start), 0, end - 1),
    duration: grid.cellTicks,
    pitch: clamp(Math.round(value.pitch), 0, 127),
    velocity: clamp(Math.round(value.velocity), 1, 127),
    repeat: value.repeat ?? 1,
    chance: value.chance ?? CHANCE_MAX,
  }
  return mapLane(project, patternId, trackId, (notes) => [...notes, note])
}

// Whole lanes

/** Changes the grid of a lane. Its notes stay where they are. */
export const setDivision = (
  project: Project,
  patternId: string,
  trackId: string,
  division: Division,
): Project =>
  mapPattern(project, patternId, (pattern) =>
    (pattern.divisions[trackId] ?? '1/16') === division
      ? pattern
      : { ...pattern, divisions: { ...pattern.divisions, [trackId]: division } },
  )

export function hasOffGridNotes(project: Project, pattern: Pattern, trackId: string): boolean {
  const grid = laneGrid(pattern, trackId, project.timeSignature)
  const end = patternTicks(pattern, project.timeSignature)
  return (pattern.lanes[trackId] ?? []).some((n) => n.start < end && isOffGrid(n, grid))
}

/**
 * Moves every hit to the closest grid line. A hit just before the end belongs
 * to the next first beat. Where two hits of one pitch meet, the louder stays.
 */
export function quantizeLane(project: Project, patternId: string, trackId: string): Project {
  const pattern = findPattern(project, patternId)
  if (!pattern || !hasOffGridNotes(project, pattern, trackId)) return project
  const grid = laneGrid(pattern, trackId, project.timeSignature)
  const end = patternTicks(pattern, project.timeSignature)
  return mapLane(project, patternId, trackId, (notes) => {
    const kept = new Map<string, Note>()
    const hidden = notes.filter((n) => n.start >= end)
    for (const note of notes) {
      if (note.start >= end) continue
      const start = (Math.round(note.start / grid.cellTicks) % grid.cells) * grid.cellTicks
      const key = `${start}:${note.pitch}`
      const rival = kept.get(key)
      if (!rival || note.velocity > rival.velocity) kept.set(key, { ...note, start })
    }
    return [...kept.values(), ...hidden]
  })
}

/** The steps of one track, on their way to another track or pattern. */
export interface LaneClip {
  /** In ticks. Pasted into something longer, the clip repeats. */
  length: number
  division: Division
  notes: readonly Note[]
}

export function copyLane(project: Project, patternId: string, trackId: string): LaneClip | null {
  const pattern = findPattern(project, patternId)
  if (!pattern) return null
  const length = patternTicks(pattern, project.timeSignature)
  return {
    length,
    division: laneGrid(pattern, trackId, project.timeSignature).division,
    notes: (pattern.lanes[trackId] ?? []).filter((n) => n.start < length),
  }
}

/** Replaces a lane. With `pitch` all notes get that pitch, for a paste between unlike sounds. */
export function pasteLane(
  project: Project,
  patternId: string,
  trackId: string,
  clip: LaneClip,
  pitch: number | null = null,
): Project {
  const pattern = findPattern(project, patternId)
  if (!pattern) return project
  const end = patternTicks(pattern, project.timeSignature)
  const notes: Note[] = []
  for (let at = 0; at < end; at += clip.length) {
    for (const note of clip.notes) {
      if (note.start + at >= end) continue
      notes.push({ ...note, id: newId(), start: note.start + at })
    }
  }
  return setDivision(
    mapLane(project, patternId, trackId, () => (pitch === null ? notes : flattenPitch(notes, pitch))),
    patternId,
    trackId,
    clip.division,
  )
}
