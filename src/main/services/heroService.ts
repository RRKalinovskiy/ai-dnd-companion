import type { HeroGender, HeroGenderDisplay } from '@shared/identity'
import { displayHeroGender } from '@shared/identity'
import {
  HeroCreateInputSchema,
  HeroIdSchema,
  WorldIdSchema,
  type CompanyStatus,
  type Hero,
  type HeroClassLevel,
  type HeroCreateInput,
  type HeroId,
  type HeroStatus,
  type World,
  type WorldId
} from '@shared/world'
import {
  StorageConflictError,
  StorageCorruptionError,
  StorageScopeError,
  StorageValidationError
} from '@storage/repositories'
import type { HeroDeleteResult, Storage } from '@storage/types'

/**
 * Hero registry for one world.
 *
 * Every public method takes an explicit `worldId`. The IPC layer (W3.1) fills
 * it from the active world in main; the renderer never chooses a world or a
 * hero. A hero owned by another world is a typed `hero-cross-world` error, not
 * an empty result.
 *
 * Cards are deliberately a public projection: no bio body, journal, personal
 * knowledge or combat sheet is included. The active hero is loaded only while
 * it is actually `active` in its world; a draft/dead/archived hero is never
 * returned as a fallback.
 */

export type HeroStorage = Pick<
  Storage,
  'worlds' | 'heroes' | 'companies' | 'companions'
>

/** Only the repositories needed to project cards; kept small for reuse. */
export type HeroCardStorage = Pick<Storage, 'companies' | 'companions'>

export interface HeroCompanySummary {
  id: string
  name: string
  capacity: number
  status: CompanyStatus
  activeCompanionCount: number
  totalCompanionCount: number
}

/** Renderer-safe hero selection card. Personal memory and sheet stay behind. */
export interface HeroCard {
  id: HeroId
  worldId: WorldId
  name: string
  gender: HeroGender
  genderDisplay: HeroGenderDisplay
  portrait?: string
  species: string
  background: string
  level: number
  classes: HeroClassLevel[]
  status: HeroStatus
  isActive: boolean
  predecessorHeroId: HeroId | null
  company: HeroCompanySummary | null
  createdAt: string
  updatedAt: string
  diedAt: string | null
}

export type HeroServiceEvent =
  | { type: 'hero.created'; worldId: WorldId; heroId: HeroId }
  | {
      type: 'hero.activated'
      worldId: WorldId
      heroId: HeroId
      previousHeroId: HeroId | null
    }
  | { type: 'hero.archived'; worldId: WorldId; heroId: HeroId }
  | { type: 'hero.deleted'; worldId: WorldId; heroId: HeroId }
  | { type: 'hero.died'; worldId: WorldId; heroId: HeroId }

export interface HeroServiceOptions {
  /** Optional main-process event sink. Listeners must not break persistence. */
  onEvent?: (event: HeroServiceEvent) => void
}

export type HeroServiceErrorCode =
  | 'invalid-hero-input'
  | 'invalid-hero-id'
  | 'invalid-world-id'
  | 'hero-not-found'
  | 'hero-cross-world'
  | 'hero-create-requires-successor'
  | 'hero-active-archive'
  | 'hero-dead-archive'
  | 'hero-unavailable'
  | 'hero-conflict'
  | 'hero-state-invalid'
  | 'world-not-found'
  | 'world-archived'
  | 'world-ending'
  | 'world-ended'
  | 'storage-failed'

/** Human-readable hero failure. Messages never include personal record bodies. */
export class HeroServiceError extends Error {
  readonly code: HeroServiceErrorCode

  constructor(code: HeroServiceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'HeroServiceError'
    this.code = code
  }
}

export function createHeroService(
  options: HeroServiceOptions & { storage: HeroStorage }
): HeroService {
  return new HeroService(options.storage, options)
}

export class HeroService {
  private readonly storage: HeroStorage
  private readonly onEvent: ((event: HeroServiceEvent) => void) | undefined

  constructor(storage: HeroStorage, options: HeroServiceOptions = {}) {
    this.storage = storage
    this.onEvent = options.onEvent
  }

  /** All heroes of a world, including archived/dead summary cards. */
  async listHeroes(worldId: WorldId): Promise<HeroCard[]> {
    const world = this.readWorld(worldId)
    const heroes = this.readHeroes(world.id)
    this.assertHeroInvariant(world, heroes)
    return this.projectCards(world, heroes)
  }

  /** Reads one card. A foreign-world hero is denied, not returned as `null`. */
  async getHero(worldId: WorldId, heroId: HeroId): Promise<HeroCard> {
    const world = this.readWorld(worldId)
    const hero = this.readHero(world.id, heroId)
    return this.projectOne(world, hero)
  }

  /**
   * Returns the active hero only when the world points at an `active` row.
   * Draft/dead/archived heroes never become an implicit fallback.
   */
  async getActiveHero(worldId: WorldId): Promise<HeroCard | null> {
    const world = this.assertSelectableWorld(worldId)
    const heroes = this.readHeroes(world.id)
    this.assertHeroInvariant(world, heroes)
    if (world.activeHeroId === null) {
      return null
    }

    const cards = this.projectCards(world, heroes)
    return cards.find((card) => card.id === world.activeHeroId && card.isActive) ?? null
  }

  /**
   * Creates the first `draft` hero plus its empty company. Existing worlds
   * never gain a second hero here: a new hero in a populated world is only a
   * successor of a dead hero and goes through `successor:create`.
   */
  async createHero(worldId: WorldId, input: HeroCreateInput): Promise<HeroCard> {
    const world = this.assertWritableWorld(worldId)
    const parsed = HeroCreateInputSchema.safeParse(input)
    if (!parsed.success) {
      throw new HeroServiceError(
        'invalid-hero-input',
        formatIssues('Некорректные данные героя', parsed.error),
        { cause: parsed.error }
      )
    }

    const existing = this.readHeroes(world.id)
    if (existing.length > 0) {
      throw new HeroServiceError(
        'hero-create-requires-successor',
        'В этом мире уже есть герой: новый герой создаётся только как наследник погибшего.'
      )
    }

    let hero: Hero
    try {
      hero = this.storage.heroes.create(world.id, parsed.data)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось создать героя.')
    }

    const refreshed = this.readWorld(world.id)
    const heroes = this.readHeroes(refreshed.id)
    this.assertHeroInvariant(refreshed, heroes)
    const card = this.projectOne(refreshed, hero)
    this.emit({ type: 'hero.created', worldId: refreshed.id, heroId: hero.id })
    return card
  }

  /**
   * Atomically makes one hero active. The repository demotes the previous
   * active hero to `draft`; this method re-reads the world and verifies the
   * single-active invariant before returning. Repeating the same switch is a
   * no-op.
   */
  async switchActiveHero(worldId: WorldId, heroId: HeroId): Promise<HeroCard> {
    const world = this.assertSelectableWorld(worldId)
    const targetId = requireHeroId(heroId, 'switchActiveHero')
    const target = this.readHero(world.id, targetId)
    if (target.status === 'dead' || target.status === 'archived') {
      throw new HeroServiceError(
        'hero-unavailable',
        'Этот герой не может стать активным: он мёртв или архивирован.'
      )
    }

    const previousHeroId = world.activeHeroId
    if (previousHeroId === targetId && target.status === 'active') {
      const heroes = this.readHeroes(world.id)
      this.assertHeroInvariant(world, heroes)
      return this.projectOne(world, target)
    }

    try {
      this.storage.heroes.switchActive(world.id, targetId)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось переключить активного героя.')
    }

    const refreshed = this.readWorld(world.id)
    const heroes = this.readHeroes(refreshed.id)
    this.assertHeroInvariant(refreshed, heroes)

    if (refreshed.activeHeroId !== targetId) {
      throw new HeroServiceError(
        'hero-state-invalid',
        'Активный герой не сохранился в мире.'
      )
    }
    if (previousHeroId !== null && previousHeroId !== targetId) {
      const previous = heroes.find((hero) => hero.id === previousHeroId)
      if (previous !== undefined && previous.status === 'active') {
        throw new HeroServiceError(
          'hero-state-invalid',
          'Предыдущий активный герой не был переведён в draft.'
        )
      }
    }

    const updatedTarget = heroes.find((hero) => hero.id === targetId)
    if (updatedTarget === undefined) {
      throw new HeroServiceError(
        'hero-state-invalid',
        'Переключённый герой отсутствует в мире.'
      )
    }

    const card = this.projectOne(refreshed, updatedTarget)
    if (!card.isActive || card.status !== 'active') {
      throw new HeroServiceError(
        'hero-state-invalid',
        'Переключённый герой не является активным.'
      )
    }

    this.emit({
      type: 'hero.activated',
      worldId: refreshed.id,
      heroId: targetId,
      previousHeroId
    })
    return card
  }

  /**
   * Archives a `draft` hero. The active hero must be switched or killed first;
   * a dead hero is terminal and is not hidden by archive. Repeating the call
   * for an already archived hero is idempotent.
   */
  async archiveHero(worldId: WorldId, heroId: HeroId): Promise<HeroCard> {
    const world = this.assertWritableWorld(worldId)
    const targetId = requireHeroId(heroId, 'archiveHero')
    const hero = this.readHero(world.id, targetId)

    if (hero.status === 'archived') {
      return this.projectOne(world, hero)
    }
    if (hero.status === 'active') {
      throw new HeroServiceError(
        'hero-active-archive',
        'Сначала переключите или завершите активного героя.'
      )
    }
    if (hero.status === 'dead') {
      throw new HeroServiceError(
        'hero-dead-archive',
        'Погибший герой остаётся в истории мира и не архивируется.'
      )
    }

    let archived: Hero
    try {
      archived = this.storage.heroes.archive(world.id, targetId)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось архивировать героя.')
    }

    const refreshed = this.readWorld(world.id)
    const heroes = this.readHeroes(refreshed.id)
    this.assertHeroInvariant(refreshed, heroes)
    const card = this.projectOne(refreshed, archived)
    this.emit({ type: 'hero.archived', worldId: refreshed.id, heroId: card.id })
    return card
  }

  /**
   * Marks a hero dead and clears the world's active hero. This service never
   * ends the world: the W6.1 death flow owns `ending`/`ended`. Repeating the
   * call for an already dead hero is idempotent and keeps `diedAt`.
   */
  async markHeroDead(worldId: WorldId, heroId: HeroId): Promise<HeroCard> {
    // Death is engine-owned. `ending` is allowed so a repeated call stays
    // idempotent after W6.1 moves the world into its ending state.
    const world = this.assertSelectableWorld(worldId)
    const targetId = requireHeroId(heroId, 'markHeroDead')
    const hero = this.readHero(world.id, targetId)

    if (hero.status === 'archived') {
      throw new HeroServiceError(
        'hero-unavailable',
        'Архивированного героя нельзя отметить погибшим.'
      )
    }
    if (hero.status === 'dead') {
      const heroes = this.readHeroes(world.id)
      this.assertHeroInvariant(world, heroes)
      return this.projectOne(world, hero)
    }

    const wasActive = world.activeHeroId === targetId
    let dead: Hero
    try {
      dead = this.storage.heroes.markDead(world.id, targetId)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось отметить героя погибшим.')
    }

    const refreshed = this.readWorld(world.id)
    const heroes = this.readHeroes(refreshed.id)
    this.assertHeroInvariant(refreshed, heroes)
    if (wasActive && refreshed.activeHeroId !== null) {
      throw new HeroServiceError(
        'hero-state-invalid',
        'Погибший герой остался активным в мире.'
      )
    }

    const card = this.projectOne(refreshed, dead)
    this.emit({ type: 'hero.died', worldId: refreshed.id, heroId: card.id })
    return card
  }

  /**
   * Hard-deletes a hero and every hero-scoped aggregate (sheet snapshots,
   * hero-attributed events, company/companions, journal, quests, facts,
   * chronicles, memory, NPC knowledge/revelations). World chat, world recaps
   * and world-level NPC secrets stay. Repeating the call after the hero is
   * gone is an idempotent `{ deleted: false }`.
   *
   * No world-state precondition: cleanup must also work for an ended or
   * archived world. Only a deleted/unknown world is rejected.
   */
  async deleteHero(worldId: WorldId, heroId: HeroId): Promise<HeroDeleteResult> {
    const world = this.readWorld(worldId)
    const targetId = requireHeroId(heroId, 'deleteHero')

    let result: HeroDeleteResult
    try {
      result = this.storage.heroes.delete(world.id, targetId)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось удалить героя.')
    }

    if (result.deleted) {
      this.emit({ type: 'hero.deleted', worldId: world.id, heroId: targetId })
    }
    return result
  }

  private readWorld(worldId: WorldId): World {
    const id = requireWorldId(worldId, 'heroService')
    let world: World | null
    try {
      world = this.storage.worlds.get(id)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать мир.')
    }
    if (world === null || world.status === 'deleted') {
      throw new HeroServiceError('world-not-found', 'Мир не найден.')
    }
    return world
  }

  /** Rejects archived/ended worlds for any operation that loads an active hero. */
  private assertSelectableWorld(worldId: WorldId): World {
    const world = this.readWorld(worldId)
    if (world.status === 'archived') {
      throw new HeroServiceError('world-archived', 'Мир архивирован.')
    }
    if (world.status === 'ended') {
      throw new HeroServiceError('world-ended', 'Мир завершён.')
    }
    return world
  }

  /** Writes are additionally blocked while the world is playing its ending. */
  private assertWritableWorld(worldId: WorldId): World {
    const world = this.assertSelectableWorld(worldId)
    if (world.status === 'ending') {
      throw new HeroServiceError('world-ending', 'Мир завершается: изменения недоступны.')
    }
    return world
  }

  private readHeroes(worldId: WorldId): Hero[] {
    try {
      return this.storage.heroes.list(worldId)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать героев мира.')
    }
  }

  private readHero(worldId: WorldId, heroId: HeroId): Hero {
    const id = requireHeroId(heroId, 'heroService')
    let hero: Hero | null
    try {
      hero = this.storage.heroes.get(worldId, id)
    } catch (error: unknown) {
      if (error instanceof StorageScopeError) {
        throw new HeroServiceError(
          'hero-cross-world',
          'Герой принадлежит другому миру.',
          { cause: error }
        )
      }
      throw this.mapStorageError(error, 'Не удалось прочитать героя.')
    }
    if (hero === null) {
      throw new HeroServiceError('hero-not-found', 'Герой не найден.')
    }
    return hero
  }

  /**
   * One active hero, and the world pointer must name it. A pointer without an
   * `active` row (or an active row without a pointer) is corruption, not a
   * reason to guess a hero.
   */
  private assertHeroInvariant(world: World, heroes: readonly Hero[]): void {
    const active = heroes.filter((hero) => hero.status === 'active')
    if (active.length > 1) {
      throw new HeroServiceError(
        'hero-state-invalid',
        'В мире больше одного активного героя.'
      )
    }

    if (world.activeHeroId === null) {
      if (active.length > 0) {
        throw new HeroServiceError(
          'hero-state-invalid',
          'В мире есть активный герой, но мир на него не указывает.'
        )
      }
      return
    }

    const selected = active.find((hero) => hero.id === world.activeHeroId)
    if (selected === undefined) {
      throw new HeroServiceError(
        'hero-state-invalid',
        'Активный герой мира отсутствует или не имеет статус active.'
      )
    }
  }

  private projectCards(world: World, heroes: readonly Hero[]): HeroCard[] {
    try {
      return projectHeroCards(this.storage, world.id, world.activeHeroId, heroes)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось собрать карточки героев.')
    }
  }

  private projectOne(world: World, hero: Hero): HeroCard {
    const cards = this.projectCards(world, [hero])
    const card = cards[0]
    if (card === undefined) {
      throw new HeroServiceError('hero-state-invalid', 'Карточка героя не собрана.')
    }
    return card
  }

  private emit(event: HeroServiceEvent): void {
    if (this.onEvent === undefined) {
      return
    }
    try {
      this.onEvent(event)
    } catch {
      // A listener cannot roll back an already persisted state transition.
    }
  }

  private mapStorageError(error: unknown, fallback: string): HeroServiceError {
    if (error instanceof HeroServiceError) {
      return error
    }
    if (error instanceof StorageScopeError) {
      return new HeroServiceError('hero-cross-world', 'Герой принадлежит другому миру.', {
        cause: error
      })
    }
    if (error instanceof StorageConflictError) {
      if (error.message.includes('archived')) {
        return new HeroServiceError('world-archived', 'Мир архивирован.', { cause: error })
      }
      if (error.message.includes('has ended')) {
        return new HeroServiceError('world-ended', 'Мир завершён.', { cause: error })
      }
      if (error.message.includes('ending')) {
        return new HeroServiceError('world-ending', 'Мир завершается.', { cause: error })
      }
      if (error.message.includes('cannot become active')) {
        return new HeroServiceError(
          'hero-unavailable',
          'Этот герой не может стать активным.',
          { cause: error }
        )
      }
      return new HeroServiceError(
        'hero-conflict',
        'Действие недоступно для текущего состояния героя.',
        { cause: error }
      )
    }
    if (error instanceof StorageValidationError) {
      return new HeroServiceError('invalid-hero-input', 'Некорректные данные героя.', {
        cause: error
      })
    }
    if (error instanceof StorageCorruptionError) {
      return new HeroServiceError('hero-state-invalid', 'Данные героя повреждены.', {
        cause: error
      })
    }
    return new HeroServiceError('storage-failed', fallback, { cause: error })
  }
}

/**
 * Projects hero rows into selection cards. Used by `HeroService` and the world
 * overview so both surfaces expose exactly the same public fields.
 */
export function projectHeroCards(
  storage: HeroCardStorage,
  worldId: WorldId,
  activeHeroId: HeroId | null,
  heroes: readonly Hero[]
): HeroCard[] {
  const companies = new Map(
    storage.companies.list(worldId).map((company) => [company.heroId, company])
  )

  return heroes.map((hero) => {
    const company = companies.get(hero.id) ?? null
    const companions =
      company === null
        ? []
        : storage.companions.list({ worldId, heroId: hero.id })

    const card: HeroCard = {
      id: hero.id,
      worldId: hero.worldId,
      name: hero.profile.name,
      gender: hero.gender,
      genderDisplay: displayHeroGender(hero.gender),
      ...(hero.profile.portrait === undefined
        ? {}
        : { portrait: hero.profile.portrait }),
      species: hero.profile.species,
      background: hero.profile.background,
      level: hero.profile.level,
      classes: hero.profile.classes,
      status: hero.status,
      isActive: hero.status === 'active' && hero.id === activeHeroId,
      predecessorHeroId: hero.predecessorHeroId,
      company:
        company === null
          ? null
          : {
              id: company.id,
              name: company.name,
              capacity: company.capacity,
              status: company.status,
              activeCompanionCount: companions.filter(
                (companion) => companion.status === 'active'
              ).length,
              totalCompanionCount: companions.length
            },
      createdAt: hero.createdAt,
      updatedAt: hero.updatedAt,
      diedAt: hero.diedAt ?? null
    }
    return card
  })
}

function requireWorldId(value: unknown, context: string): WorldId {
  const parsed = WorldIdSchema.safeParse(value)
  if (!parsed.success) {
    throw new HeroServiceError('invalid-world-id', `${context}: некорректный мир.`)
  }
  return parsed.data
}

function requireHeroId(value: unknown, context: string): HeroId {
  const parsed = HeroIdSchema.safeParse(value)
  if (!parsed.success) {
    throw new HeroServiceError('invalid-hero-id', `${context}: некорректный герой.`)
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
