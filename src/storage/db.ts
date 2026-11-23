import Database from 'better-sqlite3'

const BUSY_TIMEOUT_MS = 5_000

/**
 * Opens a SQLite database with the settings required by the application.
 *
 * `:memory:` is supported and is the recommended path for tests. Schema
 * migrations are not applied here; call `migrate` or use `createStorage`.
 */
export function openDatabase(path: string): Database.Database {
  if (path.trim().length === 0) {
    throw new Error('openDatabase: database path must not be empty')
  }

  const db = new Database(path)
  try {
    db.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`)
    db.pragma('foreign_keys = ON')
    // `:memory:` reports "memory" instead of "wal"; both are valid.
    db.pragma('journal_mode = WAL')
    return db
  } catch (error) {
    db.close()
    throw error
  }
}
