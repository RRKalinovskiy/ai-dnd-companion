import { buildCharacter } from '@core/characterBuilder'
import {
  CharacterBuildInputSchema,
  type CharacterBuildInput,
  type CharacterSheet,
  type GameSnapshot
} from '@shared/contracts'
import { GameSnapshotV3Schema } from '@shared/phase6'
import {
  NEW_GAME_SESSION_NOT_FOUND_MESSAGE,
  newGameSessionId
} from '@shared/newGame'
import {
  HeroCreateInputSchema,
  HeroIdSchema,
  WorldIdSchema,
  legacyCampaignStateDefault,
  type Hero,
  type HeroClassLevel,
  type HeroCreateInput,
  type HeroId,
  type World,
  type WorldId
} from '@shared/world'
import { StorageScopeError } from '@storage/repositories'
import type { Storage } from '@storage/types'

import { GameServiceError, type GameService } from './gameService'
import { HeroServiceError, type HeroCard, type HeroService } from './heroService'
import type { WorldIntroServicePort } from './worldIntroService'

/**
 * New-game orchestration: one world + one built character = one persisted v3
 * session.
 *
 * `startHeroSession` is deliberately not a renderer-supplied sheet write. The
 * build is validated, `buildCharacter` produces the only canonical sheet, the
 * hero is created through `HeroService` (draft), activated through the normal
 * single activation path, and the snapshot is saved with explicit world/hero
 * attribution before `GameService.loadSession` swaps the live session.
 *
 * Idempotency (documented contract):
 * - A repeat for the same world and the same normalized character name is
 *   safe. An existing hero is reused only when its public identity (name,
 *   gender, species, background, classes/level) matches the requested build.
 * - A name collision with different identity data is a typed
 *   `hero-name-conflict`; the service never silently returns another character
 *   and never creates a second hero with the same name.
 * - A hero from an unrelated session flow (its persisted session id is not the
 *   deterministic new-game id for this world/hero) is also a name conflict.
 * - If the session could not be created after activation, the previous active
 *   hero is restored (or the pointer cleared). The created draft hero stays,
 *   so a retry reuses it instead of duplicating it.
 */

export type NewGameStorage = Pick<
  Storage,
  'worlds' | 'heroes' | 'companies' | 'snapshots'
>

export interface NewGameServiceOptions {
  storage: NewGameStorage
  heroes: Pick<
    HeroService,
    'listHeroes' | 'getHero' | 'createHero' | 'switchActiveHero'
  >
  game: Pick<GameService, 'loadSession'>
  /**
   * Optional world opening written to world chat after the session is live.
   * The intro is auxiliary: its failure never fails hero creation.
   */
  intro?: WorldIntroServicePort
  /** Injected for deterministic `campaign.startedAt` in tests. */
  now?: () => Date
}

export type NewGameServiceErrorCode =
  | 'invalid-world-id'
  | 'invalid-hero-id'
  | 'invalid-build'
  | 'world-not-found'
  | 'world-archived'
  | 'world-ending'
  | 'world-ended'
  | 'hero-name-conflict'
  | 'hero-not-found'
  | 'hero-cross-world'
  | 'hero-unavailable'
  | 'session-not-found'
  | 'session-invalid'
  | 'session-failed'
  | 'storage-failed'

/** Human-readable new-game failure. Messages never include a sheet or seed. */
export class NewGameServiceError extends Error {
  readonly code: NewGameServiceErrorCode

  constructor(
    code: NewGameServiceErrorCode,
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options)
    this.name = 'NewGameServiceError'
    this.code = code
  }
}

export function createNewGameService(options: NewGameServiceOptions): NewGameService {
  return new NewGameService(options)
}

export class NewGameService {
  private readonly storage: NewGameStorage
  private readonly heroes: NewGameServiceOptions['heroes']
  private readonly game: NewGameServiceOptions['game']
  private readonly intro: WorldIntroServicePort | undefined
  private readonly now: () => Date
  /**
   * Serializes starts. Two rapid submits for the same world therefore see the
   * first result (active hero + persisted snapshot) and reuse it instead of
   * creating duplicate heroes.
   */
  private queue: Promise<void> = Promise.resolve()

  constructor(options: NewGameServiceOptions) {
    this.storage = options.storage
    this.heroes = options.heroes
    this.game = options.game
    this.intro = options.intro
    this.now = options.now ?? (() => new Date())
  }

  /**
   * Creates (or repeat-safely reuses) the hero for `worldId`, persists the v3
   * snapshot for that hero and loads it into the live `GameService`.
   *
   * The world shell is never deleted or ended by this service. A failure after
   * the world exists leaves it empty/untouched so the user can retry.
   */
  async startHeroSession(
    worldId: WorldId,
    build: CharacterBuildInput
  ): Promise<GameSnapshot> {
    return this.enqueue(() => this.startHeroSessionInner(worldId, build))
  }

  /**
   * Continues an existing hero from its latest persisted session (W7.2).
   *
   * Unlike `startHeroSession`, nothing is created: the hero and the snapshot
   * must both already exist. The snapshot is validated and attributed to the
   * named world/hero before any pointer changes, so a missing, foreign or
   * legacy session leaves the current game untouched.
   */
  async loadHeroSession(worldId: WorldId, heroId: HeroId): Promise<GameSnapshot> {
    return this.enqueue(() => this.loadHeroSessionInner(worldId, heroId))
  }

  private async loadHeroSessionInner(
    worldId: WorldId,
    heroId: HeroId
  ): Promise<GameSnapshot> {
    const world = this.readWorld(worldId)

    const parsedHeroId = HeroIdSchema.safeParse(heroId)
    if (!parsedHeroId.success) {
      throw new NewGameServiceError(
        'invalid-hero-id',
        'Некорректный идентификатор героя.'
      )
    }

    let card: HeroCard
    try {
      card = await this.heroes.getHero(world.id, parsedHeroId.data)
    } catch (error: unknown) {
      throw this.mapFailure(error)
    }
    if (card.status === 'dead' || card.status === 'archived') {
      throw new NewGameServiceError(
        'hero-unavailable',
        'Этот герой не может продолжить сессию.'
      )
    }

    let record
    try {
      record = this.storage.snapshots.latestByHero(world.id, card.id)
    } catch (error: unknown) {
      if (error instanceof StorageScopeError) {
        throw new NewGameServiceError(
          'hero-cross-world',
          'Герой принадлежит другому миру.',
          { cause: error }
        )
      }
      throw new NewGameServiceError(
        'storage-failed',
        'Не удалось прочитать сессию героя.',
        { cause: error }
      )
    }
    if (record === null) {
      throw new NewGameServiceError(
        'session-not-found',
        NEW_GAME_SESSION_NOT_FOUND_MESSAGE
      )
    }

    const snapshot = record.snapshot
    if (
      snapshot.schemaVersion !== 3 ||
      snapshot.worldId !== world.id ||
      snapshot.heroId !== card.id
    ) {
      throw new NewGameServiceError(
        'session-invalid',
        'Сохранённая сессия героя повреждена.'
      )
    }

    try {
      this.activateWorld(world)
      await this.heroes.switchActiveHero(world.id, card.id)
      return await this.loadSnapshot(snapshot)
    } catch (error: unknown) {
      // A pointer without a loaded session would be a broken continuation.
      await this.rollbackActiveHero(world, card.id)
      throw this.mapFailure(error)
    }
  }

  private async startHeroSessionInner(
    worldId: WorldId,
    build: CharacterBuildInput
  ): Promise<GameSnapshot> {
    const world = this.readWorld(worldId)
    const parsedBuild = this.normalizeBuild(build)
    const sheet = this.buildSheet(parsedBuild)

    const existing = await this.findReusableHero(world.id, sheet, parsedBuild.gender)
    this.activateWorld(world)
    const hero = await this.ensureActiveHero(world, existing, parsedBuild, sheet)
    const sessionId = newGameSessionId(world.id, hero.id)

    try {
      const persisted = this.readReusableSnapshot(world.id, hero.id, sessionId)
      if (persisted !== null) {
        const snapshot = await this.loadSnapshot(persisted)
        await this.writeIntro(world, sheet)
        return snapshot
      }

      const company = this.storage.companies.get({
        worldId: world.id,
        heroId: hero.id
      })
      if (company === null) {
        throw new NewGameServiceError(
          'session-failed',
          'У героя нет компании: сессия не открыта.'
        )
      }

      const snapshot = this.buildSnapshot({
        world,
        hero,
        sessionId,
        sheet,
        companyId: company.id
      })
      const validated = GameSnapshotV3Schema.safeParse(snapshot)
      if (!validated.success) {
        throw new NewGameServiceError(
          'session-failed',
          'Не удалось собрать корректную сессию нового героя.',
          { cause: validated.error }
        )
      }

      this.storage.snapshots.saveForHero(world.id, hero.id, validated.data, 0)
      const loaded = await this.loadSnapshot(validated.data)
      await this.writeIntro(world, sheet)
      return loaded
    } catch (error: unknown) {
      // There must be no active hero without a session. Restore the previous
      // selection; a retry then reuses the surviving draft hero.
      await this.rollbackActiveHero(world, hero.id)
      throw this.mapFailure(error)
    }
  }

  private readWorld(worldId: unknown): World {
    const parsed = WorldIdSchema.safeParse(worldId)
    if (!parsed.success) {
      throw new NewGameServiceError(
        'invalid-world-id',
        'Некорректный идентификатор мира.'
      )
    }

    let world: World | null
    try {
      world = this.storage.worlds.get(parsed.data)
    } catch (error: unknown) {
      throw new NewGameServiceError('storage-failed', 'Не удалось прочитать мир.', {
        cause: error
      })
    }

    if (world === null || world.status === 'deleted') {
      throw new NewGameServiceError('world-not-found', 'Мир не найден.')
    }
    if (world.status === 'archived') {
      throw new NewGameServiceError('world-archived', 'Мир архивирован.')
    }
    if (world.status === 'ending') {
      throw new NewGameServiceError('world-ending', 'Мир завершается.')
    }
    if (world.status === 'ended') {
      throw new NewGameServiceError('world-ended', 'Мир завершён.')
    }
    return world
  }

  /**
   * Chat and the live manager are world-scoped through the single active-world
   * pointer. Starting a session in a non-active world would make `chat:load`
   * read another world, so the service switches the pointer first.
   */
  private activateWorld(world: World): void {
    try {
      const active = this.storage.worlds.getActive()
      if (active !== null && active.id === world.id) {
        return
      }
      this.storage.worlds.switchActive(world.id)
    } catch (error: unknown) {
      throw new NewGameServiceError(
        'storage-failed',
        'Не удалось переключиться на мир новой сессии.',
        { cause: error }
      )
    }
  }

  /** Trims the public name fields so persistence and idempotency agree. */
  private normalizeBuild(build: unknown): CharacterBuildInput {
    const parsed = CharacterBuildInputSchema.strict().safeParse(build)
    if (!parsed.success) {
      throw new NewGameServiceError(
        'invalid-build',
        formatIssues('Некорректные данные персонажа', parsed.error),
        { cause: parsed.error }
      )
    }

    return {
      ...parsed.data,
      name: parsed.data.name.trim(),
      species: parsed.data.species.trim(),
      background: parsed.data.background.trim()
    }
  }

  private buildSheet(build: CharacterBuildInput): CharacterSheet {
    try {
      return buildCharacter(build)
    } catch (error: unknown) {
      throw new NewGameServiceError(
        'invalid-build',
        describeBuildFailure(error),
        { cause: error }
      )
    }
  }

  /**
   * Finds a hero created by a previous attempt of this same flow. The public
   * identity must match exactly; a same-name hero from another build is a
   * conflict rather than an implicit overwrite.
   */
  private async findReusableHero(
    worldId: WorldId,
    sheet: CharacterSheet,
    gender: CharacterBuildInput['gender']
  ): Promise<Hero | null> {
    let cards
    try {
      cards = await this.heroes.listHeroes(worldId)
    } catch (error: unknown) {
      throw this.mapFailure(error)
    }

    const sameName = cards.filter((card) => card.name === sheet.name)
    if (sameName.length === 0) {
      return null
    }

    const card =
      sameName.find((candidate) => candidate.isActive) ??
      sameName.find((candidate) => candidate.status === 'draft') ??
      sameName[0]
    if (card === undefined) {
      return null
    }

    if (card.status === 'dead' || card.status === 'archived') {
      throw new NewGameServiceError(
        'hero-unavailable',
        'Этот герой не может начать новую сессию.'
      )
    }

    if (
      card.gender !== gender ||
      card.species !== sheet.species ||
      card.background !== sheet.background ||
      card.level !== heroLevel(sheet) ||
      !sameClasses(card.classes, sheet)
    ) {
      throw new NewGameServiceError(
        'hero-name-conflict',
        'В этом мире уже есть герой с таким именем, но другими данными.'
      )
    }

    let hero: Hero | null
    try {
      hero = this.storage.heroes.get(worldId, card.id)
    } catch (error: unknown) {
      throw new NewGameServiceError('storage-failed', 'Не удалось прочитать героя.', {
        cause: error
      })
    }
    if (hero === null) {
      throw new NewGameServiceError('hero-unavailable', 'Герой не найден.')
    }
    if (hero.status === 'dead' || hero.status === 'archived') {
      throw new NewGameServiceError(
        'hero-unavailable',
        'Этот герой не может начать новую сессию.'
      )
    }

    // A hero already bound to another session flow must not be silently reused.
    const snapshot = this.storage.snapshots.latestByHero(worldId, hero.id)
    if (
      snapshot !== null &&
      snapshot.snapshot.sessionId !== newGameSessionId(worldId, hero.id)
    ) {
      throw new NewGameServiceError(
        'hero-name-conflict',
        'Герой с таким именем уже участвует в другой сессии.'
      )
    }

    return hero
  }

  private async ensureActiveHero(
    world: World,
    existing: Hero | null,
    build: CharacterBuildInput,
    sheet: CharacterSheet
  ): Promise<Hero> {
    let hero: Hero
    if (existing === null) {
      const input = this.toHeroInput(build, sheet)
      try {
        const created = await this.heroes.createHero(world.id, input)
        const stored = this.storage.heroes.get(world.id, created.id)
        if (stored === null) {
          throw new NewGameServiceError(
            'session-failed',
            'Созданный герой не найден.'
          )
        }
        hero = stored
      } catch (error: unknown) {
        throw this.mapFailure(error)
      }
    } else {
      hero = existing
    }

    try {
      await this.heroes.switchActiveHero(world.id, hero.id)
    } catch (error: unknown) {
      throw this.mapFailure(error)
    }

    const active = this.storage.heroes.get(world.id, hero.id)
    if (active === null || active.status !== 'active') {
      throw new NewGameServiceError(
        'session-failed',
        'Не удалось сделать героя активным.'
      )
    }
    return active
  }

  private toHeroInput(
    build: CharacterBuildInput,
    sheet: CharacterSheet
  ): HeroCreateInput {
    return HeroCreateInputSchema.parse({
      name: sheet.name,
      gender: build.gender,
      species: sheet.species,
      background: sheet.background,
      classes: sheet.classes.map((entry) => ({
        classId: entry.classId,
        ...(entry.subclassId === undefined ? {} : { subclassId: entry.subclassId }),
        level: entry.level
      }))
    })
  }

  private readReusableSnapshot(
    worldId: WorldId,
    heroId: HeroId,
    sessionId: string
  ): GameSnapshot | null {
    let record
    try {
      record = this.storage.snapshots.latestByHero(worldId, heroId)
    } catch (error: unknown) {
      throw new NewGameServiceError(
        'storage-failed',
        'Не удалось прочитать сессию героя.',
        { cause: error }
      )
    }
    if (record === null) {
      return null
    }
    if (record.snapshot.sessionId !== sessionId) {
      throw new NewGameServiceError(
        'hero-name-conflict',
        'Герой с таким именем уже участвует в другой сессии.'
      )
    }
    return record.snapshot
  }

  private buildSnapshot(input: {
    world: World
    hero: Hero
    sessionId: string
    sheet: CharacterSheet
    companyId: string
  }): GameSnapshot {
    const { world, hero, sessionId, sheet, companyId } = input
    const startedAt = this.now().toISOString()

    return {
      schemaVersion: 3,
      sessionId,
      revision: 0,
      world: structuredClone(world.config),
      worldId: world.id,
      heroId: hero.id,
      heroProfile: structuredClone(hero.profile),
      companyId,
      campaign: {
        ...legacyCampaignStateDefault(),
        status: 'active',
        stage: 'prologue',
        arcNumber: 1,
        milestones: [],
        deadline: { kind: 'milestones', remaining: 0 },
        ending: null,
        startedAt,
        lastSessionId: sessionId
      },
      // The sheet id is the hero id: combat and death guards use it to match
      // the active character with the hero-scoped session.
      character: {
        ...structuredClone(sheet),
        id: hero.id
      },
      companions: [],
      combat: null,
      trade: null,
      journal: [],
      npcs: [],
      diceHistory: []
    }
  }

  private async loadSnapshot(snapshot: GameSnapshot): Promise<GameSnapshot> {
    try {
      return await this.game.loadSession(snapshot)
    } catch (error: unknown) {
      if (error instanceof GameServiceError) {
        throw new NewGameServiceError('session-failed', error.message, {
          cause: error
        })
      }
      throw new NewGameServiceError(
        'session-failed',
        'Не удалось открыть сессию героя.',
        { cause: error }
      )
    }
  }

  /**
   * Best-effort opening message. The intro runs after the session is loaded so
   * chat is world-scoped, and every failure is swallowed: a broken provider or
   * chat write must never make a created hero look like a failed creation.
   */
  private async writeIntro(world: World, sheet: CharacterSheet): Promise<void> {
    if (this.intro === undefined) return
    try {
      await this.intro.ensureIntro(world, sheet)
    } catch (error: unknown) {
      const name = error instanceof Error ? error.name : 'unknown'
      console.error(`[new-game] world intro skipped: ${name}`)
    }
  }

  /**
   * Best-effort restoration of the pre-call active hero. Runs before the
   * original failure is mapped, so callers always see the root cause.
   */
  private async rollbackActiveHero(world: World, heroId: HeroId): Promise<void> {
    try {
      const current = this.storage.worlds.get(world.id)
      if (current === null || current.activeHeroId !== heroId) {
        return
      }
      const previous =
        world.activeHeroId !== null && world.activeHeroId !== heroId
          ? world.activeHeroId
          : null
      if (previous !== null) {
        this.storage.heroes.switchActive(world.id, previous)
      } else {
        this.storage.heroes.switchActive(world.id, null)
      }
    } catch {
      // Rollback is best-effort. The draft hero and the session id stay
      // deterministic, so a repeat reuses both instead of duplicating them.
    }
  }

  /** Runs new-game starts one at a time while preserving caller order. */
  private enqueue<T>(task: () => T | Promise<T>): Promise<T> {
    const run = this.queue.then(task, task)
    this.queue = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  private mapFailure(error: unknown): NewGameServiceError {
    if (error instanceof NewGameServiceError) {
      return error
    }
    if (error instanceof HeroServiceError) {
      const mapped: NewGameServiceErrorCode =
        error.code === 'world-not-found'
          ? 'world-not-found'
          : error.code === 'world-archived'
            ? 'world-archived'
            : error.code === 'world-ending'
              ? 'world-ending'
              : error.code === 'world-ended'
                ? 'world-ended'
                : error.code === 'invalid-hero-input'
                  ? 'invalid-build'
                  : error.code === 'hero-cross-world'
                    ? 'hero-cross-world'
                    : error.code === 'hero-unavailable' ||
                        error.code === 'hero-not-found'
                      ? 'hero-unavailable'
                      : error.code === 'storage-failed'
                        ? 'storage-failed'
                        : 'session-failed'
      return new NewGameServiceError(mapped, error.message, { cause: error })
    }
    if (error instanceof GameServiceError) {
      return new NewGameServiceError('session-failed', error.message, {
        cause: error
      })
    }
    return new NewGameServiceError(
      'storage-failed',
      'Не удалось сохранить новую сессию. Мир остался на месте — повторите попытку.',
      { cause: error }
    )
  }
}

function heroLevel(sheet: CharacterSheet): number {
  return Math.min(
    20,
    Math.max(
      1,
      sheet.classes.reduce((total, entry) => total + entry.level, 0)
    )
  )
}

function sameClasses(
  left: readonly HeroClassLevel[],
  sheet: CharacterSheet
): boolean {
  if (left.length !== sheet.classes.length) {
    return false
  }
  return left.every((entry, index) => {
    const right = sheet.classes[index]
    return (
      right !== undefined &&
      entry.classId === right.classId &&
      entry.level === right.level &&
      entry.subclassId === right.subclassId
    )
  })
}

function describeBuildFailure(error: unknown): string {
  if (error instanceof Error) {
    const message = error.message.replace(/\s+/g, ' ').trim()
    if (message.length > 0 && message.length <= 300) {
      return message
    }
  }
  return 'Некорректные данные персонажа.'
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
