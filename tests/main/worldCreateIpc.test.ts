import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type { AiConnectionTest, AiSettings, GameIntent, GameSnapshot } from '@shared/contracts'
import { IpcChannels, type IpcChannel } from '@shared/ipc'
import { WorldConfigDraftSchema, type WorldConfigDraft } from '@shared/world'
import type {
  WorldCreateResult,
  WorldPreview
} from '@shared/worldIpc'

import {
  registerIpcHandlers,
  type AiService,
  type GameService,
  type IpcRegistrar,
  type SettingsService
} from '../../src/main/ipc'
import { compileWorldPrompt } from '../../src/main/ai/worldPrompt'
import { createPreviewCampaignState } from '../../src/main/ai/worldPreview'
import { createCampaignService, type CampaignService } from '../../src/main/services'
import { createStorage, type Storage } from '../../src/storage'

type InvokeHandler = (event: unknown, ...args: unknown[]) => Promise<unknown>

const CREATED_WORLD_ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const RENDERER_SEED = 'renderer-seed-1234'
const MAIN_SEED = 'seed-main-0001'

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

function makeDraft(overrides: Partial<WorldConfigDraft> = {}): WorldConfigDraft {
  return WorldConfigDraftSchema.parse({
    name: 'Ashen Crown',
    genreId: 'dark-fantasy',
    toneId: 'grim',
    setting: {
      region: 'Hollow Ford',
      description: 'A village on the river road.'
    },
    sessionLength: 'campaign',
    goal: { kind: 'preset', presetId: 'uncover-truth' },
    difficulty: 'balanced',
    hardcore: false,
    contentBoundaries: {
      lines: ['graphic torture'],
      veils: ['romance'],
      notes: 'Fade to black.'
    },
    ...overrides
  })
}

interface Harness {
  storage: Storage
  campaigns: CampaignService
  handlers: Map<IpcChannel, InvokeHandler>
  call(channel: IpcChannel, payload?: unknown): Promise<unknown>
}

function createHarness(): Harness {
  const storage = createStorage(':memory:')
  const campaigns = createCampaignService({
    storage,
    newId: () => CREATED_WORLD_ID,
    newSeed: () => MAIN_SEED
  })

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
      throw new Error('game.dispatch is not part of the world IPC')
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
    campaignService: campaigns,
    getVersion: () => 'test'
  })

  return {
    storage,
    campaigns,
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

describe('world creation IPC', () => {
  let harness: Harness

  beforeEach(() => {
    harness = createHarness()
  })

  afterEach(() => {
    harness.storage.close()
  })

  it('registers both world channels', () => {
    expect(harness.handlers.has(IpcChannels.worldPreview)).toBe(true)
    expect(harness.handlers.has(IpcChannels.worldCreate)).toBe(true)
  })

  it('previews a draft with the runtime compiler and no seed or id', async () => {
    const draft = makeDraft({ seed: RENDERER_SEED })
    const preview = (await harness.call(IpcChannels.worldPreview, {
      draft
    })) as WorldPreview

    expect(preview).not.toHaveProperty('id')
    expect(preview).not.toHaveProperty('seed')
    expect(preview.name).toBe('Ashen Crown')
    expect(preview.genreId).toBe('dark-fantasy')
    expect(preview.toneId).toBe('grim')
    expect(preview.setting.region).toBe('Hollow Ford')
    expect(preview.goal).toEqual({
      kind: 'preset',
      presetId: 'uncover-truth'
    })
    expect(preview.difficulty).toBe('balanced')
    expect(preview.contentBoundaries.lines).toEqual(['graphic torture'])
    expect(preview.prompt.worldChars).toBeLessThanOrEqual(1600)
    expect(preview.prompt.systemChars).toBeLessThanOrEqual(2600)
    expect(preview.prompt.worldBlock).toContain('Ashen Crown')
    expect(preview.prompt.worldBlock).toContain('genreId): dark-fantasy')
    expect(preview.prompt.worldBlock).toContain('hardcore: false')
    expect(JSON.stringify(preview)).not.toContain(RENDERER_SEED)
  })

  it('rejects an unknown field and a renderer-supplied world id', async () => {
    const draft = makeDraft()

    await expect(
      harness.call(IpcChannels.worldPreview, {
        draft: { ...draft, id: CREATED_WORLD_ID }
      })
    ).rejects.toMatchObject({ code: 'invalid-world-input' })

    await expect(
      harness.call(IpcChannels.worldCreate, {
        draft,
        hardcore: false,
        hardcoreAcknowledged: false,
        worldId: CREATED_WORLD_ID
      })
    ).rejects.toMatchObject({ code: 'invalid-world-input' })
  })

  it('creates an active world with a main-owned id and seed', async () => {
    const draft = makeDraft({ seed: RENDERER_SEED })
    const result = (await harness.call(IpcChannels.worldCreate, {
      draft,
      hardcore: true,
      hardcoreAcknowledged: true
    })) as WorldCreateResult

    expect(result.world.id).toBe(CREATED_WORLD_ID)
    expect(result.world.name).toBe('Ashen Crown')
    expect(result.world.status).toBe('active')
    expect(result.world.isActive).toBe(true)
    expect(result.world.hardcore).toBe(true)
    expect(result.world.activeHeroId).toBeNull()
    expect(result.world.heroCount).toBe(0)

    const stored = harness.storage.worlds.get(CREATED_WORLD_ID)
    expect(stored).not.toBeNull()
    expect(stored?.config.id).toBe(CREATED_WORLD_ID)
    expect(stored?.config.seed).toBe(MAIN_SEED)
    expect(stored?.config.seed).not.toBe(RENDERER_SEED)
    expect(stored?.config.hardcore).toBe(true)
    expect(harness.storage.worlds.getActive()?.id).toBe(CREATED_WORLD_ID)
    expect(JSON.stringify(result)).not.toContain(RENDERER_SEED)
    expect(JSON.stringify(result)).not.toContain(MAIN_SEED)
  })

  it('returns exactly the runtime world block for the created config', async () => {
    const draft = makeDraft()
    const preview = (await harness.call(IpcChannels.worldPreview, {
      draft
    })) as WorldPreview

    const result = (await harness.call(IpcChannels.worldCreate, {
      draft,
      hardcore: false,
      hardcoreAcknowledged: false
    })) as WorldCreateResult

    const stored = harness.storage.worlds.get(result.world.id)
    expect(stored).not.toBeNull()
    if (stored === null) throw new Error('expected a stored world')

    const runtime = compileWorldPrompt(stored.config, createPreviewCampaignState())
    expect(preview.prompt.worldBlock).toBe(runtime.worldBlock)
    expect(preview.prompt.campaignBlock).toBe(runtime.campaignBlock)
    expect(preview.prompt.systemPrefix).toBe(runtime.systemPrefix)
  })

  it('rejects hardcore without acknowledgement before the service', async () => {
    const spy = vi.spyOn(harness.campaigns, 'createWorld')
    const before = harness.storage.worlds.registry().worlds.length

    await expect(
      harness.call(IpcChannels.worldCreate, {
        draft: makeDraft(),
        hardcore: true,
        hardcoreAcknowledged: false
      })
    ).rejects.toMatchObject({ code: 'hardcore-ack-required' })

    expect(spy).not.toHaveBeenCalled()
    expect(harness.storage.worlds.registry().worlds.length).toBe(before)
  })

  it('rejects an invalid draft and creates no world', async () => {
    const before = harness.storage.worlds.registry().worlds.length

    await expect(
      harness.call(IpcChannels.worldCreate, {
        draft: { ...makeDraft(), name: 'A' },
        hardcore: false,
        hardcoreAcknowledged: false
      })
    ).rejects.toMatchObject({ code: 'invalid-world-input' })

    expect(harness.storage.worlds.registry().worlds.length).toBe(before)
  })
})
