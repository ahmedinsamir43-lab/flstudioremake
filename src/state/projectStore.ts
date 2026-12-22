import { create } from 'zustand'
import { findPattern, findTrack } from '../core/commands'
import type { Pattern, Project, Track } from '../core/schema'
import type { ProjectSession } from '../storage/database'

const HISTORY_LIMIT = 200

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'failed'

interface HistoryEntry {
  project: Project
  label: string
}

interface ProjectState {
  project: Project | null
  patternId: string | null
  trackId: string | null
  /** Somebody chose the track. Otherwise it is only the first one. */
  trackPicked: boolean
  past: readonly HistoryEntry[]
  future: readonly HistoryEntry[]
  /** Edits with the same key, like one drag, collapse into one undo step. */
  mergeKey: string | null
  saveStatus: SaveStatus
}

export const useProject = create<ProjectState>()(() => ({
  project: null,
  patternId: null,
  trackId: null,
  trackPicked: false,
  past: [],
  future: [],
  mergeKey: null,
  saveStatus: 'saved',
}))

const { getState, setState } = useProject

/** Keeps selections valid when undo or a delete takes their target away. */
function repair(project: Project, patternId: string | null, trackId: string | null) {
  return {
    patternId: (findPattern(project, patternId) ?? project.patterns[0])?.id ?? null,
    trackId: (findTrack(project, trackId) ?? project.tracks[0])?.id ?? null,
  }
}

export function openProject(project: Project, session?: ProjectSession): void {
  setState({
    project,
    ...repair(project, session?.patternId ?? null, session?.trackId ?? null),
    trackPicked: Boolean(session?.trackId),
    past: [],
    future: [],
    mergeKey: null,
    saveStatus: 'saved',
  })
}

export function closeProject(): void {
  setState({ project: null, patternId: null, trackId: null, past: [], future: [] })
}

/** The only way to change the open project. */
export function edit(
  label: string,
  command: (project: Project) => Project,
  mergeKey: string | null = null,
): void {
  const { project, past, patternId, trackId, mergeKey: lastKey } = getState()
  if (!project) return
  const next = command(project)
  if (next === project) return
  const merges = mergeKey !== null && mergeKey === lastKey
  setState({
    project: next,
    ...repair(next, patternId, trackId),
    past: merges ? past : [...past.slice(1 - HISTORY_LIMIT), { project, label }],
    future: [],
    mergeKey,
    saveStatus: 'dirty',
  })
}

/**
 * For choices that people go through one by one, like keys. Every choice starts
 * from the project before the first one, so they do not pile up, and going back
 * to the first choice leaves nothing behind. Other edits end the run.
 */
export function tryOut(label: string, command: (project: Project) => Project, mergeKey: string): void {
  const { project, past, patternId, trackId, mergeKey: lastKey } = getState()
  const start = mergeKey === lastKey ? past.at(-1)?.project : undefined
  if (!start) return edit(label, command, mergeKey)
  const next = command(start)
  if (next === project) return
  const isBack = next === start
  setState({
    project: next,
    ...repair(next, patternId, trackId),
    past: isBack ? past.slice(0, -1) : past,
    future: [],
    mergeKey: isBack ? null : mergeKey,
    saveStatus: 'dirty',
  })
}

/**
 * Shows another state of the song in place of `base`, as one step of the history.
 * It can be swapped as often as you like, and showing `base` again leaves no step
 * behind. For suggestions, which are only accepted once somebody has heard them.
 */
export function present(
  label: string,
  base: Project,
  shown: Project,
  selection: { patternId?: string | null; trackId?: string | null } = {},
): void {
  const { past, patternId, trackId } = getState()
  const earlier = past.at(-1)?.project === base ? past.slice(0, -1) : past
  setState({
    project: shown,
    ...repair(shown, selection.patternId ?? patternId, selection.trackId ?? trackId),
    past: shown === base ? earlier : [...earlier.slice(1 - HISTORY_LIMIT), { project: base, label }],
    future: [],
    mergeKey: null,
    saveStatus: 'dirty',
  })
}

function travel(from: 'past' | 'future', to: 'past' | 'future'): string | null {
  const state = getState()
  const entry = state[from].at(-1)
  if (!state.project || !entry) return null
  setState({
    project: entry.project,
    ...repair(entry.project, state.patternId, state.trackId),
    [from]: state[from].slice(0, -1),
    [to]: [...state[to], { project: state.project, label: entry.label }],
    mergeKey: null,
    saveStatus: 'dirty',
  })
  return entry.label
}

/** Both return the label of the edit, or null if there was nothing to do. */
export const undo = () => travel('past', 'future')
export const redo = () => travel('future', 'past')

export function selectPattern(patternId: string): void {
  setState({ patternId, mergeKey: null })
}

export function selectTrack(trackId: string): void {
  setState({ trackId, trackPicked: true })
}

export const setSaveStatus = (saveStatus: SaveStatus) => setState({ saveStatus })

// Selectors

export const selectActivePattern = (s: ProjectState): Pattern | undefined =>
  s.project ? findPattern(s.project, s.patternId) : undefined

export const selectActiveTrack = (s: ProjectState): Track | undefined =>
  s.project ? findTrack(s.project, s.trackId) : undefined
