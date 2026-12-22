import {
  addPattern,
  addTrack,
  clearLane,
  clearPattern,
  createTrack,
  defaultPitch,
  duplicatePattern,
  duplicateTrack,
  findPattern,
  findTrack,
  moveTrack,
  removePattern,
  removeTrack,
  setTrackSound,
} from '../core/commands'
import { laneGrid, laneSwing } from '../core/grid'
import { newId } from '../core/id'
import { ProjectFormatError } from '../core/migrations'
import type { Project } from '../core/schema'
import {
  addFreeHit,
  copyLane,
  hasOffGridNotes,
  notesAtStep,
  pasteLane,
  quantizeLane,
  setStep,
  type LaneClip,
} from '../core/steps'
import { applySwing, removeSwing } from '../core/timing'
import { DRUM_PITCH, findSound, type Sound } from '../library/catalog'
import { edit, openProject, redo, selectPattern, selectTrack, undo, useProject } from '../state/projectStore'
import { useSettings } from '../state/settingsStore'
import { showToast } from '../state/toastStore'
import { deserializeProject, downloadProject } from '../storage/projectFile'
import type { StoredProject } from '../storage/projectRepository'
import { announce } from '../ui/hint'
import { navigate } from './route'
import { autosave, engine, repository } from './services'

/** What the user can do. Buttons, shortcuts and menus all end up here. */

const NO_SESSION = { patternId: null, trackId: null }

// Projects

export async function createAndOpen(project: Project): Promise<void> {
  try {
    await repository.save(project, NO_SESSION)
    navigate({ name: 'project', id: project.id })
  } catch (error) {
    // Storage can be blocked or full. Working without it beats not working.
    console.error('Could not store the new project', error)
    showToast('This browser does not store projects. Save to a file before you leave', { tone: 'error' })
    openProject(project)
    navigate({ name: 'project', id: project.id })
  }
}

export async function openStored(id: string): Promise<boolean> {
  if (useProject.getState().project?.id === id) return true
  try {
    const stored = await repository.get(id)
    if (stored) {
      openProject(stored.project, stored.session)
      return true
    }
    showToast('This project is not in this browser', { tone: 'error' })
  } catch (error) {
    console.error('Could not open project', error)
    const message = error instanceof ProjectFormatError ? error.message : 'The project could not be opened'
    showToast(message, { tone: 'error' })
  }
  return false
}

export async function openFile(file: File): Promise<void> {
  try {
    await createAndOpen(deserializeProject(await file.text()))
  } catch (error) {
    console.error('Could not open file', error)
    const message = error instanceof ProjectFormatError ? error.message : 'The file could not be read'
    showToast(message, { tone: 'error' })
  }
}

export async function duplicateProject(project: Project): Promise<Project> {
  const copy = { ...project, id: newId(), name: `${project.name} copy`.slice(0, 80), createdAt: Date.now() }
  await repository.save(copy, NO_SESSION)
  return copy
}

export async function deleteProject(entry: StoredProject, onChange: () => void): Promise<void> {
  await repository.remove(entry.project.id)
  onChange()
  showToast(`Deleted ${entry.project.name}`, {
    action: {
      label: 'Undo',
      run: () => void repository.restore(entry).then(onChange),
    },
  })
}

export async function saveNow(): Promise<void> {
  await autosave.flush()
  if (useProject.getState().saveStatus === 'saved') announce('Saved in this browser')
}

export function saveToFile(): void {
  const { project } = useProject.getState()
  if (project) downloadProject(project)
}

// History

export function undoEdit(): void {
  const label = undo()
  announce(label ? `Undid: ${label}` : 'Nothing to undo')
}

export function redoEdit(): void {
  const label = redo()
  announce(label ? `Redid: ${label}` : 'Nothing to redo')
}

// Patterns

export function newPattern(): void {
  const { project, patternId } = useProject.getState()
  if (!project) return
  let created: string | null = null
  edit('new pattern', (p) => {
    const result = addPattern(p, findPattern(p, patternId)?.bars)
    created = result.pattern.id
    return result.project
  })
  if (created) selectPattern(created)
}

export function copyPattern(): void {
  const { patternId } = useProject.getState()
  let created: string | null = null
  edit('duplicate pattern', (p) => {
    const result = patternId ? duplicatePattern(p, patternId) : null
    created = result?.pattern.id ?? null
    return result?.project ?? p
  })
  if (created) selectPattern(created)
}

export function deletePattern(): void {
  const { project, patternId } = useProject.getState()
  if (!project || !patternId) return
  const index = project.patterns.findIndex((p) => p.id === patternId)
  const neighbour = project.patterns[index + 1] ?? project.patterns[index - 1]
  edit('delete pattern', (p) => removePattern(p, patternId))
  if (neighbour) selectPattern(neighbour.id)
}

export function emptyPattern(): void {
  const { patternId } = useProject.getState()
  if (patternId) edit('clear pattern', (p) => clearPattern(p, patternId))
}

// Tracks

export function assignSound(trackId: string, sound: Sound): void {
  edit('sound change', (project) => {
    const current = findTrack(project, trackId)?.instrument.soundId
    return setTrackSound(project, trackId, sound, current ? findSound(current) : undefined)
  })
}

export function addSoundAsTrack(sound: Sound): void {
  const track = createTrack(sound)
  if (sound.category === 'Hi-hats') track.chokeGroup = 'hats'
  edit('add track', (p) => addTrack(p, track))
  selectTrack(track.id)
}

export function deleteTrack(trackId: string): void {
  edit('delete track', (p) => removeTrack(p, trackId))
}

export function copyTrack(trackId: string): void {
  let created: string | null = null
  edit('duplicate track', (p) => {
    const result = duplicateTrack(p, trackId)
    created = result?.track.id ?? null
    return result?.project ?? p
  })
  if (created) selectTrack(created)
}

export function shiftTrack(trackId: string, by: 1 | -1): void {
  edit('move track', (p) => moveTrack(p, trackId, p.tracks.findIndex((t) => t.id === trackId) + by))
}

export function emptyTrack(trackId: string): void {
  const { patternId } = useProject.getState()
  if (patternId) edit('clear track', (p) => clearLane(p, patternId, trackId))
}

/** Pitch a new hit on this track gets. */
export function pitchForTrack(project: Project, trackId: string): number {
  const track = findTrack(project, trackId)
  const sound = track && findSound(track.instrument.soundId)
  return sound ? defaultPitch(sound, project.key) : DRUM_PITCH
}

/**
 * A hit played by hand. It sounds at once, and while recording it is written to
 * the closest line of the track's grid, or exactly as played if the user asked
 * for that in the settings.
 */
export function strikeTrack(trackId: string, velocity: number): void {
  const { project, patternId } = useProject.getState()
  if (!project) return
  selectTrack(trackId)
  const pitch = pitchForTrack(project, trackId)
  const strike = engine.strike(trackId, { pitch, velocity })
  const pattern = findPattern(project, patternId)
  if (!strike || !pattern || !engine.getState().recording) return

  const swing = laneSwing(project, pattern, trackId)
  const played = removeSwing(strike.tick, swing)
  if (!useSettings.getState().quantizeRecording) {
    edit('recorded hit', (p) => addFreeHit(p, pattern.id, trackId, played, { velocity, pitch }))
    return
  }
  const grid = laneGrid(pattern, trackId, project.timeSignature)
  const line = Math.round(played / grid.cellTicks)
  const step = line % grid.cells
  edit('recorded hit', (p) => setStep(p, pattern.id, trackId, step, { velocity, pitch }))

  const note = notesAtStep(useProject.getState().project!, pattern.id, trackId, step)[0]
  if (note) {
    const loopStart = strike.absolute - strike.tick
    engine.skipOnce(note.id, loopStart + applySwing(line * grid.cellTicks, swing))
  }
}

// Steps of a whole track

export function quantizeTrack(trackId: string): void {
  const { project, patternId } = useProject.getState()
  const pattern = project && findPattern(project, patternId)
  if (!pattern) return
  const { name } = findTrack(project, trackId) ?? {}
  if (!hasOffGridNotes(project, pattern, trackId)) {
    announce(`${name} is on the grid already`)
    return
  }
  edit('quantize', (p) => quantizeLane(p, pattern.id, trackId))
  announce(`Moved ${name} to the grid`)
}

/** Lives as long as the page and works across patterns and projects. */
let clipboard: { clip: LaneClip; soundId: string } | null = null

export function copySteps(trackId: string): void {
  const { project, patternId } = useProject.getState()
  const track = project && findTrack(project, trackId)
  const clip = track && patternId ? copyLane(project, patternId, trackId) : null
  if (!track || !clip) return
  clipboard = { clip, soundId: track.instrument.soundId }
  announce(`Copied the steps of ${track.name}`)
}

export function cutSteps(trackId: string): void {
  copySteps(trackId)
  emptyTrack(trackId)
}

export function pasteSteps(trackId: string): void {
  const { project, patternId } = useProject.getState()
  if (!project || !patternId) return
  if (!clipboard) {
    announce('Copy the steps of a track first')
    return
  }
  const { clip, soundId } = clipboard
  const target = findSound(findTrack(project, trackId)?.instrument.soundId ?? '')
  // A melody pasted on a snare should be a rhythm, not a tuned snare.
  const tonal = target?.pitched && findSound(soundId)?.pitched
  edit('paste steps', (p) =>
    pasteLane(p, patternId, trackId, clip, tonal ? null : pitchForTrack(p, trackId)),
  )
}
