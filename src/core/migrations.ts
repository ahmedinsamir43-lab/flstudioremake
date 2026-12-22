import { projectSchema, SCHEMA_VERSION, type Project } from './schema'

/** A message that can be shown to the user as it is. */
export class ProjectFormatError extends Error {
  override name = 'ProjectFormatError'
}

type Raw = Record<string, unknown>

/** migrations[n] lifts a document from version n to n + 1. Never edit old ones. */
const migrations: Record<number, (doc: Raw) => Raw> = {}

const isRecord = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Turns untrusted data (a file, an old database entry) into a valid project. */
export function parseProject(raw: unknown): Project {
  if (!isRecord(raw) || typeof raw.schemaVersion !== 'number') {
    throw new ProjectFormatError('This is not a BEATFORGE project')
  }
  if (raw.schemaVersion > SCHEMA_VERSION) {
    throw new ProjectFormatError('This project was made with a newer version of BEATFORGE')
  }
  let doc = raw
  for (let version = raw.schemaVersion; version < SCHEMA_VERSION; version++) {
    const migrate = migrations[version]
    if (!migrate) throw new ProjectFormatError('This project version is no longer supported')
    doc = migrate(doc)
  }
  const result = projectSchema.safeParse(doc)
  if (!result.success) {
    const where = result.error.issues[0]?.path.join('.') || 'project'
    throw new ProjectFormatError(`The project is damaged and cannot be opened (${where})`)
  }
  return dropOrphans(result.data)
}

/** Notes of tracks that no longer exist would be invisible and undeletable. */
function dropOrphans(project: Project): Project {
  const known = new Set(project.tracks.map((t) => t.id))
  const isClean = project.patterns.every((p) => Object.keys(p.lanes).every((k) => known.has(k)))
  if (isClean) return project
  return {
    ...project,
    patterns: project.patterns.map((pattern) => ({
      ...pattern,
      lanes: Object.fromEntries(Object.entries(pattern.lanes).filter(([k]) => known.has(k))),
    })),
  }
}
