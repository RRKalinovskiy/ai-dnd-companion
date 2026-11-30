import { createInitialSnapshot } from '@content/seed'
import type { AiProviderFactory } from '@shared/ai'
import type { GameSnapshot } from '@shared/contracts'
import type { Storage } from '@storage/types'

import {
  AiDirectorService,
  type DirectorActionPort,
  type DirectorCompanionCompanyPort,
  type DirectorSuccessorPort
} from '../aiDirector/directorService'
import {
  companionTemplates,
  directorNpcIds
} from '../aiDirector/companionTemplates'
import { createDirectorProviderAdapter } from '../aiDirector/directorProviderAdapter'
import { AiService, type AiSettingsSource } from './aiService'
import {
  CampaignService,
  createCampaignService,
  type CampaignServiceOptions
} from './campaignService'
import { ChatService, createChatService } from './chatService'
import { createMapBootstrapService } from './mapBootstrapService'
import { createMapContextService, MapContextService } from './mapContextService'
import { createMapDirectiveService, MapDirectiveService } from './mapDirectiveService'
import { createMapMerchantService, MapMerchantService } from './mapMerchantService'
import { createMapService, MapService } from './mapService'
import {
  CompanyService,
  createCompanyService,
  type CompanyServiceOptions
} from './companyService'
import {
  DeathService,
  createDeathService,
  type DeathServiceOptions
} from './deathService'
import { GameService, type GameChatPort, type GameStorage } from './gameService'
import {
  HeroService,
  createHeroService,
  type HeroServiceOptions
} from './heroService'
import {
  NewGameService,
  createNewGameService
} from './newGameService'
import {
  HardcoreService,
  createHardcoreService,
  type HardcoreServiceOptions
} from './hardcoreService'
import {
  HardcoreEndingService,
  createHardcoreEndingService
} from './hardcoreEndingService'
import {
  SettingsService,
  type SafeStorageAdapter,
  type SettingsServiceOptions
} from './settingsService'
import {
  SuccessorService,
  createSuccessorService,
  type SuccessorServiceOptions
} from './successorService'
import { TestSessionService, type TestSessionServiceOptions } from './testSessionService'
import { createWorldIntroService } from './worldIntroService'

/**
 * Service assembly for the Electron main process.
 *
 * There are no module-level service instances: every call to `createServices`
 * returns a fresh object graph that the owner can dispose of. Storage and the
 * initial snapshot are injected so this module does not own the database
 * lifecycle and does not create a second copy of the player character.
 */

export interface CreateGameServiceOptions {
  storage: GameStorage
  /**
   * Explicit starting state. When omitted, the latest persisted snapshot for
   * the Phase 0 session is used, falling back to `@content/seed`.
   */
  initialSnapshot?: GameSnapshot
  /** Injected for deterministic replays and tests. Defaults to Math.random. */
  rng?: () => number
  /** Injected for deterministic trade timestamps in tests. */
  now?: () => Date
  /** Injected for deterministic trade transaction ids in tests. */
  newId?: () => string
  /** Wired by `createServices`; standalone games have no death side effect. */
  death?: Pick<DeathService, 'handleDefeat'>
  /** Wired by `createServices`; standalone games have no chat notification. */
  chat?: GameChatPort
}

export interface CreateServicesOptions extends Omit<CreateGameServiceOptions, 'death'> {
  /** The full storage facade; the world/chat/hero/company/successor services need it. */
  storage: Storage
  /** Overrides `app.getPath('userData')`, mainly for tests. */
  userDataDir?: string
  /** Overrides Electron `safeStorage`, mainly for tests. */
  safeStorage?: SafeStorageAdapter
  /** Overrides `createAiProvider`, mainly for tests. */
  providerFactory?: AiProviderFactory
  /** Overrides sandbox determinism/flag, mainly for tests. */
  testSession?: TestSessionServiceOptions
  /** Optional domain event sinks, mainly for tests and future UI refresh. */
  campaignEvents?: CampaignServiceOptions['onEvent']
  heroEvents?: HeroServiceOptions['onEvent']
  companyEvents?: CompanyServiceOptions['onEvent']
  successorEvents?: SuccessorServiceOptions['onEvent']
  deathEvents?: DeathServiceOptions['onEvent']
  /** Overrides main-generated world seeds, mainly for tests. */
  newWorldSeed?: () => string
  /** Overrides the hardcore backup directory, mainly for tests. */
  hardcoreBackupDir?: string
  /** Optional hardcore lifecycle event sink, mainly for tests. */
  hardcoreEvents?: HardcoreServiceOptions['onEvent']
}

export interface AppServices {
  readonly game: GameService
  readonly settings: SettingsService
  readonly ai: AiService
  /** One production director pipeline: raw provider -> validator -> store. */
  readonly director: AiDirectorService
  /** One in-memory sandbox; IPC registers it only when `testTools` is on. */
  readonly testSession: TestSessionService
  /** Campaign (world) registry/switcher (W1.1). */
  readonly campaigns: CampaignService
  /** Map read/travel/discovery facade (Phase 9 M6/M7). */
  readonly maps: MapService
  /** Compact AI map brief built from discovered rows (M9). */
  readonly mapContext: MapContextService
  /** Validated host apply path for AI map directives (M10). */
  readonly mapDirectives: MapDirectiveService
  /** Map merchant -> NPC/trade link (M11). */
  readonly mapMerchants: MapMerchantService
  /** World-scoped chat plus the canonical recap builder (W4.3 / 1.1). */
  readonly chat: ChatService
  /** Hero selection for a world (W1.2). */
  readonly heroes: HeroService
  /** New-game flow: world + built character -> persisted v3 session (W7). */
  readonly newGame: NewGameService
  /** Per-hero company/companions (W1.2). */
  readonly companies: CompanyService
  /** Full-transfer successor creation (W1.3). */
  readonly successors: SuccessorService
  /** Death/ending/successor lifecycle (W6.1). */
  readonly death: DeathService
  /** Hardcore delete/undo/purge lifecycle (W6.2). */
  readonly hardcore: HardcoreService
  /** Hardcore epilogue + archive final (W8). */
  readonly hardcoreEnding: HardcoreEndingService
}

/**
 * Production director composition. The provider port sends the compiled
 * world/user prompt through `AiService.completeDirector`; the action port is
 * the single internal entry to `GameService.startCombat` and the main-owned
 * `trade.open` route. Both are idempotent per `sourceDirectiveId`.
 */
export function createDirectorService(
  ai: AiService,
  game: GameService,
  companies?: DirectorCompanionCompanyPort,
  successors?: DirectorSuccessorPort
): AiDirectorService {
  const appliedDirectives = new Set<string>()

  const actionPort: DirectorActionPort = {
    async applyAction(action, sourceDirectiveId) {
      if (appliedDirectives.has(sourceDirectiveId)) {
        return
      }

      switch (action.type) {
        case 'encounter.start':
          await game.startCombat({
            type: 'combat.start',
            encounterId: action.encounterId,
            sourceDirectiveId
          })
          break
        case 'trade.open':
          await game.dispatch({
            type: 'trade.open',
            merchantId: action.merchantId
          })
          break
      }

      appliedDirectives.add(sourceDirectiveId)
    }
  }

  return new AiDirectorService({
    provider: createDirectorProviderAdapter(ai),
    actionPort,
    ...(companies === undefined
      ? {}
      : {
          companion: {
            company: companies,
            templates: companionTemplates,
            npcIds: directorNpcIds
          }
        }),
    ...(successors === undefined ? {} : { successor: successors })
  })
}

export function createGameService(options: CreateGameServiceOptions): GameService {
  const initialSnapshot = options.initialSnapshot ?? loadInitialSnapshot(options.storage)

  // Seed journal rows are part of the authored snapshot. Insert them once with
  // their stable ids so pin/unpin updates the same row instead of inserting a
  // duplicate after a snapshot reset. Do not overwrite a persisted pin state.
  const persistedJournalIds = new Set(options.storage.journal.list().map((entry) => entry.id))
  for (const entry of initialSnapshot.journal) {
    if (persistedJournalIds.has(entry.id)) continue
    try {
      options.storage.journal.upsert(entry)
    } catch (error: unknown) {
      // A recovered boot snapshot may reference a deleted legacy world/hero.
      // Seeding its journal must not block startup; real FK bugs still surface
      // for any other constraint.
      if ((error as { code?: string }).code !== 'SQLITE_CONSTRAINT_FOREIGNKEY') {
        throw error
      }
    }
  }

  return new GameService(options.storage, initialSnapshot, {
    rng: options.rng,
    now: options.now,
    newId: options.newId,
    ...(options.death === undefined ? {} : { death: options.death }),
    ...(options.chat === undefined ? {} : { chat: options.chat })
  })
}

export function createSettingsService(
  options: SettingsServiceOptions = {}
): SettingsService {
  return new SettingsService(options)
}

export function createAiService(
  settingsService: AiSettingsSource,
  providerFactory?: AiProviderFactory
): AiService {
  return new AiService(settingsService, providerFactory)
}

/** Creates one independent graph of main-process services. */
export function createServices(options: CreateServicesOptions): AppServices {
  const settings = createSettingsService({
    userDataDir: options.userDataDir,
    safeStorage: options.safeStorage
  })
  const hardcore = createHardcoreService({
    storage: options.storage,
    now: options.now,
    ...(options.hardcoreBackupDir === undefined
      ? {}
      : { backupDir: options.hardcoreBackupDir }),
    ...(options.hardcoreEvents === undefined
      ? {}
      : { onEvent: options.hardcoreEvents })
  })
  const campaigns = createCampaignService({
    storage: options.storage,
    now: options.now,
    newId: options.newId,
    newSeed: options.newWorldSeed,
    onEvent: options.campaignEvents,
    mapBootstrap: createMapBootstrapService({ maps: options.storage.maps }),
    // Retention sweep before every list; boot also calls it explicitly.
    lazyMaintenance: async () => {
      await hardcore.purgeExpired()
    }
  })
  const chat = createChatService({ storage: options.storage })
  const heroes = createHeroService({
    storage: options.storage,
    onEvent: options.heroEvents
  })
  const companies = createCompanyService({
    storage: options.storage,
    onEvent: options.companyEvents
  })
  const successors = createSuccessorService({
    storage: options.storage,
    newId: options.newId,
    onEvent: options.successorEvents
  })
  // The intro and the hardcore finale use plain-text completions, never the
  // director envelope. Both are best-effort and have deterministic fallbacks.
  const ai = createAiService(settings, options.providerFactory)
  const worldIntro = createWorldIntroService({ chat, ai })
  const hardcoreEnding = createHardcoreEndingService({
    storage: options.storage,
    campaigns,
    chat,
    ai
  })
  const death = createDeathService({
    storage: options.storage,
    campaigns,
    chat,
    successors,
    hardcoreEnding,
    now: options.now,
    onEvent: options.deathEvents
  })
  const game = createGameService({
    storage: options.storage,
    initialSnapshot: options.initialSnapshot ?? loadBootSnapshot(options.storage),
    rng: options.rng,
    death,
    chat
  })
  const newGame = createNewGameService({
    storage: options.storage,
    heroes,
    game,
    intro: worldIntro,
    now: options.now
  })
  const director = createDirectorService(ai, game, companies, death)
  const testSession = new TestSessionService(game, options.testSession)
  const maps = createMapService({ maps: options.storage.maps, now: options.now })
  const mapContext = createMapContextService({ maps })
  const mapDirectives = createMapDirectiveService({
    maps,
    mapRepo: options.storage.maps,
    now: options.now
  })
  const mapMerchants = createMapMerchantService({
    maps,
    mapRepo: options.storage.maps,
    npcs: options.storage.npcs,
    now: options.now
  })

  return {
    game,
    settings,
    ai,
    director,
    testSession,
    campaigns,
    maps,
    mapContext,
    mapDirectives,
    mapMerchants,
    chat,
    heroes,
    newGame,
    companies,
    successors,
    death,
    hardcore,
    hardcoreEnding
  }
}

/**
 * The Phase 0 app has a single session. Prefer the last saved snapshot so a
 * restart resumes the campaign; use the authored seed only for a fresh install.
 */
function loadInitialSnapshot(storage: GameStorage): GameSnapshot {
  const seed = createInitialSnapshot()
  return storage.snapshots.latest(seed.sessionId)?.snapshot ?? seed
}

/**
 * Boot snapshot that follows the real world/hero registry instead of the
 * deleted legacy seed. The active world is preferred; if it has no playable
 * hero (for example after deleting it), the newest other world with a saved
 * hero session is adopted and made active.
 */
function loadBootSnapshot(storage: Storage): GameSnapshot {
  const activeWorld = storage.worlds.getActive()
  const worlds = storage.worlds.list()
  const orderedWorlds =
    activeWorld === null
      ? worlds
      : [activeWorld, ...worlds.filter((world) => world.id !== activeWorld.id)]

  for (const world of orderedWorlds) {
    const isActiveWorld = activeWorld?.id === world.id
    const playable = world.status === 'active' || world.status === 'setup'
    const archivedView =
      isActiveWorld &&
      (world.status === 'ending' ||
        world.status === 'ended' ||
        world.status === 'archived')
    if (!playable && !archivedView) continue

    const heroes = storage.heroes.list(world.id)
    const priority = (hero: (typeof heroes)[number]): number => {
      if (hero.id === world.activeHeroId) return 0
      if (hero.status === 'active') return 1
      if (hero.status === 'draft') return 2
      return 3
    }

    for (const hero of [...heroes].sort((left, right) => priority(left) - priority(right))) {
      if (hero.status === 'archived') continue
      if (!archivedView && hero.status === 'dead') continue
      const record = storage.snapshots.latestByHero(world.id, hero.id)
      if (record === null) continue

      if (!archivedView) {
        if (activeWorld?.id !== world.id) {
          storage.worlds.switchActive(world.id)
        }
        if (world.activeHeroId !== hero.id) {
          storage.heroes.switchActive(world.id, hero.id)
        }
      }
      return record.snapshot
    }
  }

  return createInitialSnapshot()
}

export { AiService, AiServiceError } from './aiService'
export type { AiServiceErrorCode, AiSettingsSource } from './aiService'
export {
  createMapContextService,
  MapContextService
} from './mapContextService'
export type { MapBrief, MapContextServiceOptions } from './mapContextService'
export {
  createMapDirectiveService,
  MapDirectiveError,
  MapDirectiveService
} from './mapDirectiveService'
export type {
  MapDirectiveErrorCode,
  MapDirectiveServiceOptions
} from './mapDirectiveService'
export {
  createMapMerchantService,
  MapMerchantError,
  MapMerchantService
} from './mapMerchantService'
export type {
  EnsureMerchantNpcResult,
  MapMerchantErrorCode,
  MapMerchantServiceOptions
} from './mapMerchantService'
export { CampaignService, CampaignServiceError, createCampaignService } from './campaignService'
export {
  createMapService,
  MapService,
  MapServiceError,
  REGION_DISCOVERY_RADIUS
} from './mapService'
export type {
  DiscoverNodeResult,
  MapDiscoveryEvent,
  MapServiceErrorCode,
  MapServiceOptions
} from './mapService'
export type {
  CampaignServiceErrorCode,
  CampaignServiceEvent,
  CampaignServiceOptions,
  CampaignStorage,
  CreateWorldOptions,
  WorldOverview,
  WorldSummary
} from './campaignService'
export {
  CHAT_RECAP_MAX_TOKENS,
  ChatService,
  ChatServiceError,
  createChatService
} from './chatService'
export type {
  BuildRecapOptions,
  ChatAppendOptions,
  ChatAppendRequest,
  ChatServiceErrorCode,
  ChatStorage
} from './chatService'
export { CompanyService, CompanyServiceError, createCompanyService } from './companyService'
export type {
  CompanyCompanionState,
  CompanyServiceErrorCode,
  CompanyServiceEvent,
  CompanyServiceOptions,
  CompanyStorage,
  CompanyView
} from './companyService'
export {
  DEATH_CAUSES,
  DeathService,
  DeathServiceError,
  createDeathService,
  isDeathCause
} from './deathService'
export type {
  DeathCause,
  DeathContext,
  DeathServiceErrorCode,
  DeathServiceEvent,
  DeathServiceOptions,
  DeathStorage,
  DefeatOutcome,
  SuccessorCancellation,
  SuccessorConfirmation,
  SuccessorState
} from './deathService'
export {
  HARDCORE_DELETE_PHRASE,
  HARDCORE_PURGE_DELAY_MS,
  HARDCORE_UNDO_WINDOW_MS,
  HardcoreService,
  HardcoreServiceError,
  createHardcoreService
} from './hardcoreService'
export type {
  HardcoreBackupInput,
  HardcoreDeleteResult,
  HardcorePurgeEntry,
  HardcorePurgeResult,
  HardcoreServiceErrorCode,
  HardcoreServiceEvent,
  HardcoreServiceOptions,
  HardcoreStorage,
  HardcoreUndoResult,
  HardcoreWorldView
} from './hardcoreService'
export {
  FINALE_MAX_CHARS,
  FINALE_MIN_CHARS,
  HardcoreEndingService,
  HardcoreEndingServiceError,
  buildFallbackFinale,
  buildFinaleCompletionRequest,
  createHardcoreEndingService,
  normalizeFinaleText
} from './hardcoreEndingService'
export type {
  HardcoreEndingServiceErrorCode,
  HardcoreEndingServiceOptions,
  HardcoreEndingServicePort,
  HardcoreEndingStorage,
  HardcoreFinaleContext,
  HardcoreFinaleOutcome
} from './hardcoreEndingService'
export { GameService, GameServiceError } from './gameService'
export type {
  GameChatPort,
  GameServiceErrorCode,
  GameServiceOptions,
  GameStorage
} from './gameService'
export { HeroService, HeroServiceError, createHeroService } from './heroService'
export type {
  HeroCard,
  HeroCompanySummary,
  HeroServiceErrorCode,
  HeroServiceEvent,
  HeroServiceOptions,
  HeroStorage
} from './heroService'
export {
  NewGameService,
  NewGameServiceError,
  createNewGameService
} from './newGameService'
export type {
  NewGameServiceErrorCode,
  NewGameServiceOptions,
  NewGameStorage
} from './newGameService'
export { SettingsService, SettingsServiceError } from './settingsService'
export type {
  SafeStorageAdapter,
  SettingsServiceErrorCode,
  SettingsServiceOptions
} from './settingsService'
export {
  SuccessorService,
  SuccessorServiceError,
  createSuccessorService
} from './successorService'
export type {
  SuccessorInput,
  SuccessorServiceErrorCode,
  SuccessorServiceEvent,
  SuccessorServiceOptions,
  SuccessorStorage
} from './successorService'
export { TradeService } from './tradeService'
export type { TradeServiceOptions } from './tradeService'
export { TestSessionError, TestSessionService } from './testSessionService'
export type {
  TestSessionErrorCode,
  TestSessionServiceOptions,
  TestSessionSnapshotSource
} from './testSessionService'
export {
  INTRO_ID_PREFIX,
  INTRO_MAX_CHARS,
  INTRO_MIN_CHARS,
  INTRO_TIMEOUT_MS,
  WorldIntroService,
  buildFallbackIntro,
  buildIntroCompletionRequest,
  buildIntroContext,
  createWorldIntroService,
  normalizeIntroText,
  worldIntroMessageId
} from './worldIntroService'
export type {
  WorldIntroAiPort,
  WorldIntroChatPort,
  WorldIntroContext,
  WorldIntroServiceOptions,
  WorldIntroServicePort
} from './worldIntroService'
