import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import { GameSnapshotSchema, type GameIntent, type GameSnapshot } from '@shared/contracts'
import { IpcChannels, type IpcChannel } from '@shared/ipc'
import type { HeroCardView } from '@shared/worldManagement'

import { registerIpcHandlers, type AiService, type GameService, type IpcRegistrar, type SettingsService } from '../../src/main/ipc'
import {
  createChatService, createDeathService, createSuccessorService,
  type ChatService, type DeathService
} from '../../src/main/services'
import {
  WORLD_A, WORLD_B, createCampaignServicesFixture, makeHeroInput, makeWorldDraft,
  type CampaignServicesFixture
} from './campaignServicesFixture'

type InvokeHandler = (event: unknown, ...args: unknown[]) => Promise<unknown>

function createHarness(fixture: CampaignServicesFixture) {
  const handlers = new Map<IpcChannel, InvokeHandler>()
  const ipc = { handle(channel: IpcChannel, listener: InvokeHandler) { handlers.set(channel, listener) } } as unknown as IpcRegistrar
  const snapshot = createInitialSnapshot()
  const gameService: GameService = {
    getSnapshot: async () => structuredClone(snapshot),
    dispatch: async (_intent: GameIntent): Promise<GameSnapshot> => { throw new Error('dispatch is not part of this route') }
  }
  const settingsService: SettingsService = {
    getSettings: async () => ({ providerId: 'test', baseUrl: 'https://example.com/v1', model: 'test', headers: {}, temperature: 0.7, maxTokens: 100, budgetUsd: 1 }),
    saveSettings: async (settings) => settings,
    hasApiKey: async () => true,
    setApiKey: async () => undefined,
    importOpenCodeKey: async () => undefined
  }
  const aiService: AiService = {
    testConnection: async () => ({ ok: true, message: 'ok' }),
    narrate: async () => ({ narration: '', addressed: [], suggestions: [] })
  }
  const chat = createChatService({ storage: fixture.storage })
  const successors = createSuccessorService({ storage: fixture.storage })
  const death = createDeathService({ storage: fixture.storage, campaigns: fixture.campaigns, chat, successors })

  registerIpcHandlers({
    ipc, gameService, settingsService, aiService, campaignService: fixture.campaigns,
    heroService: fixture.heroes, deathService: death, companyService: fixture.companies,
    getVersion: () => 'test'
  })

  return {
    fixture, chat, death, handlers,
    call: async (channel: IpcChannel, payload?: unknown) => {
      const handler = handlers.get(channel)
      if (handler === undefined) throw new Error(`missing ${channel}`)
      return handler(undefined, payload)
    }
  }
}

function deathSnapshot(worldId: string, heroId: string): GameSnapshot {
  const base = createInitialSnapshot()
  return GameSnapshotSchema.parse({
    ...base, schemaVersion: 3, sessionId: `session-${heroId}`, revision: 2,
    worldId, heroId, companyId: `company-${heroId}`,
    heroProfile: { name: base.character.name, species: base.character.species, background: base.character.background, level: 1, classes: base.character.classes, bio: '' },
    campaign: { ...base.campaign, status: 'active', ending: null },
    character: { ...base.character, id: heroId, hp: { ...base.character.hp, current: 0, temp: 0 }, conditions: ['dead'] },
    combat: null
  })
}

describe('successor death flow', () => {
  let harness: ReturnType<typeof createHarness>

  beforeEach(async () => { harness = createHarness(await createCampaignServicesFixture()) })
  afterEach(() => { harness.fixture.storage.close() })

  it('allows hero:create only in an empty world', async () => {
    const created = await harness.fixture.campaigns.createWorld(makeWorldDraft('Пустой мир'), { activate: false })
    const hero = (await harness.call(IpcChannels.heroCreate, {
      worldId: created.world.id, input: makeHeroInput('Первый', 'male')
    })) as HeroCardView

    expect(hero.status).toBe('draft')
    expect(hero.worldId).toBe(created.world.id)
    await expect(harness.call(IpcChannels.heroCreate, {
      worldId: created.world.id, input: makeHeroInput('Второй', 'female')
    })).rejects.toMatchObject({ code: 'hero-create-requires-successor' })
  })

  it('writes the death notice, reports the state and activates the heir', async () => {
    const predecessor = harness.fixture.heroA1
    const defeat = await harness.death.handleDefeat(WORLD_A, predecessor.id, 'character-death', {
      snapshot: deathSnapshot(WORLD_A, predecessor.id), seq: 1
    })
    expect(defeat.world.status).toBe('ending')

    const notice = harness.fixture.storage.chat.list(WORLD_A).find(
      (message) => message.role === 'assistant' && message.text.includes(predecessor.name)
    )
    expect(notice).toBeDefined()
    expect(notice?.text).toContain('наследник')
    expect(notice?.text).not.toMatch(/HP|урон|брос|d20|опыт/i)

    expect(await harness.call(IpcChannels.gameSuccessorState, {})).toMatchObject({
      canCreate: true, heroId: predecessor.id, heroName: predecessor.name, hardcore: false, reason: 'ready'
    })

    const successor = (await harness.call(IpcChannels.successorCreate, {
      worldId: WORLD_A, predecessorHeroId: predecessor.id, name: 'Бран', gender: 'male'
    })) as HeroCardView

    expect(successor.status).toBe('active')
    expect(successor.isActive).toBe(true)
    expect(harness.fixture.storage.worlds.get(WORLD_A)?.status).toBe('active')
    expect(harness.fixture.storage.worlds.get(WORLD_A)?.activeHeroId).toBe(successor.id)
    expect(harness.fixture.storage.heroes.get(WORLD_A, predecessor.id)?.status).toBe('dead')
    expect(await harness.call(IpcChannels.gameSuccessorState, {})).toMatchObject({
      canCreate: false, heroId: null, reason: 'no-dead-hero'
    })
  })

  it('survives a broken chat and keeps hardcore without a successor', async () => {
    const brokenChat = {
      buildRecap: harness.chat.buildRecap.bind(harness.chat),
      appendAssistant: async (): Promise<never> => { throw new Error('chat down') }
    } as unknown as ChatService
    const death = createDeathService({
      storage: harness.fixture.storage, campaigns: harness.fixture.campaigns, chat: brokenChat,
      successors: createSuccessorService({ storage: harness.fixture.storage })
    })

    const defeat = await death.handleDefeat(WORLD_B, harness.fixture.heroB1.id, 'tpk')
    expect(defeat.world.status).toBe('ending')
    expect(harness.fixture.storage.heroes.get(WORLD_B, harness.fixture.heroB1.id)?.status).toBe('dead')

    const hardcore = await harness.fixture.campaigns.createWorld(
      { ...makeWorldDraft('Хардкор'), hardcore: true }, { activate: false }
    )
    const hero = await harness.fixture.heroes.createHero(hardcore.world.id, makeHeroInput('Хард', 'male'))
    await harness.fixture.heroes.switchActiveHero(hardcore.world.id, hero.id)
    await harness.death.handleDefeat(hardcore.world.id, hero.id, 'character-death')

    expect(await harness.death.getSuccessorState(hardcore.world.id)).toMatchObject({
      canCreate: false, hardcore: true, reason: 'hardcore'
    })
  })
})
