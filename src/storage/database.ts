import { openDB, type DBSchema, type IDBPDatabase } from 'idb'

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

interface Schema extends DBSchema {
  projects: { key: string; value: ProjectRecord; indexes: { updatedAt: number } }
}

export type Database = IDBPDatabase<Schema>

/** Phase 4 adds a `samples` store for imported audio with version 2. */
export const openDatabase = (name = 'beatforge'): Promise<Database> =>
  openDB<Schema>(name, 1, {
    upgrade(db) {
      db.createObjectStore('projects', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt')
    },
    // Another tab needs a newer version. Holding on would block it forever.
    blocking(_current, _blocked, event) {
      ;(event.target as IDBDatabase).close()
    },
  })
