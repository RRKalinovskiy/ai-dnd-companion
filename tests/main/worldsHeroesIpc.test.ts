import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type {
  AiConnectionTest,
  AiSettings,
  GameIntent,
  GameSnapshot
} from '@shared/contracts'
import { IpcChannels, type IpcChannel } from '@shared/ipc'
import type { WorldSummaryView } from '@shared/worldIpc'
import type { HeroCardView, WorldOverviewView } from '@shared/worldManagement'

import {
  registerIpcHandlers,
  type AiService,
  type GameService,
  type IpcRegistrar,
  type SettingsService
} from '../../src/main/ipc'
import {
  WORLD_A,
  WORLD_B,
  createCampaignServicesFixture,
  makeHeroInput,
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
      throw new Error('game.dispatch is not part of the W3.1 IPC routes')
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
    narrate: async () => ({ narration: 'Answer.', addressed: [], suggestions: [] })
  }

  registerIpcHandlers({
    ipc,
    gameService,
    settingsService,
    aiService,
    campaignService: fixture.campaigns,
    heroService: fixture.heroes,
    companyService: fixture.companies,
    getVersion: () => 'test'
  })

  return {
    fixture,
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

describe('world/hero management IPC', () => {
  let harness: Harness

  beforeEach(async () => {
    harness = createHarness(await createCampaignServicesFixture())
  })

  afterEach(() => {
    harness?.fixture.storage.close()
  })

  it('registers every switcher and hero selection channel', () => {
    for (const channel of [
      IpcChannels.worldList,
      IpcChannels.worldSwitch,
      IpcChannels.worldOverview,
      IpcChannels.worldArchive,
      IpcChannels.worldUnarchive,
      IpcChannels.heroList,
      IpcChannels.heroSwitch,
      IpcChannels.heroArchive,
      IpcChannels.heroActive
    ]) {
      expect(harness.handlers.has(channel), channel).toBe(true)
    }
  })

  it('lists worlds with exactly one active marker and no config or seed', async () => {
    const worlds = (await harness.call(IpcChannels.worldList)) as WorldSummaryView[]

    expect(worlds.length).toBeGreaterThanOrEqual(2)
    expect(worlds.filter((world) => world.isActive)).toHaveLength(1)
    expect(worlds.find((world) => world.id === WORLD_A)?.isActive).toBe(true)
    expect(worlds.find((world) => world.id === WORLD_B)?.isActive).toBe(false)
    expect(worlds.find((world) => world.id === WORLD_A)?.heroCount).toBe(2)

    for (const world of worlds) {
      expect(world).not.toHaveProperty('config')
      expect(world).not.toHaveProperty('seed')
    }
    expect(JSON.stringify(worlds)).not.toContain('seed-1-fixture')
  })

  it('switches the active world and returns its overview', async () => {
    const overview = (await harness.call(IpcChannels.worldSwitch, {
      worldId: WORLD_B
    })) as WorldOverviewView

    expect(overview.world.id).toBe(WORLD_B)
    expect(overview.world.isActive).toBe(true)
    expect(overview.activeHeroId).toBe(harness.fixture.heroB1.id)
    expect(overview.heroes.map((hero) => hero.worldId)).toEqual([
      WORLD_B,
      WORLD_B
    ])
    expect((await harness.fixture.campaigns.getActiveWorld())?.id).toBe(WORLD_B)

    const worlds = (await harness.call(IpcChannels.worldList)) as WorldSummaryView[]
    expect(worlds.filter((world) => world.isActive)).toHaveLength(1)
    expect(worlds.find((world) => world.isActive)?.id).toBe(WORLD_B)
  })

  it('returns one world overview without mixing the other roster', async () => {
    const overview = (await harness.call(IpcChannels.worldOverview, {
      worldId: WORLD_A
    })) as WorldOverviewView

    expect(overview.world.id).toBe(WORLD_A)
    expect(overview.world.isActive).toBe(true)
    expect(overview.activeHeroId).toBe(harness.fixture.heroA1.id)
    expect(overview.activeHero?.id).toBe(harness.fixture.heroA1.id)
    expect(overview.heroes.map((hero) => hero.id).sort()).toEqual(
      [harness.fixture.heroA1.id, harness.fixture.heroA2.id].sort()
    )
    expect(overview.heroes.every((hero) => hero.worldId === WORLD_A)).toBe(true)
    expect(overview.heroes.some((hero) => hero.id === harness.fixture.heroB1.id)).toBe(
      false
    )

    for (const hero of overview.heroes) {
      expect(hero).not.toHaveProperty('bio')
      expect(hero).not.toHaveProperty('journal')
      expect(hero).not.toHaveProperty('sheet')
    }
    expect(JSON.stringify(overview)).not.toContain('seed-1-fixture')
  })

  it('enforces active world archive rules and restores an archived world', async () => {
    await expect(
      harness.call(IpcChannels.worldArchive, { worldId: WORLD_A })
    ).rejects.toMatchObject({ code: 'world-active-archive' })

    const archived = (await harness.call(IpcChannels.worldArchive, {
      worldId: WORLD_B
    })) as WorldSummaryView
    expect(archived.id).toBe(WORLD_B)
    expect(archived.status).toBe('archived')
    expect(archived.isActive).toBe(false)

    await expect(
      harness.call(IpcChannels.worldSwitch, { worldId: WORLD_B })
    ).rejects.toMatchObject({ code: 'world-archived' })
    expect((await harness.fixture.campaigns.getActiveWorld())?.id).toBe(WORLD_A)

    const restored = (await harness.call(IpcChannels.worldUnarchive, {
      worldId: WORLD_B
    })) as WorldSummaryView
    expect(restored.id).toBe(WORLD_B)
    expect(restored.status).toBe('active')
    expect(restored.isActive).toBe(false)

    const switched = (await harness.call(IpcChannels.worldSwitch, {
      worldId: WORLD_B
    })) as WorldOverviewView
    expect(switched.world.isActive).toBe(true)
  })

  it('lists hero cards and switches the active hero with one active invariant', async () => {
    const heroes = (await harness.call(IpcChannels.heroList, {
      worldId: WORLD_A
    })) as HeroCardView[]

    expect(heroes).toHaveLength(2)
    expect(heroes.every((hero) => hero.worldId === WORLD_A)).toBe(true)
    expect(heroes.filter((hero) => hero.isActive)).toHaveLength(1)
    expect(heroes.find((hero) => hero.isActive)?.id).toBe(harness.fixture.heroA1.id)
    expect(heroes.every((hero) => hero.genderDisplay !== undefined)).toBe(true)

    const switched = (await harness.call(IpcChannels.heroSwitch, {
      worldId: WORLD_A,
      heroId: harness.fixture.heroA2.id
    })) as HeroCardView
    expect(switched.id).toBe(harness.fixture.heroA2.id)
    expect(switched.status).toBe('active')
    expect(switched.isActive).toBe(true)

    const after = (await harness.call(IpcChannels.heroList, {
      worldId: WORLD_A
    })) as HeroCardView[]
    expect(after.filter((hero) => hero.status === 'active')).toHaveLength(1)
    expect(after.find((hero) => hero.id === harness.fixture.heroA1.id)?.status).toBe(
      'draft'
    )
    expect(harness.fixture.storage.worlds.get(WORLD_A)?.activeHeroId).toBe(
      harness.fixture.heroA2.id
    )
  })

  it('archives only a draft hero and refuses the active or dead hero', async () => {
    // Active hero cannot be archived.
    await expect(
      harness.call(IpcChannels.heroArchive, {
        worldId: WORLD_A,
        heroId: harness.fixture.heroA1.id
      })
    ).rejects.toMatchObject({ code: 'hero-active-archive' })

    // Switch, then the previous active hero becomes a draft and is archiveable.
    await harness.call(IpcChannels.heroSwitch, {
      worldId: WORLD_A,
      heroId: harness.fixture.heroA2.id
    })
    const archived = (await harness.call(IpcChannels.heroArchive, {
      worldId: WORLD_A,
      heroId: harness.fixture.heroA1.id
    })) as HeroCardView
    expect(archived.id).toBe(harness.fixture.heroA1.id)
    expect(archived.status).toBe('archived')
    expect(archived.isActive).toBe(false)

    // A draft row authored directly by the repository (like a migrated
    // multi-hero roster) can also be archived.
    const draftRow = harness.fixture.storage.heroes.create(
      WORLD_A,
      makeHeroInput('Новый черновик', 'male')
    )
    const archivedDraft = (await harness.call(IpcChannels.heroArchive, {
      worldId: WORLD_A,
      heroId: draftRow.id
    })) as HeroCardView
    expect(archivedDraft.status).toBe('archived')

    // A dead hero is terminal and read-only.
    await harness.fixture.heroes.markHeroDead(WORLD_B, harness.fixture.heroB1.id)
    expect(
      await harness.call(IpcChannels.heroActive, { worldId: WORLD_B })
    ).toBeNull()
    await expect(
      harness.call(IpcChannels.heroArchive, {
        worldId: WORLD_B,
        heroId: harness.fixture.heroB1.id
      })
    ).rejects.toMatchObject({ code: 'hero-dead-archive' })
    await expect(
      harness.call(IpcChannels.heroSwitch, {
        worldId: WORLD_B,
        heroId: harness.fixture.heroB1.id
      })
    ).rejects.toMatchObject({ code: 'hero-unavailable' })
  })

  it('returns the active hero of a non-active world without switching it', async () => {
    const active = (await harness.call(IpcChannels.heroActive, {
      worldId: WORLD_B
    })) as HeroCardView | null

    expect(active?.id).toBe(harness.fixture.heroB1.id)
    expect(active?.worldId).toBe(WORLD_B)
    expect(active?.isActive).toBe(true)
    expect((await harness.fixture.campaigns.getActiveWorld())?.id).toBe(WORLD_A)
  })

  it('denies a hero from another world and leaves that world untouched', async () => {
    await expect(
      harness.call(IpcChannels.heroSwitch, {
        worldId: WORLD_A,
        heroId: harness.fixture.heroB1.id
      })
    ).rejects.toMatchObject({ code: 'hero-cross-world' })

    await expect(
      harness.call(IpcChannels.heroArchive, {
        worldId: WORLD_A,
        heroId: harness.fixture.heroB1.id
      })
    ).rejects.toMatchObject({ code: 'hero-cross-world' })

    const worldBHeroes = (await harness.call(IpcChannels.heroList, {
      worldId: WORLD_B
    })) as HeroCardView[]
    expect(worldBHeroes.filter((hero) => hero.isActive)).toHaveLength(1)
    expect(worldBHeroes.find((hero) => hero.isActive)?.id).toBe(
      harness.fixture.heroB1.id
    )
    expect((await harness.fixture.heroes.getActiveHero(WORLD_B))?.id).toBe(
      harness.fixture.heroB1.id
    )
  })

  it('validates ids strictly and rejects unknown fields before the service', async () => {
    const switchSpy = vi.spyOn(harness.fixture.campaigns, 'switchWorld')

    await expect(
      harness.call(IpcChannels.worldSwitch, {
        worldId: WORLD_A,
        extra: true
      })
    ).rejects.toMatchObject({ code: 'invalid-world-input' })
    expect(switchSpy).not.toHaveBeenCalled()

    await expect(
      harness.call(IpcChannels.worldSwitch, { worldId: 'not-a-world' })
    ).rejects.toMatchObject({ code: 'invalid-world-input' })

    await expect(
      harness.call(IpcChannels.worldOverview, { worldId: UNKNOWN_WORLD })
    ).rejects.toMatchObject({ code: 'world-not-found' })

    await expect(
      harness.call(IpcChannels.worldList, { unexpected: true })
    ).rejects.toMatchObject({ code: 'invalid-world-input' })

    await expect(
      harness.call(IpcChannels.heroSwitch, { worldId: WORLD_A })
    ).rejects.toMatchObject({ code: 'invalid-hero-input' })

    await expect(
      harness.call(IpcChannels.heroArchive, {
        worldId: WORLD_A,
        heroId: 'not-a-hero'
      })
    ).rejects.toMatchObject({ code: 'invalid-hero-input' })
  })

  it('reports a typed unavailable service instead of leaking an internal error', async () => {
    const handlers = new Map<IpcChannel, InvokeHandler>()
    const ipc = {
      handle(channel: IpcChannel, listener: InvokeHandler) {
        handlers.set(channel, listener)
      }
    } as unknown as IpcRegistrar
    const snapshot = createInitialSnapshot()
    registerIpcHandlers({
      ipc,
      gameService: {
        getSnapshot: async () => snapshot,
        dispatch: async () => {
          throw new Error('not used')
        }
      },
      settingsService: {
        getSettings: async () => SETTINGS,
        saveSettings: async () => SETTINGS,
        hasApiKey: async () => true,
        setApiKey: async () => undefined,
        importOpenCodeKey: async () => undefined
      },
      aiService: {
        testConnection: async () => CONNECTION,
        narrate: async () => ({ narration: '', addressed: [], suggestions: [] })
      },
      getVersion: () => 'test'
    })

    const call = async (channel: IpcChannel, payload?: unknown): Promise<unknown> => {
      const handler = handlers.get(channel)
      if (handler === undefined) {
        throw new Error(`No handler for ${channel}`)
      }
      return handler(undefined, payload)
    }

    await expect(call(IpcChannels.worldList)).rejects.toMatchObject({
      code: 'world-service-unavailable'
    })
    await expect(
      call(IpcChannels.heroList, { worldId: WORLD_A })
    ).rejects.toMatchObject({ code: 'hero-service-unavailable' })
  })
})
