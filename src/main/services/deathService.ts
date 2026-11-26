import {
  CampaignEndingSchema,
  HeroIdSchema,
  WorldIdSchema,
  type CampaignEnding,
  type Hero,
  type HeroId,
  type World,
  type WorldId,
  type WorldRecap
} from '@shared/world'
import type { DirectorSuccessorState } from '@shared/director'
import type { GameSnapshot } from '@shared/contracts'
import type { CombatOutcome } from '@shared/phase6'
import type { SuccessorStateReason } from '@shared/successor'
import {
  StorageConflictError,
  StorageCorruptionError,
  StorageScopeError,
  StorageValidationError
} from '@storage/repositories'
import type { Storage } from '@storage/types'

import {
  CampaignServiceError,
  type CampaignService,
  type WorldOverview,
  type WorldSummary
} from './campaignService'
import { ChatServiceError, type ChatService } from './chatService'
import type { HardcoreEndingService } from './hardcoreEndingService'
import { projectHeroCards, type HeroCard } from './heroService'
import {
  SuccessorServiceError,
  type SuccessorInput,
  type SuccessorService
} from './successorService'

/**
 * Death / successor lifecycle coordinator (Phase 7 W6.1).
 *
 * Ownership:
 * - the engine/combat result is the only death trigger; this service never
 *   decides that a living hero died;
 * - the hero row becomes `dead` and the world becomes `ending` for both normal
 *   and hardcore games;
 * - a normal world returns to `active` only through an explicit
 *   `confirmSuccessor` and the existing full-transfer `SuccessorService`;
 * - a hardcore world becomes `ended` only through an explicit
 *   `confirmHardcoreEnd`; no method here deletes a world, hero, chat or recap.
 *
 * Chat is world-scoped. Death writes the canonical recap but never copies or
 * removes messages; a successor sees the same full history and recap. The old
 * hero and its sheet are not rewritten after death, so it stays read-only.
 */

/** Only terminal combat outcomes can kill a hero. `defeat` is not death. */
export const DEATH_CAUSES = ['character-death', 'tpk'] as const
export type DeathCause = (typeof DEATH_CAUSES)[number]

export function isDeathCause(value: unknown): value is DeathCause {
  return value === 'character-death' || value === 'tpk'
}

export type DeathStorage = Pick<
  Storage,
  | 'worlds'
  | 'heroes'
  | 'snapshots'
  | 'chat'
  | 'worldRecaps'
  | 'companies'
  | 'companions'
  | 'successors'
>

export interface DeathContext {
  /**
   * The persisted snapshot at the moment of death. When present it is saved as
   * a hero-scoped sheet so `SuccessorService` can inherit it. The snapshot is
   * never mutated here.
   */
  snapshot?: GameSnapshot
  /** Sequence of the persisted snapshot; defaults to latest hero seq + 1. */
  seq?: number
}

export interface DefeatOutcome {
  world: WorldSummary
  predecessor: HeroCard
  recap: WorldRecap | null
  /** `false` means the repeat was a no-op. */
  changed: boolean
  /** `true` only when a new hero-scoped snapshot row was written. */
  snapshotSaved: boolean
}

export interface SuccessorConfirmation {
  world: WorldSummary
  predecessor: HeroCard
  successor: HeroCard
  recap: WorldRecap | null
}

export interface SuccessorCancellation {
  world: WorldSummary
  predecessor: HeroCard
  successor: HeroCard | null
  /** Cancel is deliberately a no-op; it never deletes or deactivates a hero. */
  cancelled: false
}

/** Renderer-safe answer for `game:successor-state`. */
export interface SuccessorState {
  canCreate: boolean
  heroId: HeroId | null
  heroName: string | null
  hardcore: boolean
  reason: SuccessorStateReason
}

export type DeathServiceEvent =
  | {
      type: 'hero.died'
      worldId: WorldId
      heroId: HeroId
      cause: DeathCause
    }
  | {
      type: 'successor.activated'
      worldId: WorldId
      predecessorHeroId: HeroId
      heroId: HeroId
    }

export interface DeathServiceOptions {
  storage: DeathStorage
  /** Canonical world lifecycle owner (G0 canon). */
  campaigns: Pick<
    CampaignService,
    'getWorld' | 'beginEnding' | 'finishEnded' | 'activateSuccessor'
  >
  /** World chat and the canonical deterministic `RecapBuilder`. */
  chat: Pick<ChatService, 'buildRecap'> &
    Partial<Pick<ChatService, 'appendAssistant'>>
  /** Existing full-transfer successor service. */
  successors: Pick<SuccessorService, 'createSuccessor'>
  /**
   * Optional hardcore final. Production passes it so a hardcore death writes
   * the epilogue and archives the world in the same `handleDefeat` call. A
   * final failure never rolls back the persisted death; boot retries it.
   */
  hardcoreEnding?: Pick<HardcoreEndingService, 'finalize'> | null
  /** Injected for deterministic ending timestamps in tests. */
  now?: () => Date
  /** Optional main-process event sink. Listeners cannot roll back a write. */
  onEvent?: (event: DeathServiceEvent) => void
}

export type DeathServiceErrorCode =
  | 'invalid-world-id'
  | 'invalid-hero-id'
  | 'invalid-source'
  | 'invalid-snapshot'
  | 'world-not-found'
  | 'world-archived'
  | 'world-ending'
  | 'world-ended'
  | 'world-not-ending'
  | 'hero-not-found'
  | 'hero-cross-world'
  | 'hero-unavailable'
  | 'hero-not-defeated'
  | 'not-hardcore'
  | 'hardcore-successor-forbidden'
  | 'predecessor-not-dead'
  | 'successor-failed'
  | 'recap-failed'
  | 'state-invalid'
  | 'storage-failed'

/** Typed death failure. Messages never contain private record bodies. */
export class DeathServiceError extends Error {
  readonly code: DeathServiceErrorCode

  constructor(code: DeathServiceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'DeathServiceError'
    this.code = code
  }
}

export function createDeathService(
  options: DeathServiceOptions
): DeathService {
  return new DeathService(options)
}

export class DeathService {
  private readonly storage: DeathStorage
  private readonly campaigns: DeathServiceOptions['campaigns']
  private readonly chat: DeathServiceOptions['chat']
  private readonly successors: DeathServiceOptions['successors']
  private readonly hardcoreEnding: DeathServiceOptions['hardcoreEnding']
  private readonly now: () => Date
  private readonly onEvent: ((event: DeathServiceEvent) => void) | undefined

  constructor(options: DeathServiceOptions) {
    this.storage = options.storage
    this.campaigns = options.campaigns
    this.chat = options.chat
    this.successors = options.successors
    this.hardcoreEnding = options.hardcoreEnding
    this.now = options.now ?? (() => new Date())
    this.onEvent = options.onEvent
  }

  /**
   * Applies one terminal combat result. A repeat for an already dead hero in
   * an ending/ended world is a no-op, including recap and snapshot writes.
   *
   * Order matters: recap first (still writable while active), then the
   * hero-scoped death sheet, then the hero row, then `ending`. A crash between
   * steps is recoverable by repeating the same call.
   *
   * `heroId` may be `null` only for a legacy v2 snapshot without hero
   * attribution; the world's single active hero (or a matching dead
   * predecessor on repeat) is resolved instead.
   */
  async handleDefeat(
    worldId: WorldId,
    heroId: HeroId | null,
    source: CombatOutcome,
    context: DeathContext = {}
  ): Promise<DefeatOutcome> {
    const worldKey = requireWorldId(worldId, 'deathService.handleDefeat')
    if (!isDeathCause(source)) {
      throw new DeathServiceError(
        'invalid-source',
        'Смерть фиксируется только по исходу character-death или tpk.'
      )
    }

    const world = this.readWorld(worldKey)
    // A legacy v2 snapshot has no hero attribution. The v3 migration already
    // created/activated exactly one hero for that world, so `null` resolves it
    // instead of guessing from an arbitrary character id.
    const heroKey =
      heroId === null
        ? this.resolveLegacyHeroId(world.id, context.snapshot)
        : requireHeroId(heroId, 'deathService.handleDefeat')
    const hero = this.readHero(world.id, heroKey)
    const snapshot = context.snapshot

    if (world.status === 'archived') {
      throw new DeathServiceError('world-archived', 'Архивированный мир не завершается.')
    }
    if (hero.status === 'archived') {
      throw new DeathServiceError(
        'hero-unavailable',
        'Архивированного героя нельзя отметить погибшим.'
      )
    }

    const alreadyDead = hero.status === 'dead'
    // `active + dead predecessor + existing successor` means the successor
    // flow already completed (or its activation is retryable). A stale repeat
    // must not move the reactivated world back to `ending`.
    let successorExists = false
    if (alreadyDead && world.status === 'active') {
      try {
        successorExists =
          this.storage.successors.findByPredecessor(world.id, hero.id) !== null
      } catch (error: unknown) {
        throw this.mapStorageError(error, 'Не удалось проверить наследника.')
      }
    }

    if (
      world.status === 'ended' ||
      (world.status === 'ending' && alreadyDead) ||
      (world.status === 'active' && alreadyDead && successorExists)
    ) {
      return {
        world: await this.summary(world.id),
        predecessor: this.projectCard(world.id, hero),
        recap: this.storage.worldRecaps.latest(world.id),
        changed: false,
        snapshotSaved: false
      }
    }

    // A settled repeat above is a no-op even if the caller passes a stale
    // living snapshot. Only a transition that could kill a living hero checks
    // the snapshot.
    if (snapshot !== undefined) {
      this.assertSnapshotScope(world.id, hero.id, snapshot)
      if (!isHeroDefeated(snapshot, hero.id)) {
        throw new DeathServiceError(
          'hero-not-defeated',
          'Герой не повержен: смерть не применяется.'
        )
      }
    }

    // The recap is built before the world leaves normal play. The chat itself
    // is untouched; only the canonical `world_recaps` row is added.
    const recap = await this.ensureRecap(world.id)

    let snapshotSaved = false
    if (snapshot !== undefined) {
      snapshotSaved = this.saveDeathSheet(world.id, hero.id, snapshot, context.seq)
    }

    let predecessor = hero
    if (!alreadyDead) {
      predecessor = this.markDead(world.id, hero.id)
      this.emit({
        type: 'hero.died',
        worldId: world.id,
        heroId: hero.id,
        cause: source
      })
    }

    let summary = await this.summary(world.id)
    if (!world.hardcore) {
      await this.announceSuccessorNeeded(world.id, predecessor)
    }
    if (world.status !== 'ending') {
      summary = await this.beginEnding(world, hero, source)
    }
    if (world.hardcore && this.hardcoreEnding !== undefined && this.hardcoreEnding !== null) {
      try {
        await this.hardcoreEnding.finalize(world.id)
        summary = await this.summary(world.id)
      } catch {
        // The death and ending rows are already durable. A failed epilogue is
        // retried at boot from the session status (`canFinalize`).
      }
    }

    return {
      world: summary,
      predecessor: this.projectCard(world.id, predecessor),
      recap,
      changed: !alreadyDead || world.status !== 'ending',
      snapshotSaved
    }
  }

  /**
   * Non-hardcore successor confirmation. The successor is created by the
   * existing full-transfer service (idempotent per predecessor), then the
   * world repository activates it and clears `ending` in one transaction.
   *
   * If activation fails after the successor was created, repeating this call
   * returns the same successor and only retries activation. The renderer does
   * not choose a world, hero or cause.
   */
  async confirmSuccessor(
    worldId: WorldId,
    predecessorHeroId: HeroId,
    input: SuccessorInput
  ): Promise<SuccessorConfirmation> {
    const worldKey = requireWorldId(worldId, 'deathService.confirmSuccessor')
    const predecessorKey = requireHeroId(
      predecessorHeroId,
      'deathService.confirmSuccessor'
    )
    const world = this.readWorld(worldKey)
    const predecessor = this.readHero(world.id, predecessorKey)

    if (world.hardcore) {
      throw new DeathServiceError(
        'hardcore-successor-forbidden',
        'В hardcore-мире наследник недоступен.'
      )
    }
    if (world.status === 'archived') {
      throw new DeathServiceError('world-archived', 'Мир архивирован.')
    }
    if (world.status === 'ended') {
      throw new DeathServiceError('world-ended', 'Мир завершён.')
    }
    if (world.status !== 'ending' && world.status !== 'active') {
      throw new DeathServiceError(
        'world-not-ending',
        'Наследник создаётся только в завершающемся мире.'
      )
    }
    if (predecessor.status !== 'dead') {
      throw new DeathServiceError(
        'predecessor-not-dead',
        'Наследник создаётся только для погибшего героя.'
      )
    }

    let successor: HeroCard
    try {
      successor = await this.successors.createSuccessor(world.id, predecessor.id, input)
    } catch (error: unknown) {
      throw this.mapSuccessorError(error, 'Не удалось создать наследника.')
    }

    const wasActive =
      world.status === 'active' &&
      world.activeHeroId === successor.id &&
      successor.status === 'active'

    let overview: WorldOverview
    try {
      overview = await this.campaigns.activateSuccessor(world.id, successor.id)
    } catch (error: unknown) {
      throw this.mapCampaignError(error, 'Не удалось активировать наследника.')
    }

    const active = overview.heroes.find((card) => card.id === successor.id)
    if (active === undefined || !active.isActive || active.status !== 'active') {
      throw new DeathServiceError(
        'state-invalid',
        'Наследник не активирован после подтверждения.'
      )
    }

    if (!wasActive) {
      this.emit({
        type: 'successor.activated',
        worldId: world.id,
        predecessorHeroId: predecessor.id,
        heroId: active.id
      })
    }

    return {
      world: overview.world,
      predecessor: this.projectCard(world.id, predecessor),
      successor: active,
      recap: this.storage.worldRecaps.latest(world.id)
    }
  }

  /**
   * Hardcore final. The world must be `ending`; a repeat after `ended` is a
   * no-op. Nothing is deleted: the world, dead hero, chat and recap stay
   * readable for export until W6.2's explicit delete flow.
   */
  async confirmHardcoreEnd(worldId: WorldId): Promise<WorldSummary> {
    const worldKey = requireWorldId(worldId, 'deathService.confirmHardcoreEnd')
    const world = this.readWorld(worldKey)

    if (!world.hardcore) {
      throw new DeathServiceError(
        'not-hardcore',
        'Подтверждение финала доступно только hardcore-миру.'
      )
    }
    if (world.status === 'archived') {
      throw new DeathServiceError('world-archived', 'Архивированный мир не завершается.')
    }
    if (world.status === 'ended') {
      return this.summary(world.id)
    }
    if (world.status !== 'ending') {
      throw new DeathServiceError(
        'world-not-ending',
        'Финал hardcore-мира доступен только из состояния ending.'
      )
    }

    try {
      await this.campaigns.finishEnded(world.id)
    } catch (error: unknown) {
      throw this.mapCampaignError(error, 'Не удалось завершить hardcore-мир.')
    }
    return this.summary(world.id)
  }

  /**
   * Deliberately a safe no-op. A successor is created only by an explicit
   * confirmation, and once created it is never auto-deleted or rolled back by
   * dismissing the screen. This method exists so a UI cancel path cannot
   * accidentally remove a hero; repeating it changes nothing.
   */
  async cancelSuccessor(
    worldId: WorldId,
    predecessorHeroId: HeroId
  ): Promise<SuccessorCancellation> {
    const worldKey = requireWorldId(worldId, 'deathService.cancelSuccessor')
    const predecessorKey = requireHeroId(
      predecessorHeroId,
      'deathService.cancelSuccessor'
    )
    const world = this.readWorld(worldKey)
    const predecessor = this.readHero(world.id, predecessorKey)

    let successor: Hero | null
    try {
      successor = this.storage.successors.findByPredecessor(world.id, predecessor.id)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать наследника.')
    }

    return {
      world: await this.summary(world.id),
      predecessor: this.projectCard(world.id, predecessor),
      successor: successor === null ? null : this.projectCard(world.id, successor),
      cancelled: false
    }
  }

  /**
   * Renderer/UI availability probe for the active world. Main resolves the
   * world; this method only reports whether the dead-hero successor flow can
   * start and which hero it belongs to.
   */
  async getSuccessorState(worldId: WorldId): Promise<SuccessorState> {
    const worldKey = requireWorldId(worldId, 'deathService.getSuccessorState')
    const world = this.readWorld(worldKey)
    const heroes = this.readHeroes(world.id)
    const hardcore = world.hardcore

    // A living active hero means this world is in normal play; a dead
    // predecessor with a successor is history, not a pending choice.
    const active = heroes.find(
      (hero) => hero.status === 'active' && hero.id === world.activeHeroId
    )
    if (active !== undefined) {
      return {
        canCreate: false,
        heroId: null,
        heroName: null,
        hardcore,
        reason: 'no-dead-hero'
      }
    }

    const dead = heroes
      .filter((hero) => hero.status === 'dead')
      .sort((left, right) => (right.diedAt ?? '').localeCompare(left.diedAt ?? ''))

    let predecessor: Hero | undefined
    let hasSuccessor = false
    for (const hero of dead) {
      if (this.findSuccessor(world.id, hero.id) === null) {
        predecessor = hero
        break
      }
    }
    if (predecessor === undefined) {
      predecessor = dead[0]
      hasSuccessor = predecessor !== undefined
    }

    if (predecessor === undefined) {
      return {
        canCreate: false,
        heroId: null,
        heroName: null,
        hardcore,
        reason: 'no-dead-hero'
      }
    }

    const candidate = {
      heroId: predecessor.id,
      heroName: predecessor.profile.name
    }

    if (hardcore) {
      return { canCreate: false, ...candidate, hardcore, reason: 'hardcore' }
    }
    if (hasSuccessor || this.findSuccessor(world.id, predecessor.id) !== null) {
      return {
        canCreate: false,
        ...candidate,
        hardcore,
        reason: 'successor-exists'
      }
    }
    if (world.status !== 'ending' && world.status !== 'active') {
      return {
        canCreate: false,
        ...candidate,
        hardcore,
        reason: world.status === 'ended' ? 'world-unavailable' : 'world-not-ending'
      }
    }

    return { canCreate: true, ...candidate, hardcore, reason: 'ready' }
  }

  /**
   * Authoritative validator projection for `successor.create`. The director
   * service calls this before building its prompt, so an AI turn cannot offer a
   * successor for a living hero, a hardcore world or an already-used predecessor.
   */
  async getDirectorSuccessorState(
    worldId: WorldId,
    heroId: HeroId
  ): Promise<DirectorSuccessorState> {
    const worldKey = requireWorldId(
      worldId,
      'deathService.getDirectorSuccessorState'
    )
    const heroKey = requireHeroId(heroId, 'deathService.getDirectorSuccessorState')
    const world = this.readWorld(worldKey)
    const hero = this.readHero(world.id, heroKey)

    const heroDead = hero.status === 'dead'
    const worldEnding = world.status === 'ending'
    const hasSuccessor = heroDead
      ? this.findSuccessor(world.id, hero.id) !== null
      : false
    const worldPlayable = world.status === 'active' || world.status === 'ending'

    return {
      heroDead,
      worldEnding: worldEnding || heroDead,
      hardcore: world.hardcore,
      canCreate:
        heroDead && worldPlayable && !world.hardcore && !hasSuccessor
    }
  }

  /**
   * Assistant notice written when a non-hardcore hero dies. It contains no
   * mechanics or secrets; a chat failure must never roll back the death.
   * The deterministic id makes a retry after a crash an idempotent append.
   */
  private async announceSuccessorNeeded(
    worldId: WorldId,
    hero: Hero
  ): Promise<void> {
    const append = this.chat.appendAssistant
    if (typeof append !== 'function') {
      return
    }

    const text = `Герой «${hero.profile.name}» погиб. История мира продолжается: пора выбрать наследника. Имя и пол нового героя выбирает игрок.`
    try {
      await append.call(this.chat, worldId, text, {
        id: `death-successor-${hero.id}`
      })
    } catch {
      // Chat is a notification surface, not part of the death transaction.
    }
  }

  private findSuccessor(worldId: WorldId, heroId: HeroId): Hero | null {
    try {
      return this.storage.successors.findByPredecessor(worldId, heroId)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось проверить наследника.')
    }
  }

  private readHeroes(worldId: WorldId): Hero[] {
    try {
      return this.storage.heroes.list(worldId)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать героев мира.')
    }
  }

  private async ensureRecap(worldId: WorldId): Promise<WorldRecap | null> {
    try {
      return await this.chat.buildRecap(worldId)
    } catch (error: unknown) {
      if (error instanceof ChatServiceError) {
        throw new DeathServiceError(
          'recap-failed',
          `Не удалось сохранить пересказ мира: ${error.message}`,
          { cause: error }
        )
      }
      throw new DeathServiceError('recap-failed', 'Не удалось сохранить пересказ мира.', {
        cause: error
      })
    }
  }

  /**
   * Persists the death sheet with explicit world/hero attribution. An existing
   * sheet with the same or a newer revision is left untouched, so a repeat is
   * a no-op and an earlier normal-play sheet is not overwritten by a stale one.
   *
   * The snapshot is the hero sheet at death and is intentionally not rewritten
   * to `campaign.status=ending`: world lifecycle lives in `campaigns`/
   * `campaign_state`, while the copied successor sheet must start from the
   * normal active campaign state.
   */
  private saveDeathSheet(
    worldId: WorldId,
    heroId: HeroId,
    snapshot: GameSnapshot,
    seq: number | undefined
  ): boolean {
    let existing
    try {
      existing = this.storage.snapshots.latestByHero(worldId, heroId)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать лист героя.')
    }

    if (existing !== null && existing.snapshot.revision >= snapshot.revision) {
      return false
    }

    const minimumSeq = existing === null ? 0 : existing.seq + 1
    const nextSeq = seq === undefined ? minimumSeq : Math.max(seq, minimumSeq)
    try {
      this.storage.snapshots.saveForHero(worldId, heroId, snapshot, nextSeq)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось сохранить лист погибшего героя.')
    }
    return true
  }

  private assertSnapshotScope(
    worldId: WorldId,
    heroId: HeroId,
    snapshot: GameSnapshot
  ): void {
    if (snapshot.worldId !== undefined && snapshot.worldId !== worldId) {
      throw new DeathServiceError(
        'invalid-snapshot',
        'Снимок принадлежит другому миру.'
      )
    }
    if (snapshot.heroId !== undefined && snapshot.heroId !== heroId) {
      throw new DeathServiceError(
        'hero-cross-world',
        'Снимок принадлежит другому герою.'
      )
    }
  }

  private markDead(worldId: WorldId, heroId: HeroId): Hero {
    try {
      return this.storage.heroes.markDead(worldId, heroId)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось отметить героя погибшим.')
    }
  }

  private async beginEnding(
    world: World,
    hero: Hero,
    cause: DeathCause
  ): Promise<WorldSummary> {
    const finalSeq = this.readLatestChatSeq(world.id)
    const ending = CampaignEndingSchema.parse({
      cause,
      at: this.now().toISOString(),
      title: cause === 'tpk' ? 'Гибель отряда' : 'Смерть героя',
      summary:
        cause === 'tpk'
          ? 'Отряд погиб в бою.'
          : `Герой «${hero.profile.name}» погиб в бою.`,
      epitaph: '',
      hardcore: world.hardcore,
      finalSeq
    } satisfies CampaignEnding)

    try {
      return await this.campaigns.beginEnding(world.id, ending)
    } catch (error: unknown) {
      throw this.mapCampaignError(error, 'Не удалось перевести мир в ending.')
    }
  }

  private readLatestChatSeq(worldId: WorldId): number {
    try {
      return this.storage.chat.latestSeq(worldId)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать последний ход мира.')
    }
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
      throw this.mapStorageError(error, 'Не удалось собрать карточку героя.')
    }

    const card = cards[0]
    if (card === undefined) {
      throw new DeathServiceError('state-invalid', 'Карточка героя не собрана.')
    }
    return card
  }

  private readWorld(worldId: WorldId): World {
    let world: World | null
    try {
      world = this.storage.worlds.get(worldId)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать мир.')
    }
    if (world === null || world.status === 'deleted') {
      throw new DeathServiceError('world-not-found', 'Мир не найден.')
    }
    return world
  }

  /**
   * Legacy fallback only (v2 snapshot without `worldId`/`heroId`). Prefer a
   * dead hero matching the character name so a repeat after restart resolves
   * the original predecessor, never a newly active successor. Otherwise use
   * the single active hero (first death).
   */
  private resolveLegacyHeroId(worldId: WorldId, snapshot?: GameSnapshot): HeroId {
    let heroes: Hero[]
    try {
      heroes = this.storage.heroes.list(worldId)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать героев мира.')
    }

    const name = snapshot?.character.name
    const namedDead =
      name === undefined
        ? []
        : heroes.filter((hero) => hero.status === 'dead' && hero.profile.name === name)
    if (namedDead.length === 1) {
      return namedDead[0]!.id
    }

    const active = heroes.filter((hero) => hero.status === 'active')
    if (active.length === 1) {
      return active[0]!.id
    }

    if (name !== undefined) {
      const named = heroes.filter((hero) => hero.profile.name === name)
      if (named.length === 1) {
        return named[0]!.id
      }
    }
    if (heroes.length === 1) {
      return heroes[0]!.id
    }

    throw new DeathServiceError(
      'hero-not-found',
      'Для старого снимка не удалось однозначно определить героя.'
    )
  }

  private readHero(worldId: WorldId, heroId: HeroId): Hero {
    let hero: Hero | null
    try {
      hero = this.storage.heroes.get(worldId, heroId)
    } catch (error: unknown) {
      if (error instanceof StorageScopeError) {
        throw new DeathServiceError(
          'hero-cross-world',
          'Герой принадлежит другому миру.',
          { cause: error }
        )
      }
      throw this.mapStorageError(error, 'Не удалось прочитать героя.')
    }
    if (hero === null) {
      throw new DeathServiceError('hero-not-found', 'Герой не найден.')
    }
    return hero
  }

  private async summary(worldId: WorldId): Promise<WorldSummary> {
    try {
      return await this.campaigns.getWorld(worldId)
    } catch (error: unknown) {
      throw this.mapCampaignError(error, 'Не удалось прочитать состояние мира.')
    }
  }

  private emit(event: DeathServiceEvent): void {
    if (this.onEvent === undefined) {
      return
    }
    try {
      this.onEvent(event)
    } catch {
      // A listener cannot roll back an already persisted transition.
    }
  }

  private mapCampaignError(error: unknown, fallback: string): DeathServiceError {
    if (error instanceof DeathServiceError) {
      return error
    }
    if (error instanceof CampaignServiceError) {
      switch (error.code) {
        case 'world-not-found':
          return new DeathServiceError('world-not-found', 'Мир не найден.', {
            cause: error
          })
        case 'world-archived':
          return new DeathServiceError('world-archived', 'Мир архивирован.', {
            cause: error
          })
        case 'world-ending':
          return new DeathServiceError('world-ending', 'Мир завершается.', {
            cause: error
          })
        case 'world-ended':
          return new DeathServiceError('world-ended', 'Мир завершён.', {
            cause: error
          })
        case 'world-not-ending':
          return new DeathServiceError(
            'world-not-ending',
            'Действие доступно только из состояния ending.',
            { cause: error }
          )
        case 'world-hardcore':
          return new DeathServiceError(
            'hardcore-successor-forbidden',
            'В hardcore-мире наследник недоступен.',
            { cause: error }
          )
        default:
          return new DeathServiceError(
            'state-invalid',
            'Действие недоступно для текущего состояния мира.',
            { cause: error }
          )
      }
    }
    if (error instanceof StorageConflictError) {
      return this.mapConflict(error, fallback)
    }
    return this.mapStorageError(error, fallback)
  }

  private mapSuccessorError(error: unknown, fallback: string): DeathServiceError {
    if (error instanceof DeathServiceError) {
      return error
    }
    if (error instanceof SuccessorServiceError) {
      switch (error.code) {
        case 'invalid-successor-input':
          return new DeathServiceError(
            'successor-failed',
            `Некорректные данные наследника: ${error.message}`,
            { cause: error }
          )
        case 'world-not-found':
          return new DeathServiceError('world-not-found', 'Мир не найден.', {
            cause: error
          })
        case 'world-archived':
          return new DeathServiceError('world-archived', 'Мир архивирован.', {
            cause: error
          })
        case 'world-ending':
          return new DeathServiceError('world-ending', 'Мир завершается.', {
            cause: error
          })
        case 'world-ended':
          return new DeathServiceError('world-ended', 'Мир завершён.', {
            cause: error
          })
        case 'hero-not-found':
          return new DeathServiceError('hero-not-found', 'Герой не найден.', {
            cause: error
          })
        case 'hero-cross-world':
          return new DeathServiceError(
            'hero-cross-world',
            'Герой принадлежит другому миру.',
            { cause: error }
          )
        case 'predecessor-not-dead':
          return new DeathServiceError(
            'predecessor-not-dead',
            'Наследник создаётся только для погибшего героя.',
            { cause: error }
          )
        default:
          return new DeathServiceError('successor-failed', fallback, { cause: error })
      }
    }
    if (error instanceof StorageConflictError) {
      return this.mapConflict(error, fallback)
    }
    return this.mapStorageError(error, fallback)
  }

  private mapStorageError(error: unknown, fallback: string): DeathServiceError {
    if (error instanceof DeathServiceError) {
      return error
    }
    if (error instanceof StorageScopeError) {
      return new DeathServiceError(
        'hero-cross-world',
        'Герой или мир не принадлежат друг другу.',
        { cause: error }
      )
    }
    if (error instanceof StorageConflictError) {
      return this.mapConflict(error, fallback)
    }
    if (error instanceof StorageValidationError) {
      return new DeathServiceError('invalid-snapshot', 'Некорректные данные.', {
        cause: error
      })
    }
    if (error instanceof StorageCorruptionError) {
      return new DeathServiceError('state-invalid', 'Данные повреждены.', {
        cause: error
      })
    }
    return new DeathServiceError('storage-failed', fallback, { cause: error })
  }

  private mapConflict(error: StorageConflictError, fallback: string): DeathServiceError {
    const message = error.message
    if (message.includes('archived')) {
      return new DeathServiceError('world-archived', 'Мир архивирован.', {
        cause: error
      })
    }
    if (message.includes('has ended')) {
      return new DeathServiceError('world-ended', 'Мир завершён.', { cause: error })
    }
    if (message.includes('not ending')) {
      return new DeathServiceError(
        'world-not-ending',
        'Действие доступно только из состояния ending.',
        { cause: error }
      )
    }
    if (message.includes('hardcore')) {
      return new DeathServiceError(
        'hardcore-successor-forbidden',
        'В hardcore-мире наследник недоступен.',
        { cause: error }
      )
    }
    if (message.includes('ending')) {
      return new DeathServiceError('world-ending', 'Мир завершается.', {
        cause: error
      })
    }
    return new DeathServiceError('state-invalid', fallback, { cause: error })
  }
}

/**
 * The terminal result is authoritative (it already required the explicit
 * `dead` condition), but a sheet at 0 HP is accepted as defeated too. Anything
 * alive is rejected so a stale caller cannot kill a living hero.
 */
function isHeroDefeated(snapshot: GameSnapshot, heroId: HeroId | null): boolean {
  const character = snapshot.character
  const characterIsHero =
    heroId === null ||
    snapshot.heroId === undefined ||
    snapshot.heroId === heroId ||
    character.id === heroId
  if (
    characterIsHero &&
    (character.hp.current <= 0 || character.conditions.includes('dead'))
  ) {
    return true
  }

  // Legacy snapshots may use a character/combatant id that is not the hero id;
  // both ids are checked, but the resolved hero still owns the result.
  const ids = new Set<string>([character.id])
  if (heroId !== null) {
    ids.add(heroId)
  }

  const result = snapshot.combat?.result
  if (result !== undefined && result !== null) {
    const member = result.partyAfter.find((candidate) => ids.has(candidate.id))
    if (member !== undefined && (!member.alive || member.hp <= 0)) {
      return true
    }
  }

  const combatant = snapshot.combat?.combatants.find(
    (candidate) =>
      ids.has(candidate.id) ||
      (candidate.characterId !== undefined && ids.has(candidate.characterId))
  )
  if (
    combatant !== undefined &&
    (combatant.hp.current <= 0 || combatant.conditions.includes('dead'))
  ) {
    return true
  }

  return false
}

function requireWorldId(value: unknown, context: string): WorldId {
  const parsed = WorldIdSchema.safeParse(value)
  if (!parsed.success) {
    throw new DeathServiceError(
      'invalid-world-id',
      `${context}: некорректный идентификатор мира.`
    )
  }
  return parsed.data
}

function requireHeroId(value: unknown, context: string): HeroId {
  const parsed = HeroIdSchema.safeParse(value)
  if (!parsed.success) {
    throw new DeathServiceError(
      'invalid-hero-id',
      `${context}: некорректный идентификатор героя.`
    )
  }
  return parsed.data
}
