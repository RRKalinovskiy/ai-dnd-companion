import {
  HeroIdSchema,
  WorldIdSchema,
  type CompanionRecord,
  type CompanyStatus,
  type Hero,
  type HeroId,
  type World,
  type WorldId
} from '@shared/world'
import {
  StorageConflictError,
  StorageCorruptionError,
  StorageScopeError,
  StorageValidationError
} from '@storage/repositories'
import type {
  CompanionAddInput,
  CompanionListOptions,
  Storage
} from '@storage/types'

/**
 * Hero company service (Phase 7 W1.2).
 *
 * A company belongs to exactly one hero in one world. Capacity, duplicate
 * active templates and ownership are validated by `CompanionRepository`; this
 * service adds typed service errors and refuses a foreign hero/world before
 * the write. It never builds or edits a combat sheet — that stays in main's
 * companion pipeline (W5.2).
 */

export type CompanyStorage = Pick<
  Storage,
  'worlds' | 'heroes' | 'companies' | 'companions'
>

export interface CompanyView {
  id: string
  worldId: WorldId
  heroId: HeroId
  name: string
  capacity: number
  status: CompanyStatus
  activeCount: number
  availableSlots: number
  companions: CompanionRecord[]
  createdAt: string
  updatedAt: string
}

/**
 * Authoritative state used by both the AI turn validator and the W5.2 confirm
 * re-check. `heroActive` is false for dead/archived/draft heroes; the company
 * stays readable for the death/successor UI.
 */
export interface CompanyCompanionState {
  heroActive: boolean
  companyId: string
  companyStatus: CompanyStatus
  capacity: number
  activeCount: number
  activeTemplateIds: string[]
}

export type CompanyServiceEvent = {
  type: 'companion.added'
  worldId: WorldId
  heroId: HeroId
  companionId: string
  templateId: string | null
}

export interface CompanyServiceOptions {
  /** Optional main-process event sink. Listeners must not break persistence. */
  onEvent?: (event: CompanyServiceEvent) => void
}

export type CompanyServiceErrorCode =
  | 'invalid-world-id'
  | 'invalid-hero-id'
  | 'invalid-companion-input'
  | 'world-not-found'
  | 'world-archived'
  | 'world-ending'
  | 'world-ended'
  | 'hero-not-found'
  | 'hero-cross-world'
  | 'hero-unavailable'
  | 'company-not-found'
  | 'company-unavailable'
  | 'company-full'
  | 'duplicate-companion'
  | 'companion-conflict'
  | 'company-state-invalid'
  | 'storage-failed'

/** Human-readable company failure. Messages contain no companion profile body. */
export class CompanyServiceError extends Error {
  readonly code: CompanyServiceErrorCode

  constructor(code: CompanyServiceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'CompanyServiceError'
    this.code = code
  }
}

export function createCompanyService(
  options: CompanyServiceOptions & { storage: CompanyStorage }
): CompanyService {
  return new CompanyService(options.storage, options)
}

export class CompanyService {
  private readonly storage: CompanyStorage
  private readonly onEvent: ((event: CompanyServiceEvent) => void) | undefined

  constructor(storage: CompanyStorage, options: CompanyServiceOptions = {}) {
    this.storage = storage
    this.onEvent = options.onEvent
  }

  /** Company card plus its full companion roster for the owning hero. */
  async getCompany(worldId: WorldId, heroId: HeroId): Promise<CompanyView> {
    const { hero } = this.readHero(worldId, heroId)
    const scope = { worldId: hero.worldId, heroId: hero.id }

    let company
    try {
      company = this.storage.companies.get(scope)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать компанию.')
    }
    if (company === null) {
      throw new CompanyServiceError('company-not-found', 'Компания героя не найдена.')
    }

    const companions = await this.listCompanions(worldId, heroId)
    const activeCount = companions.filter(
      (companion) => companion.status === 'active'
    ).length

    return {
      id: company.id,
      worldId: company.worldId,
      heroId: company.heroId,
      name: company.name,
      capacity: company.capacity,
      status: company.status,
      activeCount,
      availableSlots: Math.max(0, company.capacity - activeCount),
      companions,
      createdAt: company.createdAt,
      updatedAt: company.updatedAt
    }
  }

  /**
   * Main-owned read model for `companion.add` validation and confirm (W5.1/
   * W5.2). It never returns profiles, sheets or free text.
   */
  async getCompanionState(
    worldId: WorldId,
    heroId: HeroId
  ): Promise<CompanyCompanionState> {
    const { hero } = this.readHero(worldId, heroId)
    const scope = { worldId: hero.worldId, heroId: hero.id }

    let company
    try {
      company = this.storage.companies.get(scope)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать компанию.')
    }
    if (company === null) {
      throw new CompanyServiceError('company-not-found', 'Компания героя не найдена.')
    }

    const companions = await this.listCompanions(worldId, heroId)
    const active = companions.filter((companion) => companion.status === 'active')

    return {
      heroActive: hero.status === 'active',
      companyId: company.id,
      companyStatus: company.status,
      capacity: company.capacity,
      activeCount: active.length,
      activeTemplateIds: active.flatMap((companion) =>
        companion.templateId === null ? [] : [companion.templateId]
      )
    }
  }

  /**
   * Companions of one hero. A foreign hero/world is a typed denial, never an
   * empty list. The status filter is passed through to the repository.
   */
  async listCompanions(
    worldId: WorldId,
    heroId: HeroId,
    options: CompanionListOptions = {}
  ): Promise<CompanionRecord[]> {
    const { hero } = this.readHero(worldId, heroId)
    try {
      return this.storage.companions.list(
        { worldId: hero.worldId, heroId: hero.id },
        options
      )
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать компаньонов.')
    }
  }

  /**
   * Adds a companion through `CompanionRepository.add`, which owns capacity,
   * duplicate-template and ownership validation. This method also rejects a
   * dead/archived hero and a non-active company before the write.
   */
  async addCompanion(
    worldId: WorldId,
    heroId: HeroId,
    input: CompanionAddInput
  ): Promise<CompanionRecord> {
    const { world, hero } = this.readHero(worldId, heroId)
    this.assertWritableWorld(world)

    if (hero.status === 'dead' || hero.status === 'archived') {
      throw new CompanyServiceError(
        'hero-unavailable',
        'Погибшему или архивированному герою нельзя добавить компаньона.'
      )
    }
    if (typeof input.name !== 'string' || input.name.trim().length === 0) {
      throw new CompanyServiceError(
        'invalid-companion-input',
        'Некорректные данные компаньона: имя обязательно.'
      )
    }

    const scope = { worldId: hero.worldId, heroId: hero.id }
    let company
    try {
      company = this.storage.companies.get(scope)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать компанию.')
    }
    if (company === null) {
      throw new CompanyServiceError('company-not-found', 'Компания героя не найдена.')
    }
    if (company.status !== 'active') {
      throw new CompanyServiceError(
        'company-unavailable',
        'Компания недоступна для пополнения.'
      )
    }

    const effectiveStatus = input.status ?? 'active'
    const templateId = input.templateId ?? null
    if (effectiveStatus === 'active') {
      let active: CompanionRecord[]
      try {
        active = this.storage.companions.list(scope, { status: 'active' })
      } catch (error: unknown) {
        throw this.mapStorageError(error, 'Не удалось проверить состав компании.')
      }

      if (
        templateId !== null &&
        active.some((companion) => companion.templateId === templateId)
      ) {
        throw new CompanyServiceError(
          'duplicate-companion',
          'Такой компаньон уже состоит в компании.'
        )
      }
      if (active.length >= company.capacity) {
        throw new CompanyServiceError(
          'company-full',
          'В компании нет свободных мест.'
        )
      }
    }

    let added: CompanionRecord
    try {
      added = this.storage.companions.add(scope, input)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось добавить компаньона.')
    }

    this.emit({
      type: 'companion.added',
      worldId: added.worldId,
      heroId: added.heroId,
      companionId: added.id,
      templateId: added.templateId
    })
    return added
  }

  private readHero(
    worldId: WorldId,
    heroId: HeroId
  ): { world: World; hero: Hero } {
    const worldKey = requireWorldId(worldId, 'companyService')
    const heroKey = requireHeroId(heroId, 'companyService')

    let world: World | null
    try {
      world = this.storage.worlds.get(worldKey)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать мир.')
    }
    if (world === null || world.status === 'deleted') {
      throw new CompanyServiceError('world-not-found', 'Мир не найден.')
    }

    let hero: Hero | null
    try {
      hero = this.storage.heroes.get(worldKey, heroKey)
    } catch (error: unknown) {
      if (error instanceof StorageScopeError) {
        throw new CompanyServiceError(
          'hero-cross-world',
          'Герой принадлежит другому миру.',
          { cause: error }
        )
      }
      throw this.mapStorageError(error, 'Не удалось прочитать героя.')
    }
    if (hero === null) {
      throw new CompanyServiceError('hero-not-found', 'Герой не найден.')
    }
    return { world, hero }
  }

  private assertWritableWorld(world: World): void {
    if (world.status === 'archived') {
      throw new CompanyServiceError('world-archived', 'Мир архивирован.')
    }
    if (world.status === 'ended') {
      throw new CompanyServiceError('world-ended', 'Мир завершён.')
    }
    if (world.status === 'ending') {
      throw new CompanyServiceError('world-ending', 'Мир завершается: изменения недоступны.')
    }
  }

  private emit(event: CompanyServiceEvent): void {
    if (this.onEvent === undefined) {
      return
    }
    try {
      this.onEvent(event)
    } catch {
      // A listener cannot roll back an already persisted companion.
    }
  }

  private mapStorageError(error: unknown, fallback: string): CompanyServiceError {
    if (error instanceof CompanyServiceError) {
      return error
    }
    if (error instanceof StorageScopeError) {
      return new CompanyServiceError(
        'hero-cross-world',
        'Компаньон или герой принадлежит другому миру.',
        { cause: error }
      )
    }
    if (error instanceof StorageConflictError) {
      if (error.message.includes('is full')) {
        return new CompanyServiceError('company-full', 'В компании нет свободных мест.', {
          cause: error
        })
      }
      if (error.message.includes('already exists')) {
        return new CompanyServiceError(
          'duplicate-companion',
          'Такой компаньон уже состоит в компании.',
          { cause: error }
        )
      }
      if (error.message.includes('archived')) {
        return new CompanyServiceError('world-archived', 'Мир архивирован.', {
          cause: error
        })
      }
      if (error.message.includes('has ended')) {
        return new CompanyServiceError('world-ended', 'Мир завершён.', { cause: error })
      }
      if (error.message.includes('ending')) {
        return new CompanyServiceError('world-ending', 'Мир завершается.', {
          cause: error
        })
      }
      return new CompanyServiceError(
        'companion-conflict',
        'Действие недоступно для текущего состава компании.',
        { cause: error }
      )
    }
    if (error instanceof StorageValidationError) {
      return new CompanyServiceError(
        'invalid-companion-input',
        'Некорректные данные компаньона.',
        { cause: error }
      )
    }
    if (error instanceof StorageCorruptionError) {
      return new CompanyServiceError(
        'company-state-invalid',
        'Данные компании повреждены.',
        { cause: error }
      )
    }
    return new CompanyServiceError('storage-failed', fallback, { cause: error })
  }
}

function requireWorldId(value: unknown, context: string): WorldId {
  const parsed = WorldIdSchema.safeParse(value)
  if (!parsed.success) {
    throw new CompanyServiceError(
      'invalid-world-id',
      `${context}: некорректный идентификатор мира.`
    )
  }
  return parsed.data
}

function requireHeroId(value: unknown, context: string): HeroId {
  const parsed = HeroIdSchema.safeParse(value)
  if (!parsed.success) {
    throw new CompanyServiceError(
      'invalid-hero-id',
      `${context}: некорректный идентификатор героя.`
    )
  }
  return parsed.data
}
