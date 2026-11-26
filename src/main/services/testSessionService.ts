import { randomUUID } from 'node:crypto'

import { combatExperienceFor } from '@content/encounters'
import { findMerchant } from '@content/merchants'
import {
  buildCombatResult,
  CombatResultError,
  resolveCombatOutcome
} from '@core/combatResult'
import { reduceGameIntent } from '@core/engine'
import { currencyToCp } from '@core/startingLoadout'
import {
  buyUnitPrice,
  createAuthoredMerchantRuntime,
  sellUnitPrice
} from '@core/trade'
import type { Rng } from '@core/rng'
import { GameIntentSchema, GameSnapshotSchema } from '@shared/contracts'
import type { GameIntent, GameSnapshot } from '@shared/contracts'
import type { ServerIntent } from '@shared/director'
import { isFeatureEnabled } from '@shared/features'
import type { CombatOutcome } from '@shared/phase6'
import {
  DEFAULT_POLYGON_SCENARIO_ID,
  isPolygonScenarioId,
  type PolygonCloseResult,
  type PolygonStartRequest
} from '@shared/polygon'
import {
  TEST_MERCHANTS,
  TEST_SCENARIOS,
  TestSessionIdSchema,
  type TestDispatchRequest,
  type TestMerchantId,
  type TestScenarioId,
  type TestSessionRef,
  type TestSessionState,
  type TestStartCombatRequest,
  type TestStartTradeRequest,
  type TestTradePreview
} from '@shared/testHarness'

/**
 * One in-memory sandbox for Settings → «Тестирование» (freeze §5.2).
 *
 * The service depends on a snapshot source only: there is no `Storage`,
 * `GameService.dispatch`, journal/NPC repository or AI provider in its
 * constructor, so a sandbox turn cannot write the real save or call the
 * director. It clones the current snapshot, applies the same pure reducer as
 * production, and keeps the result in this instance until reset/close.
 */

export interface TestSessionSnapshotSource {
  getSnapshot(): Promise<GameSnapshot>
}

export interface TestSessionServiceOptions {
  /** Main reads the compile-time flag; tests may inject an explicit value. */
  enabled?: boolean
  /** Injected for deterministic combat in tests. Defaults to Math.random. */
  rng?: Rng
  /** Injected for deterministic preview timestamps/trade ids in tests. */
  now?: () => Date
  newId?: () => string
  sessionIdFactory?: () => string
}

export type TestSessionErrorCode =
  | 'test-tools-disabled'
  | 'session-active'
  | 'stale-session'
  | 'polygon-closed'
  | 'unknown-scenario'
  | 'unknown-merchant'
  | 'real-combat-active'
  | 'invalid-intent'
  | 'trade-preview-only'
  | 'intent-rejected'
  | 'invalid-state'

export class TestSessionError extends Error {
  readonly code: TestSessionErrorCode

  constructor(code: TestSessionErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'TestSessionError'
    this.code = code
  }
}

interface SandboxSession {
  id: string
  /** `polygon` sessions are reachable from a release build; `test` ones are not. */
  origin: 'test' | 'polygon'
  kind: 'combat' | 'trade'
  scenarioId: TestScenarioId | null
  merchantId: TestMerchantId | null
  snapshot: GameSnapshot
  tradePreview: TestTradePreview | null
  dirty: boolean
}

/** Only these intents may move a sandbox forward. Everything else is rejected. */
const TEST_COMBAT_INTENT_TYPES: ReadonlySet<GameIntent['type']> = new Set([
  'combat.begin',
  'combat.move',
  'combat.attack',
  'combat.next-turn',
  'combat.end',
  'spell.cast',
  'dice.roll'
])

function idleState(enabled: boolean): TestSessionState {
  return {
    enabled,
    status: 'idle',
    sessionId: null,
    kind: null,
    scenarioId: null,
    merchantId: null,
    dirty: false,
    snapshot: null,
    combat: null,
    tradePreview: null
  }
}

function describeEngineFailure(error: unknown): string {
  if (error instanceof Error) {
    const message = error.message.replace(/\s+/g, ' ').trim()
    if (message.length > 0 && message.length <= 300) {
      return message
    }
  }
  return 'Движок отклонил действие в тестовой песочнице.'
}

export class TestSessionService {
  private readonly source: TestSessionSnapshotSource
  private readonly enabled: boolean
  private readonly rng: Rng
  private readonly now: () => Date
  private readonly newId: () => string
  private readonly sessionIdFactory: () => string
  private session: SandboxSession | null = null
  private queue: Promise<void> = Promise.resolve()

  constructor(
    source: TestSessionSnapshotSource,
    options: TestSessionServiceOptions = {}
  ) {
    this.source = source
    this.enabled = options.enabled ?? isFeatureEnabled('testTools')
    this.rng = options.rng ?? Math.random
    this.now = options.now ?? (() => new Date())
    this.newId = options.newId ?? randomUUID
    this.sessionIdFactory =
      options.sessionIdFactory ?? (() => `test-${this.newId()}`)
  }

  /** `true` only for dev/QA builds; release builds never register the IPC. */
  isEnabled(): boolean {
    return this.enabled
  }

  async startCombat(request: TestStartCombatRequest): Promise<TestSessionState> {
    this.assertEnabled()
    return this.enqueue(async () => {
      this.assertNoSession()

      const scenario = TEST_SCENARIOS.find((candidate) => candidate.id === request.scenarioId)
      if (scenario === undefined) {
        throw new TestSessionError('unknown-scenario', 'Неизвестный тестовый сценарий.')
      }

      const base = await this.buildSandboxSnapshot()
      const snapshot = this.applyIntent(base, {
        type: 'combat.start',
        encounterId: scenario.encounterId,
        // Test-only internal source id: the sandbox is not the AI route.
        sourceDirectiveId: `turn-test-${scenario.id}:0`
      })

      this.session = {
        id: base.sessionId,
        origin: 'test',
        kind: 'combat',
        scenarioId: scenario.id,
        merchantId: null,
        snapshot,
        tradePreview: null,
        dirty: false
      }
      return this.state()
    })
  }

  /**
   * Release-safe demo combat on a clone of the selected hero. It shares the
   * exact sandbox snapshot builder with Settings → «Тестирование», but does not
   * require the compile-time `testTools` flag and never exposes a `test:*`
   * channel. A repeated start replaces the previous Polygon session; a live
   * real combat rejects the start with `real-combat-active`.
   */
  async startPolygonCombat(
    request: PolygonStartRequest = {}
  ): Promise<TestSessionState> {
    return this.enqueue(async () => {
      const scenarioId = request.scenarioId ?? DEFAULT_POLYGON_SCENARIO_ID
      if (!isPolygonScenarioId(scenarioId)) {
        throw new TestSessionError(
          'unknown-scenario',
          'Неизвестный сценарий полигона.'
        )
      }

      const scenario = TEST_SCENARIOS.find(
        (candidate) => candidate.id === scenarioId
      )
      if (scenario === undefined) {
        throw new TestSessionError(
          'unknown-scenario',
          'Неизвестный сценарий полигона.'
        )
      }

      const base = await this.buildSandboxSnapshot()
      const snapshot = this.applyIntent(base, {
        type: 'combat.start',
        encounterId: scenario.encounterId,
        // Test-only internal source id: the Polygon is not the AI route.
        sourceDirectiveId: `turn-polygon-${scenario.id}:0`
      })

      // One session per service: a successful start replaces a previous
      // Polygon or Settings sandbox without touching the real snapshot.
      this.session = {
        id: base.sessionId,
        origin: 'polygon',
        kind: 'combat',
        scenarioId: scenario.id,
        merchantId: null,
        snapshot,
        tradePreview: null,
        dirty: false
      }
      return this.state()
    })
  }

  /**
   * Applies an allowlisted combat intent to the active Polygon clone. There is
   * no renderer session id: the Polygon route owns the single session, and a
   * closed/foreign sandbox is a typed `polygon-closed` failure.
   */
  async polygonDispatch(intent: GameIntent): Promise<TestSessionState> {
    return this.enqueue(() => {
      const session = this.session
      if (session === null || session.origin !== 'polygon') {
        throw new TestSessionError(
          'polygon-closed',
          'Полигон не открыт. Начните демо-бой заново.'
        )
      }

      const parsed = GameIntentSchema.safeParse(intent)
      if (!parsed.success) {
        throw new TestSessionError('invalid-intent', 'Некорректный интент полигона.')
      }
      if (!TEST_COMBAT_INTENT_TYPES.has(parsed.data.type)) {
        throw new TestSessionError(
          'invalid-intent',
          'Этот интент недоступен на полигоне.'
        )
      }

      session.snapshot = this.applyIntent(session.snapshot, parsed.data)
      session.dirty = true
      return this.state()
    })
  }

  /**
   * Idempotent close. It only discards a Polygon session; a Settings sandbox
   * opened in the same dev build is left alone.
   */
  async polygonClose(): Promise<PolygonCloseResult> {
    return this.enqueue(() => {
      if (this.session?.origin === 'polygon') {
        this.session = null
      }
      return { closed: true }
    })
  }

  /**
   * Preview-only trade: the sandbox stays a clone with `trade: null`, and the
   * returned view is built from authored content/pricing. No quote, commit or
   * ledger write exists in V0 (freeze §5.2, V0 plan 7.1).
   */
  async startTrade(request: TestStartTradeRequest): Promise<TestSessionState> {
    this.assertEnabled()
    return this.enqueue(async () => {
      this.assertNoSession()

      const definition = findMerchant(request.merchantId)
      if (definition === undefined) {
        throw new TestSessionError('unknown-merchant', 'Неизвестный тестовый торговец.')
      }

      const base = await this.buildSandboxSnapshot()
      const preview = this.buildTradePreview(base, request.merchantId)
      if (preview === null) {
        throw new TestSessionError('unknown-merchant', 'Неизвестный тестовый торговец.')
      }

      this.session = {
        id: base.sessionId,
        origin: 'test',
        kind: 'trade',
        scenarioId: null,
        merchantId: request.merchantId,
        snapshot: base,
        tradePreview: preview,
        dirty: false
      }
      return this.state()
    })
  }

  /**
   * Applies an allowlisted combat intent to the sandbox. A stale/unknown
   * session id never revives the sandbox; a rejection leaves it unchanged.
   */
  async dispatch(request: TestDispatchRequest): Promise<TestSessionState> {
    this.assertEnabled()
    return this.enqueue(() => {
      const session = this.requireSession(request.sessionId)
      if (session.kind === 'trade') {
        throw new TestSessionError(
          'trade-preview-only',
          'Тестовая торговля доступна только в режиме предпросмотра.'
        )
      }

      const parsed = GameIntentSchema.safeParse(request.intent)
      if (!parsed.success) {
        throw new TestSessionError('invalid-intent', 'Некорректный тестовый интент.')
      }
      if (!TEST_COMBAT_INTENT_TYPES.has(parsed.data.type)) {
        throw new TestSessionError(
          'invalid-intent',
          'Этот интент недоступен в тестовой песочнице.'
        )
      }

      session.snapshot = this.applyIntent(session.snapshot, parsed.data)
      session.dirty = true
      return this.state()
    })
  }

  /**
   * Idempotent reset. Calling it with no active session, or repeating the call
   * after a reset, returns the idle state instead of throwing. A live session
   * addressed by a different id is rejected as stale.
   */
  async reset(request: TestSessionRef = {}): Promise<TestSessionState> {
    this.assertEnabled()
    return this.enqueue(() => {
      if (this.session === null) {
        return idleState(this.enabled)
      }
      if (request.sessionId !== undefined && request.sessionId !== this.session.id) {
        throw new TestSessionError(
          'stale-session',
          'Тестовая сессия устарела. Откройте сцену заново.'
        )
      }
      this.session = null
      return idleState(this.enabled)
    })
  }

  /** Settings-only close is a discard, identical to reset but explicit. */
  async close(request: TestSessionRef = {}): Promise<TestSessionState> {
    return this.reset(request)
  }

  private assertEnabled(): void {
    if (!this.enabled) {
      throw new TestSessionError(
        'test-tools-disabled',
        'Тестовые инструменты отключены в этой сборке.'
      )
    }
  }

  private assertNoSession(): void {
    if (this.session !== null) {
      throw new TestSessionError(
        'session-active',
        'Тестовая песочница уже открыта. Сначала сбросьте текущую сцену.'
      )
    }
  }

  private requireSession(sessionId: string): SandboxSession {
    if (this.session === null || this.session.id !== sessionId) {
      throw new TestSessionError(
        'stale-session',
        'Тестовая сессия устарела. Откройте сцену заново.'
      )
    }
    return this.session
  }

  /**
   * `structuredClone` of the authoritative snapshot with an isolated id and
   * empty memory/ledger. No repository or AI object is reachable from here.
   */
  private async buildSandboxSnapshot(): Promise<GameSnapshot> {
    const authoritative = await this.source.getSnapshot()

    if (authoritative.combat !== null && authoritative.combat.status !== 'ended') {
      throw new TestSessionError(
        'real-combat-active',
        'Сначала завершите текущий бой: песочница не запускается поверх реального боя.'
      )
    }

    const sessionId = TestSessionIdSchema.parse(this.sessionIdFactory())
    const clone = structuredClone(authoritative)
    return GameSnapshotSchema.parse({
      ...clone,
      sessionId,
      combat: null,
      trade: null,
      journal: [],
      npcs: [],
      diceHistory: []
    })
  }

  private applyIntent(
    snapshot: GameSnapshot,
    intent: GameIntent | ServerIntent
  ): GameSnapshot {
    let reduced: GameSnapshot
    try {
      reduced = reduceGameIntent(snapshot, intent, this.rng)
    } catch (error: unknown) {
      throw new TestSessionError('intent-rejected', describeEngineFailure(error), {
        cause: error
      })
    }

    // The game host builds the single `CombatResult` for an ended combat. The
    // sandbox must do the same, otherwise the test CombatWindow has no result
    // card to render. A stored result is never rebuilt, so repeated
    // `combat.end` dispatches stay idempotent by `resultId`.
    reduced = this.ensureCombatResult(
      reduced,
      intent.type === 'combat.end' ? intent.outcome : undefined
    )

    const parsed = GameSnapshotSchema.safeParse({
      ...reduced,
      revision: snapshot.revision + 1
    })
    if (!parsed.success) {
      throw new TestSessionError(
        'invalid-state',
        'Песочница вернула некорректное состояние. Действие отменено.',
        { cause: parsed.error }
      )
    }
    return parsed.data
  }

  /** Builds `combat.result` once for an ended sandbox fight. */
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
      // The sandbox renders terminal outcomes too, but it owns no storage and
      // no death port, so nothing outside the clone can die.
      const resolved = resolveCombatOutcome(combat, outcome)
      const v0Only = resolved !== 'character-death' && resolved !== 'tpk'
      const result = buildCombatResult({
        combat,
        before: combat.beforeCombatants ?? combat.combatants,
        v0Only,
        ...(outcome === undefined ? {} : { outcome }),
        // The sandbox shows potential XP on the result card but never awards
        // it: no sheet write, storage, or chat exists in this service.
        xp: resolved === 'victory' ? combatExperienceFor(combat) : 0
      })
      return { ...snapshot, combat: { ...combat, result } }
    } catch (error: unknown) {
      if (error instanceof CombatResultError) {
        throw new TestSessionError(
          'invalid-state',
          `Не удалось построить итог тестового боя: ${error.message}`,
          { cause: error }
        )
      }
      throw error
    }
  }

  private buildTradePreview(
    snapshot: GameSnapshot,
    merchantId: TestMerchantId
  ): TestTradePreview | null {
    const definition = findMerchant(merchantId)
    if (definition === undefined) {
      return null
    }

    const runtime = createAuthoredMerchantRuntime(definition, { now: this.now() })
    const goods = definition.goods.map((good) => {
      const stock = runtime.state.stock.find((line) => line.itemId === good.id)
      return {
        itemId: good.id,
        name: good.name,
        qty: stock?.qty ?? 0,
        buyUnitCp: buyUnitPrice(good, runtime.state, runtime.pricing),
        sellUnitCp: sellUnitPrice(good, runtime.state, runtime.pricing),
        rarity: good.rarity
      }
    })

    return {
      merchantId: definition.id,
      name: definition.name,
      shopName: definition.shopName,
      greeting: definition.greeting,
      qualityTier: definition.qualityTier,
      walletCp: currencyToCp(snapshot.character.currency),
      goods,
      engineReady: false
    }
  }

  private state(): TestSessionState {
    if (this.session === null) {
      return idleState(this.enabled)
    }

    const snapshot = structuredClone(this.session.snapshot)
    return {
      enabled: this.enabled,
      status: 'ready',
      sessionId: this.session.id,
      kind: this.session.kind,
      scenarioId: this.session.scenarioId,
      merchantId: this.session.merchantId,
      dirty: this.session.dirty,
      snapshot,
      combat: snapshot.combat === null ? null : structuredClone(snapshot.combat),
      tradePreview:
        this.session.tradePreview === null
          ? null
          : structuredClone(this.session.tradePreview)
    }
  }

  /** Runs sandbox operations one at a time, like `GameService`. */
  private enqueue<T>(task: () => T | Promise<T>): Promise<T> {
    const run = this.queue.then(task, task)
    this.queue = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }
}

/** Fixed allowlist export keeps UI labels and main validation in one place. */
export { TEST_MERCHANTS, TEST_SCENARIOS }
