import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import {
  AiConnectionTestSchema,
  AiNarrationResponseSchema,
  AiSettingsSchema,
  DirectorTurnRequestSchema,
  GameIntentSchema,
  GameSnapshotSchema,
  type AiConnectionTest,
  type AiNarrationRequest,
  type AiNarrationResponse,
  type AiSettings,
  type CharacterBuildInput,
  type GameIntent,
  type GameSnapshot
} from '../shared/contracts'
import {
  CHAT_LOAD_DEFAULT_LIMIT,
  ChatAppendRequestSchema,
  ChatIpcError,
  ChatLoadRequestSchema,
  ChatMessageListSchema,
  ChatPageRequestSchema,
  ChatRecapRequestSchema,
  type ChatAppendRequest,
  type ChatIpcErrorCode
} from '../shared/chat'
import {
  ChatMessageSchema,
  WorldConfigDraftSchema,
  WorldRecapSchema,
  type ChatMessage,
  type HeroCreateInput,
  type HeroId,
  type WorldConfigDraft,
  type WorldId,
  type WorldRecap
} from '../shared/world'
import {
  MapPackSummarySchema,
  MapSummarySchema,
  MapTravelRequestSchema,
  MapTravelResultSchema,
  MapViewRequestSchema,
  MapViewSchema,
  type MapPackSummary,
  type MapSummary,
  type MapTravelResult,
  type MapView
} from '../shared/map'
import { mapPacks } from '../content/mapPacks'
import { bundledMapTemplates } from '../content/mapTemplates'
import {
  DeleteResultSchema,
  HeroActiveResponseSchema,
  HeroCardListSchema,
  HeroCardSchema,
  HeroTargetRequestSchema,
  WorldIdRequestSchema,
  WorldListRequestSchema,
  WorldOverviewResponseSchema,
  WorldSummaryListSchema,
  WorldsHeroesIpcError,
  type DeleteResultView,
  type HeroCardView,
  type WorldOverviewView,
  type WorldsHeroesIpcErrorCode
} from '../shared/worldManagement'
import {
  HeroCreateRequestSchema,
  SuccessorCreateRequestSchema
} from '../shared/heroCreation'
import {
  WorldCreateRequestSchema,
  WorldCreateResultSchema,
  WorldIpcError,
  WorldPreviewRequestSchema,
  WorldPreviewSchema,
  WorldSummarySchema,
  type WorldCreateResult,
  type WorldIpcErrorCode,
  type WorldPreview,
  type WorldSummaryView
} from '../shared/worldIpc'
import {
  LoadHeroSessionRequestSchema,
  LoadHeroSessionResultSchema,
  StartHeroRequestSchema,
  StartHeroResultSchema,
  NewGameIpcError,
  type NewGameIpcErrorCode,
  type LoadHeroSessionResult,
  type StartHeroResult
} from '../shared/newGame'
import {
  DirectorConfirmRequestSchema,
  DirectorConfirmResponseSchema
} from '../shared/ai'
import {
  SuccessorStateRequestSchema,
  SuccessorStateSchema,
  type SuccessorStateView
} from '../shared/successor'
import {
  SessionStatusRequestSchema,
  SessionStatusSchema,
  emptySessionStatus,
  type SessionStatusView
} from '../shared/sessionStatus'
import {
  AiModelListResultSchema,
  type AiModelListResult
} from '../shared/models'
import { isFeatureEnabled } from '../shared/features'
import { IpcChannels, type IpcChannel } from '../shared/ipc'
import {
  TestDispatchRequestSchema,
  TestSessionRefSchema,
  TestSessionStateSchema,
  TestStartCombatRequestSchema,
  TestStartTradeRequestSchema,
  type TestDispatchRequest,
  type TestSessionRef,
  type TestSessionState,
  type TestStartCombatRequest,
  type TestStartTradeRequest
} from '../shared/testHarness'
import {
  PolygonCloseResultSchema,
  PolygonDispatchRequestSchema,
  PolygonIpcError,
  PolygonStartRequestSchema,
  type PolygonCloseResult,
  type PolygonIpcErrorCode,
  type PolygonStartRequest
} from '../shared/polygon'
import {
  createDirectorTurnRoute,
  toDirectorConfirmResponse,
  type DirectorConfirmServicePort,
  type DirectorTurnServicePort
} from './aiDirector/directorIpcAdapter'
import { buildDirectorTurnContext } from './aiDirector/directorTurnContext'
import {
  ChatServiceError,
  type ChatServiceErrorCode
} from './services/chatService'
import {
  CampaignServiceError,
  type CampaignServiceErrorCode
} from './services/campaignService'
import {
  HeroServiceError,
  type HeroServiceErrorCode
} from './services/heroService'
import {
  NewGameServiceError,
  type NewGameServiceErrorCode
} from './services/newGameService'
import {
  DeathServiceError,
  type DeathServiceErrorCode
} from './services/deathService'
import {
  HardcoreEndingServiceError,
  type HardcoreEndingServiceErrorCode
} from './services/hardcoreEndingService'
import {
  SuccessorServiceError,
  type SuccessorInput,
  type SuccessorServiceErrorCode
} from './services/successorService'
import { compileWorldDraftPreview } from './ai/worldPreview'
import {
  TestSessionError,
  type TestSessionErrorCode
} from './services/testSessionService'

/**
 * Service boundaries owned by Group 1C. The IPC layer depends only on these
 * structural interfaces; it never contains game, storage, or provider logic.
 */
export interface GameService {
  getSnapshot(): Promise<GameSnapshot>
  dispatch(intent: GameIntent): Promise<GameSnapshot>
}

/**
 * New-game boundary: build + world -> persisted and loaded v3 session. The
 * service is `unknown`-returning at the IPC edge, so the route revalidates the
 * snapshot before it can cross the bridge.
 */
export interface NewGameServicePort {
  startHeroSession(worldId: WorldId, build: CharacterBuildInput): Promise<unknown>
  /** Continues an existing hero from its latest persisted v3 snapshot. */
  loadHeroSession?(worldId: WorldId, heroId: HeroId): Promise<unknown>
}

export interface SettingsService {
  getSettings(): Promise<AiSettings>
  saveSettings(settings: AiSettings): Promise<AiSettings>
  hasApiKey(): Promise<boolean>
  setApiKey(key: string): Promise<void>
  importOpenCodeKey(): Promise<void>
}

export interface AiService {
  testConnection(): Promise<AiConnectionTest>
  narrate(request: AiNarrationRequest): Promise<AiNarrationResponse>
  /** Settings-only discovery; optional so chat-only test doubles stay valid. */
  listModels?(): Promise<AiModelListResult>
}

/**
 * World chat boundary. The IPC layer never chooses a world: every call is
 * scoped by `ActiveWorldServicePort` in main. These signatures intentionally
 * mirror `ChatService` without importing storage types.
 */
export interface ChatServicePort {
  latest(worldId: WorldId, limit?: number): Promise<ChatMessage[]>
  append(worldId: WorldId, input: ChatAppendRequest): Promise<ChatMessage>
  page(
    worldId: WorldId,
    options?: { beforeSeq?: number; limit?: number }
  ): Promise<ChatMessage[]>
  getRecap(worldId: WorldId): Promise<WorldRecap | null>
}

/** Player-safe map boundary; main resolves the active world. */
export interface MapServicePort {
  summaries(worldId: WorldId): MapSummary[]
  playerView(worldId: WorldId, mapId: string): MapView
  travelTo(worldId: WorldId, mapId: string, nodeId: string): MapTravelResult
}

/** Optional AI map context; returns a compact brief or null when no map exists. */
export interface MapContextServicePort {
  brief(worldId: WorldId): { text: string } | null
}

/** Minimal active-world source; `CampaignService.getActiveWorld()` fits it. */
export interface ActiveWorldServicePort {
  getActiveWorld(): Promise<{ id: WorldId } | null>
}

/**
 * Structural creation boundary. The return type is intentionally loose: the
 * IPC layer validates `world` against `WorldSummarySchema` before it crosses
 * the bridge, so a service cannot leak config/seed through this channel.
 */
export interface WorldCreationServicePort {
  createWorld(
    input: WorldConfigDraft,
    options?: { activate?: boolean; mapTemplateId?: string }
  ): Promise<{ world: unknown }>
}

/**
 * World registry/switcher boundary (W3.1). Every method is intentionally
 * `unknown`-returning: the IPC layer revalidates the public projection before
 * it crosses the bridge, so a service cannot leak config or a seed.
 */
export interface WorldManagementServicePort {
  listWorlds(): Promise<unknown>
  switchWorld(worldId: WorldId): Promise<unknown>
  getOverview(worldId: WorldId): Promise<unknown>
  archiveWorld(worldId: WorldId): Promise<unknown>
  unarchiveWorld(worldId: WorldId): Promise<unknown>
  deleteWorld(worldId: WorldId): Promise<unknown>
}

/** Hero selection boundary for one world (W3.1), plus W3.2 draft creation. */
export interface HeroManagementServicePort {
  listHeroes(worldId: WorldId): Promise<unknown>
  createHero(worldId: WorldId, input: HeroCreateInput): Promise<unknown>
  switchActiveHero(worldId: WorldId, heroId: HeroId): Promise<unknown>
  archiveHero(worldId: WorldId, heroId: HeroId): Promise<unknown>
  getActiveHero(worldId: WorldId): Promise<unknown | null>
  deleteHero(worldId: WorldId, heroId: HeroId): Promise<unknown>
}

/**
 * Successor lifecycle boundary (W3.2). The port is deliberately `unknown`:
 * `DeathService.confirmSuccessor` returns the confirmation envelope and this
 * layer exposes only the successor card after revalidation.
 */
export interface SuccessorLifecycleServicePort {
  confirmSuccessor(
    worldId: WorldId,
    predecessorHeroId: HeroId,
    input: SuccessorInput
  ): Promise<unknown>
  /** Renderer-safe availability for the active world (W6.3). */
  getSuccessorState?(worldId: WorldId): Promise<unknown>
}

/**
 * Hardcore final boundary (W8). The renderer only asks main to finalize the
 * active world and receives the refreshed lifecycle projection.
 */
export interface HardcoreEndingServicePort {
  finalize(worldId: WorldId): Promise<unknown>
  getSessionStatus(worldId: WorldId): Promise<unknown>
}

/**
 * Company boundary reserved for the W3.2 hero-create/company card. Passing it
 * now keeps the IPC dependency graph complete without adding a channel that
 * could write a company from the renderer.
 */
export interface CompanyServicePort {
  getCompany(worldId: WorldId, heroId: HeroId): Promise<unknown>
}

/** CampaignService fits this; chat-only test doubles may omit the W3.1 calls. */
export type CampaignServicePort = ActiveWorldServicePort &
  Partial<WorldCreationServicePort> &
  Partial<WorldManagementServicePort>

export type IpcRegistrar = Pick<IpcMain, 'handle'>

/**
 * Structural sandbox boundary. IPC depends only on these methods, so the test
 * harness cannot reach storage, `GameService.dispatch` or the AI service.
 */
export interface TestSessionServicePort {
  startCombat(request: TestStartCombatRequest): Promise<TestSessionState>
  startTrade(request: TestStartTradeRequest): Promise<TestSessionState>
  dispatch(request: TestDispatchRequest): Promise<TestSessionState>
  reset(request?: TestSessionRef): Promise<TestSessionState>
  close(request?: TestSessionRef): Promise<TestSessionState>
}

/**
 * Release-safe Polygon boundary. It is implemented by `TestSessionService`,
 * but registered independently of `testToolsEnabled`; the service never
 * reaches storage, `GameService.dispatch` or the AI provider.
 */
export interface PolygonSessionServicePort {
  startPolygonCombat(request?: PolygonStartRequest): Promise<TestSessionState>
  polygonDispatch(intent: GameIntent): Promise<TestSessionState>
  polygonClose(): Promise<PolygonCloseResult>
}

export interface IpcHandlerDependencies {
  ipc: IpcRegistrar
  gameService: GameService
  settingsService: SettingsService
  aiService: AiService
  /**
   * Optional director service. When main has a raw-envelope provider and a
   * confirm route, this replaces the legacy narration-only path. Receipts stay
   * in main; the renderer receives only the narration plus a safe card.
   */
  directorService?: DirectorTurnServicePort & Partial<DirectorConfirmServicePort>
  /**
   * World-scoped chat. Registered only when both the chat service and the
   * active-world source are present; production always passes both.
   */
  chatService?: ChatServicePort
  campaignService?: CampaignServicePort
  /** Active-world map list/projection; optional in older test harnesses. */
  mapService?: MapServicePort
  /** Active-world AI map brief; optional in older test harnesses. */
  mapContextService?: MapContextServicePort
  /** Hero selection for the switcher screen; absent in chat-only tests. */
  heroService?: HeroManagementServicePort
  /** New-game flow (`game:start-hero`); absent in older test harnesses. */
  newGameService?: NewGameServicePort
  /** Successor creation through the W6.1 death lifecycle; optional in tests. */
  deathService?: SuccessorLifecycleServicePort
  /** Hardcore epilogue/archive final; optional in older test harnesses. */
  hardcoreEndingService?: HardcoreEndingServicePort
  /** Company reads for W3.2; W3.1 channels never write a company. */
  companyService?: CompanyServicePort
  /** Registered only when `testToolsEnabled` is true. */
  testSessionService?: TestSessionServicePort
  /** Always registered when present, including release builds. */
  polygonService?: PolygonSessionServicePort
  /**
   * Compile-time flag override for tests/QA builds. Production omits it and
   * reads `FEATURE_FLAGS.testTools`.
   */
  testToolsEnabled?: boolean
  getVersion: () => string
}

interface HandlerPolicy {
  fallbackMessage: string
  exposeServiceError: boolean
}

const ApiKeySchema = z
  .string({
    required_error: 'API-ключ обязателен.',
    invalid_type_error: 'API-ключ должен быть строкой.'
  })
  .trim()
  .min(1, 'API-ключ не может быть пустым.')
  .max(4096, 'API-ключ слишком длинный.')

/** Channels that must receive no payload at all, not even `{}`. */
const NoArgumentsSchema = z.tuple([])

function policy(fallbackMessage: string, exposeServiceError = false): HandlerPolicy {
  return { fallbackMessage, exposeServiceError }
}

function formatValidationError(error: z.ZodError): string {
  if (error.issues.length === 0) {
    return 'Некорректные данные.'
  }

  const details = error.issues
    .slice(0, 3)
    .map((issue) => {
      const path = issue.path.join('.')
      return path.length > 0 ? `${path}: ${issue.message}` : issue.message
    })
    .join('; ')

  return `Некорректные данные — ${details}`
}

/**
 * Service errors are logged in main only. The renderer receives a short,
 * single-line message without a stack trace. Group 1C services deliberately
 * produce secret-free messages; the API-key channel still uses the fallback.
 */
function describeFailure(error: unknown, handlerPolicy: HandlerPolicy): string {
  if (error instanceof z.ZodError) {
    return formatValidationError(error)
  }

  if (handlerPolicy.exposeServiceError && error instanceof Error) {
    const message = error.message.replace(/\s+/g, ' ').trim()
    if (message.length > 0 && message.length <= 300) {
      return message
    }
  }

  return handlerPolicy.fallbackMessage
}

function logFailure(channel: IpcChannel, error: unknown): void {
  if (error instanceof z.ZodError) {
    console.warn(`[ipc] ${channel}: отклонены входные данные`)
    return
  }

  // The key channels never log error details: a storage/import error must not
  // risk echoing the secret into the console.
  if (channel === IpcChannels.aiSetApiKey || channel === IpcChannels.aiImportOpenCodeKey) {
    console.error(`[ipc] ${channel}: операция завершилась ошибкой`)
    return
  }

  console.error(`[ipc] ${channel}:`, error)
}

/**
 * Chat failures are typed at the main boundary. Messages come from
 * `ChatService` (already secret-free) or from request validation only; raw
 * storage/provider errors never reach the renderer or the console.
 */
const CHAT_SERVICE_ERROR_CODES: Record<ChatServiceErrorCode, ChatIpcErrorCode> = {
  'invalid-world-id': 'chat-state-invalid',
  'invalid-chat-input': 'invalid-chat-input',
  'invalid-chat-seq': 'invalid-chat-input',
  'invalid-recap-input': 'invalid-chat-input',
  'recap-out-of-range': 'invalid-chat-input',
  'recap-conflict': 'chat-conflict',
  'world-not-found': 'world-not-found',
  'world-archived': 'world-archived',
  'world-ending': 'world-ending',
  'world-ended': 'world-ended',
  'world-not-ending': 'chat-state-invalid',
  'chat-conflict': 'chat-conflict',
  'chat-state-invalid': 'chat-state-invalid',
  'storage-failed': 'storage-failed'
}

function toChatIpcError(error: unknown): ChatIpcError {
  if (error instanceof ChatIpcError) {
    return error
  }
  if (error instanceof ChatServiceError) {
    return new ChatIpcError(CHAT_SERVICE_ERROR_CODES[error.code], error.message, {
      cause: error
    })
  }
  if (error instanceof z.ZodError) {
    return new ChatIpcError('invalid-chat-input', formatValidationError(error), {
      cause: error
    })
  }
  return new ChatIpcError('chat-failed', 'Не удалось выполнить операцию с чатом.', {
    cause: error
  })
}

/** Log only the channel and typed code: never bodies, SQL, payloads or secrets. */
function logChatFailure(channel: IpcChannel, error: ChatIpcError): void {
  console.error(`[ipc] ${channel}: ${error.code}`)
}

function registerChatHandler<TResult>(
  ipc: IpcRegistrar,
  channel: IpcChannel,
  handler: (...args: unknown[]) => TResult | Promise<TResult>
): void {
  ipc.handle(channel, async (_event: IpcMainInvokeEvent, ...args: unknown[]): Promise<TResult> => {
    try {
      return await handler(...args)
    } catch (error) {
      const failure = toChatIpcError(error)
      logChatFailure(channel, failure)
      throw failure
    }
  })
}

function assertChatMessages(value: unknown, worldId: WorldId): ChatMessage[] {
  const parsed = ChatMessageListSchema.safeParse(value)
  if (!parsed.success) {
    throw new ChatIpcError(
      'invalid-chat-response',
      'Сервис чата вернул некорректную историю.'
    )
  }
  if (parsed.data.some((message) => message.worldId !== worldId)) {
    throw new ChatIpcError(
      'chat-state-invalid',
      'Сервис чата вернул сообщение другого мира.'
    )
  }
  return parsed.data
}

function assertChatMessage(value: unknown, worldId: WorldId): ChatMessage {
  const parsed = ChatMessageSchema.safeParse(value)
  if (!parsed.success) {
    throw new ChatIpcError(
      'invalid-chat-response',
      'Сервис чата вернул некорректное сообщение.'
    )
  }
  if (parsed.data.worldId !== worldId) {
    throw new ChatIpcError(
      'chat-state-invalid',
      'Сервис чата вернул сообщение другого мира.'
    )
  }
  return parsed.data
}

function assertChatRecap(value: unknown, worldId: WorldId): WorldRecap {
  const parsed = WorldRecapSchema.safeParse(value)
  if (!parsed.success) {
    throw new ChatIpcError('invalid-chat-response', 'Сервис чата вернул некорректный пересказ.')
  }
  if (parsed.data.worldId !== worldId) {
    throw new ChatIpcError('chat-state-invalid', 'Сервис чата вернул пересказ другого мира.')
  }
  return parsed.data
}

async function resolveActiveWorldId(
  campaignService: ActiveWorldServicePort
): Promise<WorldId | null> {
  const active = await campaignService.getActiveWorld()
  return active === null ? null : active.id
}

function assertResponse<TOutput>(
  schema: z.ZodType<TOutput, z.ZodTypeDef, unknown>,
  value: unknown,
  label: string
): TOutput {
  const result = schema.safeParse(value)
  if (!result.success) {
    throw new Error(`Сервис вернул некорректные данные (${label}).`)
  }

  return result.data
}

function registerHandler<TResult>(
  ipc: IpcRegistrar,
  channel: IpcChannel,
  handlerPolicy: HandlerPolicy,
  handler: (...args: unknown[]) => TResult | Promise<TResult>
): void {
  ipc.handle(channel, async (_event: IpcMainInvokeEvent, ...args: unknown[]): Promise<TResult> => {
    try {
      return await handler(...args)
    } catch (error) {
      logFailure(channel, error)
      throw new Error(describeFailure(error, handlerPolicy))
    }
  })
}

function registerGameHandlers(ipc: IpcRegistrar, gameService: GameService): void {
  registerHandler(
    ipc,
    IpcChannels.gameGetSnapshot,
    policy('Не удалось загрузить состояние игры.', true),
    async () => {
      const snapshot = await gameService.getSnapshot()
      return assertResponse(GameSnapshotSchema, snapshot, 'снимок игры')
    }
  )

  registerHandler(
    ipc,
    IpcChannels.gameDispatch,
    policy('Не удалось применить действие.', true),
    async (intent) => {
      const parsedIntent = GameIntentSchema.parse(intent)
      const snapshot = await gameService.dispatch(parsedIntent)
      return assertResponse(GameSnapshotSchema, snapshot, 'снимок игры')
    }
  )
}

const NEW_GAME_ERROR_CODES: Record<
  NewGameServiceErrorCode,
  NewGameIpcErrorCode
> = {
  'invalid-world-id': 'invalid-new-game-input',
  'invalid-hero-id': 'invalid-new-game-input',
  'invalid-build': 'invalid-new-game-input',
  'world-not-found': 'world-not-found',
  'world-archived': 'world-archived',
  'world-ending': 'world-ending',
  'world-ended': 'world-ended',
  'hero-name-conflict': 'hero-name-conflict',
  'hero-not-found': 'hero-not-found',
  'hero-cross-world': 'hero-cross-world',
  'hero-unavailable': 'hero-unavailable',
  'session-not-found': 'session-not-found',
  'session-invalid': 'session-invalid',
  'session-failed': 'session-failed',
  'storage-failed': 'storage-failed'
}

function toNewGameIpcError(error: unknown): NewGameIpcError {
  if (error instanceof NewGameIpcError) {
    return error
  }
  if (error instanceof NewGameServiceError) {
    return new NewGameIpcError(
      NEW_GAME_ERROR_CODES[error.code],
      error.message,
      { cause: error }
    )
  }
  if (error instanceof HeroServiceError) {
    const mapped: NewGameIpcErrorCode =
      error.code === 'world-not-found'
        ? 'world-not-found'
        : error.code === 'world-archived'
          ? 'world-archived'
          : error.code === 'world-ending'
            ? 'world-ending'
            : error.code === 'world-ended'
              ? 'world-ended'
              : error.code === 'invalid-hero-input'
                ? 'invalid-new-game-input'
                : error.code === 'hero-unavailable' ||
                    error.code === 'hero-not-found'
                  ? 'hero-unavailable'
                  : error.code === 'storage-failed'
                    ? 'storage-failed'
                    : 'session-failed'
    return new NewGameIpcError(mapped, error.message, { cause: error })
  }
  if (error instanceof z.ZodError) {
    return new NewGameIpcError(
      'invalid-new-game-input',
      formatValidationError(error),
      { cause: error }
    )
  }
  return new NewGameIpcError(
    'session-failed',
    'Не удалось начать новую игру.',
    { cause: error }
  )
}

/** Log only the channel and typed code: never builds, sheets or seeds. */
function logNewGameFailure(channel: IpcChannel, error: NewGameIpcError): void {
  console.error(`[ipc] ${channel}: ${error.code}`)
}

function registerNewGameHandler(
  ipc: IpcRegistrar,
  channel: IpcChannel,
  handler: (...args: unknown[]) => unknown | Promise<unknown>
): void {
  ipc.handle(channel, async (_event: IpcMainInvokeEvent, ...args: unknown[]): Promise<unknown> => {
    try {
      return await handler(...args)
    } catch (error) {
      const failure = toNewGameIpcError(error)
      logNewGameFailure(channel, failure)
      throw failure
    }
  })
}

/**
 * `game:start-hero` route. The request is strict and the snapshot is proven to
 * be v3 and attributed to the requested world before it reaches the renderer.
 * The service is the only component that builds a sheet, creates a hero or
 * saves a snapshot.
 */
function registerNewGameHandlers(
  ipc: IpcRegistrar,
  newGameService: NewGameServicePort | undefined
): void {
  registerNewGameHandler(ipc, IpcChannels.gameStartHero, async (payload) => {
    const request = StartHeroRequestSchema.parse(payload)

    if (
      newGameService === undefined ||
      typeof newGameService.startHeroSession !== 'function'
    ) {
      throw new NewGameIpcError(
        'new-game-unavailable',
        'Новая игра недоступна в этом хосте.'
      )
    }

    const snapshot = assertResponse(
      GameSnapshotSchema,
      await newGameService.startHeroSession(request.worldId, request.build),
      'снимок новой игры'
    )

    if (
      snapshot.schemaVersion !== 3 ||
      snapshot.worldId !== request.worldId ||
      snapshot.world.id !== request.worldId ||
      snapshot.heroId === undefined
    ) {
      throw new NewGameIpcError(
        'invalid-new-game-response',
        'Хост вернул сессию другого мира или героя.'
      )
    }

    const result: StartHeroResult = { snapshot }
    return assertResponse(StartHeroResultSchema, result, 'новая игра')
  })

  registerNewGameHandler(ipc, IpcChannels.gameLoadHeroSession, async (payload) => {
    const request = LoadHeroSessionRequestSchema.parse(payload)

    if (
      newGameService === undefined ||
      typeof newGameService.loadHeroSession !== 'function'
    ) {
      throw new NewGameIpcError(
        'new-game-unavailable',
        'Продолжение героя недоступно в этом хосте.'
      )
    }

    const snapshot = assertResponse(
      GameSnapshotSchema,
      await newGameService.loadHeroSession(request.worldId, request.heroId),
      'сессия героя'
    )

    if (
      snapshot.schemaVersion !== 3 ||
      snapshot.worldId !== request.worldId ||
      snapshot.world.id !== request.worldId ||
      snapshot.heroId !== request.heroId
    ) {
      throw new NewGameIpcError(
        'invalid-new-game-response',
        'Хост вернул сессию другого мира или героя.'
      )
    }

    const result: LoadHeroSessionResult = { snapshot }
    return assertResponse(LoadHeroSessionResultSchema, result, 'сессия героя')
  })
}

function registerSettingsHandlers(
  ipc: IpcRegistrar,
  settingsService: SettingsService,
  aiService?: Pick<AiService, 'listModels'>
): void {
  registerHandler(
    ipc,
    IpcChannels.aiGetSettings,
    policy('Не удалось загрузить настройки AI.', true),
    async () => {
      const settings = await settingsService.getSettings()
      return assertResponse(AiSettingsSchema, settings, 'настройки AI')
    }
  )

  registerHandler(
    ipc,
    IpcChannels.aiSaveSettings,
    policy('Не удалось сохранить настройки AI.', true),
    async (settings) => {
      const parsedSettings = AiSettingsSchema.parse(settings)
      const savedSettings = await settingsService.saveSettings(parsedSettings)
      return assertResponse(AiSettingsSchema, savedSettings, 'настройки AI')
    }
  )

  registerHandler(
    ipc,
    IpcChannels.aiHasApiKey,
    policy('Не удалось проверить наличие API-ключа.', true),
    async () => assertResponse(z.boolean(), await settingsService.hasApiKey(), 'наличие ключа')
  )

  registerHandler(
    ipc,
    IpcChannels.aiSetApiKey,
    policy('Не удалось сохранить API-ключ.', true),
    async (key) => {
      const parsedKey = ApiKeySchema.parse(key)
      await settingsService.setApiKey(parsedKey)
    }
  )

  registerHandler(
    ipc,
    IpcChannels.aiImportOpenCodeKey,
    policy('Не удалось импортировать ключ из OpenCode.', true),
    async () => {
      await settingsService.importOpenCodeKey()
    }
  )

  /**
   * Model discovery. The saved provider configuration and key are resolved in
   * main; the renderer cannot aim this request at another endpoint. A host
   * without a catalogue returns `not-supported` instead of invented models.
   */
  registerHandler(
    ipc,
    IpcChannels.settingsListModels,
    policy('Не удалось получить список моделей AI.', true),
    async (...args: unknown[]) => {
      NoArgumentsSchema.parse(args)
      const listModels = aiService?.listModels
      if (listModels === undefined) {
        return {
          models: [],
          source: 'unavailable',
          code: 'not-supported'
        } satisfies AiModelListResult
      }

      return assertResponse(
        AiModelListResultSchema,
        await listModels.call(aiService),
        'список моделей'
      )
    }
  )
}

function registerAiHandlers(
  ipc: IpcRegistrar,
  gameService: GameService,
  aiService: AiService,
  directorService: (DirectorTurnServicePort & Partial<DirectorConfirmServicePort>) | undefined,
  mapContextService?: MapContextServicePort
): void {
  registerHandler(
    ipc,
    IpcChannels.aiTestConnection,
    policy('Не удалось проверить подключение к AI.', true),
    async () => {
      const result = await aiService.testConnection()
      return assertResponse(AiConnectionTestSchema, result, 'результат проверки подключения')
    }
  )

  /**
   * Renderer trust boundary: only `{ playerIntent, turnId? }` is accepted.
   * The scene, party, facts, allowlist and policy are built in main from the
   * authoritative snapshot; a compromised renderer cannot inject them.
   */
  registerHandler(
    ipc,
    IpcChannels.aiDirectorTurn,
    policy('Не удалось получить ответ AI.', true),
    async (request) => {
      const parsedRequest = DirectorTurnRequestSchema.parse(request)
      const snapshot = assertResponse(
        GameSnapshotSchema,
        await gameService.getSnapshot(),
        'снимок игры'
      )

      const mapBrief =
        snapshot.worldId === undefined || mapContextService === undefined
          ? undefined
          : mapContextService.brief(snapshot.worldId)?.text

      if (directorService !== undefined) {
        const route = createDirectorTurnRoute(directorService)
        return route(parsedRequest, snapshot, mapBrief)
      }

      const context = buildDirectorTurnContext(snapshot, parsedRequest, {
        ...(mapBrief === undefined ? {} : { mapBrief })
      })
      const response = await aiService.narrate(context.narration)
      return assertResponse(AiNarrationResponseSchema, response, 'ответ AI')
    }
  )

  /**
   * Host-owned confirmation. The renderer sends only `proposalId` and
   * `decision`; the current authoritative snapshot is read here and passed to
   * the service so a stale card cannot start a combat.
   */
  registerHandler(
    ipc,
    IpcChannels.aiDirectorConfirm,
    policy('Не удалось ответить на предложение AI.', true),
    async (request) => {
      const parsedRequest = DirectorConfirmRequestSchema.parse(request)
      const service = directorService

      if (
        service === undefined ||
        service.confirmProposal === undefined ||
        service.declineProposal === undefined
      ) {
        throw new Error('AI-директор недоступен.')
      }

      const result =
        parsedRequest.decision === 'decline'
          ? await service.declineProposal(parsedRequest.proposalId)
          : await service.confirmProposal(
              parsedRequest.proposalId,
              assertResponse(
                GameSnapshotSchema,
                await gameService.getSnapshot(),
                'снимок игры'
              )
            )

      return assertResponse(
        DirectorConfirmResponseSchema,
        toDirectorConfirmResponse(result, parsedRequest.decision),
        'ответ на предложение AI'
      )
    }
  )
}

/**
 * World chat routes. `worldId` is resolved from the active world on every
 * call; request schemas are strict, so a renderer that sends `worldId` is
 * rejected before the service is touched. Responses are revalidated and must
 * belong to the same active world.
 */
function registerChatHandlers(
  ipc: IpcRegistrar,
  chatService: ChatServicePort,
  campaignService: ActiveWorldServicePort
): void {
  registerChatHandler(ipc, IpcChannels.chatLoad, async (payload) => {
    const request = ChatLoadRequestSchema.parse(payload ?? {})
    const worldId = await resolveActiveWorldId(campaignService)
    if (worldId === null) {
      return []
    }
    return assertChatMessages(
      await chatService.latest(worldId, request.limit ?? CHAT_LOAD_DEFAULT_LIMIT),
      worldId
    )
  })

  registerChatHandler(ipc, IpcChannels.chatAppend, async (payload) => {
    const request = ChatAppendRequestSchema.parse(payload)
    const worldId = await resolveActiveWorldId(campaignService)
    if (worldId === null) {
      throw new ChatIpcError('no-active-world', 'Нет активного мира.')
    }
    return assertChatMessage(await chatService.append(worldId, request), worldId)
  })

  registerChatHandler(ipc, IpcChannels.chatPage, async (payload) => {
    const request = ChatPageRequestSchema.parse(payload ?? {})
    const worldId = await resolveActiveWorldId(campaignService)
    if (worldId === null) {
      return []
    }
    return assertChatMessages(await chatService.page(worldId, request), worldId)
  })

  registerChatHandler(ipc, IpcChannels.chatRecap, async (payload) => {
    ChatRecapRequestSchema.parse(payload ?? {})
    const worldId = await resolveActiveWorldId(campaignService)
    if (worldId === null) {
      return null
    }
    const recap = await chatService.getRecap(worldId)
    return recap === null ? null : assertChatRecap(recap, worldId)
  })
}

/**
 * World creation routes. `world:preview` is pure and never touches storage or
 * a provider. `world:create` accepts only `{ draft, hardcore, ack }`; the id,
 * seed and `activate: true` are main-owned. Responses are revalidated before
 * crossing IPC so config/seed cannot leak through a service bug.
 */
const WORLD_SERVICE_ERROR_CODES: Partial<
  Record<CampaignServiceErrorCode, WorldIpcErrorCode>
> = {
  'invalid-world-input': 'invalid-world-input',
  'invalid-world-id': 'invalid-world-input',
  'world-not-found': 'world-create-failed',
  'world-already-exists': 'world-create-failed',
  'world-archived': 'world-create-failed',
  'world-ending': 'world-create-failed',
  'world-ended': 'world-create-failed',
  'world-not-ending': 'world-create-failed',
  'world-hardcore': 'world-create-failed',
  'world-active-archive': 'world-create-failed',
  'world-state-invalid': 'world-create-failed',
  'storage-failed': 'world-create-failed'
}

function toWorldIpcError(
  error: unknown,
  fallbackCode: WorldIpcErrorCode
): WorldIpcError {
  if (error instanceof WorldIpcError) {
    return error
  }
  if (error instanceof CampaignServiceError) {
    return new WorldIpcError(
      WORLD_SERVICE_ERROR_CODES[error.code] ?? 'world-create-failed',
      error.message,
      { cause: error }
    )
  }
  if (error instanceof z.ZodError) {
    return new WorldIpcError('invalid-world-input', formatValidationError(error), {
      cause: error
    })
  }
  return new WorldIpcError(
    fallbackCode,
    'Не удалось выполнить операцию с миром.',
    { cause: error }
  )
}

/** Log only the channel and typed code: never bodies, drafts or seeds. */
function logWorldFailure(channel: IpcChannel, error: WorldIpcError): void {
  console.error(`[ipc] ${channel}: ${error.code}`)
}

function registerWorldHandler<TResult>(
  ipc: IpcRegistrar,
  channel: IpcChannel,
  fallbackCode: WorldIpcErrorCode,
  handler: (...args: unknown[]) => TResult | Promise<TResult>
): void {
  ipc.handle(channel, async (_event: IpcMainInvokeEvent, ...args: unknown[]): Promise<TResult> => {
    try {
      return await handler(...args)
    } catch (error) {
      const failure = toWorldIpcError(error, fallbackCode)
      logWorldFailure(channel, failure)
      throw failure
    }
  })
}

function registerMapHandlers(
  ipc: IpcRegistrar,
  mapService: MapServicePort,
  campaignService: ActiveWorldServicePort
): void {
  registerHandler(
    ipc,
    IpcChannels.mapList,
    policy('Не удалось загрузить список карт.', true),
    async () => {
      const worldId = await resolveActiveWorldId(campaignService)
      if (worldId === null) return []
      return assertResponse(
        z.array(MapSummarySchema),
        mapService.summaries(worldId),
        'список карт'
      )
    }
  )

  registerHandler(
    ipc,
    IpcChannels.mapView,
    policy('Не удалось загрузить карту.', true),
    async (payload) => {
      const request = MapViewRequestSchema.parse(payload)
      const worldId = await resolveActiveWorldId(campaignService)
      if (worldId === null) throw new Error('Нет активного мира.')
      return assertResponse(
        MapViewSchema,
        mapService.playerView(worldId, request.mapId),
        'карта мира'
      )
    }
  )

  registerHandler(
    ipc,
    IpcChannels.mapTravel,
    policy('Не удалось отправить отряд.', true),
    async (payload) => {
      const request = MapTravelRequestSchema.parse(payload)
      const worldId = await resolveActiveWorldId(campaignService)
      if (worldId === null) throw new Error('Нет активного мира.')
      return assertResponse(
        MapTravelResultSchema,
        mapService.travelTo(worldId, request.mapId, request.nodeId),
        'путешествие отряда'
      )
    }
  )

  registerHandler(
    ipc,
    IpcChannels.mapPacks,
    policy('Не удалось получить паки карт.', true),
    async () =>
      mapPacks
        .filter((pack) =>
          bundledMapTemplates.some(
            (template) => template.id === pack.regionTemplateId
          )
        )
        .map((pack) =>
          MapPackSummarySchema.parse({
            id: pack.id,
            nameRu: pack.nameRu,
            nameEn: pack.nameEn,
            descriptionRu: pack.descriptionRu,
            descriptionEn: pack.descriptionEn,
            regionTemplateId: pack.regionTemplateId,
            startNodeId: pack.startNodeId
          })
        )
  )
}


function registerWorldHandlers(
  ipc: IpcRegistrar,
  campaignService: CampaignServicePort | undefined
): void {
  registerWorldHandler(
    ipc,
    IpcChannels.worldPreview,
    'world-preview-failed',
    async (payload) => {
      const request = WorldPreviewRequestSchema.parse(payload)
      const preview: WorldPreview = compileWorldDraftPreview(request.draft)
      return assertResponse(WorldPreviewSchema, preview, 'превью мира')
    }
  )

  registerWorldHandler(
    ipc,
    IpcChannels.worldCreate,
    'world-create-failed',
    async (payload) => {
      const request = WorldCreateRequestSchema.parse(payload)

      if (request.hardcore && !request.hardcoreAcknowledged) {
        throw new WorldIpcError(
          'hardcore-ack-required',
          'Hardcore-мир требует подтверждения.'
        )
      }

      if (campaignService?.createWorld === undefined) {
        throw new WorldIpcError(
          'world-service-unavailable',
          'Создание мира недоступно.'
        )
      }

      // The renderer never chooses `id`/`seed`; `draft.seed` is discarded even
      // though `WorldConfigDraft` allows it for compatibility.
      const { seed: ignoredSeed, ...rendererDraft } = request.draft
      void ignoredSeed
      const input = WorldConfigDraftSchema.parse({
        ...rendererDraft,
        hardcore: request.hardcore
      })

      const overview = await campaignService.createWorld(input, {
        activate: true,
        ...(request.mapTemplateId === undefined
          ? {}
          : { mapTemplateId: request.mapTemplateId })
      })
      const world = assertResponse(
        WorldSummarySchema,
        overview.world,
        'созданный мир'
      )

      if (!world.isActive || world.status !== 'active') {
        throw new WorldIpcError(
          'invalid-world-response',
          'Новый мир не стал активным.'
        )
      }
      if (world.hardcore !== request.hardcore) {
        throw new WorldIpcError(
          'invalid-world-response',
          'Сервис мира вернул неверный hardcore-флаг.'
        )
      }

      const result: WorldCreateResult = { world }
      return assertResponse(WorldCreateResultSchema, result, 'созданный мир')
    }
  )
}

// ---------------------------------------------------------------------------
// World switcher / hero selection (W3.1)
// ---------------------------------------------------------------------------

const WORLD_MANAGEMENT_ERROR_CODES: Record<
  CampaignServiceErrorCode,
  WorldsHeroesIpcErrorCode
> = {
  'invalid-world-input': 'invalid-world-input',
  'invalid-world-id': 'invalid-world-input',
  'world-not-found': 'world-not-found',
  'world-already-exists': 'world-state-invalid',
  'world-archived': 'world-archived',
  'world-ending': 'world-ending',
  'world-ended': 'world-ended',
  'world-not-ending': 'world-state-invalid',
  'world-hardcore': 'world-state-invalid',
  'world-active-archive': 'world-active-archive',
  'world-state-invalid': 'world-state-invalid',
  'map-init-failed': 'storage-failed',
  'storage-failed': 'storage-failed'
}

const HERO_MANAGEMENT_ERROR_CODES: Record<
  HeroServiceErrorCode,
  WorldsHeroesIpcErrorCode
> = {
  'invalid-hero-input': 'invalid-hero-input',
  'invalid-hero-id': 'invalid-hero-input',
  'invalid-world-id': 'invalid-world-input',
  'hero-not-found': 'hero-not-found',
  'hero-cross-world': 'hero-cross-world',
  'hero-create-requires-successor': 'hero-create-requires-successor',
  'hero-active-archive': 'hero-active-archive',
  'hero-dead-archive': 'hero-dead-archive',
  'hero-unavailable': 'hero-unavailable',
  'hero-conflict': 'hero-state-invalid',
  'hero-state-invalid': 'hero-state-invalid',
  'world-not-found': 'world-not-found',
  'world-archived': 'world-archived',
  'world-ending': 'world-ending',
  'world-ended': 'world-ended',
  'storage-failed': 'storage-failed'
}

/** W6.1 death/successor failures map to stable public codes. */
const DEATH_SUCCESSOR_ERROR_CODES: Record<
  DeathServiceErrorCode,
  WorldsHeroesIpcErrorCode
> = {
  'invalid-world-id': 'invalid-world-input',
  'invalid-hero-id': 'invalid-hero-input',
  'invalid-source': 'successor-state-invalid',
  'invalid-snapshot': 'successor-state-invalid',
  'world-not-found': 'world-not-found',
  'world-archived': 'world-archived',
  'world-ending': 'world-ending',
  'world-ended': 'world-ended',
  'world-not-ending': 'successor-state-invalid',
  'hero-not-found': 'hero-not-found',
  'hero-cross-world': 'hero-cross-world',
  'hero-unavailable': 'hero-unavailable',
  'hero-not-defeated': 'successor-predecessor-not-dead',
  'not-hardcore': 'successor-state-invalid',
  'hardcore-successor-forbidden': 'successor-hardcore-forbidden',
  'predecessor-not-dead': 'successor-predecessor-not-dead',
  'successor-failed': 'successor-create-failed',
  'recap-failed': 'successor-create-failed',
  'state-invalid': 'successor-state-invalid',
  'storage-failed': 'storage-failed'
}

const SUCCESSOR_ERROR_CODES: Record<
  SuccessorServiceErrorCode,
  WorldsHeroesIpcErrorCode
> = {
  'invalid-successor-input': 'invalid-hero-input',
  'invalid-world-id': 'invalid-world-input',
  'invalid-hero-id': 'invalid-hero-input',
  'world-not-found': 'world-not-found',
  'world-archived': 'world-archived',
  'world-ending': 'world-ending',
  'world-ended': 'world-ended',
  'hero-not-found': 'hero-not-found',
  'hero-cross-world': 'hero-cross-world',
  'predecessor-not-dead': 'successor-predecessor-not-dead',
  'successor-state-invalid': 'successor-state-invalid',
  'storage-failed': 'storage-failed'
}

const HARDCORE_ENDING_ERROR_CODES: Record<
  HardcoreEndingServiceErrorCode,
  WorldsHeroesIpcErrorCode
> = {
  'invalid-world-id': 'invalid-world-input',
  'world-not-found': 'world-not-found',
  'not-hardcore': 'world-state-invalid',
  'world-archived': 'world-archived',
  'world-not-ending': 'world-state-invalid',
  'hero-not-dead': 'successor-state-invalid',
  'successor-exists': 'successor-state-invalid',
  'finale-failed': 'storage-failed',
  'state-invalid': 'world-state-invalid',
  'storage-failed': 'storage-failed'
}

function toWorldsHeroesIpcError(
  error: unknown,
  fallbackCode: WorldsHeroesIpcErrorCode,
  invalidInputCode: 'invalid-world-input' | 'invalid-hero-input'
): WorldsHeroesIpcError {
  if (error instanceof WorldsHeroesIpcError) {
    return error
  }
  if (error instanceof CampaignServiceError) {
    return new WorldsHeroesIpcError(
      WORLD_MANAGEMENT_ERROR_CODES[error.code],
      error.message,
      { cause: error }
    )
  }
  if (error instanceof HeroServiceError) {
    return new WorldsHeroesIpcError(
      HERO_MANAGEMENT_ERROR_CODES[error.code],
      error.message,
      { cause: error }
    )
  }
  if (error instanceof DeathServiceError) {
    return new WorldsHeroesIpcError(
      DEATH_SUCCESSOR_ERROR_CODES[error.code],
      error.message,
      { cause: error }
    )
  }
  if (error instanceof SuccessorServiceError) {
    return new WorldsHeroesIpcError(
      SUCCESSOR_ERROR_CODES[error.code],
      error.message,
      { cause: error }
    )
  }
  if (error instanceof HardcoreEndingServiceError) {
    return new WorldsHeroesIpcError(
      HARDCORE_ENDING_ERROR_CODES[error.code],
      error.message,
      { cause: error }
    )
  }
  if (error instanceof z.ZodError) {
    return new WorldsHeroesIpcError(
      invalidInputCode,
      formatValidationError(error),
      { cause: error }
    )
  }
  return new WorldsHeroesIpcError(
    fallbackCode,
    'Не удалось выполнить операцию с миром или героем.',
    { cause: error }
  )
}

/** Log only the channel and typed code: never bodies, rosters or config. */
function logWorldsHeroesFailure(
  channel: IpcChannel,
  error: WorldsHeroesIpcError
): void {
  console.error(`[ipc] ${channel}: ${error.code}`)
}

function registerWorldsHeroesHandler<TResult>(
  ipc: IpcRegistrar,
  channel: IpcChannel,
  fallbackCode: WorldsHeroesIpcErrorCode,
  invalidInputCode: 'invalid-world-input' | 'invalid-hero-input',
  handler: (...args: unknown[]) => TResult | Promise<TResult>
): void {
  ipc.handle(channel, async (_event: IpcMainInvokeEvent, ...args: unknown[]): Promise<TResult> => {
    try {
      return await handler(...args)
    } catch (error) {
      const failure = toWorldsHeroesIpcError(error, fallbackCode, invalidInputCode)
      logWorldsHeroesFailure(channel, failure)
      throw failure
    }
  })
}

/**
 * Extracts the five registry methods. Methods are bound to the service so the
 * private selection cache cannot be lost by an unbound call.
 */
function requireWorldManagement(
  service: CampaignServicePort | undefined
): WorldManagementServicePort {
  if (
    service === undefined ||
    service.listWorlds === undefined ||
    service.switchWorld === undefined ||
    service.getOverview === undefined ||
    service.archiveWorld === undefined ||
    service.unarchiveWorld === undefined ||
    service.deleteWorld === undefined
  ) {
    throw new WorldsHeroesIpcError(
      'world-service-unavailable',
      'Управление мирами недоступно.'
    )
  }

  return {
    listWorlds: service.listWorlds.bind(service),
    switchWorld: service.switchWorld.bind(service),
    getOverview: service.getOverview.bind(service),
    archiveWorld: service.archiveWorld.bind(service),
    unarchiveWorld: service.unarchiveWorld.bind(service),
    deleteWorld: service.deleteWorld.bind(service)
  }
}

function requireHeroManagement(
  service: HeroManagementServicePort | undefined
): HeroManagementServicePort {
  if (
    service === undefined ||
    service.listHeroes === undefined ||
    service.createHero === undefined ||
    service.switchActiveHero === undefined ||
    service.archiveHero === undefined ||
    service.getActiveHero === undefined ||
    service.deleteHero === undefined
  ) {
    throw new WorldsHeroesIpcError(
      'hero-service-unavailable',
      'Управление героями недоступно.'
    )
  }

  return {
    listHeroes: service.listHeroes.bind(service),
    createHero: service.createHero.bind(service),
    switchActiveHero: service.switchActiveHero.bind(service),
    archiveHero: service.archiveHero.bind(service),
    getActiveHero: service.getActiveHero.bind(service),
    deleteHero: service.deleteHero.bind(service)
  }
}

function requireSuccessorLifecycle(
  service: SuccessorLifecycleServicePort | undefined
): SuccessorLifecycleServicePort {
  if (service === undefined || service.confirmSuccessor === undefined) {
    throw new WorldsHeroesIpcError(
      'hero-service-unavailable',
      'Создание наследника недоступно.'
    )
  }

  return {
    confirmSuccessor: service.confirmSuccessor.bind(service)
  }
}

function assertWorldSummary(value: unknown, label: string): WorldSummaryView {
  const parsed = WorldSummarySchema.safeParse(value)
  if (!parsed.success) {
    throw new WorldsHeroesIpcError(
      'invalid-world-response',
      `Сервис вернул некорректные данные (${label}).`
    )
  }
  return parsed.data
}

function assertWorldOverview(
  value: unknown,
  worldId: WorldId,
  requireActive: boolean
): WorldOverviewView {
  const parsed = WorldOverviewResponseSchema.safeParse(value)
  if (!parsed.success) {
    throw new WorldsHeroesIpcError(
      'invalid-world-response',
      'Сервис вернул некорректный обзор мира.'
    )
  }
  const overview = parsed.data
  if (overview.world.id !== worldId) {
    throw new WorldsHeroesIpcError(
      'invalid-world-response',
      'Сервис вернул обзор другого мира.'
    )
  }
  if (requireActive && !overview.world.isActive) {
    throw new WorldsHeroesIpcError(
      'invalid-world-response',
      'Переключённый мир не стал активным.'
    )
  }
  return overview
}

function assertHeroCards(value: unknown, worldId: WorldId): HeroCardView[] {
  const parsed = HeroCardListSchema.safeParse(value)
  if (!parsed.success) {
    throw new WorldsHeroesIpcError(
      'invalid-hero-response',
      'Сервис вернул некорректные карточки героев.'
    )
  }
  if (parsed.data.some((hero) => hero.worldId !== worldId)) {
    throw new WorldsHeroesIpcError(
      'invalid-hero-response',
      'Сервис вернул героя другого мира.'
    )
  }
  return parsed.data
}

function assertHeroCard(
  value: unknown,
  worldId: WorldId,
  expectation: 'any' | 'active' | 'archived' | 'draft'
): HeroCardView {
  const parsed = HeroCardSchema.safeParse(value)
  if (!parsed.success) {
    throw new WorldsHeroesIpcError(
      'invalid-hero-response',
      'Сервис вернул некорректную карточку героя.'
    )
  }
  const hero = parsed.data
  if (hero.worldId !== worldId) {
    throw new WorldsHeroesIpcError(
      'invalid-hero-response',
      'Сервис вернул героя другого мира.'
    )
  }
  if (expectation === 'active' && (!hero.isActive || hero.status !== 'active')) {
    throw new WorldsHeroesIpcError(
      'invalid-hero-response',
      'Переключённый герой не стал активным.'
    )
  }
  if (expectation === 'archived' && (hero.isActive || hero.status !== 'archived')) {
    throw new WorldsHeroesIpcError(
      'invalid-hero-response',
      'Архивированный герой не перешёл в архив.'
    )
  }
  if (expectation === 'draft' && (hero.isActive || hero.status !== 'draft')) {
    throw new WorldsHeroesIpcError(
      'invalid-hero-response',
      'Новый герой не остался черновиком.'
    )
  }
  return hero
}

/**
 * Normalizes the service delete result. Only the acknowledgement crosses the
 * bridge; per-table counts and internal ids stay in main.
 */
function assertDeleteResult(value: unknown, label: string): DeleteResultView {
  if (typeof value !== 'object' || value === null) {
    throw new WorldsHeroesIpcError(
      'invalid-world-response',
      `Сервис вернул некорректный результат (${label}).`
    )
  }
  const deleted = (value as { deleted?: unknown }).deleted
  if (typeof deleted !== 'boolean') {
    throw new WorldsHeroesIpcError(
      'invalid-world-response',
      `Сервис вернул некорректный результат (${label}).`
    )
  }
  return DeleteResultSchema.parse({ deleted })
}

/**
 * Switcher routes. `worldId` is required and strict because the user is
 * browsing the registry; responses are revalidated and must belong to that
 * world. The active world archive rule stays in `CampaignService`, so the UI
 * cannot bypass it by calling the channel directly.
 */
function registerWorldManagementHandlers(
  ipc: IpcRegistrar,
  campaignService: CampaignServicePort | undefined
): void {
  registerWorldsHeroesHandler(
    ipc,
    IpcChannels.worldList,
    'world-list-failed',
    'invalid-world-input',
    async (payload) => {
      WorldListRequestSchema.parse(payload ?? {})
      const service = requireWorldManagement(campaignService)
      const parsed = WorldSummaryListSchema.safeParse(await service.listWorlds())
      if (!parsed.success) {
        throw new WorldsHeroesIpcError(
          'invalid-world-response',
          'Сервис вернул некорректный список миров.'
        )
      }
      return parsed.data
    }
  )

  registerWorldsHeroesHandler(
    ipc,
    IpcChannels.worldSwitch,
    'world-switch-failed',
    'invalid-world-input',
    async (payload) => {
      const request = WorldIdRequestSchema.parse(payload)
      const service = requireWorldManagement(campaignService)
      return assertWorldOverview(
        await service.switchWorld(request.worldId),
        request.worldId,
        true
      )
    }
  )

  registerWorldsHeroesHandler(
    ipc,
    IpcChannels.worldOverview,
    'world-overview-failed',
    'invalid-world-input',
    async (payload) => {
      const request = WorldIdRequestSchema.parse(payload)
      const service = requireWorldManagement(campaignService)
      return assertWorldOverview(
        await service.getOverview(request.worldId),
        request.worldId,
        false
      )
    }
  )

  registerWorldsHeroesHandler(
    ipc,
    IpcChannels.worldArchive,
    'world-archive-failed',
    'invalid-world-input',
    async (payload) => {
      const request = WorldIdRequestSchema.parse(payload)
      const service = requireWorldManagement(campaignService)
      const summary = assertWorldSummary(
        await service.archiveWorld(request.worldId),
        'архивированный мир'
      )
      if (summary.id !== request.worldId) {
        throw new WorldsHeroesIpcError(
          'invalid-world-response',
          'Сервис вернул другой мир.'
        )
      }
      if (summary.status !== 'archived' || summary.isActive) {
        throw new WorldsHeroesIpcError(
          'invalid-world-response',
          'Мир не перешёл в архив.'
        )
      }
      return summary
    }
  )

  registerWorldsHeroesHandler(
    ipc,
    IpcChannels.worldUnarchive,
    'world-unarchive-failed',
    'invalid-world-input',
    async (payload) => {
      const request = WorldIdRequestSchema.parse(payload)
      const service = requireWorldManagement(campaignService)
      const summary = assertWorldSummary(
        await service.unarchiveWorld(request.worldId),
        'восстановленный мир'
      )
      if (summary.id !== request.worldId) {
        throw new WorldsHeroesIpcError(
          'invalid-world-response',
          'Сервис вернул другой мир.'
        )
      }
      if (summary.status === 'archived' || summary.isActive) {
        throw new WorldsHeroesIpcError(
          'invalid-world-response',
          'Мир не вышел из архива.'
        )
      }
      return summary
    }
  )

  registerWorldsHeroesHandler(
    ipc,
    IpcChannels.worldDelete,
    'world-delete-failed',
    'invalid-world-input',
    async (payload) => {
      const request = WorldIdRequestSchema.parse(payload)
      const service = requireWorldManagement(campaignService)
      return assertDeleteResult(
        await service.deleteWorld(request.worldId),
        'удаление мира'
      )
    }
  )
}

/**
 * Hero selection routes. The pair `(worldId, heroId)` is validated here and the
 * repository re-checks ownership; a hero from another world is denied with
 * `hero-cross-world` instead of being returned to the wrong roster.
 */
function registerHeroManagementHandlers(
  ipc: IpcRegistrar,
  heroService: HeroManagementServicePort | undefined
): void {
  registerWorldsHeroesHandler(
    ipc,
    IpcChannels.heroList,
    'hero-list-failed',
    'invalid-hero-input',
    async (payload) => {
      const request = WorldIdRequestSchema.parse(payload)
      const service = requireHeroManagement(heroService)
      return assertHeroCards(await service.listHeroes(request.worldId), request.worldId)
    }
  )

  registerWorldsHeroesHandler(
    ipc,
    IpcChannels.heroSwitch,
    'hero-switch-failed',
    'invalid-hero-input',
    async (payload) => {
      const request = HeroTargetRequestSchema.parse(payload)
      const service = requireHeroManagement(heroService)
      return assertHeroCard(
        await service.switchActiveHero(request.worldId, request.heroId),
        request.worldId,
        'active'
      )
    }
  )

  registerWorldsHeroesHandler(
    ipc,
    IpcChannels.heroArchive,
    'hero-archive-failed',
    'invalid-hero-input',
    async (payload) => {
      const request = HeroTargetRequestSchema.parse(payload)
      const service = requireHeroManagement(heroService)
      return assertHeroCard(
        await service.archiveHero(request.worldId, request.heroId),
        request.worldId,
        'archived'
      )
    }
  )

  registerWorldsHeroesHandler(
    ipc,
    IpcChannels.heroActive,
    'hero-active-failed',
    'invalid-hero-input',
    async (payload) => {
      const request = WorldIdRequestSchema.parse(payload)
      const service = requireHeroManagement(heroService)
      const parsed = HeroActiveResponseSchema.safeParse(
        await service.getActiveHero(request.worldId)
      )
      if (!parsed.success) {
        throw new WorldsHeroesIpcError(
          'invalid-hero-response',
          'Сервис вернул некорректного активного героя.'
        )
      }
      if (parsed.data === null) {
        return null
      }
      return assertHeroCard(parsed.data, request.worldId, 'active')
    }
  )

  registerWorldsHeroesHandler(
    ipc,
    IpcChannels.heroDelete,
    'hero-delete-failed',
    'invalid-hero-input',
    async (payload) => {
      const request = HeroTargetRequestSchema.parse(payload)
      const service = requireHeroManagement(heroService)
      return assertDeleteResult(
        await service.deleteHero(request.worldId, request.heroId),
        'удаление героя'
      )
    }
  )
}

/**
 * Successor confirmation envelope: only the world summary and the rendered
 * successor card cross the bridge. `DeathService` additionally returns the
 * predecessor and recap, which stay in main; the old hero is already covered
 * by its read-only card on the selection screen.
 */
function assertSuccessorConfirmation(
  value: unknown,
  worldId: WorldId,
  predecessorHeroId: HeroId
): HeroCardView {
  if (typeof value !== 'object' || value === null) {
    throw new WorldsHeroesIpcError(
      'invalid-hero-response',
      'Сервис вернул некорректное подтверждение наследника.'
    )
  }

  const record = value as Record<string, unknown>
  const world = WorldSummarySchema.safeParse(record.world)
  const successor = HeroCardSchema.safeParse(record.successor)
  if (!world.success || !successor.success) {
    throw new WorldsHeroesIpcError(
      'invalid-hero-response',
      'Сервис вернул некорректное подтверждение наследника.'
    )
  }
  if (world.data.id !== worldId) {
    throw new WorldsHeroesIpcError(
      'invalid-world-response',
      'Сервис вернул наследника другого мира.'
    )
  }
  if (world.data.status !== 'active') {
    throw new WorldsHeroesIpcError(
      'successor-state-invalid',
      'Мир не вернулся в active после наследника.'
    )
  }
  if (successor.data.worldId !== worldId) {
    throw new WorldsHeroesIpcError(
      'invalid-hero-response',
      'Сервис вернул наследника другого мира.'
    )
  }
  if (successor.data.predecessorHeroId !== predecessorHeroId) {
    throw new WorldsHeroesIpcError(
      'successor-state-invalid',
      'Наследник не связан с указанным погибшим героем.'
    )
  }
  return assertHeroCard(successor.data, worldId, 'active')
}

/**
 * `game:successor-state`. Main resolves the active world and returns only the
 * public availability projection. A fresh install without an active world is a
 * safe `no-dead-hero`, not an error dialog.
 */
function registerSuccessorStateHandler(
  ipc: IpcRegistrar,
  campaignService: CampaignServicePort | undefined,
  deathService: SuccessorLifecycleServicePort | undefined
): void {
  registerWorldsHeroesHandler(
    ipc,
    IpcChannels.gameSuccessorState,
    'hero-service-unavailable',
    'invalid-hero-input',
    async (payload) => {
      SuccessorStateRequestSchema.parse(payload ?? {})
      if (
        campaignService === undefined ||
        campaignService.getActiveWorld === undefined ||
        deathService === undefined ||
        deathService.getSuccessorState === undefined
      ) {
        throw new WorldsHeroesIpcError(
          'hero-service-unavailable',
          'Состояние наследника недоступно.'
        )
      }

      const active = await campaignService.getActiveWorld()
      if (active === null) {
        return assertSuccessorState({
          canCreate: false,
          heroId: null,
          heroName: null,
          hardcore: false,
          reason: 'no-dead-hero'
        })
      }

      return assertSuccessorState(
        await deathService.getSuccessorState(active.id)
      )
    }
  )
}

function assertSuccessorState(value: unknown): SuccessorStateView {
  const parsed = SuccessorStateSchema.safeParse(value)
  if (!parsed.success) {
    throw new WorldsHeroesIpcError(
      'successor-state-invalid',
      'Сервис вернул некорректное состояние наследника.'
    )
  }
  return parsed.data
}

function assertSessionStatus(value: unknown): SessionStatusView {
  const parsed = SessionStatusSchema.safeParse(value)
  if (!parsed.success) {
    throw new WorldsHeroesIpcError(
      'invalid-world-response',
      'Сервис вернул некорректное состояние сессии.'
    )
  }
  return parsed.data
}

/**
 * `game:session-status` / `game:finalize-hardcore`. Main resolves the active
 * world (which may already be `ending` or archived); the renderer cannot name
 * another world. Finalize is idempotent and only reports success after the
 * world is finished and readonly (ended, optionally archived).
 */
function registerSessionStatusHandlers(
  ipc: IpcRegistrar,
  campaignService: CampaignServicePort | undefined,
  hardcoreEndingService: HardcoreEndingServicePort | undefined
): void {
  registerWorldsHeroesHandler(
    ipc,
    IpcChannels.gameSessionStatus,
    'world-service-unavailable',
    'invalid-world-input',
    async (payload) => {
      SessionStatusRequestSchema.parse(payload ?? {})
      if (
        campaignService === undefined ||
        campaignService.getActiveWorld === undefined ||
        hardcoreEndingService === undefined
      ) {
        throw new WorldsHeroesIpcError(
          'world-service-unavailable',
          'Состояние сессии недоступно.'
        )
      }
      const active = await campaignService.getActiveWorld()
      if (active === null) {
        return emptySessionStatus()
      }
      const status = assertSessionStatus(
        await hardcoreEndingService.getSessionStatus(active.id)
      )
      if (status.worldId !== active.id) {
        throw new WorldsHeroesIpcError(
          'invalid-world-response',
          'Сервис вернул состояние другого мира.'
        )
      }
      return status
    }
  )

  registerWorldsHeroesHandler(
    ipc,
    IpcChannels.gameFinalizeHardcore,
    'world-service-unavailable',
    'invalid-world-input',
    async (payload) => {
      SessionStatusRequestSchema.parse(payload ?? {})
      if (
        campaignService === undefined ||
        campaignService.getActiveWorld === undefined ||
        hardcoreEndingService === undefined
      ) {
        throw new WorldsHeroesIpcError(
          'world-service-unavailable',
          'Финал hardcore-мира недоступен.'
        )
      }
      const active = await campaignService.getActiveWorld()
      if (active === null) {
        throw new WorldsHeroesIpcError('world-not-found', 'Нет активного мира.')
      }

      await hardcoreEndingService.finalize(active.id)
      const status = assertSessionStatus(
        await hardcoreEndingService.getSessionStatus(active.id)
      )
      const finished =
        status.worldStatus === 'archived' || status.worldStatus === 'ended'
      if (status.worldId !== active.id || !finished || !status.readOnly) {
        throw new WorldsHeroesIpcError(
          'invalid-world-response',
          'Мир не перешёл в завершённое readonly-состояние после финала.'
        )
      }
      return status
    }
  )
}

/**
 * Hero creation (W3.2). `hero:create` only creates the first hero of an empty
 * world and never switches; a populated world is a typed
 * `hero-create-requires-successor`. `successor:create` delegates the full
 * transfer and activation to the W6.1 death lifecycle.
 */
function registerHeroCreationHandlers(
  ipc: IpcRegistrar,
  heroService: HeroManagementServicePort | undefined,
  deathService: SuccessorLifecycleServicePort | undefined
): void {
  registerWorldsHeroesHandler(
    ipc,
    IpcChannels.heroCreate,
    'hero-create-failed',
    'invalid-hero-input',
    async (payload) => {
      const request = HeroCreateRequestSchema.parse(payload)
      const service = requireHeroManagement(heroService)
      return assertHeroCard(
        await service.createHero(request.worldId, request.input),
        request.worldId,
        'draft'
      )
    }
  )

  registerWorldsHeroesHandler(
    ipc,
    IpcChannels.successorCreate,
    'successor-create-failed',
    'invalid-hero-input',
    async (payload) => {
      const request = SuccessorCreateRequestSchema.parse(payload)
      const service = requireSuccessorLifecycle(deathService)
      const confirmation = await service.confirmSuccessor(
        request.worldId,
        request.predecessorHeroId,
        { name: request.name, gender: request.gender }
      )
      return assertSuccessorConfirmation(
        confirmation,
        request.worldId,
        request.predecessorHeroId
      )
    }
  )
}

/**
 * Settings-only sandbox routes. Strict request schemas mean a compromised
 * renderer cannot smuggle an `encounterId`, trade patch, or `GameIntent` from
 * the test channel; every response is revalidated before crossing IPC.
 */
function registerTestHandlers(
  ipc: IpcRegistrar,
  testSessionService: TestSessionServicePort
): void {
  registerHandler(
    ipc,
    IpcChannels.testStartCombat,
    policy('Не удалось открыть тестовый бой.', true),
    async (payload) => {
      const request = TestStartCombatRequestSchema.parse(payload)
      const state = await testSessionService.startCombat(request)
      return assertResponse(TestSessionStateSchema, state, 'тестовая сессия')
    }
  )

  registerHandler(
    ipc,
    IpcChannels.testStartTrade,
    policy('Не удалось открыть тестовую торговлю.', true),
    async (payload) => {
      const request = TestStartTradeRequestSchema.parse(payload)
      const state = await testSessionService.startTrade(request)
      return assertResponse(TestSessionStateSchema, state, 'тестовая сессия')
    }
  )

  registerHandler(
    ipc,
    IpcChannels.testDispatch,
    policy('Тестовый интент отклонён.', true),
    async (payload) => {
      const request = TestDispatchRequestSchema.parse(payload)
      const state = await testSessionService.dispatch(request)
      return assertResponse(TestSessionStateSchema, state, 'тестовая сессия')
    }
  )

  registerHandler(
    ipc,
    IpcChannels.testReset,
    policy('Не удалось сбросить тестовую сцену.', true),
    async (payload) => {
      const request = TestSessionRefSchema.parse(payload ?? {})
      const state = await testSessionService.reset(request)
      return assertResponse(TestSessionStateSchema, state, 'тестовая сессия')
    }
  )

  registerHandler(
    ipc,
    IpcChannels.testClose,
    policy('Не удалось закрыть тестовую сцену.', true),
    async (payload) => {
      const request = TestSessionRefSchema.parse(payload ?? {})
      const state = await testSessionService.close(request)
      return assertResponse(TestSessionStateSchema, state, 'тестовая сессия')
    }
  )
}

/**
 * Polygon failures are typed at the IPC edge. The renderer gets a stable code
 * and a short main-authored message, never a stack or a service object.
 */
const POLYGON_ERROR_CODES: Record<TestSessionErrorCode, PolygonIpcErrorCode> = {
  'test-tools-disabled': 'polygon-unavailable',
  'session-active': 'polygon-session-active',
  'stale-session': 'polygon-not-open',
  'polygon-closed': 'polygon-not-open',
  'unknown-scenario': 'polygon-unknown-scenario',
  'unknown-merchant': 'polygon-failed',
  'real-combat-active': 'polygon-real-combat',
  'invalid-intent': 'polygon-invalid-intent',
  'trade-preview-only': 'polygon-failed',
  'intent-rejected': 'polygon-intent-rejected',
  'invalid-state': 'polygon-state-invalid'
}

function toPolygonIpcError(error: unknown): PolygonIpcError {
  if (error instanceof PolygonIpcError) {
    return error
  }
  if (error instanceof TestSessionError) {
    return new PolygonIpcError(POLYGON_ERROR_CODES[error.code], error.message, {
      cause: error
    })
  }
  if (error instanceof z.ZodError) {
    return new PolygonIpcError(
      'polygon-invalid-request',
      formatValidationError(error),
      { cause: error }
    )
  }
  return new PolygonIpcError(
    'polygon-failed',
    'Не удалось выполнить действие на полигоне.',
    { cause: error }
  )
}

/** Log only the channel and typed code: never intents or snapshots. */
function logPolygonFailure(channel: IpcChannel, error: PolygonIpcError): void {
  console.error(`[ipc] ${channel}: ${error.code}`)
}

function registerPolygonHandler<TResult>(
  ipc: IpcRegistrar,
  channel: IpcChannel,
  handler: (...args: unknown[]) => TResult | Promise<TResult>
): void {
  ipc.handle(channel, async (_event: IpcMainInvokeEvent, ...args: unknown[]): Promise<TResult> => {
    try {
      return await handler(...args)
    } catch (error) {
      const failure = toPolygonIpcError(error)
      logPolygonFailure(channel, failure)
      throw failure
    }
  })
}

/**
 * Polygon routes are registered in every build. They never share a channel
 * with `test:*`, so a release preload can reach only the in-memory demo and
 * not the Settings sandbox surface.
 */
function registerPolygonHandlers(
  ipc: IpcRegistrar,
  polygonService: PolygonSessionServicePort
): void {
  registerPolygonHandler(ipc, IpcChannels.polygonStart, async (payload) => {
    const request = PolygonStartRequestSchema.parse(payload ?? {})
    const state = await polygonService.startPolygonCombat(request)
    return assertResponse(TestSessionStateSchema, state, 'полигон')
  })

  registerPolygonHandler(ipc, IpcChannels.polygonDispatch, async (payload) => {
    const request = PolygonDispatchRequestSchema.parse(payload)
    const state = await polygonService.polygonDispatch(request.intent)
    return assertResponse(TestSessionStateSchema, state, 'полигон')
  })

  registerPolygonHandler(ipc, IpcChannels.polygonClose, async (payload) => {
    // No request body exists. Electron omits the argument entirely; direct
    // handlers/tests may pass `undefined`. Anything else is rejected.
    if (payload !== undefined) {
      NoArgumentsSchema.parse([payload])
    }
    const result = await polygonService.polygonClose()
    return assertResponse(PolygonCloseResultSchema, result, 'закрытие полигона')
  })
}

function registerAppHandlers(ipc: IpcRegistrar, getVersion: () => string): void {
  registerHandler(
    ipc,
    IpcChannels.appGetVersion,
    policy('Не удалось получить версию приложения.'),
    () => assertResponse(z.string(), getVersion(), 'версия приложения')
  )
}

/**
 * Wires every IpcChannels entry to a service. Kept free of app/window setup so
 * it can be exercised in tests with a fake registrar and fake services.
 */
export function registerIpcHandlers(deps: IpcHandlerDependencies): void {
  registerGameHandlers(deps.ipc, deps.gameService)
  registerNewGameHandlers(deps.ipc, deps.newGameService)
  registerSettingsHandlers(deps.ipc, deps.settingsService, deps.aiService)
  registerAiHandlers(
    deps.ipc,
    deps.gameService,
    deps.aiService,
    deps.directorService,
    deps.mapContextService
  )

  // Chat always reads the main-owned active world. Without both ports there is
  // no safe world scope, so the channels stay unregistered.
  if (deps.chatService !== undefined && deps.campaignService !== undefined) {
    registerChatHandlers(deps.ipc, deps.chatService, deps.campaignService)
  }

  if (deps.mapService !== undefined && deps.campaignService !== undefined) {
    registerMapHandlers(deps.ipc, deps.mapService, deps.campaignService)
  }

  // Preview works without a creation service; create reports unavailability.
  registerWorldHandlers(deps.ipc, deps.campaignService)

  // Management channels are always registered so preload has a stable surface.
  // A missing service produces a typed `*-service-unavailable` failure.
  registerWorldManagementHandlers(deps.ipc, deps.campaignService)
  registerHeroManagementHandlers(deps.ipc, deps.heroService)
  registerHeroCreationHandlers(deps.ipc, deps.heroService, deps.deathService)
  registerSuccessorStateHandler(deps.ipc, deps.campaignService, deps.deathService)
  registerSessionStatusHandlers(
    deps.ipc,
    deps.campaignService,
    deps.hardcoreEndingService
  )

  // The release-safe Polygon is independent of the compile-time flag. It has
  // its own channels and still runs only on an in-memory snapshot clone.
  if (deps.polygonService !== undefined) {
    registerPolygonHandlers(deps.ipc, deps.polygonService)
  }

  // No section and no IPC in a release build: the channels are simply not
  // registered, so a stolen renderer cannot reach the sandbox at all.
  const testToolsEnabled = deps.testToolsEnabled ?? isFeatureEnabled('testTools')
  if (testToolsEnabled && deps.testSessionService !== undefined) {
    registerTestHandlers(deps.ipc, deps.testSessionService)
  }

  registerAppHandlers(deps.ipc, deps.getVersion)
}
