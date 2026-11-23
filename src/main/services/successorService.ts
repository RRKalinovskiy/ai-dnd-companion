import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import { GameSnapshotSchema, type GameSnapshot } from '@shared/contracts'
import { GenderSchema } from '@shared/identity'
import {
  HeroIdSchema,
  WorldIdSchema,
  type Hero,
  type HeroId,
  type HeroProfile,
  type World,
  type WorldId
} from '@shared/world'
import {
  StorageConflictError,
  StorageCorruptionError,
  StorageScopeError,
  StorageValidationError
} from '@storage/repositories'
import type { Storage } from '@storage/types'

import { projectHeroCards, type HeroCard } from './heroService'

/**
 * Successor service (Phase 7 W1.3).
 *
 * A non-hardcore death is continued by a new hero in the same world. The
 * successor inherits the predecessor's profile, sheet, company, companions and
 * every personal record; the predecessor stays `dead` and is never modified.
 * The world chat and recap are world-scoped and therefore are not copied or
 * touched here.
 *
 * The service is deliberately small: the whole transfer is one storage
 * transaction in `SuccessorRepository`. Hardcore lifecycle (ending/ended,
 * export/delete) belongs to W6.1; this service only enforces the successor
 * preconditions and never activates the new hero.
 */

export type SuccessorStorage = Pick<
  Storage,
  | 'worlds'
  | 'heroes'
  | 'companies'
  | 'companions'
  | 'snapshots'
  | 'successors'
>

/** Renderer-safe input. Everything else is inherited from the predecessor. */
const SuccessorInputSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    gender: GenderSchema
  })
  .strict()

export type SuccessorInput = z.infer<typeof SuccessorInputSchema>

export type SuccessorServiceEvent = {
  type: 'successor.created'
  worldId: WorldId
  predecessorHeroId: HeroId
  heroId: HeroId
}

export interface SuccessorServiceOptions {
  /** Injected for deterministic hero ids in tests. Defaults to `randomUUID`. */
  newId?: () => string
  /** Optional main-process event sink. Listeners must not break persistence. */
  onEvent?: (event: SuccessorServiceEvent) => void
}

export type SuccessorServiceErrorCode =
  | 'invalid-successor-input'
  | 'invalid-world-id'
  | 'invalid-hero-id'
  | 'world-not-found'
  | 'world-archived'
  | 'world-ending'
  | 'world-ended'
  | 'hero-not-found'
  | 'hero-cross-world'
  | 'predecessor-not-dead'
  | 'successor-state-invalid'
  | 'storage-failed'

/** Human-readable successor failure. Messages never include record bodies. */
export class SuccessorServiceError extends Error {
  readonly code: SuccessorServiceErrorCode

  constructor(code: SuccessorServiceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'SuccessorServiceError'
    this.code = code
  }
}

export function createSuccessorService(
  options: SuccessorServiceOptions & { storage: SuccessorStorage }
): SuccessorService {
  return new SuccessorService(options.storage, options)
}

export class SuccessorService {
  private readonly storage: SuccessorStorage
  private readonly newId: () => string
  private readonly onEvent: ((event: SuccessorServiceEvent) => void) | undefined

  constructor(storage: SuccessorStorage, options: SuccessorServiceOptions = {}) {
    this.storage = storage
    this.newId = options.newId ?? randomUUID
    this.onEvent = options.onEvent
  }

  /**
   * Creates (or returns) the successor of one dead hero.
   *
   * Repeating the call for the same predecessor is a no-op: the existing
   * successor card is returned and no row is written. The new hero is always
   * a `draft`; activation belongs to the hero/death lifecycle (W3.2/W6.1).
   */
  async createSuccessor(
    worldId: WorldId,
    predecessorHeroId: HeroId,
    input: SuccessorInput
  ): Promise<HeroCard> {
    const worldKey = requireWorldId(worldId, 'successorService')
    const parsed = SuccessorInputSchema.safeParse(input)
    if (!parsed.success) {
      throw new SuccessorServiceError(
        'invalid-successor-input',
        formatIssues('Некорректные данные наследника', parsed.error),
        { cause: parsed.error }
      )
    }

    const world = this.readWorld(worldKey)
    const predecessor = this.readHero(world.id, predecessorHeroId)

    let existing: Hero | null
    try {
      existing = this.storage.successors.findByPredecessor(world.id, predecessor.id)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось проверить наследника.')
    }
    if (existing !== null) {
      return this.projectCard(world.id, existing)
    }

    this.assertCreatableWorld(world)

    if (predecessor.status !== 'dead') {
      throw new SuccessorServiceError(
        'predecessor-not-dead',
        'Наследник создаётся только для погибшего героя.'
      )
    }

    const heroId = this.generateHeroId()
    const companyId = `company-${heroId}`
    const sheet = this.buildSheetCopy(world, predecessor, heroId, companyId, parsed.data)

    let created: Hero
    try {
      const result = this.storage.successors.createFromPredecessor(
        world.id,
        predecessor.id,
        {
          heroId,
          name: parsed.data.name,
          gender: parsed.data.gender,
          ...(sheet === null ? {} : { sheet })
        }
      )
      created = result.hero
      if (result.created) {
        this.emit({
          type: 'successor.created',
          worldId: world.id,
          predecessorHeroId: predecessor.id,
          heroId: result.hero.id
        })
      }
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось создать наследника.')
    }

    return this.projectCard(world.id, created)
  }

  private readWorld(worldId: WorldId): World {
    let world: World | null
    try {
      world = this.storage.worlds.get(worldId)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать мир.')
    }
    if (world === null || world.status === 'deleted') {
      throw new SuccessorServiceError('world-not-found', 'Мир не найден.')
    }
    return world
  }

  /**
   * Creation is blocked in an archived or ended world. The check runs after
   * the idempotent lookup so a repeated call still returns an existing
   * successor even if the world was archived or ended afterwards.
   */
  private assertCreatableWorld(world: World): void {
    if (world.status === 'archived') {
      throw new SuccessorServiceError('world-archived', 'Мир архивирован.')
    }
    if (world.status === 'ended') {
      throw new SuccessorServiceError('world-ended', 'Мир завершён.')
    }
  }

  private readHero(worldId: WorldId, heroId: HeroId): Hero {
    const id = requireHeroId(heroId, 'successorService')
    let hero: Hero | null
    try {
      hero = this.storage.heroes.get(worldId, id)
    } catch (error: unknown) {
      if (error instanceof StorageScopeError) {
        throw new SuccessorServiceError(
          'hero-cross-world',
          'Герой принадлежит другому миру.',
          { cause: error }
        )
      }
      throw this.mapStorageError(error, 'Не удалось прочитать героя.')
    }
    if (hero === null) {
      throw new SuccessorServiceError('hero-not-found', 'Герой не найден.')
    }
    return hero
  }

  /**
   * Copies the predecessor's persisted sheet into a new hero-scoped snapshot.
   * The world shell, public campaign state and companion sheets are copied;
   * combat, trade, legacy snapshot journal, public NPC cards and dice history
   * are deliberately reset because the successor starts outside those
   * sessions. Personal knowledge is copied by the storage transaction.
   */
  private buildSheetCopy(
    world: World,
    predecessor: Hero,
    heroId: HeroId,
    companyId: string,
    input: SuccessorInput
  ): GameSnapshot | null {
    let source
    try {
      source = this.storage.snapshots.latestByHero(world.id, predecessor.id)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать лист героя.')
    }
    if (source === null) {
      return null
    }

    const profile: HeroProfile = {
      ...structuredClone(predecessor.profile),
      name: input.name
    }
    const sourceCharacter = structuredClone(source.snapshot.character)
    // The death flow persists the predecessor sheet at 0 HP / `dead`. A
    // successor is a new playable hero, so a terminal sheet is not inherited
    // as-is: HP starts at maximum and transient conditions are cleared. A
    // living predecessor sheet keeps the historical verbatim copy.
    const sourceWasTerminal =
      sourceCharacter.hp.current <= 0 || sourceCharacter.conditions.includes('dead')
    const character = {
      ...sourceCharacter,
      id: heroId,
      name: input.name,
      gender: input.gender,
      ...(sourceWasTerminal
        ? {
            hp: { ...sourceCharacter.hp, current: sourceCharacter.hp.max, temp: 0 },
            conditions: []
          }
        : {})
    }
    const candidate: GameSnapshot = {
      ...structuredClone(source.snapshot),
      schemaVersion: 3,
      sessionId: `successor-${heroId}`,
      revision: 0,
      world: structuredClone(world.config),
      worldId: world.id,
      heroId,
      heroProfile: profile,
      companyId,
      campaign: {
        ...structuredClone(source.snapshot.campaign),
        lastSessionId: `successor-${heroId}`
      },
      character,
      companions: structuredClone(source.snapshot.companions),
      combat: null,
      trade: null,
      journal: [],
      npcs: [],
      diceHistory: []
    }

    const parsed = GameSnapshotSchema.safeParse(candidate)
    if (!parsed.success) {
      throw new SuccessorServiceError(
        'successor-state-invalid',
        formatIssues('Лист погибшего героя повреждён', parsed.error),
        { cause: parsed.error }
      )
    }
    return parsed.data
  }

  private projectCard(worldId: WorldId, hero: Hero): HeroCard {
    let world: World
    try {
      world = this.storage.worlds.require(worldId)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать мир.')
    }

    let cards: HeroCard[]
    try {
      cards = projectHeroCards(this.storage, world.id, world.activeHeroId, [hero])
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось собрать карточку наследника.')
    }
    const card = cards[0]
    if (card === undefined) {
      throw new SuccessorServiceError(
        'successor-state-invalid',
        'Карточка наследника не собрана.'
      )
    }
    return card
  }

  private generateHeroId(): HeroId {
    const candidate = this.newId()
    const parsed = HeroIdSchema.safeParse(candidate)
    if (!parsed.success) {
      throw new SuccessorServiceError(
        'invalid-successor-input',
        'Генератор идентификаторов вернул некорректного героя.'
      )
    }
    return parsed.data
  }

  private emit(event: SuccessorServiceEvent): void {
    if (this.onEvent === undefined) {
      return
    }
    try {
      this.onEvent(event)
    } catch {
      // A listener cannot roll back an already persisted transfer.
    }
  }

  private mapStorageError(error: unknown, fallback: string): SuccessorServiceError {
    if (error instanceof SuccessorServiceError) {
      return error
    }
    if (error instanceof StorageScopeError) {
      return new SuccessorServiceError(
        'hero-cross-world',
        'Герой или мир не принадлежат друг другу.',
        { cause: error }
      )
    }
    if (error instanceof StorageConflictError) {
      if (error.message.includes('not dead')) {
        return new SuccessorServiceError(
          'predecessor-not-dead',
          'Наследник создаётся только для погибшего героя.',
          { cause: error }
        )
      }
      if (error.message.includes('archived')) {
        return new SuccessorServiceError('world-archived', 'Мир архивирован.', {
          cause: error
        })
      }
      if (error.message.includes('has ended')) {
        return new SuccessorServiceError('world-ended', 'Мир завершён.', {
          cause: error
        })
      }
      if (error.message.includes('ending')) {
        return new SuccessorServiceError('world-ending', 'Мир завершается.', {
          cause: error
        })
      }
      return new SuccessorServiceError(
        'successor-state-invalid',
        'Действие недоступно для текущего состояния наследника.',
        { cause: error }
      )
    }
    if (error instanceof StorageValidationError) {
      return new SuccessorServiceError(
        'invalid-successor-input',
        'Некорректные данные наследника.',
        { cause: error }
      )
    }
    if (error instanceof StorageCorruptionError) {
      return new SuccessorServiceError(
        'successor-state-invalid',
        'Данные наследника повреждены.',
        { cause: error }
      )
    }
    return new SuccessorServiceError('storage-failed', fallback, { cause: error })
  }
}

function requireWorldId(value: unknown, context: string): WorldId {
  const parsed = WorldIdSchema.safeParse(value)
  if (!parsed.success) {
    throw new SuccessorServiceError(
      'invalid-world-id',
      `${context}: некорректный идентификатор мира.`
    )
  }
  return parsed.data
}

function requireHeroId(value: unknown, context: string): HeroId {
  const parsed = HeroIdSchema.safeParse(value)
  if (!parsed.success) {
    throw new SuccessorServiceError(
      'invalid-hero-id',
      `${context}: некорректный идентификатор героя.`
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
