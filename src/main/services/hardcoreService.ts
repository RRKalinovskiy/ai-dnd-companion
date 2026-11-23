import { existsSync, mkdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import type Database from 'better-sqlite3'

import {
  WorldIdSchema,
  type World,
  type WorldId,
  type WorldStatus
} from '@shared/world'
import {
  StorageConflictError,
  StorageCorruptionError,
  StorageScopeError,
  StorageValidationError
} from '@storage/repositories'
import type { PurgeWorldCounts, Storage } from '@storage/types'

/**
 * Hardcore world lifecycle: explicit final delete, 10-minute undo, 24-hour
 * transactional purge (Phase 7 W6.2 / G0 defaults).
 *
 * Safety rules:
 * - only an explicit `requestDelete` with the exact confirmation phrase can
 *   move an `ended` hardcore world to `deleted`; there is no automatic delete;
 * - a consistent database snapshot is written under `<userData>/backups/`
 *   before the soft delete. The file name uses the world id only, never the
 *   world name, chat, journal or any other user-authored text;
 * - undo restores `ended`, never `active`, so a deleted final cannot resume
 *   play;
 * - purge runs lazily at boot / before the world list and only removes worlds
 *   whose soft-delete grace period (24 h) has passed.
 */

export const HARDCORE_DELETE_PHRASE = 'УДАЛИТЬ МИР'
export const HARDCORE_UNDO_WINDOW_MS = 10 * 60 * 1000
export const HARDCORE_PURGE_DELAY_MS = 24 * 60 * 60 * 1000

export type HardcoreStorage = Pick<Storage, 'worlds' | 'db'>

/** Renderer-safe hardcore lifecycle view; no world config, chat or memory. */
export interface HardcoreWorldView {
  id: WorldId
  name: string
  status: WorldStatus
  hardcore: boolean
  endedAt: string | null
  deletedAt: string | null
  purgeAfter: string | null
}

export interface HardcoreDeleteResult {
  world: HardcoreWorldView
  /** Absolute path of the pre-delete database snapshot. */
  backupPath: string
  deletedAt: string
  /** Last moment at which `undoDelete` is accepted. */
  undoUntil: string
  /** Moment at which `purgeExpired` may hard-delete the world. */
  purgeAfter: string
}

export interface HardcoreUndoResult {
  world: HardcoreWorldView
  restored: true
}

export interface HardcorePurgeEntry {
  worldId: WorldId
  counts: PurgeWorldCounts
}

export interface HardcorePurgeResult {
  checkedAt: string
  purged: HardcorePurgeEntry[]
}

export type HardcoreServiceEvent =
  | {
      type: 'hardcore.deleted'
      worldId: WorldId
      deletedAt: string
      purgeAfter: string
    }
  | { type: 'hardcore.restored'; worldId: WorldId }
  | { type: 'hardcore.purged'; worldId: WorldId; counts: PurgeWorldCounts }

export interface HardcoreBackupInput {
  worldId: WorldId
  at: Date
  database: Database.Database
}

export interface HardcoreServiceOptions {
  storage: HardcoreStorage
  /** Injected for deterministic grace periods and tests. */
  now?: () => Date
  /**
   * Backup directory. Defaults to `<database directory>/backups` (app data in
   * production) or a temp directory for in-memory databases.
   */
  backupDir?: string
  /** Test seam; must return the absolute path of the created snapshot. */
  createBackup?: (input: HardcoreBackupInput) => string
  /** Optional main-process event sink. It cannot roll back a write. */
  onEvent?: (event: HardcoreServiceEvent) => void
}

export type HardcoreServiceErrorCode =
  | 'invalid-world-id'
  | 'world-not-found'
  | 'world-deleted'
  | 'not-hardcore'
  | 'world-not-ended'
  | 'phrase-mismatch'
  | 'backup-failed'
  | 'world-not-deleted'
  | 'undo-expired'
  | 'invalid-clock'
  | 'state-invalid'
  | 'storage-failed'

/** Typed hardcore failure. Messages never contain user content or secrets. */
export class HardcoreServiceError extends Error {
  readonly code: HardcoreServiceErrorCode

  constructor(code: HardcoreServiceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'HardcoreServiceError'
    this.code = code
  }
}

export function createHardcoreService(
  options: HardcoreServiceOptions
): HardcoreService {
  return new HardcoreService(options)
}

export class HardcoreService {
  private readonly storage: HardcoreStorage
  private readonly now: () => Date
  private readonly backupDir: string | undefined
  private readonly createBackupFile: (input: HardcoreBackupInput) => string
  private readonly onEvent: ((event: HardcoreServiceEvent) => void) | undefined

  constructor(options: HardcoreServiceOptions) {
    this.storage = options.storage
    this.now = options.now ?? (() => new Date())
    this.backupDir = options.backupDir
    this.createBackupFile =
      options.createBackup ?? ((input) => this.writeDefaultBackup(input))
    this.onEvent = options.onEvent
  }

  /**
   * Explicit final delete. The world must be a hardcore world in `ended`.
   * The exact phrase is required, a database snapshot is created first, and
   * only then does the row become `deleted`. A repeat on a deleted world is
   * rejected without a second backup.
   */
  async requestDelete(worldId: WorldId, phrase: string): Promise<HardcoreDeleteResult> {
    const id = requireWorldId(worldId, 'hardcoreService.requestDelete')
    const world = this.readWorld(id, 'hardcoreService.requestDelete')

    if (world.status === 'deleted') {
      throw new HardcoreServiceError('world-deleted', 'Мир уже удалён.')
    }
    if (!world.hardcore) {
      throw new HardcoreServiceError(
        'not-hardcore',
        'Удалить можно только hardcore-мир.'
      )
    }
    if (world.status !== 'ended') {
      throw new HardcoreServiceError(
        'world-not-ended',
        'Удалить можно только завершённый (ended) мир.'
      )
    }
    if (phrase !== HARDCORE_DELETE_PHRASE) {
      throw new HardcoreServiceError(
        'phrase-mismatch',
        `Для удаления введите точную фразу «${HARDCORE_DELETE_PHRASE}».`
      )
    }

    const at = this.readNow()
    const backupPath = this.createBackup(id, at)
    const deletedAt = at.toISOString()
    const purgeAfter = new Date(at.getTime() + HARDCORE_PURGE_DELAY_MS).toISOString()

    let deleted: World
    try {
      deleted = this.storage.worlds.softDelete(id, { deletedAt, purgeAfter })
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось удалить мир.')
    }

    const view = toView(deleted)
    this.emit({
      type: 'hardcore.deleted',
      worldId: deleted.id,
      deletedAt,
      purgeAfter
    })
    return {
      world: view,
      backupPath,
      deletedAt,
      undoUntil: new Date(at.getTime() + HARDCORE_UNDO_WINDOW_MS).toISOString(),
      purgeAfter
    }
  }

  /**
   * Undo within ten minutes. Restores `ended`, clears delete/purge timestamps
   * and does not make the world selectable or playable again.
   */
  async undoDelete(worldId: WorldId): Promise<HardcoreUndoResult> {
    const id = requireWorldId(worldId, 'hardcoreService.undoDelete')
    const world = this.readWorld(id, 'hardcoreService.undoDelete')

    if (
      world.status !== 'deleted' ||
      world.deletedAt === null ||
      world.deletedAt === undefined
    ) {
      throw new HardcoreServiceError(
        'world-not-deleted',
        'Мир не находится в состоянии удаления.'
      )
    }

    const at = this.readNow()
    const deletedAt = parseTimestamp(world.deletedAt, 'hardcoreService.undoDelete')
    if (at.getTime() - deletedAt.getTime() > HARDCORE_UNDO_WINDOW_MS) {
      throw new HardcoreServiceError(
        'undo-expired',
        'Время отмены удаления (10 минут) истекло.'
      )
    }

    let restored: World
    try {
      restored = this.storage.worlds.restore(id, at.toISOString())
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось отменить удаление мира.')
    }

    this.emit({ type: 'hardcore.restored', worldId: restored.id })
    return { world: toView(restored), restored: true }
  }

  /**
   * Lazy retention sweep. Purges every soft-deleted world whose 24-hour grace
   * period has elapsed in one transaction per world. Safe to call at boot,
   * before the world list and repeatedly.
   */
  async purgeExpired(now: Date = this.readNow()): Promise<HardcorePurgeResult> {
    if (Number.isNaN(now.getTime())) {
      throw new HardcoreServiceError('invalid-clock', 'Некорректное время очистки.')
    }

    let expired: World[]
    try {
      expired = this.storage.worlds.listExpired(now)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать удалённые миры.')
    }

    const purged: HardcorePurgeEntry[] = []
    for (const world of expired) {
      let result
      try {
        result = this.storage.worlds.purgeWorld(world.id)
      } catch (error: unknown) {
        throw this.mapStorageError(error, 'Не удалось окончательно удалить мир.')
      }
      if (!result.purged) {
        continue
      }
      purged.push({ worldId: world.id, counts: result.counts })
      this.emit({ type: 'hardcore.purged', worldId: world.id, counts: result.counts })
    }

    return { checkedAt: now.toISOString(), purged }
  }

  private readWorld(worldId: WorldId, context: string): World {
    let world: World | null
    try {
      world = this.storage.worlds.get(worldId)
    } catch (error: unknown) {
      throw this.mapStorageError(error, `${context}: не удалось прочитать мир.`)
    }
    if (world === null) {
      throw new HardcoreServiceError('world-not-found', 'Мир не найден.')
    }
    return world
  }

  private readNow(): Date {
    const at = this.now()
    if (Number.isNaN(at.getTime())) {
      throw new HardcoreServiceError('invalid-clock', 'Некорректное системное время.')
    }
    return at
  }

  private createBackup(worldId: WorldId, at: Date): string {
    try {
      const path = this.createBackupFile({
        worldId,
        at,
        database: this.storage.db
      })
      if (path.trim().length === 0 || !existsSync(path) || statSync(path).size === 0) {
        throw new Error('hardcore backup file is missing or empty')
      }
      return path
    } catch (error: unknown) {
      if (error instanceof HardcoreServiceError) {
        throw error
      }
      throw new HardcoreServiceError(
        'backup-failed',
        'Не удалось создать резервную копию мира; удаление отменено.',
        { cause: error }
      )
    }
  }

  private writeDefaultBackup(input: HardcoreBackupInput): string {
    const directory = this.backupDir ?? defaultBackupDirectory(input.database)
    mkdirSync(directory, { recursive: true })
    const path = nextBackupPath(directory, input.worldId, input.at)
    // A consistent online copy. The path is a local value, quoted as a SQL
    // string literal; table contents are never interpolated into the name.
    input.database.exec(`VACUUM INTO ${quoteSqlString(path)}`)
    return path
  }

  private emit(event: HardcoreServiceEvent): void {
    if (this.onEvent === undefined) {
      return
    }
    try {
      this.onEvent(event)
    } catch {
      // A listener cannot roll back an already persisted transition.
    }
  }

  private mapStorageError(error: unknown, fallback: string): HardcoreServiceError {
    if (error instanceof HardcoreServiceError) {
      return error
    }
    if (error instanceof StorageScopeError) {
      return new HardcoreServiceError('world-not-found', 'Мир не найден.', {
        cause: error
      })
    }
    if (error instanceof StorageConflictError) {
      const message = error.message
      if (message.includes('already deleted')) {
        return new HardcoreServiceError('world-deleted', 'Мир уже удалён.', {
          cause: error
        })
      }
      if (message.includes('not deleted')) {
        return new HardcoreServiceError(
          'world-not-deleted',
          'Мир не находится в состоянии удаления.',
          { cause: error }
        )
      }
      if (message.includes('not hardcore')) {
        return new HardcoreServiceError(
          'not-hardcore',
          'Удалить можно только hardcore-мир.',
          { cause: error }
        )
      }
      if (message.includes('not ended')) {
        return new HardcoreServiceError(
          'world-not-ended',
          'Удалить можно только завершённый (ended) мир.',
          { cause: error }
        )
      }
      return new HardcoreServiceError(
        'state-invalid',
        'Действие недоступно для текущего состояния мира.',
        { cause: error }
      )
    }
    if (error instanceof StorageValidationError) {
      return new HardcoreServiceError('state-invalid', 'Некорректные данные.', {
        cause: error
      })
    }
    if (error instanceof StorageCorruptionError) {
      return new HardcoreServiceError('state-invalid', 'Данные мира повреждены.', {
        cause: error
      })
    }
    return new HardcoreServiceError('storage-failed', fallback, { cause: error })
  }
}

function toView(world: World): HardcoreWorldView {
  return {
    id: world.id,
    name: world.name,
    status: world.status,
    hardcore: world.hardcore,
    endedAt: world.endedAt ?? null,
    deletedAt: world.deletedAt ?? null,
    purgeAfter: world.purgeAfter ?? null
  }
}

function parseTimestamp(value: string, context: string): Date {
  const timestamp = new Date(value)
  if (Number.isNaN(timestamp.getTime())) {
    throw new HardcoreServiceError(
      'state-invalid',
      `${context}: некорректная метка удаления.`
    )
  }
  return timestamp
}

function requireWorldId(value: unknown, context: string): WorldId {
  const parsed = WorldIdSchema.safeParse(value)
  if (!parsed.success) {
    throw new HardcoreServiceError(
      'invalid-world-id',
      `${context}: некорректный идентификатор мира.`
    )
  }
  return parsed.data
}

function defaultBackupDirectory(db: Database.Database): string {
  const databasePath = readMainDatabasePath(db)
  if (databasePath === null) {
    return join(tmpdir(), 'ai-dnd-backups')
  }
  return join(dirname(databasePath), 'backups')
}

function readMainDatabasePath(db: Database.Database): string | null {
  const rows = db.pragma('database_list') as Array<{ name: string; file: string }>
  const main = rows.find((row) => row.name === 'main')
  if (main === undefined || main.file.length === 0 || main.file === ':memory:') {
    return null
  }
  return main.file
}

function nextBackupPath(directory: string, worldId: WorldId, at: Date): string {
  // Only the opaque world id and a timestamp are used. World names, chat and
  // journal text never reach a file name.
  const safeId = String(worldId).replace(/[^A-Za-z0-9_-]/g, '_')
  const stamp = at.toISOString().replace(/[:.]/g, '-')
  const base = join(directory, `hardcore-world-${safeId}-${stamp}.db`)
  if (!existsSync(base)) {
    return base
  }
  for (let index = 1; index < 1_000; index += 1) {
    const candidate = join(directory, `hardcore-world-${safeId}-${stamp}-${index}.db`)
    if (!existsSync(candidate)) {
      return candidate
    }
  }
  throw new HardcoreServiceError(
    'backup-failed',
    'Не удалось подобрать уникальное имя резервной копии.'
  )
}

function quoteSqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}
