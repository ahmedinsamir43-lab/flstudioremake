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
import { newId } from '../core/id'
import { ProjectFormatError } from '../core/migrations'
import type { Project } from '../core/schema'
import {
  copyLane,
  hasOffGridNotes,
  pasteLane,
  quantizeLane,
  type LaneClip,
} from '../core/steps'
import { DRUM_PITCH, findSound, type Sound } from '../library/catalog'
import { edit, openProject, redo, selectPattern, selectTrack, undo, useProject } from '../state/projectStore'
import { showToast } from '../state/toastStore'
import { downloadProject, FILE_EXTENSION, readProjectFile } from '../storage/projectFile'
import type { StoredProject } from '../storage/projectRepository'
import { announce } from '../ui/hint'
import { navigate } from './route'
import { addSamples, samplesFor, samplesReady } from './samples'
import { autosave, repository } from './services'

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
    const [stored] = await Promise.all([repository.get(id), samplesReady])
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

export const projectFileIn = (files: FileList) =>
  [...files].find((file) => file.name.endsWith(FILE_EXTENSION) || file.type === 'application/json')

export async function openFile(file: File): Promise<void> {
  try {
    const { project, samples } = readProjectFile(await file.text())
    await addSamples(samples).catch((error: unknown) => {
      console.error('Could not store the samples of the file', error)
      showToast('There is no room for the samples of this project', { tone: 'error' })
    })
    await createAndOpen(project)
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

export async function saveToFile(project = useProject.getState().project): Promise<void> {
  if (!project) return
  try {
    downloadProject(project, await samplesFor(project))
  } catch (error) {
    console.error('Could not write the project file', error)
    showToast('The project file could not be written', { tone: 'error' })
  }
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
