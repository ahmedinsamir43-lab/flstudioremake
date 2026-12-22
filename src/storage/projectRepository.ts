import { parseProject } from '../core/migrations'
import type { Project } from '../core/schema'
import { openDatabase, type Database, type ProjectSession } from './database'

export interface StoredProject {
  project: Project
  session: ProjectSession
  updatedAt: number
}

/** Storage as the app sees it. A cloud backend can implement the same methods. */
export interface ProjectRepository {
  list(): Promise<StoredProject[]>
  get(id: string): Promise<StoredProject | null>
  save(project: Project, session: ProjectSession): Promise<number>
  /** Puts back a deleted project with its original date. */
  restore(entry: StoredProject): Promise<void>
  remove(id: string): Promise<void>
}

export class LocalProjectRepository implements ProjectRepository {
  private db: Promise<Database> | null = null

  constructor(private readonly open: () => Promise<Database> = () => openDatabase()) {}

  private connect(): Promise<Database> {
    this.db ??= this.open().catch((error: unknown) => {
      this.db = null
      throw error
    })
    return this.db
  }

  async list(): Promise<StoredProject[]> {
    const records = await (await this.connect()).getAllFromIndex('projects', 'updatedAt')
    return records.reverse().flatMap(({ doc, session, updatedAt }) => {
      try {
        return [{ project: parseProject(doc), session, updatedAt }]
      } catch (error) {
        // One broken project must not hide the others.
        console.error('Skipped a project that could not be read', error)
        return []
      }
    })
  }

  async get(id: string): Promise<StoredProject | null> {
    const record = await (await this.connect()).get('projects', id)
    if (!record) return null
    return {
      project: parseProject(record.doc),
      session: record.session,
      updatedAt: record.updatedAt,
    }
  }

  async save(project: Project, session: ProjectSession): Promise<number> {
    const updatedAt = Date.now()
    await this.restore({ project, session, updatedAt })
    return updatedAt
  }

  async restore({ project, session, updatedAt }: StoredProject): Promise<void> {
    const db = await this.connect()
    await db.put('projects', { id: project.id, doc: project, session, updatedAt })
  }

  async remove(id: string): Promise<void> {
    await (await this.connect()).delete('projects', id)
  }
}
