import { contextBridge, ipcRenderer } from 'electron'
import type {
  AiConnectionTest,
  AiSettings,
  DirectorTurnRequest,
  GameIntent,
  GameSnapshot
} from '../shared/contracts'
import type { AiModelListResult } from '../shared/models'
import type {
  DirectorConfirmRequest,
  DirectorConfirmResponse,
  DirectorTurnResponse
} from '../shared/ai'
import { FEATURE_FLAGS } from '../shared/features'
import type {
  ChatAppendRequest,
  ChatLoadRequest,
  ChatPageRequest
} from '../shared/chat'
import {
  IpcChannels,
  type DndApi,
  type IpcChannel,
  type TestSessionApi
} from '../shared/ipc'
import type { ChatMessage, WorldRecap } from '../shared/world'
import type {
  MapPackSummary,
  MapSummary,
  MapTravelRequest,
  MapTravelResult,
  MapView,
  MapViewRequest
} from '../shared/map'
import type {
  WorldCreateRequest,
  WorldCreateResult,
  WorldPreview,
  WorldPreviewRequest,
  WorldSummaryView
} from '../shared/worldIpc'
import type {
  HeroActiveRequest,
  HeroArchiveRequest,
  HeroCardView,
  HeroDeleteRequest,
  HeroDeleteResult,
  HeroListRequest,
  HeroSwitchRequest,
  WorldArchiveRequest,
  WorldDeleteRequest,
  WorldDeleteResult,
  WorldIdRequest,
  WorldOverviewView,
  WorldSwitchRequest,
  WorldUnarchiveRequest
} from '../shared/worldManagement'
import type {
  HeroCreateRequest,
  SuccessorCreateRequest
} from '../shared/heroCreation'
import type {
  LoadHeroSessionRequest,
  LoadHeroSessionResult,
  StartHeroRequest,
  StartHeroResult
} from '../shared/newGame'
import type { SuccessorStateView } from '../shared/successor'
import type { SessionStatusView } from '../shared/sessionStatus'
import type {
  TestDispatchRequest,
  TestSessionRef,
  TestSessionState,
  TestStartCombatRequest,
  TestStartTradeRequest
} from '../shared/testHarness'
import type {
  PolygonCloseResult,
  PolygonDispatchRequest,
  PolygonStartRequest
} from '../shared/polygon'

function invoke<TResult>(channel: IpcChannel, ...args: unknown[]): Promise<TResult> {
  return ipcRenderer.invoke(channel, ...args) as Promise<TResult>
}

const baseApi: Omit<DndApi, 'test'> = {
  game: {
    getSnapshot: () => invoke<GameSnapshot>(IpcChannels.gameGetSnapshot),
    dispatch: (intent: GameIntent) => invoke<GameSnapshot>(IpcChannels.gameDispatch, intent),
    startHero: (request: StartHeroRequest) =>
      invoke<StartHeroResult>(IpcChannels.gameStartHero, request),
    loadHeroSession: (request: LoadHeroSessionRequest) =>
      invoke<LoadHeroSessionResult>(IpcChannels.gameLoadHeroSession, request),
    successorState: () =>
      invoke<SuccessorStateView>(IpcChannels.gameSuccessorState, {}),
    sessionStatus: () =>
      invoke<SessionStatusView>(IpcChannels.gameSessionStatus, {}),
    finalizeHardcore: () =>
      invoke<SessionStatusView>(IpcChannels.gameFinalizeHardcore, {})
  },
  ai: {
    getSettings: () => invoke<AiSettings>(IpcChannels.aiGetSettings),
    saveSettings: (settings: AiSettings) => invoke<AiSettings>(IpcChannels.aiSaveSettings, settings),
    hasApiKey: () => invoke<boolean>(IpcChannels.aiHasApiKey),
    setApiKey: (key: string) => invoke<void>(IpcChannels.aiSetApiKey, key),
    importOpenCodeKey: () => invoke<void>(IpcChannels.aiImportOpenCodeKey),
    testConnection: () => invoke<AiConnectionTest>(IpcChannels.aiTestConnection),
    directorTurn: (request: DirectorTurnRequest) =>
      invoke<DirectorTurnResponse>(IpcChannels.aiDirectorTurn, request),
    directorConfirm: (request: DirectorConfirmRequest) =>
      invoke<DirectorConfirmResponse>(IpcChannels.aiDirectorConfirm, request)
  },
  settings: {
    listModels: () => invoke<AiModelListResult>(IpcChannels.settingsListModels)
  },
  chat: {
    load: (request: ChatLoadRequest = {}) =>
      invoke<ChatMessage[]>(IpcChannels.chatLoad, request),
    append: (request: ChatAppendRequest) =>
      invoke<ChatMessage>(IpcChannels.chatAppend, request),
    page: (request: ChatPageRequest = {}) =>
      invoke<ChatMessage[]>(IpcChannels.chatPage, request),
    recap: () => invoke<WorldRecap | null>(IpcChannels.chatRecap)
  },
  worlds: {
    preview: (request: WorldPreviewRequest) =>
      invoke<WorldPreview>(IpcChannels.worldPreview, request),
    create: (request: WorldCreateRequest) =>
      invoke<WorldCreateResult>(IpcChannels.worldCreate, request),
    list: () => invoke<WorldSummaryView[]>(IpcChannels.worldList),
    switch: (request: WorldSwitchRequest) =>
      invoke<WorldOverviewView>(IpcChannels.worldSwitch, request),
    overview: (request: WorldIdRequest) =>
      invoke<WorldOverviewView>(IpcChannels.worldOverview, request),
    archive: (request: WorldArchiveRequest) =>
      invoke<WorldSummaryView>(IpcChannels.worldArchive, request),
    unarchive: (request: WorldUnarchiveRequest) =>
      invoke<WorldSummaryView>(IpcChannels.worldUnarchive, request),
    delete: (request: WorldDeleteRequest) =>
      invoke<WorldDeleteResult>(IpcChannels.worldDelete, request)
  },
  polygon: {
    start: (request: PolygonStartRequest = {}) =>
      invoke<TestSessionState>(IpcChannels.polygonStart, request),
    dispatch: (request: PolygonDispatchRequest) =>
      invoke<TestSessionState>(IpcChannels.polygonDispatch, request),
    close: () => invoke<PolygonCloseResult>(IpcChannels.polygonClose)
  },
  map: {
    list: () => invoke<MapSummary[]>(IpcChannels.mapList),
    view: (request: MapViewRequest) =>
      invoke<MapView>(IpcChannels.mapView, request),
    travel: (request: MapTravelRequest) =>
      invoke<MapTravelResult>(IpcChannels.mapTravel, request),
    packs: () => invoke<MapPackSummary[]>(IpcChannels.mapPacks)
  },
  heroes: {
    list: (request: HeroListRequest) =>
      invoke<HeroCardView[]>(IpcChannels.heroList, request),
    create: (request: HeroCreateRequest) =>
      invoke<HeroCardView>(IpcChannels.heroCreate, request),
    createSuccessor: (request: SuccessorCreateRequest) =>
      invoke<HeroCardView>(IpcChannels.successorCreate, request),
    switch: (request: HeroSwitchRequest) =>
      invoke<HeroCardView>(IpcChannels.heroSwitch, request),
    archive: (request: HeroArchiveRequest) =>
      invoke<HeroCardView>(IpcChannels.heroArchive, request),
    delete: (request: HeroDeleteRequest) =>
      invoke<HeroDeleteResult>(IpcChannels.heroDelete, request),
    active: (request: HeroActiveRequest) =>
      invoke<HeroCardView | null>(IpcChannels.heroActive, request)
  },
  app: {
    getVersion: () => invoke<string>(IpcChannels.appGetVersion)
  }
}

const testApi: TestSessionApi = {
  startCombat: (request: TestStartCombatRequest) =>
    invoke<TestSessionState>(IpcChannels.testStartCombat, request),
  startTrade: (request: TestStartTradeRequest) =>
    invoke<TestSessionState>(IpcChannels.testStartTrade, request),
  dispatch: (request: TestDispatchRequest) =>
    invoke<TestSessionState>(IpcChannels.testDispatch, request),
  reset: (request: TestSessionRef = {}) =>
    invoke<TestSessionState>(IpcChannels.testReset, request),
  close: (request: TestSessionRef = {}) =>
    invoke<TestSessionState>(IpcChannels.testClose, request)
}

const api: DndApi = FEATURE_FLAGS.testTools
  ? { ...baseApi, test: testApi }
  : baseApi

contextBridge.exposeInMainWorld('dnd', api)
