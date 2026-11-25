import { afterEach, describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type {
  AiConnectionTest,
  AiNarrationRequest,
  AiNarrationResponse,
  AiSettings,
  CharacterBuildInput,
  GameIntent,
  GameSnapshot
} from '@shared/contracts'
import { IpcChannels, type IpcChannel } from '@shared/ipc'
import { newGameSessionId, type LoadHeroSessionResult } from '@shared/newGame'
import type { HeroId, WorldId } from '@shared/world'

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
  createNewGameService,
  type CampaignService,
  type HeroService,
  type NewGameService
} from '../../src/main/services'
import { createStorage, type Storage } from '../../src/storage'
import { WORLD_A, WORLD_B, makeHeroInput, makeWorldDraft } from './campaignServicesFixture'

type InvokeHandler = (event: unknown, ...args: unknown[]) => Promise<unknown>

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

function makeBuild(overrides: Partial<CharacterBuildInput> = {}): CharacterBuildInput {
  return {
    name: 'Аэлита',
    species: 'Elf',
    background: 'Noble',
    gender: 'female',
    classes: [{ classId: 'fighter', level: 1 }],
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
    skillChoices: ['athletics', 'perception'],
    ...overrides
  }
}

interface Fixture {
  storage: Storage
  campaigns: CampaignService
  heroes: HeroService
  game: MainGameService
  newGame: NewGameService
  handlers: Map<IpcChannel, InvokeHandler>
  call(channel: IpcChannel, payload?: unknown): Promise<unknown>
}

async function createFixture(): Promise<Fixture> {
  const storage = createStorage(':memory:')
  let index = 0
  const ids = [WORLD_A, WORLD_B]
  const campaigns = createCampaignService({
    storage,
    newId: () => ids[index++] ?? WORLD_B,
    newSeed: () => 'seed-load-hero-test'
  })
  const heroes = createHeroService({ storage })
  const game = new MainGameService(storage, createInitialSnapshot())
  const newGame = createNewGameService({ storage, heroes, game })

  await campaigns.createWorld(makeWorldDraft('Мир А'), { activate: true })
  await campaigns.createWorld(makeWorldDraft('Мир Б'), { activate: false })

  const handlers = new Map<IpcChannel, InvokeHandler>()
  const ipc = {
    handle(channel: IpcChannel, listener: InvokeHandler) {
      handlers.set(channel, listener)
    }
  } as unknown as IpcRegistrar

  const gameService: GameService = {
    getSnapshot: () => game.getSnapshot(),
    dispatch: (intent: GameIntent) => game.dispatch(intent)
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
    narrate: async (_request: AiNarrationRequest): Promise<AiNarrationResponse> => {
      throw new Error('legacy narration path must not be used')
    }
  }

  registerIpcHandlers({
    ipc,
    gameService,
    settingsService,
    aiService,
    campaignService: campaigns,
    heroService: heroes,
    newGameService: newGame,
    getVersion: () => 'test'
  })

  return {
    storage,
    campaigns,
    heroes,
    game,
    newGame,
    handlers,
    call: async (channel, payload) => {
      const handler = handlers.get(channel)
      if (handler === undefined) {
        throw new Error(`No IPC handler registered for ${channel}`)
      }
      return handler(undefined, payload)
    }
  }
}

describe('game:load-hero-session IPC', () => {
  let fixture: Fixture | null = null

  afterEach(() => {
    fixture?.storage.close()
    fixture = null
  })

  it('registers the continuation channel and returns the persisted v3 snapshot', async () => {
    fixture = await createFixture()
    expect(fixture.handlers.has(IpcChannels.gameLoadHeroSession)).toBe(true)

    const snapshot = await fixture.newGame.startHeroSession(WORLD_A, makeBuild())
    const heroId = snapshot.heroId as HeroId

    // Start a second session in another world so loading A must move both
    // pointers back.
    await fixture.newGame.startHeroSession(
      WORLD_B,
      makeBuild({ name: 'Бран', gender: 'male' })
    )
    await fixture.campaigns.switchWorld(WORLD_B)

    const result = (await fixture.call(IpcChannels.gameLoadHeroSession, {
      worldId: WORLD_A,
      heroId
    })) as LoadHeroSessionResult

    expect(result.snapshot.schemaVersion).toBe(3)
    expect(result.snapshot.worldId).toBe(WORLD_A)
    expect(result.snapshot.world.id).toBe(WORLD_A)
    expect(result.snapshot.heroId).toBe(heroId)
    expect(result.snapshot.sessionId).toBe(newGameSessionId(WORLD_A, heroId))
    expect(result.snapshot.character.id).toBe(heroId)

    expect((await fixture.game.getSnapshot()).sessionId).toBe(result.snapshot.sessionId)
    expect(fixture.storage.worlds.getActive()?.id).toBe(WORLD_A)
    expect(fixture.storage.worlds.get(WORLD_A)?.activeHeroId).toBe(heroId)
    expect(fixture.storage.heroes.get(WORLD_A, heroId)?.status).toBe('active')
  })

  it('reports a typed session-not-found for a hero without a saved session', async () => {
    fixture = await createFixture()
    const draft = await fixture.heroes.createHero(
      WORLD_A,
      makeHeroInput('Без сессии')
    )

    await expect(
      fixture.call(IpcChannels.gameLoadHeroSession, {
        worldId: WORLD_A,
        heroId: draft.id
      })
    ).rejects.toMatchObject({ code: 'session-not-found' })
  })

  it('denies a hero paired with a foreign world', async () => {
    fixture = await createFixture()
    const snapshot = await fixture.newGame.startHeroSession(WORLD_A, makeBuild())
    const heroId = snapshot.heroId as HeroId

    await expect(
      fixture.call(IpcChannels.gameLoadHeroSession, {
        worldId: WORLD_B,
        heroId
      })
    ).rejects.toMatchObject({ code: 'hero-cross-world' })
  })

  it('rejects an unknown world and malformed ids before touching a session', async () => {
    fixture = await createFixture()
    const unknownWorld = '99999999-9999-4999-8999-999999999999' as WorldId

    await expect(
      fixture.call(IpcChannels.gameLoadHeroSession, {
        worldId: unknownWorld,
        heroId: '00000000-0000-4000-8000-000000000000'
      })
    ).rejects.toMatchObject({ code: 'world-not-found' })

    await expect(
      fixture.call(IpcChannels.gameLoadHeroSession, {
        worldId: WORLD_A,
        heroId: 'not-a-uuid'
      })
    ).rejects.toMatchObject({ code: 'invalid-new-game-input' })
  })
})
