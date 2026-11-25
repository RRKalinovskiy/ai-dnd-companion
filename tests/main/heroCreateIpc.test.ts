import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import {
  GameSnapshotSchema,
  type AiConnectionTest,
  type AiSettings,
  type GameIntent,
  type GameSnapshot
} from '@shared/contracts'
import { IpcChannels, type IpcChannel } from '@shared/ipc'
import { HeroCreateRequestSchema, SuccessorCreateRequestSchema } from '@shared/heroCreation'
import type { HeroCardView } from '@shared/worldManagement'
import type { HeroCreateInput } from '@shared/world'

import {
  registerIpcHandlers,
  type AiService,
  type GameService,
  type IpcRegistrar,
  type SettingsService
} from '../../src/main/ipc'
import {
  createChatService,
  createDeathService,
  createSuccessorService,
  type ChatService,
  type DeathService
} from '../../src/main/services'
import {
  WORLD_A,
  WORLD_B,
  createCampaignServicesFixture,
  makeHeroInput,
  makeWorldDraft,
  type CampaignServicesFixture
} from './campaignServicesFixture'

type InvokeHandler = (event: unknown, ...args: unknown[]) => Promise<unknown>

const UNKNOWN_WORLD = '99999999-9999-4999-8999-999999999999'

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

interface Harness {
  fixture: CampaignServicesFixture
  chat: ChatService
  death: DeathService
  handlers: Map<IpcChannel, InvokeHandler>
  call(channel: IpcChannel, payload?: unknown): Promise<unknown>
}

function createHarness(fixture: CampaignServicesFixture): Harness {
  const handlers = new Map<IpcChannel, InvokeHandler>()
  const ipc = {
    handle(channel: IpcChannel, listener: InvokeHandler) {
      handlers.set(channel, listener)
    }
  } as unknown as IpcRegistrar

  const snapshot = createInitialSnapshot()
  const gameService: GameService = {
    getSnapshot: async (): Promise<GameSnapshot> => structuredClone(snapshot),
    dispatch: async (_intent: GameIntent): Promise<GameSnapshot> => {
      throw new Error('game.dispatch is not part of the W3.2 IPC routes')
    }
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
    narrate: async () => ({ narration: '', addressed: [], suggestions: [] })
  }

  const chat = createChatService({ storage: fixture.storage })
  const successors = createSuccessorService({ storage: fixture.storage })
  const death = createDeathService({
    storage: fixture.storage,
    campaigns: fixture.campaigns,
    chat,
    successors
  })

  registerIpcHandlers({
    ipc,
    gameService,
    settingsService,
    aiService,
    campaignService: fixture.campaigns,
    heroService: fixture.heroes,
    deathService: death,
    companyService: fixture.companies,
    getVersion: () => 'test'
  })

  return {
    fixture,
    chat,
    death,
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

/** A valid v3 death snapshot for one fixture hero, at 0 HP/dead. */
function makeDeathSnapshot(
  fixture: CampaignServicesFixture,
  worldId: string,
  heroId: string
): GameSnapshot {
  const world = fixture.storage.worlds.require(worldId)
  const hero = fixture.storage.heroes.get(worldId, heroId)
  if (hero === null) {
    throw new Error(`fixture hero ${heroId} is missing`)
  }
  const company = fixture.storage.companies.get({ worldId, heroId })
  const base = createInitialSnapshot()
  const sessionId = `session-w32-${heroId}`

  return GameSnapshotSchema.parse({
    schemaVersion: 3,
    sessionId,
    revision: 3,
    world: world.config,
    worldId,
    heroId,
    heroProfile: hero.profile,
    companyId: company?.id ?? `company-${heroId}`,
    campaign: {
      ...base.campaign,
      status: 'active',
      ending: null,
      lastSessionId: sessionId
    },
    character: {
      ...base.character,
      id: heroId,
      name: hero.profile.name,
      gender: hero.gender ?? 'female',
      hp: { ...base.character.hp, current: 0, temp: 0 },
      conditions: ['dead'],
      inventory: structuredClone(base.character.inventory),
      currency: structuredClone(base.character.currency)
    },
    companions: [],
    combat: null,
    trade: null,
    journal: [],
    npcs: [],
    diceHistory: []
  })
}

describe('hero/successor creation IPC', () => {
  let harness: Harness

  beforeEach(async () => {
    harness = createHarness(await createCampaignServicesFixture())
  })

  afterEach(() => {
    harness?.fixture.storage.close()
  })

  it('registers both creation channels', () => {
    expect(harness.handlers.has(IpcChannels.heroCreate)).toBe(true)
    expect(harness.handlers.has(IpcChannels.successorCreate)).toBe(true)
  })

  it('creates the first draft hero only in an empty world and leaves activation to hero:switch', async () => {
    const empty = await harness.fixture.campaigns.createWorld(
      makeWorldDraft('Мир без героев'),
      { activate: false }
    )
    const input: HeroCreateInput = makeHeroInput('Новый герой', 'male')
    const request = HeroCreateRequestSchema.parse({ worldId: empty.world.id, input })

    const draft = (await harness.call(IpcChannels.heroCreate, request)) as HeroCardView

    expect(draft.worldId).toBe(empty.world.id)
    expect(draft.name).toBe('Новый герой')
    expect(draft.gender).toBe('male')
    expect(draft.genderDisplay).toBe('male')
    expect(draft.status).toBe('draft')
    expect(draft.isActive).toBe(false)
    expect(harness.fixture.storage.worlds.get(empty.world.id)?.activeHeroId).toBeNull()

    const active = (await harness.call(IpcChannels.heroSwitch, {
      worldId: empty.world.id,
      heroId: draft.id
    })) as HeroCardView

    expect(active.id).toBe(draft.id)
    expect(active.status).toBe('active')
    expect(active.isActive).toBe(true)
    expect(harness.fixture.storage.worlds.get(empty.world.id)?.activeHeroId).toBe(draft.id)
    expect(harness.fixture.storage.heroes.list(empty.world.id)).toHaveLength(1)
  })

  it('rejects a second hero in a populated world with the successor requirement', async () => {
    const input: HeroCreateInput = makeHeroInput('Второй герой', 'female')
    const request = HeroCreateRequestSchema.parse({ worldId: WORLD_A, input })

    await expect(
      harness.call(IpcChannels.heroCreate, request)
    ).rejects.toMatchObject({ code: 'hero-create-requires-successor' })

    expect(harness.fixture.storage.heroes.list(WORLD_A)).toHaveLength(2)
    expect(harness.fixture.storage.worlds.get(WORLD_A)?.activeHeroId).toBe(
      harness.fixture.heroA1.id
    )
  })

  it('requires a concrete gender and rejects stats, level and inventory input', async () => {
    const valid = makeHeroInput('Строгий герой', 'female')
    const createSpy = vi.spyOn(harness.fixture.heroes, 'createHero')

    await expect(
      harness.call(IpcChannels.heroCreate, {
        worldId: WORLD_A,
        input: {
          name: valid.name,
          species: valid.species,
          background: valid.background,
          classes: valid.classes
        }
      })
    ).rejects.toMatchObject({ code: 'invalid-hero-input' })
    expect(createSpy).not.toHaveBeenCalled()

    await expect(
      harness.call(IpcChannels.heroCreate, {
        worldId: WORLD_A,
        input: { ...valid, gender: 'other' }
      })
    ).rejects.toMatchObject({ code: 'invalid-hero-input' })
    expect(createSpy).not.toHaveBeenCalled()

    for (const extra of [
      { stats: { str: 30 } },
      { level: 5 },
      { inventory: [] }
    ]) {
      await expect(
        harness.call(IpcChannels.heroCreate, {
          worldId: WORLD_A,
          input: { ...valid, ...extra }
        })
      ).rejects.toMatchObject({ code: 'invalid-hero-input' })
    }
    expect(createSpy).not.toHaveBeenCalled()

    await expect(
      harness.call(IpcChannels.heroCreate, {
        worldId: WORLD_A,
        input: valid,
        extra: true
      })
    ).rejects.toMatchObject({ code: 'invalid-hero-input' })
    expect(createSpy).not.toHaveBeenCalled()
  })

  it('rejects an unknown world and never treats it as an empty roster', async () => {
    await expect(
      harness.call(IpcChannels.heroCreate, {
        worldId: UNKNOWN_WORLD,
        input: makeHeroInput('Ничей', 'female')
      })
    ).rejects.toMatchObject({ code: 'world-not-found' })
  })

  it('creates only for a dead predecessor: a living hero is a typed denial', async () => {
    const request = SuccessorCreateRequestSchema.parse({
      worldId: WORLD_A,
      predecessorHeroId: harness.fixture.heroA2.id,
      name: 'Бран',
      gender: 'male'
    })

    await expect(
      harness.call(IpcChannels.successorCreate, request)
    ).rejects.toMatchObject({ code: 'successor-predecessor-not-dead' })
    expect(harness.fixture.storage.worlds.get(WORLD_A)?.status).toBe('active')
  })

  it('full-inherits the sheet and records, activates the successor and is repeat-safe', async () => {
    await harness.chat.appendPlayer(WORLD_A, 'Мы идём к башне.')
    await harness.chat.appendAssistant(WORLD_A, 'Ветер несёт пепел.')
    harness.fixture.storage.personalJournal.add(
      { worldId: WORLD_A, heroId: harness.fixture.heroA1.id },
      {
        title: 'Карта под кроватью',
        body: 'Там лежит ключ.',
        important: true,
        tags: ['карта'],
        stableKey: 'journal:w32',
        source: 'player',
        visibility: 'player',
        status: 'active',
        importance: 3
      }
    )
    const snapshot = makeDeathSnapshot(
      harness.fixture,
      WORLD_A,
      harness.fixture.heroA1.id
    )
    const defeat = await harness.death.handleDefeat(
      WORLD_A,
      harness.fixture.heroA1.id,
      'character-death',
      { snapshot, seq: 1 }
    )
    expect(defeat.world.status).toBe('ending')
    const chatAfterDeath = harness.fixture.storage.chat.list(WORLD_A)
    const recapAfterDeath = harness.fixture.storage.worldRecaps.latest(WORLD_A)
    const predecessorSheetBefore = harness.fixture.storage.snapshots.latestByHero(
      WORLD_A,
      harness.fixture.heroA1.id
    )

    const request = SuccessorCreateRequestSchema.parse({
      worldId: WORLD_A,
      predecessorHeroId: harness.fixture.heroA1.id,
      name: '  Бран  ',
      gender: 'male'
    })
    const successor = (await harness.call(
      IpcChannels.successorCreate,
      request
    )) as HeroCardView

    expect(successor.id).not.toBe(harness.fixture.heroA1.id)
    expect(successor.name).toBe('Бран')
    expect(successor.gender).toBe('male')
    expect(successor.status).toBe('active')
    expect(successor.isActive).toBe(true)
    expect(successor.predecessorHeroId).toBe(harness.fixture.heroA1.id)
    expect(successor.worldId).toBe(WORLD_A)

    expect(harness.fixture.storage.worlds.get(WORLD_A)?.status).toBe('active')
    expect(harness.fixture.storage.worlds.get(WORLD_A)?.activeHeroId).toBe(successor.id)
    expect(harness.fixture.storage.heroes.get(WORLD_A, harness.fixture.heroA1.id)?.status).toBe(
      'dead'
    )

    const successorSheet = harness.fixture.storage.snapshots.latestByHero(
      WORLD_A,
      successor.id
    )
    expect(successorSheet?.snapshot.heroId).toBe(successor.id)
    expect(successorSheet?.snapshot.character.id).toBe(successor.id)
    expect(successorSheet?.snapshot.character.inventory).toEqual(
      snapshot.character.inventory
    )
    expect(successorSheet?.snapshot.character.currency).toEqual(
      snapshot.character.currency
    )

    const copiedJournal = harness.fixture.storage.personalJournal.list({
      worldId: WORLD_A,
      heroId: successor.id
    })
    expect(copiedJournal).toHaveLength(1)
    expect(copiedJournal[0]?.title).toBe('Карта под кроватью')
    expect(copiedJournal[0]?.originHeroId).toBe(harness.fixture.heroA1.id)

    // The old hero and its sheet are read-only after succession.
    expect(
      harness.fixture.storage.snapshots.latestByHero(
        WORLD_A,
        harness.fixture.heroA1.id
      )
    ).toEqual(predecessorSheetBefore)
    expect(harness.fixture.storage.chat.list(WORLD_A)).toEqual(chatAfterDeath)
    expect(harness.fixture.storage.worldRecaps.latest(WORLD_A)).toEqual(
      recapAfterDeath
    )

    const successorCount = harness.fixture.storage.heroes
      .list(WORLD_A)
      .filter((hero) => hero.predecessorHeroId === harness.fixture.heroA1.id)
    expect(successorCount).toHaveLength(1)

    const repeated = (await harness.call(IpcChannels.successorCreate, {
      ...request,
      name: 'Другое имя',
      gender: 'female'
    })) as HeroCardView

    expect(repeated.id).toBe(successor.id)
    expect(repeated.name).toBe('Бран')
    expect(repeated.isActive).toBe(true)
    expect(
      harness.fixture.storage.heroes
        .list(WORLD_A)
        .filter((hero) => hero.predecessorHeroId === harness.fixture.heroA1.id)
    ).toHaveLength(1)
  })

  it('denies a predecessor from another world without touching it', async () => {
    await harness.death.handleDefeat(
      WORLD_B,
      harness.fixture.heroB1.id,
      'character-death'
    )

    await expect(
      harness.call(IpcChannels.successorCreate, {
        worldId: WORLD_A,
        predecessorHeroId: harness.fixture.heroB1.id,
        name: 'Чужой',
        gender: 'female'
      })
    ).rejects.toMatchObject({ code: 'hero-cross-world' })

    expect(harness.fixture.storage.heroes.get(WORLD_B, harness.fixture.heroB1.id)?.status).toBe(
      'dead'
    )
    expect(
      harness.fixture.storage.heroes
        .list(WORLD_B)
        .filter((hero) => hero.predecessorHeroId === harness.fixture.heroB1.id)
    ).toHaveLength(0)
  })

  it('forbids a successor in a hardcore world', async () => {
    const hardcore = await harness.fixture.campaigns.createWorld(
      { ...makeWorldDraft('Мир Хардкор'), hardcore: true },
      { activate: false }
    )
    const hardcoreHero = await harness.fixture.heroes.createHero(
      hardcore.world.id,
      makeHeroInput('Хард', 'male')
    )
    await harness.fixture.heroes.switchActiveHero(hardcore.world.id, hardcoreHero.id)
    const snapshot = makeDeathSnapshot(
      harness.fixture,
      hardcore.world.id,
      hardcoreHero.id
    )
    await harness.death.handleDefeat(hardcore.world.id, hardcoreHero.id, 'tpk', {
      snapshot
    })

    await expect(
      harness.call(IpcChannels.successorCreate, {
        worldId: hardcore.world.id,
        predecessorHeroId: hardcoreHero.id,
        name: 'Нельзя',
        gender: 'female'
      })
    ).rejects.toMatchObject({ code: 'successor-hardcore-forbidden' })
  })

  it('rejects extra successor fields before the death service', async () => {
    const valid = {
      worldId: WORLD_A,
      predecessorHeroId: harness.fixture.heroA1.id,
      name: 'Бран',
      gender: 'male'
    }
    const confirmSpy = vi.spyOn(harness.death, 'confirmSuccessor')

    for (const extra of [
      { stats: { str: 30 } },
      { level: 9 },
      { inventory: [] },
      { extra: true }
    ]) {
      await expect(
        harness.call(IpcChannels.successorCreate, { ...valid, ...extra })
      ).rejects.toMatchObject({ code: 'invalid-hero-input' })
    }
    expect(confirmSpy).not.toHaveBeenCalled()

    await expect(
      harness.call(IpcChannels.successorCreate, {
        worldId: WORLD_A,
        predecessorHeroId: harness.fixture.heroA1.id,
        name: 'Без пола'
      })
    ).rejects.toMatchObject({ code: 'invalid-hero-input' })
    expect(confirmSpy).not.toHaveBeenCalled()
  })
})
