import { randomBytes, randomUUID } from 'node:crypto'

import {
  HeroIdSchema,
  WorldConfigDraftSchema,
  WorldConfigSchema,
  WorldIdSchema,
  type CampaignEnding,
  type Difficulty,
  type HeroId,
  type SessionLength,
  type World,
  type WorldConfigDraft,
  type WorldGenre,
  type WorldId,
  type WorldRegistry,
  type WorldRegistryEntry,
  type WorldStatus,
  type WorldTone
} from '@shared/world'
import {
  StorageConflictError,
  StorageCorruptionError,
  StorageScopeError,
  StorageValidationError
} from '@storage/repositories'
import type { DeleteWorldResult, Storage } from '@storage/types'

import { projectHeroCards, type HeroCard } from './heroService'
import type { MapBootstrapPort } from './mapBootstrapService'

/**
 * Campaign (world) registry and switcher service (Phase 7 W1.1; G0 canon:
 * `CampaignService`).
 *
 * Exactly one active world is persisted in `settings.activeWorldId` by the
 * scoped repository. This service never keeps a second selection in memory:
 * every read starts from `worlds.registry()`, so the list marker and the
 * active world cannot diverge. Archived, ended and soft-deleted worlds are
 * never selectable, and the active world cannot be archived directly.
 *
 * The overview is a public projection. It includes the world card and hero
 * selection cards (name/species/class/level/company counts) but no personal
 * journal, notes, knowledge or combat sheet.
 */

export type CampaignStorage = Pick<
  Storage,
  'worlds' | 'heroes' | 'companies' | 'companions'
>

/** Renderer-safe world card for the switcher. The config seed is not exposed. */
export interface WorldSummary {
  id: WorldId
  name: string
  genreId: WorldGenre
  customGenre?: string
  toneId: WorldTone
  sessionLength: SessionLength
  difficulty: Difficulty
  hardcore: boolean
  status: WorldStatus
  isActive: boolean
  activeHeroId: HeroId | null
  archivedAt: string | null
  createdAt: string
  updatedAt: string
  /** Last persisted activity; the switcher sorts by it. */
  lastPlayedAt: string
  heroCount: number
}

/**
 * Hero selection view. `heroes` is intentionally a list of `HeroCard`s and
 * not a full hero aggregate: personal memory stays out of this surface.
 */
export interface WorldOverview {
  world: WorldSummary
  activeHeroId: HeroId | null
  activeHero: HeroCard | null
  heroes: HeroCard[]
}

export interface CreateWorldOptions {
  /** New worlds are active by default, matching the wizard flow. */
  activate?: boolean
  /** Bundled region template chosen in the world wizard. */
  mapTemplateId?: string
}

export type CampaignServiceEvent =
  | { type: 'world.created'; worldId: WorldId; active: boolean }
  | {
      type: 'world.switched'
      worldId: WorldId
      previousWorldId: WorldId | null
    }
  | { type: 'world.archived'; worldId: WorldId }
  | { type: 'world.unarchived'; worldId: WorldId }
  | { type: 'world.deleted'; worldId: WorldId }
  | { type: 'world.ending'; worldId: WorldId; cause: CampaignEnding['cause'] }
  | { type: 'world.ended'; worldId: WorldId }
  | { type: 'world.reactivated'; worldId: WorldId; heroId: HeroId }

export interface CampaignServiceOptions {
  /** Injected for deterministic ids/timestamps in tests. */
  now?: () => Date
  newId?: () => string
  /** Main owns the world seed; the renderer draft seed is ignored. */
  newSeed?: () => string
  /** Optional main-process event sink. Listeners must not break persistence. */
  onEvent?: (event: CampaignServiceEvent) => void
  /**
   * Best-effort lifecycle maintenance (expired hardcore purge) executed before
   * the world list. Failure is ignored so retention work never hides worlds.
   */
  lazyMaintenance?: () => Promise<void> | void
  /**
   * Optional map initializer. It runs after the world row exists and copies
   * the region/city templates into per-world rows. Copying is idempotent.
   */
  mapBootstrap?: MapBootstrapPort
}

export type CampaignServiceErrorCode =
  | 'invalid-world-input'
  | 'invalid-world-id'
  | 'world-not-found'
  | 'world-already-exists'
  | 'world-archived'
  | 'world-ending'
  | 'world-ended'
  | 'world-not-ending'
  | 'world-hardcore'
  | 'world-active-archive'
  | 'world-state-invalid'
  | 'map-init-failed'
  | 'storage-failed'

/** Human-readable world failure. Messages contain no config or personal data. */
export class CampaignServiceError extends Error {
  readonly code: CampaignServiceErrorCode

  constructor(code: CampaignServiceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'CampaignServiceError'
    this.code = code
  }
}

export function createCampaignService(
  options: CampaignServiceOptions & { storage: CampaignStorage }
): CampaignService {
  return new CampaignService(options.storage, options)
}

export class CampaignService {
  private readonly storage: CampaignStorage
  private readonly now: () => Date
  private readonly newId: () => string
  private readonly newSeed: () => string
  private readonly onEvent: ((event: CampaignServiceEvent) => void) | undefined
  private readonly lazyMaintenance: (() => Promise<void> | void) | undefined
  private readonly mapBootstrap: MapBootstrapPort | undefined

  constructor(storage: CampaignStorage, options: CampaignServiceOptions = {}) {
    this.storage = storage
    this.now = options.now ?? (() => new Date())
    this.newId = options.newId ?? randomUUID
    this.newSeed = options.newSeed ?? (() => randomBytes(8).toString('hex'))
    this.onEvent = options.onEvent
    this.lazyMaintenance = options.lazyMaintenance
    this.mapBootstrap = options.mapBootstrap
  }

  /** Switcher list, including archived worlds and exactly one active marker. */
  async listWorlds(): Promise<WorldSummary[]> {
    await this.runLazyMaintenance()
    const registry = this.readRegistry()
    const activeWorldId = this.requireActiveWorldId(registry)
    return registry.worlds.map((entry) =>
      this.toWorldSummary(entry, activeWorldId, entry.heroes.length)
    )
  }

  /** Returns the active world or `null` on a fresh install without a choice. */
  async getActiveWorld(): Promise<WorldSummary | null> {
    const registry = this.readRegistry()
    const activeWorldId = this.requireActiveWorldId(registry)
    if (activeWorldId === null) {
      return null
    }

    const entry = registry.worlds.find((world) => world.id === activeWorldId)
    if (entry === undefined) {
      throw new CampaignServiceError(
        'world-state-invalid',
        'Активный мир отсутствует в реестре.'
      )
    }
    return this.toWorldSummary(entry, activeWorldId, entry.heroes.length)
  }

  /** One world card. Soft-deleted or unknown worlds are not exposed. */
  async getWorld(worldId: WorldId): Promise<WorldSummary> {
    const { registry, entry } = this.readWorldEntry(worldId)
    const activeWorldId = this.requireActiveWorldId(registry)
    return this.toWorldSummary(entry, activeWorldId, entry.heroes.length)
  }

  /** World plus hero selection cards; the personal hero data stays behind. */
  async getOverview(worldId: WorldId): Promise<WorldOverview> {
    const { registry, entry } = this.readWorldEntry(worldId)
    const activeWorldId = this.requireActiveWorldId(registry)
    const heroes = this.buildHeroCards(entry)
    return {
      world: this.toWorldSummary(entry, activeWorldId, entry.heroes.length),
      activeHeroId: entry.activeHeroId,
      activeHero: heroes.find((hero) => hero.isActive) ?? null,
      heroes
    }
  }

  /** Convenience for W3.1: the active world overview or `null`. */
  async getActiveOverview(): Promise<WorldOverview | null> {
    const active = await this.getActiveWorld()
    return active === null ? null : this.getOverview(active.id)
  }

  /**
   * Creates a world shell. The id and seed are generated by main; a draft seed
   * from the renderer is ignored. By default the new world becomes the single
   * active world in the same repository transaction.
   */
  async createWorld(
    input: WorldConfigDraft,
    options: CreateWorldOptions = {}
  ): Promise<WorldOverview> {
    const draft = WorldConfigDraftSchema.safeParse(input)
    if (!draft.success) {
      throw new CampaignServiceError(
        'invalid-world-input',
        formatIssues('Некорректные данные мира', draft.error),
        { cause: draft.error }
      )
    }

    const id = this.generateWorldId()
    const config = WorldConfigSchema.safeParse({
      ...draft.data,
      schemaVersion: 1,
      id,
      seed: this.newSeed(),
      createdAt: this.now().toISOString()
    })
    if (!config.success) {
      throw new CampaignServiceError(
        'invalid-world-input',
        formatIssues('Некорректные данные мира', config.error),
        { cause: config.error }
      )
    }

    if (this.worldExists(id)) {
      throw new CampaignServiceError(
        'world-already-exists',
        'Мир с таким идентификатором уже существует.'
      )
    }

    const hasActive = this.readActiveWorld() !== null
    const activate = options.activate ?? true
    const shouldActivate = activate || !hasActive

    try {
      this.storage.worlds.create({
        config: config.data,
        activate: shouldActivate
      })
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось создать мир.')
    }

    if (this.mapBootstrap !== undefined) {
      try {
        this.mapBootstrap.initializeWorld(id, options.mapTemplateId)
      } catch (error: unknown) {
        throw new CampaignServiceError(
          'map-init-failed',
          'Мир создан, но карту мира инициализировать не удалось.',
          { cause: error }
        )
      }
    }

    const overview = await this.getOverview(id)
    this.emit({ type: 'world.created', worldId: id, active: shouldActivate })
    return overview
  }

  /**
   * Switches the single active world. Archived, ended and deleted worlds are
   * rejected. Repeating the switch is a no-op with the same result.
   */
  async switchWorld(worldId: WorldId): Promise<WorldOverview> {
    const { registry, entry } = this.readWorldEntry(worldId)
    this.assertSelectable(entry)

    const previousWorldId = this.requireActiveWorldId(registry)
    if (previousWorldId === entry.id) {
      return this.getOverview(entry.id)
    }

    try {
      this.storage.worlds.switchActive(entry.id)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось переключить мир.')
    }

    const active = this.readActiveWorld()
    if (active === null || active.id !== entry.id) {
      throw new CampaignServiceError(
        'world-state-invalid',
        'Активный мир не сохранился после переключения.'
      )
    }

    const overview = await this.getOverview(entry.id)
    this.emit({
      type: 'world.switched',
      worldId: entry.id,
      previousWorldId
    })
    return overview
  }

  /**
   * Archives a non-active world. The active world, an `ending` world and an
   * `ended` world are rejected. Archiving an already archived world is
   * idempotent.
   */
  async archiveWorld(worldId: WorldId): Promise<WorldSummary> {
    const { registry, entry } = this.readWorldEntry(worldId)
    const activeWorldId = this.requireActiveWorldId(registry)

    if (entry.status === 'archived') {
      return this.toWorldSummary(entry, activeWorldId, entry.heroes.length)
    }
    if (activeWorldId === entry.id) {
      throw new CampaignServiceError(
        'world-active-archive',
        'Активный мир нельзя архивировать: сначала переключитесь на другой мир.'
      )
    }
    this.assertArchiveable(entry)

    try {
      this.storage.worlds.archive(entry.id)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось архивировать мир.')
    }

    const refreshed = this.readWorldEntry(entry.id)
    const summary = this.toWorldSummary(
      refreshed.entry,
      this.requireActiveWorldId(refreshed.registry),
      refreshed.entry.heroes.length
    )
    this.emit({ type: 'world.archived', worldId: entry.id })
    return summary
  }

  /** Restores an archived world. Repeating the call is a no-op. */
  async unarchiveWorld(worldId: WorldId): Promise<WorldSummary> {
    const { registry, entry } = this.readWorldEntry(worldId)
    const activeWorldId = this.requireActiveWorldId(registry)

    if (entry.status !== 'archived') {
      return this.toWorldSummary(entry, activeWorldId, entry.heroes.length)
    }

    try {
      this.storage.worlds.unarchive(entry.id)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось восстановить мир.')
    }

    const refreshed = this.readWorldEntry(entry.id)
    const summary = this.toWorldSummary(
      refreshed.entry,
      this.requireActiveWorldId(refreshed.registry),
      refreshed.entry.heroes.length
    )
    this.emit({ type: 'world.unarchived', worldId: entry.id })
    return summary
  }

  /**
   * Explicit hard delete without the hardcore soft-delete/backup flow. All
   * world-scoped rows (heroes, personal memory, chat/replies, recaps, NPCs,
   * trade, snapshots, campaign state and the world row) are removed in one
   * repository transaction. Legacy worlds are allowed: the UI owns the
   * confirmation. Repeating the call after the world is gone is an idempotent
   * `{ deleted: false }`.
   *
   * If the world was active, the repository moves the single active pointer to
   * the next visible world or `null` in the same transaction; a later
   * `getActiveWorld()` therefore never observes a dangling selection.
   */
  async deleteWorld(worldId: WorldId): Promise<DeleteWorldResult> {
    const id = requireWorldId(worldId, 'deleteWorld')

    let result: DeleteWorldResult
    try {
      result = this.storage.worlds.deleteWorld(id)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось удалить мир.')
    }

    if (result.deleted) {
      this.emit({ type: 'world.deleted', worldId: id })
    }
    return result
  }

  /**
   * Moves a playable world into `ending` and stores the ending payload in the
   * same transaction. Repeating the call for an ending/ended world is a no-op.
   * This is the canonical world-lifecycle entry used by `DeathService`.
   */
  async beginEnding(worldId: WorldId, ending: CampaignEnding): Promise<WorldSummary> {
    const { registry, entry } = this.readWorldEntry(worldId)
    const activeWorldId = this.requireActiveWorldId(registry)

    if (entry.status === 'archived') {
      throw new CampaignServiceError('world-archived', 'Мир архивирован.')
    }
    if (entry.status === 'ended') {
      return this.toWorldSummary(entry, activeWorldId, entry.heroes.length)
    }
    if (entry.status === 'ending') {
      return this.toWorldSummary(entry, activeWorldId, entry.heroes.length)
    }
    if (entry.status === 'deleted') {
      throw new CampaignServiceError('world-not-found', 'Мир не найден.')
    }

    let updated: World
    try {
      updated = this.storage.worlds.beginEnding(entry.id, ending)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось начать завершение мира.')
    }

    const refreshed = this.readWorldEntry(updated.id)
    const summary = this.toWorldSummary(
      refreshed.entry,
      this.requireActiveWorldId(refreshed.registry),
      refreshed.entry.heroes.length
    )
    if (updated.status !== entry.status) {
      this.emit({ type: 'world.ending', worldId: entry.id, cause: ending.cause })
    }
    return summary
  }

  /**
   * `ending → ended` for the hardcore final. It never deletes the world, its
   * heroes, chat, recap or snapshots. Repeating the call for an ended world is
   * a no-op; a playable or archived world is rejected.
   */
  async finishEnded(
    worldId: WorldId,
    options: { archive?: boolean } = {}
  ): Promise<WorldSummary> {
    const { registry, entry } = this.readWorldEntry(worldId)
    const activeWorldId = this.requireActiveWorldId(registry)

    if (entry.status === 'ended' && options.archive !== true) {
      return this.toWorldSummary(entry, activeWorldId, entry.heroes.length)
    }
    if (entry.status === 'archived') {
      throw new CampaignServiceError('world-archived', 'Мир архивирован.')
    }
    if (entry.status !== 'ending') {
      throw new CampaignServiceError(
        'world-not-ending',
        'Завершить мир можно только из состояния ending.'
      )
    }

    let updated: World
    const fromEnding = entry.status === 'ending'
    try {
      updated = this.storage.worlds.finishEnded(entry.id, options)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось завершить мир.')
    }

    const refreshed = this.readWorldEntry(updated.id)
    const summary = this.toWorldSummary(
      refreshed.entry,
      this.requireActiveWorldId(refreshed.registry),
      refreshed.entry.heroes.length
    )
    if (fromEnding && updated.status !== 'ending') {
      this.emit({ type: 'world.ended', worldId: entry.id })
    }
    return summary
  }

  /**
   * `ending → active` for the non-hardcore successor. The repository activates
   * exactly one draft hero and clears the ending payload in one transaction.
   * Choosing this world as `activeWorldId` remains a separate switch action.
   */
  async activateSuccessor(worldId: WorldId, heroId: HeroId): Promise<WorldOverview> {
    const { registry, entry } = this.readWorldEntry(worldId)
    const activeWorldId = this.requireActiveWorldId(registry)
    const heroIdParsed = HeroIdSchema.safeParse(heroId)
    if (!heroIdParsed.success) {
      throw new CampaignServiceError(
        'invalid-world-input',
        'Некорректный идентификатор наследника.'
      )
    }

    if (entry.status === 'archived') {
      throw new CampaignServiceError('world-archived', 'Мир архивирован.')
    }
    if (entry.status === 'ended') {
      throw new CampaignServiceError('world-ended', 'Мир завершён.')
    }
    if (entry.hardcore) {
      throw new CampaignServiceError(
        'world-hardcore',
        'В hardcore-мире наследник недоступен.'
      )
    }

    let updated: World
    try {
      updated = this.storage.worlds.activateSuccessor(entry.id, heroIdParsed.data)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось активировать наследника.')
    }

    const overview = await this.getOverview(updated.id)
    if (entry.status !== 'active' || entry.activeHeroId !== heroIdParsed.data) {
      this.emit({
        type: 'world.reactivated',
        worldId: entry.id,
        heroId: heroIdParsed.data
      })
    }
    return overview
  }

  private async runLazyMaintenance(): Promise<void> {
    if (this.lazyMaintenance === undefined) {
      return
    }
    try {
      await this.lazyMaintenance()
    } catch {
      // Retention is best-effort: a failed sweep must not hide the world list.
      // Boot wiring reports the same failure separately.
    }
  }

  private readRegistry(): WorldRegistry {
    try {
      return this.storage.worlds.registry()
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать список миров.')
    }
  }

  private readWorldEntry(worldId: WorldId): {
    registry: WorldRegistry
    entry: WorldRegistryEntry
  } {
    const id = requireWorldId(worldId, 'campaignService')
    const registry = this.readRegistry()
    const entry = registry.worlds.find((world) => world.id === id)
    if (entry !== undefined) {
      return { registry, entry }
    }

    // The registry hides soft-deleted worlds. Distinguish "not found" from a
    // registry that is missing a still-visible row.
    let stored: World | null
    try {
      stored = this.storage.worlds.get(id)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать мир.')
    }
    if (stored === null || stored.status === 'deleted') {
      throw new CampaignServiceError('world-not-found', 'Мир не найден.')
    }
    throw new CampaignServiceError(
      'world-state-invalid',
      'Мир отсутствует в реестре, хотя не удалён.'
    )
  }

  private worldExists(worldId: WorldId): boolean {
    try {
      return this.storage.worlds.get(worldId) !== null
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось проверить мир.')
    }
  }

  private readActiveWorld(): World | null {
    try {
      return this.storage.worlds.getActive()
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать активный мир.')
    }
  }

  /**
   * The repository already validates the registry schema. This guard repeats
   * the one-active rule at the service boundary and refuses an archived or
   * deleted pointer instead of returning it as the active world.
   */
  private requireActiveWorldId(registry: WorldRegistry): WorldId | null {
    const activeWorldId = registry.activeWorldId
    if (activeWorldId === null) {
      return null
    }

    const active = registry.worlds.find((world) => world.id === activeWorldId)
    if (active === undefined) {
      throw new CampaignServiceError(
        'world-state-invalid',
        'Активный мир отсутствует в реестре.'
      )
    }
    if (active.status === 'deleted') {
      throw new CampaignServiceError(
        'world-state-invalid',
        'Удалённый мир не может быть активным.'
      )
    }
    // A hardcore final archives the world in place. That one archived world may
    // stay the active session so its readonly history remains reachable until
    // the user switches away or deletes it. A manually archived world (no
    // `endedAt`) is still never treated as active.
    if (active.status === 'archived' && active.endedAt == null) {
      throw new CampaignServiceError(
        'world-state-invalid',
        'Архивный мир не может быть активным.'
      )
    }
    return activeWorldId
  }

  private assertSelectable(entry: WorldRegistryEntry): void {
    if (entry.status === 'archived') {
      throw new CampaignServiceError('world-archived', 'Мир архивирован.')
    }
    if (entry.status === 'ended') {
      throw new CampaignServiceError('world-ended', 'Мир завершён.')
    }
    if (entry.status === 'deleted') {
      throw new CampaignServiceError('world-not-found', 'Мир не найден.')
    }
  }

  private assertArchiveable(entry: WorldRegistryEntry): void {
    if (entry.status === 'ending') {
      throw new CampaignServiceError('world-ending', 'Мир завершается и не архивируется.')
    }
    if (entry.status === 'ended') {
      throw new CampaignServiceError('world-ended', 'Завершённый мир не архивируется.')
    }
    if (entry.status === 'deleted') {
      throw new CampaignServiceError('world-not-found', 'Мир не найден.')
    }
  }

  private buildHeroCards(entry: WorldRegistryEntry): HeroCard[] {
    try {
      return projectHeroCards(this.storage, entry.id, entry.activeHeroId, entry.heroes)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось собрать карточки героев.')
    }
  }

  private toWorldSummary(
    world: World,
    activeWorldId: WorldId | null,
    heroCount: number
  ): WorldSummary {
    return {
      id: world.id,
      name: world.name,
      genreId: world.config.genreId,
      ...(world.config.customGenre === undefined
        ? {}
        : { customGenre: world.config.customGenre }),
      toneId: world.config.toneId,
      sessionLength: world.config.sessionLength,
      difficulty: world.config.difficulty,
      hardcore: world.hardcore,
      status: world.status,
      isActive: world.id === activeWorldId,
      activeHeroId: world.activeHeroId,
      archivedAt: world.archivedAt,
      createdAt: world.createdAt,
      updatedAt: world.updatedAt,
      lastPlayedAt: world.updatedAt,
      heroCount
    }
  }

  private generateWorldId(): WorldId {
    const candidate = this.newId()
    const parsed = WorldIdSchema.safeParse(candidate)
    if (!parsed.success) {
      throw new CampaignServiceError(
        'invalid-world-input',
        'Генератор идентификаторов вернул некорректный мир.'
      )
    }
    return parsed.data
  }

  private emit(event: CampaignServiceEvent): void {
    if (this.onEvent === undefined) {
      return
    }
    try {
      this.onEvent(event)
    } catch {
      // A listener cannot roll back an already persisted world transition.
    }
  }

  private mapStorageError(error: unknown, fallback: string): CampaignServiceError {
    if (error instanceof CampaignServiceError) {
      return error
    }
    if (error instanceof StorageScopeError) {
      return new CampaignServiceError('world-not-found', 'Мир не найден.', {
        cause: error
      })
    }
    if (error instanceof StorageConflictError) {
      if (error.message.includes('already exists')) {
        return new CampaignServiceError(
          'world-already-exists',
          'Мир с таким идентификатором уже существует.',
          { cause: error }
        )
      }
      if (error.message.includes('archived')) {
        return new CampaignServiceError('world-archived', 'Мир архивирован.', {
          cause: error
        })
      }
      if (error.message.includes('has ended')) {
        return new CampaignServiceError('world-ended', 'Мир завершён.', { cause: error })
      }
      if (error.message.includes('not ending')) {
        return new CampaignServiceError(
          'world-not-ending',
          'Завершить мир можно только из состояния ending.',
          { cause: error }
        )
      }
      if (error.message.includes('hardcore')) {
        return new CampaignServiceError(
          'world-hardcore',
          'В hardcore-мире наследник недоступен.',
          { cause: error }
        )
      }
      if (error.message.includes('ending')) {
        return new CampaignServiceError('world-ending', 'Мир завершается.', {
          cause: error
        })
      }
      if (error.message.includes('cannot become active')) {
        return new CampaignServiceError(
          'world-state-invalid',
          'Этот герой не может стать активным.',
          { cause: error }
        )
      }
      if (error.message.includes('active')) {
        return new CampaignServiceError(
          'world-active-archive',
          'Активный мир нельзя архивировать.',
          { cause: error }
        )
      }
      return new CampaignServiceError(
        'world-state-invalid',
        'Действие недоступно для текущего состояния мира.',
        { cause: error }
      )
    }
    if (error instanceof StorageValidationError) {
      return new CampaignServiceError('invalid-world-input', 'Некорректные данные мира.', {
        cause: error
      })
    }
    if (error instanceof StorageCorruptionError) {
      return new CampaignServiceError('world-state-invalid', 'Данные мира повреждены.', {
        cause: error
      })
    }
    return new CampaignServiceError('storage-failed', fallback, { cause: error })
  }
}

function requireWorldId(value: unknown, context: string): WorldId {
  const parsed = WorldIdSchema.safeParse(value)
  if (!parsed.success) {
    throw new CampaignServiceError(
      'invalid-world-id',
      `${context}: некорректный идентификатор мира.`
    )
  }
  return parsed.data
}

function formatIssues(
  context: string,
  error: { issues: readonly { path: (string | number)[]; message: string }[] }
): string {
  const issue = error.issues[0]
  if (issue === undefined) {
    return `${context}.`
  }
  const path = issue.path.length > 0 ? issue.path.join('.') : '<root>'
  return `${context}: ${path}: ${issue.message}.`
}
