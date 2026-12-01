import type { AiConnectionTest, AiSettings, DirectorTurnRequest, GameIntent, GameSnapshot } from './contracts'
import type { AiModelListResult } from './models'
import type {
  DirectorConfirmRequest,
  DirectorConfirmResponse,
  DirectorTurnResponse
} from './ai'
import type { ChatApi } from './chat'
import type {
  MapPackSummary,
  MapSummary,
  MapTravelRequest,
  MapTravelResult,
  MapView,
  MapViewRequest
} from './map'
import type { SuccessorStateView } from './successor'
import type { SessionStatusView } from './sessionStatus'
import type {
  LoadHeroSessionRequest,
  LoadHeroSessionResult,
  StartHeroRequest,
  StartHeroResult
} from './newGame'
import type { HeroesApi, WorldManagementApi } from './worldManagement'
import type { WorldsApi } from './worldIpc'
import type {
  TestDispatchRequest,
  TestSessionRef,
  TestSessionState,
  TestStartCombatRequest,
  TestStartTradeRequest
} from './testHarness'
import type {
  PolygonCloseResult,
  PolygonDispatchRequest,
  PolygonStartRequest
} from './polygon'

export const IpcChannels = {
  gameGetSnapshot: 'game:get-snapshot',
  gameDispatch: 'game:dispatch',
  /** World + builder -> hero + persisted v3 session, loaded in main. */
  gameStartHero: 'game:start-hero',
  /** Existing hero -> latest v3 session, activated world + hero. */
  gameLoadHeroSession: 'game:load-hero-session',
  /** Active world's dead-hero successor availability; no renderer world id. */
  gameSuccessorState: 'game:successor-state',
  /** Active world lifecycle: readonly/archived/finalize availability. */
  gameSessionStatus: 'game:session-status',
  /** Writes the hardcore epilogue and archives the active ending world. */
  gameFinalizeHardcore: 'game:finalize-hardcore',
  aiGetSettings: 'ai:get-settings',
  aiSaveSettings: 'ai:save-settings',
  aiHasApiKey: 'ai:has-api-key',
  aiSetApiKey: 'ai:set-api-key',
  aiImportOpenCodeKey: 'ai:import-opencode-key',
  aiTestConnection: 'ai:test-connection',
  /**
   * Model discovery for the settings form. Strictly argument-free: the saved
   * provider, base URL, headers and encrypted key are resolved in main.
   */
  settingsListModels: 'settings:list-models',
  aiDirectorTurn: 'ai:director-turn',
  aiDirectorConfirm: 'ai:director-confirm',
  /**
   * World-scoped chat. Main resolves the active world itself; no channel
   * accepts a renderer-supplied world id.
   */
  chatLoad: 'chat:load',
  chatAppend: 'chat:append',
  chatPage: 'chat:page',
  chatRecap: 'chat:recap',
  /**
   * World creation. Main owns the world id, seed and activation; the renderer
   * only sends the validated draft plus the create-time hardcore choice.
   */
  worldPreview: 'world:preview',
  worldCreate: 'world:create',
  /**
   * World switcher and hero selection (W3.1). These calls name a world because
   * the user is browsing the registry; main validates the id, revalidates every
   * response and the services deny a foreign hero.
   */
  worldList: 'world:list',
  worldSwitch: 'world:switch',
  worldOverview: 'world:overview',
  worldArchive: 'world:archive',
  worldUnarchive: 'world:unarchive',
  /** Explicit hard delete without the hardcore soft-delete/backup step. */
  worldDelete: 'world:delete',
  heroList: 'hero:list',
  /** Creates a draft hero; the caller activates it with `hero:switch`. */
  heroCreate: 'hero:create',
  /** Creates and activates the full-transfer successor of a dead hero. */
  successorCreate: 'successor:create',
  heroSwitch: 'hero:switch',
  heroArchive: 'hero:archive',
  /** Deletes a hero and every hero-scoped aggregate; world chat stays. */
  heroDelete: 'hero:delete',
  heroActive: 'hero:active',
  /**
   * Settings-only sandbox routes. Main registers these only when the
   * compile-time `testTools` flag is on; release preload never exposes them.
   */
  testStartCombat: 'test:start-combat',
  testStartTrade: 'test:start-trade',
  testDispatch: 'test:dispatch',
  testReset: 'test:reset',
  testClose: 'test:close',
  /**
   * Release-safe Polygon demo combat. These channels exist in every build but
   * only ever touch an in-memory clone; the `test:*` block above stays gated.
   */
  polygonStart: 'polygon:start',
  polygonDispatch: 'polygon:dispatch',
  polygonClose: 'polygon:close',
  /** Player-safe map list/projection for the active world. */
  mapList: 'map:list',
  mapView: 'map:view',
  mapTravel: 'map:travel',
  mapPacks: 'map:packs',
  appGetVersion: 'app:get-version'
} as const

export type IpcChannel = (typeof IpcChannels)[keyof typeof IpcChannels]

/** The sandbox surface exposed as `window.dnd.test` in dev/QA builds only. */
export interface TestSessionApi {
  startCombat(request: TestStartCombatRequest): Promise<TestSessionState>
  startTrade(request: TestStartTradeRequest): Promise<TestSessionState>
  dispatch(request: TestDispatchRequest): Promise<TestSessionState>
  reset(request?: TestSessionRef): Promise<TestSessionState>
  close(request?: TestSessionRef): Promise<TestSessionState>
}

/**
 * `window.dnd.polygon`: the release-safe demo combat on a cloned hero. Only
 * the scenario id is renderer-chosen; main owns the sandbox session and every
 * reply is a revalidated `TestSessionState`.
 */
export interface PolygonApi {
  start(request?: PolygonStartRequest): Promise<TestSessionState>
  dispatch(request: PolygonDispatchRequest): Promise<TestSessionState>
  close(): Promise<PolygonCloseResult>
}

/** Player-facing map API; the active world is resolved in main. */
export interface MapApi {
  list(): Promise<MapSummary[]>
  view(request: MapViewRequest): Promise<MapView>
  travel(request: MapTravelRequest): Promise<MapTravelResult>
  /** Bundled world-creation packs; no campaign state required. */
  packs(): Promise<MapPackSummary[]>
}

/**
 * The API exposed by preload via contextBridge as window.dnd.
 * No Node, Electron, filesystem, or secret values are exposed here.
 */
export interface DndApi {
  game: {
    getSnapshot(): Promise<GameSnapshot>
    dispatch(intent: GameIntent): Promise<GameSnapshot>
    /** New-game flow: one world + one build -> one persisted v3 session. */
    startHero(request: StartHeroRequest): Promise<StartHeroResult>
    /** Continue an existing hero from its latest persisted v3 session. */
    loadHeroSession(request: LoadHeroSessionRequest): Promise<LoadHeroSessionResult>
    /**
     * Dead-hero successor availability for the active world. The renderer sends
     * an empty request; main owns world/hero resolution.
     */
    successorState(): Promise<SuccessorStateView>
    /** Lifecycle of the active world, independent of the loaded snapshot. */
    sessionStatus(): Promise<SessionStatusView>
    /**
     * Idempotent hardcore final: appends the AI epilogue once, then archives
     * the active ending world. Returns the refreshed session status.
     */
    finalizeHardcore(): Promise<SessionStatusView>
  }
  ai: {
    getSettings(): Promise<AiSettings>
    saveSettings(settings: AiSettings): Promise<AiSettings>
    hasApiKey(): Promise<boolean>
    setApiKey(key: string): Promise<void>
    importOpenCodeKey(): Promise<void>
    testConnection(): Promise<AiConnectionTest>
    directorTurn(request: DirectorTurnRequest): Promise<DirectorTurnResponse>
    directorConfirm(request: DirectorConfirmRequest): Promise<DirectorConfirmResponse>
  }
  /** Host-owned settings discovery. Never returns the key or header values. */
  settings: {
    listModels(): Promise<AiModelListResult>
  }
  /** World-scoped chat for the active world. */
  chat: ChatApi
  /** World creation, draft preview and the switcher management calls. */
  worlds: WorldsApi & WorldManagementApi
  /** Hero selection cards and active-hero switching for one world. */
  heroes: HeroesApi
  /** Present only when `FEATURE_FLAGS.testTools` is true. */
  test?: TestSessionApi
  /** Release-safe Polygon demo combat; always present. */
  polygon: PolygonApi
  /** Active-world map list and player projection. */
  map: MapApi
  app: {
    getVersion(): Promise<string>
  }
}
