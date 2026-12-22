import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { SampleInfo } from '../core/samples'

/** What the user was looking at. Saved with the project but not undoable. */
export interface ProjectSession {
  patternId: string | null
  trackId: string | null
}

/** `doc` stays unknown on purpose: it may come from an older version. */
export interface ProjectRecord {
  id: string
  updatedAt: number
  doc: unknown
  session: ProjectSession
}

interface ProjectStore {
  key: string
  value: ProjectRecord
  indexes: { updatedAt: number }
}

interface Schema extends DBSchema {
  projects: ProjectStore
  /** Projects without notes, see core/kits.ts. */
  kits: ProjectStore
  /** What is known about the recordings of the user. Read as a whole when the app starts. */
  samples: { key: string; value: SampleInfo }
  /** Their audio, which can be large and is only read when it is played. */
  sampleData: { key: string; value: { id: string; data: ArrayBuffer } }
}

export type ProjectStoreName = 'projects' | 'kits'

export type Database = IDBPDatabase<Schema>

/** Runs a task once and shares the result. A failure is not kept, the next call tries again. */
export function once<T>(task: () => Promise<T>): () => Promise<T> {
  let result: Promise<T> | null = null
  return () =>
    (result ??= task().catch((error: unknown) => {
      result = null
      throw error
    }))
}

export const openDatabase = (name = 'beatforge'): Promise<Database> =>
  openDB<Schema>(name, 3, {
    upgrade(db, oldVersion) {
      const create = (name: ProjectStoreName) =>
        db.createObjectStore(name, { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt')
      if (oldVersion < 1) create('projects')
      if (oldVersion < 2) create('kits')
      if (oldVersion < 3) {
        db.createObjectStore('samples', { keyPath: 'id' })
        db.createObjectStore('sampleData', { keyPath: 'id' })
      }
    },
    // Another tab needs a newer version. Holding on would block it forever.
    blocking(_current, _blocked, event) {
      ;(event.target as IDBDatabase).close()
    },
  })
