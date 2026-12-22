import { newId } from '../core/id'
import { parseProject, ProjectFormatError } from '../core/migrations'
import type { Project } from '../core/schema'
import { download, fileName } from './download'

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

export const projectFileName = (project: Project) => fileName(project.name, FILE_EXTENSION)

export const downloadProject = (project: Project) =>
  download(projectFileName(project), serializeProject(project), 'application/json')
