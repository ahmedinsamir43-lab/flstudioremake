import { newId } from '../core/id'
import { parseProject, ProjectFormatError } from '../core/migrations'
import { sampleSchema } from '../core/samples'
import type { Project } from '../core/schema'
import { download, fileName } from './download'
import type { StoredSample } from './sampleRepository'

export const FILE_EXTENSION = '.beatforge'
const FORMAT = 'beatforge-project'

/** In pieces, because a whole song has more bytes than a function may have arguments. */
function toBase64(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data)
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 0x8000) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)))
  }
  return btoa(parts.join(''))
}
const fromBase64 = (text: string): ArrayBuffer => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer

export const serializeProject = (project: Project, samples: readonly StoredSample[] = []): string =>
  JSON.stringify(
    {
      format: FORMAT,
      savedAt: new Date().toISOString(),
      project,
      samples: samples.map(({ info, data }) => ({ info, data: toBase64(data) })),
    },
    null,
    1,
  )

export interface ProjectFile {
  project: Project
  /** Recordings of the user that came along. */
  samples: StoredSample[]
}

/**
 * Reads a project file. The project gets a new id, so opening a file never
 * overwrites a project that is already in the browser.
 */
export function readProjectFile(text: string): ProjectFile {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new ProjectFormatError('This file is not a BEATFORGE project')
  }
  if (typeof data !== 'object' || data === null || !('format' in data) || data.format !== FORMAT) {
    throw new ProjectFormatError('This file is not a BEATFORGE project')
  }
  const samples = 'samples' in data && Array.isArray(data.samples) ? (data.samples as unknown[]) : []
  return {
    project: { ...parseProject('project' in data ? data.project : null), id: newId() },
    samples: samples.flatMap(readSample),
  }
}

/** A sample that cannot be read leaves its track silent, but the project still opens. */
function readSample(entry: unknown): StoredSample[] {
  if (typeof entry !== 'object' || entry === null || !('info' in entry) || !('data' in entry)) return []
  const info = sampleSchema.safeParse(entry.info)
  if (!info.success || typeof entry.data !== 'string') return []
  try {
    return [{ info: info.data, data: fromBase64(entry.data) }]
  } catch {
    return []
  }
}

export const projectFileName = (project: Project) => fileName(project.name, FILE_EXTENSION)

export const downloadProject = (project: Project, samples: readonly StoredSample[]) =>
  download(
    projectFileName(project),
    new Blob([serializeProject(project, samples)], { type: 'application/json' }),
  )
