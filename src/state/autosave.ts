import type { ProjectRepository } from '../storage/projectRepository'
import { setSaveStatus, useProject } from './projectStore'

const DELAY = 500

export interface Autosave {
  /** Writes pending changes now. */
  flush(): Promise<void>
  dispose(): void
}

/**
 * Saves the open project shortly after the last change. Writes never overlap:
 * a change that arrives during a write triggers another one afterwards.
 */
export function startAutosave(
  repository: ProjectRepository,
  onError: (error: unknown) => void,
): Autosave {
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> | null = null

  const write = async () => {
    const { project, patternId, trackId } = useProject.getState()
    if (!project) return
    if (useProject.getState().saveStatus !== 'saved') setSaveStatus('saving')
    try {
      await repository.save(project, { patternId, trackId })
      if (useProject.getState().project === project) setSaveStatus('saved')
    } catch (error) {
      if (useProject.getState().project === project) setSaveStatus('failed')
      onError(error)
    }
  }

  const flush = async (): Promise<void> => {
    clearTimeout(timer)
    timer = undefined
    if (running) {
      await running
      if (useProject.getState().saveStatus !== 'dirty') return
    }
    running = write().finally(() => {
      running = null
    })
    return running
  }

  const unsubscribe = useProject.subscribe((state, previous) => {
    const sameProject = state.project && state.project.id === previous.project?.id
    if (!sameProject) return
    const changed = state.project !== previous.project
    const moved = state.patternId !== previous.patternId || state.trackId !== previous.trackId
    if (!changed && !moved) return
    clearTimeout(timer)
    timer = setTimeout(() => void flush(), DELAY)
  })

  return {
    flush() {
      const idle = timer === undefined && !running && useProject.getState().saveStatus === 'saved'
      return idle ? Promise.resolve() : flush()
    },
    dispose() {
      clearTimeout(timer)
      unsubscribe()
    },
  }
}
