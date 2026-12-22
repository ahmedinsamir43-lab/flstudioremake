import { newId } from '../core/id'
import { parseProject, ProjectFormatError } from '../core/migrations'
import type { Project } from '../core/schema'

export const FILE_EXTENSION = '.beatforge'
const FORMAT = 'beatforge-project'

export const serializeProject = (project: Project): string =>
  JSON.stringify({ format: FORMAT, savedAt: new Date().toISOString(), project }, null, 1)

/**
 * Reads a project file. The project gets a new id, so opening a file never
 * overwrites a project that is already in the browser.
 */
export function deserializeProject(text: string): Project {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new ProjectFormatError('This file is not a BEATFORGE project')
  }
  if (typeof data !== 'object' || data === null || !('format' in data) || data.format !== FORMAT) {
    throw new ProjectFormatError('This file is not a BEATFORGE project')
  }
  return { ...parseProject('project' in data ? data.project : null), id: newId() }
}

export const projectFileName = (project: Project) =>
  `${project.name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Project'}${FILE_EXTENSION}`

/** The desktop build will replace this with a native save dialog. */
export function downloadProject(project: Project): void {
  const url = URL.createObjectURL(new Blob([serializeProject(project)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = projectFileName(project)
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
