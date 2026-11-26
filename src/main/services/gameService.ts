import { randomUUID } from 'node:crypto'
import type { ZodError } from 'zod'

import { combatExperienceFor } from '@content/encounters'
import { findMerchant } from '@content/merchants'
import { findMerchantTemplate } from '@content/merchantTemplates'
import { getSrdClass } from '@content/srd'
import { findTradeGood, type TradeGood } from '@content/tradeGoods'
import {
  buildCombatResult,
  CombatResultError,
  resolveCombatOutcome
} from '@core/combatResult'
import { reduceGameIntent } from '@core/engine'
import {
  applyExperience,
  type ClassProgressionInfo,
  type ExperienceAward
} from '@core/experience'
import {
  buyUnitPrice,
  createAuthoredMerchantRuntime,
  normalizeTradeLines,
  runtimeForMerchantState,
  sellUnitPrice,
  type MerchantState
} from '@core/trade'
import {
  GameIntentSchema,
  GameSnapshotSchema,
  type GameEvent,
  type GameIntent,
  type GameSnapshot
} from '@shared/contracts'
import { ServerIntentSchema, type ServerIntent } from '@shared/director'
import {
  GameSnapshotV2Schema,
  type CombatOutcome,
  type TradeMerchant,
  type TradeResult,
  type TradeSlice
} from '@shared/phase6'
import {
  HeroIdSchema,
  WorldIdSchema,
  type HeroId,
  type WorldId
} from '@shared/world'
import type { Storage } from '@storage/types'

import type { DeathService } from './deathService'
import { TradeService } from './tradeService'

/**
 * Game orchestration for the Electron main process.
 *
 * Responsibilities:
 * - validate an intent and the resulting snapshot;
 * - run the pure rules reducer;
 * - persist the event, the snapshot, and the journal/NPC mirrors atomically;
 * - serialize dispatches so two actions cannot be applied to the same state.
 *
 * All rules live in `@core`; this service never computes game mechanics.
 */

export type GameStorage = Pick<
  Storage,
  'db' | 'events' | 'snapshots' | 'journal' | 'personalJournal' | 'npcs'
>

/** A scope conflict while mirroring a journal delete; no note content leaks. */
function journalDeleteScopeFailure(): GameServiceError {
  return new GameServiceError(
    'intent-rejected',
    'Заметка принадлежит другому герою или миру: удаление отменено.'
  )
}

/**
 * Structural check for `StorageScopeError`. Kept name-based so `GameService`
 * does not import the SQLite repository graph: sandbox/combat tests use an
 * in-memory `GameStorage` without the native binding.
 */
function isStorageScopeError(error: unknown): boolean {
  return error instanceof Error && error.name === 'StorageScopeError'
}

export interface GameServiceOptions {
  /** Injected for deterministic replays and tests. Production uses Math.random. */
  rng?: () => number
  /** Injected for deterministic trade quotes/timestamps in tests. */
  now?: () => Date
  /** Injected for deterministic trade transaction ids in tests. */
  newId?: () => string
  /**
   * Death/successor coordinator. Production wires `DeathService`; a standalone
   * `GameService` (including the sandbox path) simply has no death side effect.
   * Only `character-death`/`tpk` combat results reach it.
   */
  death?: Pick<DeathService, 'handleDefeat'>
  /**
   * Narrow chat port for the level-up system message. Absent in standalone
   * games/tests; a failed append is swallowed so XP is never rolled back.
   */
  chat?: GameChatPort
}

/** The only chat capability the game host needs: one system message. */
export interface GameChatPort {
  appendSystem(worldId: WorldId, text: string): Promise<unknown>
}

export type GameServiceErrorCode =
  | 'invalid-intent'
  | 'invalid-initial-snapshot'
  | 'intent-rejected'
  | 'invalid-state'
  | 'storage-failed'

/** Human-readable game failure. The message never contains a stack trace. */
export class GameServiceError extends Error {
  readonly code: GameServiceErrorCode

  constructor(code: GameServiceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'GameServiceError'
    this.code = code
  }
}

interface PersistResult {
  snapshot: GameSnapshot
  seq: number
}

export class GameService {
  private readonly storage: GameStorage
  private readonly rng: () => number
  private readonly now: () => Date
  private readonly newId: () => string
  private readonly death: Pick<DeathService, 'handleDefeat'> | undefined
  private readonly chat: GameChatPort | undefined
  private current: GameSnapshot
  private lastSeq: number | null = null
  private queue: Promise<void> = Promise.resolve()
  private tradeService: TradeService | null = null
  private tradeMerchantId: string | null = null
  /** One death side effect per persisted `CombatResult.resultId`. */
  private readonly handledDefeats = new Set<string>()

  constructor(
    storage: GameStorage,
    initialSnapshot: GameSnapshot,
    options: GameServiceOptions = {}
  ) {
    this.storage = storage
    this.rng = options.rng ?? Math.random
    this.now = options.now ?? (() => new Date())
    this.newId = options.newId ?? randomUUID
    this.death = options.death
    this.chat = options.chat

    const parsed = GameSnapshotV2Schema.safeParse(initialSnapshot)
    if (!parsed.success) {
      throw new GameServiceError(
        'invalid-initial-snapshot',
        formatIssues('The initial game snapshot is invalid', parsed.error),
        { cause: parsed.error }
      )
    }

    this.current = this.restoreCombatResult(parsed.data)

    // A persisted snapshot may still have an open shop. Rebuild the in-memory
    // service from the read model; the ledger remains event-backed.
    if (this.current.trade !== null) {
      this.restoreTradeSession(this.current)
    }
  }

  /** Returns a defensive copy so callers cannot mutate authoritative state. */
  async getSnapshot(): Promise<GameSnapshot> {
    return this.enqueue(() => structuredClone(this.current))
  }

  /**
   * Replaces the authoritative session with a validated snapshot.
   *
   * This is the only entry used by the new-game flow after the snapshot was
   * persisted. It runs inside the dispatch queue, so an in-flight intent can
   * never write into the previous session after the swap. Runtime state that
   * belongs to the previous session is reset:
   * - `lastSeq` is dropped and re-read from the new session's storage row;
   * - the trade merchant service/cart is discarded (a trade slice on the new
   *   snapshot is rebuilt from that snapshot, never carried over);
   * - the in-memory defeat guard is cleared so a result id from another hero
   *   cannot suppress this session's death handling.
   *
   * The snapshot is validated before the queue is touched: an invalid value
   * leaves the current session running.
   */
  async loadSession(snapshot: GameSnapshot): Promise<GameSnapshot> {
    const parsed = GameSnapshotSchema.safeParse(snapshot)
    if (!parsed.success) {
      throw new GameServiceError(
        'invalid-initial-snapshot',
        formatIssues('The new game snapshot is invalid', parsed.error),
        { cause: parsed.error }
      )
    }

    return this.enqueue(() => {
      this.current = this.restoreCombatResult(parsed.data)
      this.lastSeq = null
      this.tradeService = null
      this.tradeMerchantId = null
      this.handledDefeats.clear()

      // A persisted snapshot may still have an open shop. Rebuild it from the
      // new snapshot; the previous session's runtime was just discarded.
      if (this.current.trade !== null) {
        this.restoreTradeSession(this.current)
      }

      return structuredClone(this.current)
    })
  }

  /**
   * Validates the renderer intent, applies it through the pure reducer, and
   * persists the result. A rejected intent leaves both memory and storage
   * unchanged. `combat.start` is intentionally absent from `GameIntent`.
   */
  async dispatch(intent: GameIntent): Promise<GameSnapshot> {
    const parsed = GameIntentSchema.safeParse(intent)
    if (!parsed.success) {
      throw new GameServiceError(
        'invalid-intent',
        formatIssues('Invalid game intent', parsed.error),
        { cause: parsed.error }
      )
    }

    return this.enqueue(() => this.applyIntent(parsed.data))
  }

  /**
   * Internal AI-only combat start (freeze §5.1/Appendix A.2). The renderer IPC
   * never calls this method; it requires a validator-issued
   * `sourceDirectiveId` and goes through the same revision/event/persistence
   * path as every public intent.
   */
  async startCombat(intent: ServerIntent): Promise<GameSnapshot> {
    const parsed = ServerIntentSchema.safeParse(intent)
    if (!parsed.success) {
      throw new GameServiceError(
        'invalid-intent',
        formatIssues('Invalid server intent', parsed.error),
        { cause: parsed.error }
      )
    }

    return this.enqueue(() => this.applyIntent(parsed.data))
  }

  private async applyIntent(
    intent: GameIntent | ServerIntent
  ): Promise<GameSnapshot> {
    // `revision` is the single monotonic host revision (AI `seq`). Old
    // snapshots start at 0 via the v2 schema default. An ended combat receives
    // its single `CombatResult` before the state is validated and persisted.
    const reduced = this.ensureCombatResult(
      this.reduce(intent),
      intent.type === 'combat.end' ? intent.outcome : undefined
    )
    // XP is applied before persistence, so the snapshot, the combat result and
    // the level-up land in one transaction. `this.current` still holds the
    // previous state: a result already stored there must never be awarded twice.
    const award = this.awardNewVictory(reduced)
    const validated = this.validateState(
      {
        ...(award === null ? reduced : award.snapshot),
        revision: this.current.revision + 1
      },
      'The rules engine produced an invalid game state. The action was rolled back.'
    )

    let outcome: PersistResult
    try {
      const transaction = this.storage.db.transaction((): PersistResult => {
        let snapshot = this.syncRepositories(validated, intent)
        snapshot = this.validateState(
          snapshot,
          'The persisted game state is invalid. The action was rolled back.'
        )

        const event = buildGameEvent(intent, snapshot.sessionId, snapshot)
        this.storage.events.append(event, snapshot.sessionId)
        const seq = this.readAppendedSeq(snapshot.sessionId, event.id)
        this.storage.snapshots.save(snapshot, seq)

        return { snapshot, seq }
      })

      outcome = transaction()
    } catch (error: unknown) {
      if (error instanceof GameServiceError) {
        throw error
      }
      throw new GameServiceError(
        'storage-failed',
        'The game state could not be saved. The action was rolled back.',
        { cause: error }
      )
    }

    this.current = outcome.snapshot
    this.lastSeq = outcome.seq

    if (award !== null && award.message !== null) {
      await this.appendLevelUpMessage(outcome.snapshot, award.message)
    }

    // Combat is already persisted before death is applied. `DeathService` is
    // idempotent, and this in-memory guard keeps one call per result id while
    // the process lives. A failed death write is retryable by repeating the
    // same `combat.end`; the combat result itself is never rebuilt.
    await this.applyCombatDefeat(outcome.snapshot)

    return structuredClone(outcome.snapshot)
  }

  /**
   * Awards the victory XP to the active hero once per freshly built result.
   * A stored result (`this.current.combat.result`) means the award already
   * happened (or the game was restored), so it is never repeated.
   */
  private awardNewVictory(
    snapshot: GameSnapshot
  ): { snapshot: GameSnapshot; message: string | null } | null {
    const result = snapshot.combat?.result
    if (result === undefined || result === null || result.outcome !== 'victory') {
      return null
    }
    if (
      this.current.combat?.result !== undefined &&
      this.current.combat?.result !== null
    ) {
      return null
    }
    if (result.xp <= 0) {
      return null
    }

    const award = applyExperience(
      snapshot.character,
      result.xp,
      classProgressionInfo
    )
    return {
      snapshot: { ...snapshot, character: award.sheet },
      message: award.levelsGained > 0 ? buildLevelUpMessage(award) : null
    }
  }

  /**
   * Best-effort system message. The hero sheet is already persisted when this
   * runs, so a closed/archived world or a storage failure never rolls XP back.
   */
  private async appendLevelUpMessage(
    snapshot: GameSnapshot,
    text: string
  ): Promise<void> {
    if (this.chat === undefined) {
      return
    }
    const worldId = readWorldId(snapshot.worldId ?? snapshot.world.id)
    if (worldId === undefined) {
      return
    }
    try {
      await this.chat.appendSystem(worldId, text)
    } catch {
      // Chat is a notification, not part of the XP transaction.
    }
  }

  /**
   * W6.1 integration point. Only a terminal combat result can reach the death
   * coordinator; `defeat`/`retreat`/`enemies-fled` never kill a hero. The
   * sandbox uses `TestSessionService` instead of `GameService.dispatch`, so it
   * has no storage and no death port at all.
   */
  private async applyCombatDefeat(snapshot: GameSnapshot): Promise<void> {
    if (this.death === undefined) {
      return
    }

    const result = snapshot.combat?.result
    if (result === undefined || result === null) {
      return
    }
    const outcome = result.outcome
    if (outcome !== 'character-death' && outcome !== 'tpk') {
      return
    }
    if (this.handledDefeats.has(result.resultId)) {
      return
    }

    // Legacy v2 snapshots have no `worldId`; `snapshot.world.id` is the same
    // world and the v3 migration created exactly one active hero for it.
    const worldId = readWorldId(snapshot.worldId ?? snapshot.world.id)
    if (worldId === undefined) {
      return
    }
    const explicitHeroId = snapshot.heroId
    const heroId =
      explicitHeroId === undefined ? null : (readHeroId(explicitHeroId) ?? null)
    if (explicitHeroId !== undefined && heroId === null) {
      return
    }
    if (!isSnapshotHeroDefeated(snapshot, heroId)) {
      return
    }

    this.handledDefeats.add(result.resultId)
    try {
      await this.death.handleDefeat(worldId, heroId, outcome, {
        snapshot,
        ...(this.lastSeq === null ? {} : { seq: this.lastSeq })
      })
    } catch (error: unknown) {
      // Let a repeat of the same combat end retry the death transition.
      this.handledDefeats.delete(result.resultId)
      throw new GameServiceError(
        'storage-failed',
        'Бой сохранён, но состояние смерти не применено. Повторите завершение боя.',
        { cause: error }
      )
    }
  }

  private reduce(intent: GameIntent | ServerIntent): GameSnapshot {
    try {
      // The trade service holds a copy of the wallet/inventory for atomic
      // commits. Replacing either source mid-visit would desynchronise it.
      if (
        this.current.trade !== null &&
        (intent.type === 'character.create' || intent.type === 'inventory.toggle-equip')
      ) {
        throw new Error('Сначала закройте торговую сессию.')
      }

      switch (intent.type) {
        case 'trade.open':
        case 'trade.quote':
        case 'trade.commit':
        case 'trade.close':
          return this.applyTradeIntent(intent)
        default:
          return reduceGameIntent(this.current, intent, this.rng)
      }
    } catch (error: unknown) {
      throw new GameServiceError('intent-rejected', describeEngineFailure(error), {
        cause: error
      })
    }
  }

  /**
   * Trade intents are applied by the host service, not the pure reducer. A
   * successful mutation still goes through the same revision, event and
   * snapshot persistence path as every other intent.
   */
  private applyTradeIntent(
    intent: Extract<
      GameIntent,
      { type: 'trade.open' | 'trade.quote' | 'trade.commit' | 'trade.close' }
    >
  ): GameSnapshot {
    switch (intent.type) {
      case 'trade.open':
        return this.openTrade(intent)
      case 'trade.quote':
        return this.quoteTrade(intent)
      case 'trade.commit':
        return this.commitTrade(intent)
      case 'trade.close':
        return this.closeTrade()
    }
  }

  private openTrade(intent: Extract<GameIntent, { type: 'trade.open' }>): GameSnapshot {
    if (this.current.trade !== null) {
      if (this.current.trade.merchant.merchantId === intent.merchantId) {
        return this.current
      }
      throw new Error('Сначала закройте текущую торговую сессию.')
    }

    const definition = findMerchant(intent.merchantId)
    if (definition === undefined) {
      throw new Error(`Неизвестный торговец: ${intent.merchantId}.`)
    }

    const runtime = createAuthoredMerchantRuntime(definition, {
      now: this.now(),
      ...(intent.visitId === undefined ? {} : { visitId: intent.visitId })
    })
    this.tradeService = new TradeService({
      merchants: [runtime],
      wallet: this.current.character.currency,
      inventory: this.current.character.inventory,
      now: this.now,
      newId: this.newId,
      rng: this.rng
    })
    this.tradeMerchantId = runtime.state.merchantId

    return {
      ...this.current,
      trade: {
        merchant: buildTradeMerchant(runtime.state),
        wallet: this.current.character.currency,
        cart: [],
        quote: null,
        lastResult: null,
        recentTransactions: [],
        visitId: runtime.state.visitId
      }
    }
  }

  private quoteTrade(intent: Extract<GameIntent, { type: 'trade.quote' }>): GameSnapshot {
    const service = this.requireTradeService(intent.merchantId)
    const lines = normalizeTradeLines(intent.lines)
    const outcome = service.quote({
      merchantId: intent.merchantId,
      direction: intent.direction,
      lines,
      ...(intent.offerId === undefined ? {} : { offerId: intent.offerId })
    })
    if (outcome.status !== 'quoted') {
      throw new Error(`trade.quote: ${outcome.code}: ${outcome.message}`)
    }

    const merchant = service.getMerchant(intent.merchantId)
    if (merchant === null) {
      throw new Error(`Неизвестный торговец: ${intent.merchantId}.`)
    }

    return {
      ...this.current,
      trade: {
        ...this.requireTradeSlice(),
        merchant: buildTradeMerchant(merchant),
        wallet: service.getWallet(),
        cart: lines.map((line) => ({ itemId: line.itemId, qty: line.qty })),
        quote: outcome.quote,
        lastResult: null,
        recentTransactions: service.recentTransactions()
      }
    }
  }

  private commitTrade(intent: Extract<GameIntent, { type: 'trade.commit' }>): GameSnapshot {
    const service = this.requireTradeService()
    const outcome = service.commit({
      offerId: intent.offerId,
      direction: intent.direction,
      lines: intent.lines,
      expectedTotalCp: intent.expectedTotalCp
    })
    if (outcome.status === 'rejected') {
      throw new Error(`trade.commit: ${outcome.code}: ${outcome.message}`)
    }

    const slice = this.requireTradeSlice()
    const result: TradeResult = {
      status: outcome.status,
      offerId: outcome.transaction.offerId,
      transactionId: outcome.transaction.id,
      totalCp: outcome.transaction.totalCp,
      createdAt: outcome.transaction.createdAt
    }

    return {
      ...this.current,
      character: {
        ...this.current.character,
        currency: outcome.wallet,
        inventory: outcome.inventory
      },
      trade: {
        ...slice,
        merchant: buildTradeMerchant(outcome.merchant),
        wallet: outcome.wallet,
        cart: [],
        quote: null,
        lastResult: result,
        recentTransactions: service.recentTransactions()
      }
    }
  }

  private closeTrade(): GameSnapshot {
    this.tradeService = null
    this.tradeMerchantId = null
    if (this.current.trade === null) {
      return this.current
    }
    return { ...this.current, trade: null }
  }

  private requireTradeSlice(): TradeSlice {
    if (this.current.trade === null) {
      throw new Error('Торговая сессия не открыта.')
    }
    return this.current.trade
  }

  private requireTradeService(merchantId?: string): TradeService {
    if (this.tradeService === null || this.tradeMerchantId === null) {
      throw new Error('Торговая сессия не открыта.')
    }
    if (merchantId !== undefined && merchantId !== this.tradeMerchantId) {
      throw new Error(`Торговая сессия открыта для другого торговца: ${merchantId}.`)
    }
    return this.tradeService
  }

  private restoreTradeSession(snapshot: GameSnapshot): void {
    const slice = snapshot.trade
    if (slice === null) {
      return
    }

    try {
      const state: MerchantState = {
        merchantId: slice.merchant.merchantId,
        ...(slice.merchant.authoredId === undefined
          ? {}
          : { authoredId: slice.merchant.authoredId }),
        ...(slice.merchant.merchantInstanceId === undefined
          ? {}
          : { merchantInstanceId: slice.merchant.merchantInstanceId }),
        ...(slice.merchant.templateId === undefined
          ? {}
          : { templateId: slice.merchant.templateId }),
        ...(slice.merchant.generatedSeed === undefined
          ? {}
          : { generatedSeed: slice.merchant.generatedSeed }),
        qualityTier: slice.merchant.qualityTier,
        goldCp: slice.merchant.goldCp,
        attitude: slice.merchant.attitude,
        stock: slice.merchant.stock.map((line) => ({
          itemId: line.itemId,
          qty: line.qty
        })),
        haggle: slice.merchant.haggle,
        aiPriceMultiplier: 1,
        priceVersion: slice.merchant.priceVersion,
        theftAttempts: 0,
        hostile: false,
        visitId: slice.visitId,
        updatedAt: this.now().toISOString()
      }
      const runtime = runtimeForMerchantState(state)
      this.tradeService = new TradeService({
        merchants: [runtime],
        wallet: snapshot.character.currency,
        inventory: snapshot.character.inventory,
        now: this.now,
        newId: this.newId,
        rng: this.rng
      })
      this.tradeMerchantId = state.merchantId
    } catch {
      // A malformed legacy trade slice must not prevent the game from booting;
      // the next trade intent will re-open the shop.
      this.tradeService = null
      this.tradeMerchantId = null
    }
  }

  /**
   * Builds the single `CombatResult` for an ended combat. Repeating the call
   * is a no-op because the stored result is returned unchanged; this keeps
   * `resultId`/`digest` stable across repeated `combat.end` dispatches and
   * snapshot restores. It never ends, deletes or rewrites a campaign.
   */
  private ensureCombatResult(
    snapshot: GameSnapshot,
    outcome?: CombatOutcome
  ): GameSnapshot {
    const combat = snapshot.combat
    if (
      combat === null ||
      combat.status !== 'ended' ||
      (combat.result !== null && combat.result !== undefined)
    ) {
      return snapshot
    }

    try {
      // Terminal outcomes now come from the demo death saves (W8.1), so the
      // V0 guard is lifted only for `character-death`/`tpk`. Everything else
      // still fails closed, and the builder re-validates the state.
      const resolved = resolveCombatOutcome(combat, outcome)
      const v0Only = resolved !== 'character-death' && resolved !== 'tpk'
      const result = buildCombatResult({
        combat,
        before: combat.beforeCombatants ?? combat.combatants,
        v0Only,
        ...(outcome === undefined ? {} : { outcome }),
        // Only a win pays out; defeat/retreat/fled leave the XP result at 0.
        xp: resolved === 'victory' ? combatExperienceFor(combat) : 0
      })
      return { ...snapshot, combat: { ...combat, result } }
    } catch (error: unknown) {
      if (error instanceof CombatResultError) {
        throw new GameServiceError(
          'intent-rejected',
          `Не удалось построить итог боя: ${error.message}`,
          { cause: error }
        )
      }
      throw error
    }
  }

  /** A malformed legacy result must not prevent the game from booting. */
  private restoreCombatResult(snapshot: GameSnapshot): GameSnapshot {
    try {
      return this.ensureCombatResult(snapshot)
    } catch {
      return snapshot
    }
  }

  private validateState(snapshot: GameSnapshot, message: string): GameSnapshot {
    const parsed = GameSnapshotV2Schema.safeParse(snapshot)
    if (!parsed.success) {
      throw new GameServiceError('invalid-state', message, { cause: parsed.error })
    }
    return parsed.data
  }

  /**
   * Keeps the journal and NPC tables in sync with the snapshot. The snapshot is
   * authoritative; persisted rows contribute their database-generated ids and
   * timestamps so subsequent intents address the same records.
   */
  private syncRepositories(
    snapshot: GameSnapshot,
    intent: GameIntent | ServerIntent
  ): GameSnapshot {
    if (intent.type === 'journal.add') {
      return this.syncAddedJournalEntry(snapshot, intent)
    }

    if (intent.type === 'journal.delete') {
      this.deleteJournalMirror(snapshot, intent.id)
      return snapshot
    }

    if (intent.type === 'journal.toggle-important') {
      const worldId = readWorldId(snapshot.worldId ?? snapshot.world.id)
      const heroId = readHeroId(snapshot.heroId)
      if (worldId !== undefined && heroId !== undefined) {
        const entry = snapshot.journal.find((candidate) => candidate.id === intent.id)
        if (entry === undefined) {
          return snapshot
        }

        try {
          this.storage.personalJournal.setImportant(
            { worldId, heroId },
            intent.id,
            entry.important
          )
          return snapshot
        } catch (error: unknown) {
          if (!isStorageScopeError(error)) {
            throw error
          }
        }

        // A seeded snapshot entry may not exist in the scoped table yet.
        // Backfill it with the new pin state; the reducer already owns the
        // displayed value, so only storage is touched here.
        const persisted = this.storage.personalJournal.add(
          { worldId, heroId },
          {
            title: entry.title,
            body: entry.body,
            important: entry.important,
            tags: entry.tags,
            ...(entry.sessionId === undefined ? {} : { sessionId: entry.sessionId })
          }
        )
        return {
          ...snapshot,
          journal: snapshot.journal.map((candidate) =>
            candidate.id === entry.id
              ? {
                  id: persisted.id,
                  title: persisted.title,
                  body: persisted.body,
                  important: persisted.important,
                  tags: persisted.tags,
                  createdAt: persisted.createdAt,
                  ...(persisted.sessionId === undefined
                    ? {}
                    : { sessionId: persisted.sessionId })
                }
              : candidate
          )
        }
      }

      const persisted = this.storage.journal.toggleImportant(intent.id)
      if (persisted !== null) {
        return {
          ...snapshot,
          journal: snapshot.journal.map((entry) =>
            entry.id === persisted.id ? persisted : entry
          )
        }
      }

      // The entry may exist only in a seeded snapshot. Backfill it from the
      // current snapshot state so the journal table catches up.
      const entry = snapshot.journal.find((candidate) => candidate.id === intent.id)
      if (entry === undefined) {
        return snapshot
      }

      const seeded = this.storage.journal.upsert(entry)
      return {
        ...snapshot,
        journal: snapshot.journal.map((candidate) =>
          candidate.id === entry.id ? seeded : candidate
        )
      }
    }

    if (intent.type === 'npc.upsert') {
      return this.syncNpc(snapshot)
    }

    return snapshot
  }

  /**
   * Mirrors `journal.delete` into storage. A scoped row is removed through
   * `personalJournal.delete` so another hero/world can never be touched. The
   * same call also removes a legacy-attributed row that `journal.add` wrote
   * before the scoped journal existed. Without a world/hero snapshot scope,
   * the legacy repository is used directly.
   */
  private deleteJournalMirror(snapshot: GameSnapshot, entryId: string): void {
    const worldId = readWorldId(snapshot.worldId ?? snapshot.world.id)
    const heroId = readHeroId(snapshot.heroId)

    if (worldId !== undefined && heroId !== undefined) {
      try {
        this.storage.personalJournal.delete({ worldId, heroId }, entryId, {
          allowLegacy: true
        })
      } catch (error: unknown) {
        if (isStorageScopeError(error)) {
          throw journalDeleteScopeFailure()
        }
        throw error
      }
      return
    }

    this.storage.journal.delete(entryId)
  }

  private syncAddedJournalEntry(
    snapshot: GameSnapshot,
    intent: Extract<GameIntent, { type: 'journal.add' }>
  ): GameSnapshot {
    const knownIds = new Set(this.current.journal.map((entry) => entry.id))
    const added = snapshot.journal.find((entry) => !knownIds.has(entry.id))
    if (added === undefined) {
      return snapshot
    }

    const worldId = readWorldId(snapshot.worldId ?? snapshot.world.id)
    const heroId = readHeroId(snapshot.heroId)
    if (worldId !== undefined && heroId !== undefined) {
      const persisted = this.storage.personalJournal.add(
        { worldId, heroId },
        {
          title: intent.entry.title,
          body: intent.entry.body,
          important: intent.entry.important,
          tags: intent.entry.tags,
          sessionId: intent.entry.sessionId ?? snapshot.sessionId
        }
      )
      return {
        ...snapshot,
        journal: snapshot.journal.map((entry) =>
          entry.id === added.id
            ? {
                id: persisted.id,
                title: persisted.title,
                body: persisted.body,
                important: persisted.important,
                tags: persisted.tags,
                createdAt: persisted.createdAt,
                ...(persisted.sessionId === undefined
                  ? {}
                  : { sessionId: persisted.sessionId })
              }
            : entry
        )
      }
    }

    const persisted = this.storage.journal.add(
      intent.entry,
      intent.entry.sessionId ?? snapshot.sessionId
    )

    return {
      ...snapshot,
      journal: snapshot.journal.map((entry) => (entry.id === added.id ? persisted : entry))
    }
  }

  private syncNpc(snapshot: GameSnapshot): GameSnapshot {
    const previousById = new Map(this.current.npcs.map((npc) => [npc.id, JSON.stringify(npc)]))
    const changed = snapshot.npcs.find(
      (npc) => previousById.get(npc.id) !== JSON.stringify(npc)
    )
    if (changed === undefined) {
      return snapshot
    }

    // `attitude` is engine-owned and is not part of the strict write contract.
    const persisted = this.storage.npcs.upsert({
      id: changed.id,
      name: changed.name,
      role: changed.role,
      faction: changed.faction,
      location: changed.location,
      goals: changed.goals,
      fears: changed.fears,
      ...(changed.lastSeen === undefined ? {} : { lastSeen: changed.lastSeen }),
      notes: changed.notes
    })
    return {
      ...snapshot,
      npcs: snapshot.npcs.map((npc) => (npc.id === persisted.id ? persisted : npc))
    }
  }

  /**
   * The storage assigns the event sequence. Read the inserted row back inside
   * the same transaction so the snapshot stores the real event sequence.
   */
  private readAppendedSeq(sessionId: string, eventId: string): number {
    const afterSeq = this.lastSeq ?? this.storage.snapshots.latest(sessionId)?.seq ?? 0
    const appended = this.storage.events
      .list(sessionId, afterSeq)
      .find((event) => event.id === eventId)

    if (appended === undefined) {
      throw new GameServiceError(
        'storage-failed',
        'The saved game event could not be read back.'
      )
    }

    return appended.seq
  }

  /** Runs game operations one at a time, preserving intent order. */
  private enqueue<T>(task: () => T | Promise<T>): Promise<T> {
    const run = this.queue.then(task, task)
    this.queue = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }
}

/**
 * Snapshot-side merchant projection. Authored merchants expose their full
 * authored catalogue (sold-out rows stay for sell prices); generated merchants
 * expose only their current stock. Prices are computed once by the host.
 */
function buildTradeMerchant(state: MerchantState): TradeMerchant {
  const runtime = runtimeForMerchantState(state)
  const authored = state.authoredId === undefined ? undefined : findMerchant(state.authoredId)
  const template =
    state.templateId === undefined ? undefined : findMerchantTemplate(state.templateId)

  const goods = new Map<string, TradeGood>()
  for (const good of authored?.goods ?? []) {
    goods.set(good.id, good)
  }
  for (const line of state.stock) {
    const good = findTradeGood(line.itemId)
    if (good !== undefined) {
      goods.set(good.id, good)
    }
  }

  const stock = [...goods.values()].map((good) => {
    const qty = state.stock.find((line) => line.itemId === good.id)?.qty ?? 0
    return {
      itemId: good.id,
      qty,
      buyUnitCp: buyUnitPrice(good, state, runtime.pricing),
      sellUnitCp: sellUnitPrice(good, state, runtime.pricing)
    }
  })

  const fallbackName = template?.label ?? 'Торговец'
  return {
    merchantId: state.merchantId,
    ...(state.merchantInstanceId === undefined
      ? {}
      : { merchantInstanceId: state.merchantInstanceId }),
    ...(state.authoredId === undefined ? {} : { authoredId: state.authoredId }),
    ...(state.templateId === undefined ? {} : { templateId: state.templateId }),
    ...(state.generatedSeed === undefined ? {} : { generatedSeed: state.generatedSeed }),
    name: authored?.name ?? fallbackName,
    shopName: authored?.shopName ?? fallbackName,
    greeting: authored?.greeting ?? template?.publicNote ?? '',
    qualityTier: state.qualityTier,
    attitude: state.attitude,
    goldCp: state.goldCp,
    stock,
    haggle: state.haggle,
    priceVersion: state.priceVersion
  }
}

function buildGameEvent(
  intent: GameIntent | ServerIntent,
  sessionId: string,
  snapshot: GameSnapshot
): GameEvent {
  const actorId = eventActorId(intent)
  return {
    id: randomUUID(),
    // Placeholder: EventRepository.append lets SQLite assign the real seq.
    seq: 0,
    type: intent.type,
    sessionId,
    ...(actorId === undefined ? {} : { actorId }),
    payload: eventPayload(intent, snapshot),
    timestamp: new Date().toISOString()
  }
}

function eventActorId(intent: GameIntent | ServerIntent): string | undefined {
  if (intent.type === 'combat.attack' || intent.type === 'spell.cast') {
    return intent.actorId
  }
  if (intent.type === 'combat.move') {
    return intent.combatantId
  }
  if (intent.type === 'dice.roll') {
    return intent.request.actorId
  }
  return undefined
}

function eventPayload(
  intent: GameIntent | ServerIntent,
  snapshot: GameSnapshot
): Record<string, unknown> {
  switch (intent.type) {
    case 'dice.roll':
      return {
        request: intent.request,
        result: snapshot.diceHistory[snapshot.diceHistory.length - 1]
      }
    case 'journal.add':
      return {
        entry: intent.entry,
        result: snapshot.journal[snapshot.journal.length - 1]
      }
    case 'journal.toggle-important':
      return {
        id: intent.id,
        result: snapshot.journal.find((entry) => entry.id === intent.id)
      }
    case 'journal.delete':
      return { id: intent.id }
    case 'combat.start':
      return {
        encounterId: intent.encounterId,
        sourceDirectiveId: intent.sourceDirectiveId,
        result: snapshot.combat
      }
    case 'combat.begin':
      return { result: snapshot.combat }
    case 'combat.move':
      return {
        combatantId: intent.combatantId,
        to: intent.to,
        ...(intent.path === undefined ? {} : { path: intent.path }),
        result: snapshot.combat
      }
    case 'combat.attack': {
      const payload: Record<string, unknown> = {
        actorId: intent.actorId,
        targetId: intent.targetId,
        result: snapshot.combat
      }
      if (intent.weaponId !== undefined) {
        payload.weaponId = intent.weaponId
      }
      if (intent.mode !== undefined) {
        payload.mode = intent.mode
      }
      return payload
    }
    case 'combat.next-turn':
      return { result: snapshot.combat }
    case 'combat.end':
      return {
        ...(intent.outcome === undefined ? {} : { outcome: intent.outcome }),
        result: snapshot.combat
      }
    case 'spell.cast': {
      const payload: Record<string, unknown> = {
        actorId: intent.actorId,
        spellId: intent.spellId,
        targetIds: intent.targetIds,
        result: snapshot.combat
      }
      if (intent.slotLevel !== undefined) {
        payload.slotLevel = intent.slotLevel
      }
      if (intent.mode !== undefined) {
        payload.mode = intent.mode
      }
      return payload
    }
    case 'character.create':
      return { build: intent.build, result: snapshot.character }
    case 'inventory.toggle-equip':
      return { itemId: intent.itemId, result: snapshot.character.inventory }
    case 'npc.upsert':
      return { npc: intent.npc, result: snapshot.npcs }
    case 'trade.open':
      return {
        merchantId: intent.merchantId,
        visitId: snapshot.trade?.visitId,
        merchant: snapshot.trade?.merchant
      }
    case 'trade.quote':
      return {
        merchantId: intent.merchantId,
        direction: intent.direction,
        lines: intent.lines,
        quote: snapshot.trade?.quote
      }
    case 'trade.commit': {
      const transactions = snapshot.trade?.recentTransactions ?? []
      return {
        offerId: intent.offerId,
        direction: intent.direction,
        expectedTotalCp: intent.expectedTotalCp,
        result: snapshot.trade?.lastResult,
        transaction: transactions[transactions.length - 1],
        wallet: snapshot.trade?.wallet,
        merchant: snapshot.trade?.merchant
      }
    }
    case 'trade.close':
      return { closed: true }
    default:
      return assertNever(intent)
  }
}

function assertNever(value: never): never {
  throw new Error(`Unsupported game intent: ${JSON.stringify(value)}.`)
}

function classProgressionInfo(classId: string): ClassProgressionInfo | undefined {
  const definition = getSrdClass(classId)
  if (definition === undefined) {
    return undefined
  }
  return {
    hitDie: definition.hitDie,
    progression: definition.spellcasting?.progression ?? 'none'
  }
}

function buildLevelUpMessage(award: ExperienceAward): string {
  const classes = [...new Set(award.leveledClassIds)]
    .map((classId) => getSrdClass(classId)?.name ?? classId)
    .join(', ')
  const suffix = classes.length > 0 ? ` (${classes})` : ''
  return `Новый уровень! ${award.sheet.name}: ${award.fromLevel} → ${award.toLevel} ур.${suffix}`
}

function readWorldId(value: unknown): WorldId | undefined {
  const parsed = WorldIdSchema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}

function readHeroId(value: unknown): HeroId | undefined {
  const parsed = HeroIdSchema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}

/**
 * Mirror of the death-service guard: a terminal result is authoritative, but
 * the active sheet/combatant must actually be down. A stale caller cannot kill
 * a living hero.
 */
function isSnapshotHeroDefeated(
  snapshot: GameSnapshot,
  heroId: HeroId | null
): boolean {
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

  const ids = new Set<string>([character.id])
  if (heroId !== null) {
    ids.add(heroId)
  }

  const member = snapshot.combat?.result?.partyAfter.find((candidate) =>
    ids.has(candidate.id)
  )
  if (member !== undefined && (!member.alive || member.hp <= 0)) {
    return true
  }

  const combatant = snapshot.combat?.combatants.find(
    (candidate) =>
      ids.has(candidate.id) ||
      (candidate.characterId !== undefined && ids.has(candidate.characterId))
  )
  return (
    combatant !== undefined &&
    (combatant.hp.current <= 0 || combatant.conditions.includes('dead'))
  )
}

function describeEngineFailure(error: unknown): string {
  if (error instanceof Error) {
    const message = error.message.trim()
    if (message.length > 0 && message.length <= 500) {
      return message
    }
  }
  return 'The rules engine rejected this action.'
}

function formatIssues(context: string, error: ZodError): string {
  const issue = error.issues[0]
  if (issue === undefined) {
    return `${context}.`
  }

  const path = issue.path.length > 0 ? issue.path.join('.') : '<root>'
  return `${context}: ${path}: ${issue.message}.`
}
