import { afterEach, describe, expect, it, vi } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type {
  AiConnectionTest,
  AiNarrationRequest,
  AiNarrationResponse,
  AiSettings,
  CharacterBuildInput,
  DirectorTurnRequest,
  GameIntent,
  GameSnapshot
} from '@shared/contracts'
import type {
  AiDirectorCompletion,
  AiDirectorCompletionRequest
} from '@shared/ai'
import { IpcChannels, type IpcChannel } from '@shared/ipc'

import { createDirectorProviderAdapter } from '../../src/main/aiDirector/directorProviderAdapter'
import { AiDirectorService } from '../../src/main/aiDirector/directorService'
import { NARRATION_STYLE_RULES } from '../../src/main/aiDirector/narrationStyle'
import { ProposalStore } from '../../src/main/aiDirector/proposalStore'
import {
  registerIpcHandlers,
  type AiService,
  type GameService,
  type IpcRegistrar,
  type SettingsService
} from '../../src/main/ipc'
import {
  GameService as MainGameService,
  createCampaignService,
  createHeroService,
  createNewGameService
} from '../../src/main/services'
import { createStorage, type Storage } from '../../src/storage'
import { WORLD_A, makeWorldDraft } from './campaignServicesFixture'

type InvokeHandler = (event: unknown, ...args: unknown[]) => Promise<unknown>

const NARRATION =
  'Дождь стучит по крыше. Трактирщик ставит кружку на стол и вытирает руки о фартук. За окном скрипит телега, кто-то ругается на мокрую лошадь.'

const SETTINGS: AiSettings = {
  providerId: 'test',
  baseUrl: 'https://example.com/v1',
  model: 'test-model',
  headers: {},
  temperature: 0.7,
  maxTokens: 100,
  budgetUsd: 1
}

const CONNECTION: AiConnectionTest = { ok: true, message: 'ok' }

function makeBuild(): CharacterBuildInput {
  return {
    name: 'Аэлита',
    species: 'Elf',
    background: 'Noble',
    gender: 'female',
    classes: [{ classId: 'fighter', level: 1 }],
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
    skillChoices: ['athletics', 'perception']
  }
}

interface Harness {
  storage: Storage
  snapshot: GameSnapshot
  handlers: Map<IpcChannel, InvokeHandler>
  completeDirector: ReturnType<typeof vi.fn>
  narrate: ReturnType<typeof vi.fn>
  call(channel: IpcChannel, payload?: unknown): Promise<unknown>
}

async function createHarness(): Promise<Harness> {
  const storage = createStorage(':memory:')
  const campaigns = createCampaignService({
    storage,
    newId: () => WORLD_A,
    newSeed: () => 'seed-style-test'
  })
  const heroes = createHeroService({ storage })
  const game = new MainGameService(storage, createInitialSnapshot())
  const newGame = createNewGameService({ storage, heroes, game })

  await campaigns.createWorld(makeWorldDraft('Мир А'), { activate: true })
  const snapshot = await newGame.startHeroSession(WORLD_A, makeBuild())

  const completeDirector = vi.fn(
    async (request: AiDirectorCompletionRequest): Promise<AiDirectorCompletion> => {
      const prompt = JSON.parse(request.userPrompt) as {
        turn: { turnId: string; seq: number }
      }
      return {
        raw: JSON.stringify({
          v: 1,
          turnId: prompt.turn.turnId,
          seq: prompt.turn.seq,
          narration: NARRATION,
          addressed: [],
          suggestions: [],
          directives: []
        })
      }
    }
  )

  const director = new AiDirectorService({
    provider: createDirectorProviderAdapter({ completeDirector }),
    actionPort: { applyAction: async () => undefined },
    store: new ProposalStore({ now: () => 0 })
  })

  const handlers = new Map<IpcChannel, InvokeHandler>()
  const ipc = {
    handle(channel: IpcChannel, listener: InvokeHandler) {
      handlers.set(channel, listener)
    }
  } as unknown as IpcRegistrar

  const narrate = vi.fn(
    async (_request: AiNarrationRequest): Promise<AiNarrationResponse> => {
      throw new Error('legacy narration prompt must not be used for a v3 new world')
    }
  )

  const gameService: GameService = {
    getSnapshot: () => game.getSnapshot(),
    dispatch: (_intent: GameIntent) => game.dispatch(_intent)
  }
  const settingsService: SettingsService = {
    getSettings: async () => SETTINGS,
    saveSettings: async () => SETTINGS,
    hasApiKey: async () => true,
    setApiKey: async () => undefined,
    importOpenCodeKey: async () => undefined
  }
  const aiService: AiService = {
    testConnection: async () => CONNECTION,
    narrate
  }

  registerIpcHandlers({
    ipc,
    gameService,
    settingsService,
    aiService,
    directorService: {
      handleTurn: (request: DirectorTurnRequest, current: GameSnapshot) =>
        director.handleTurn(request, current)
    },
    campaignService: campaigns,
    heroService: heroes,
    newGameService: newGame,
    getVersion: () => 'test'
  })

  return {
    storage,
    snapshot,
    handlers,
    completeDirector,
    narrate,
    call: async (channel, payload) => {
      const handler = handlers.get(channel)
      if (handler === undefined) {
        throw new Error(`No IPC handler registered for ${channel}`)
      }
      return handler(undefined, payload)
    }
  }
}

describe('new world v3 session uses the living-style director prompt', () => {
  let harness: Harness | null = null

  afterEach(() => {
    harness?.storage.close()
    harness = null
  })

  it('includes [СТИЛЬ СЦЕНЫ] and never falls back to the legacy narration prompt', async () => {
    harness = await createHarness()
    const { snapshot } = harness

    expect(snapshot.schemaVersion).toBe(3)
    expect(snapshot.worldId).toBe(WORLD_A)
    expect(snapshot.world.name).toBe('Мир А')

    const response = (await harness.call(IpcChannels.aiDirectorTurn, {
      playerIntent: 'Осматриваюсь по сторонам.'
    })) as { narration: string }

    expect(response.narration).toBe(NARRATION)
    expect(harness.narrate).not.toHaveBeenCalled()
    expect(harness.completeDirector).toHaveBeenCalledTimes(1)

    const request = harness.completeDirector.mock.calls[0]?.[0] as
      | AiDirectorCompletionRequest
      | undefined
    const systemPrompt = request?.systemPrompt ?? ''

    expect(systemPrompt).toContain('[СТИЛЬ СЦЕНЫ]')
    expect(systemPrompt).toContain(NARRATION_STYLE_RULES)
    expect(systemPrompt).toContain('[МИР]')
    expect(systemPrompt).toContain('Мир А')
    expect(systemPrompt).toContain('[ФОРМАТ ОТВЕТА]')
  })
})
