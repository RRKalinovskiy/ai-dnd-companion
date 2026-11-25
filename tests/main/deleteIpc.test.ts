import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '../../src/content/seed'
import type {
  AiConnectionTest,
  AiSettings,
  GameSnapshot,
  JournalEntry
} from '../../src/shared/contracts'
import { IpcChannels, type IpcChannel } from '../../src/shared/ipc'
import type { WorldId } from '../../src/shared/world'
import {
  registerIpcHandlers,
  type AiService,
  type GameService,
  type IpcRegistrar,
  type SettingsService
} from '../../src/main/ipc'
import { createGameService } from '../../src/main/services'
import { createStorage, type Storage } from '../../src/storage'
import {
  createCampaignServicesFixture,
  WORLD_A,
  WORLD_B,
  type CampaignServicesFixture
} from './campaignServicesFixture'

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

interface HarnessOptions {
  storage: Storage
  gameService: GameService
  campaignService: CampaignServicesFixture['campaigns']
  heroService: CampaignServicesFixture['heroes']
}

interface Harness {
  handlers: Map<IpcChannel, InvokeHandler>
  call(channel: IpcChannel, payload?: unknown): Promise<unknown>
}

function createHarness(options: HarnessOptions): Harness {
  const handlers = new Map<IpcChannel, InvokeHandler>()
  const ipc = {
    handle(channel: IpcChannel, listener: InvokeHandler) {
      handlers.set(channel, listener)
    }
  } as unknown as IpcRegistrar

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
    gameService: options.gameService,
    settingsService,
    aiService,
    campaignService: options.campaignService,
    heroService: options.heroService,
    getVersion: () => 'test'
  })

  return {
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

function journalEntryFromScoped(
  entry: ReturnType<Storage['personalJournal']['add']>
): JournalEntry {
  return {
    id: entry.id,
    title: entry.title,
    body: entry.body,
    important: entry.important,
    tags: [...entry.tags],
    ...(entry.sessionId === undefined ? {} : { sessionId: entry.sessionId }),
    createdAt: entry.createdAt
  }
}

function heroSnapshot(worldId: WorldId, heroId: string, journal: JournalEntry[]): GameSnapshot {
  const base = createInitialSnapshot()
  return {
    ...base,
    schemaVersion: 3,
    worldId,
    heroId,
    journal
  }
}

async function expectIpcError(
  call: () => Promise<unknown>,
  code: string
): Promise<void> {
  try {
    await call()
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(Error)
    expect((error as { code?: string }).code).toBe(code)
    return
  }
  throw new Error(`Expected IPC failure with code "${code}".`)
}

function countBy(
  storage: Storage,
  table: string,
  column: string,
  value: string
): number {
  const quotedTable = `"${table.replace(/"/g, '""')}"`
  const quotedColumn = `"${column.replace(/"/g, '""')}"`
  return (
    storage.db
      .prepare<[string], { count: number }>(
        `SELECT count(*) AS count FROM ${quotedTable} WHERE ${quotedColumn} = ?`
      )
      .get(value)?.count ?? 0
  )
}

describe('journal delete through game:dispatch', () => {
  let fixture: CampaignServicesFixture
  let harness: Harness
  let game: GameService
  let scopedEntry: ReturnType<Storage['personalJournal']['add']>
  let scope: { worldId: WorldId; heroId: string }

  beforeEach(async () => {
    fixture = await createCampaignServicesFixture()
    scope = { worldId: WORLD_A, heroId: fixture.heroA1.id }
    scopedEntry = fixture.storage.personalJournal.add(scope, {
      title: 'Секретная заметка',
      body: 'Содержимое не должно попасть в ошибку.',
      important: false,
      tags: []
    })

    game = createGameService({
      storage: fixture.storage,
      initialSnapshot: heroSnapshot(WORLD_A, fixture.heroA1.id, [
        journalEntryFromScoped(scopedEntry)
      ])
    })
    harness = createHarness({
      storage: fixture.storage,
      gameService: game,
      campaignService: fixture.campaigns,
      heroService: fixture.heroes
    })
  })

  afterEach(() => {
    fixture.storage.close()
  })

  it('removes the scoped entry from the snapshot and storage using the active scope', async () => {
    const snapshot = (await harness.call(IpcChannels.gameDispatch, {
      type: 'journal.delete',
      id: scopedEntry.id
    })) as GameSnapshot

    expect(snapshot.journal).toEqual([])
    expect(fixture.storage.personalJournal.get(scope, scopedEntry.id)).toBeNull()
  })

  it('removes an entry written by journal.add', async () => {
    const added = (await harness.call(IpcChannels.gameDispatch, {
      type: 'journal.add',
      entry: {
        title: 'Новая',
        body: 'Добавлена в сессии.',
        important: false,
        tags: []
      }
    })) as GameSnapshot
    const id = added.journal.find((entry) => entry.title === 'Новая')?.id
    expect(id).toBeDefined()

    const deleted = (await harness.call(IpcChannels.gameDispatch, {
      type: 'journal.delete',
      id
    })) as GameSnapshot

    expect(deleted.journal.map((entry) => entry.id)).not.toContain(id)
    expect(fixture.storage.journal.list().map((entry) => entry.id)).not.toContain(id)
  })

  it('denies a foreign-world entry and leaves both snapshot and storage unchanged', async () => {
    const foreign = fixture.storage.personalJournal.add(
      { worldId: WORLD_B, heroId: fixture.heroB1.id },
      { title: 'Чужая', body: 'Другой мир.', important: false, tags: [] }
    )
    const snapshot = heroSnapshot(WORLD_A, fixture.heroA1.id, [
      journalEntryFromScoped(scopedEntry),
      journalEntryFromScoped(foreign)
    ])
    game = createGameService({ storage: fixture.storage, initialSnapshot: snapshot })
    harness = createHarness({
      storage: fixture.storage,
      gameService: game,
      campaignService: fixture.campaigns,
      heroService: fixture.heroes
    })

    try {
      await harness.call(IpcChannels.gameDispatch, {
        type: 'journal.delete',
        id: foreign.id
      })
      throw new Error('Expected the foreign delete to be rejected.')
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(Error)
      const message = (error as Error).message
      expect(message).not.toContain('Другой мир.')
      expect(message).not.toContain('Чужая')
    }

    const current = await game.getSnapshot()
    expect(current.journal.map((entry) => entry.id)).toEqual([
      scopedEntry.id,
      foreign.id
    ])
    expect(
      fixture.storage.personalJournal.get(
        { worldId: WORLD_B, heroId: fixture.heroB1.id },
        foreign.id
      )?.id
    ).toBe(foreign.id)
  })

  it('rejects a malformed intent before touching storage', async () => {
    const before = await game.getSnapshot()
    await expect(
      harness.call(IpcChannels.gameDispatch, { type: 'journal.delete' })
    ).rejects.toThrow()
    await expect(
      harness.call(IpcChannels.gameDispatch, { type: 'journal.delete', id: '' })
    ).rejects.toThrow()
    expect(await game.getSnapshot()).toEqual(before)
    expect(fixture.storage.personalJournal.get(scope, scopedEntry.id)?.id).toBe(scopedEntry.id)
  })
})

describe('hero delete IPC', () => {
  let fixture: CampaignServicesFixture
  let harness: Harness

  beforeEach(async () => {
    fixture = await createCampaignServicesFixture()
    fixture.storage.chat.append(WORLD_A, {
      id: 'chat-hero-a',
      sessionId: 'session-hero-a',
      role: 'player',
      text: 'Чат мира должен остаться.',
      createdAt: '2026-11-23T10:00:00.000Z'
    })
    fixture.storage.personalJournal.add(
      { worldId: WORLD_A, heroId: fixture.heroA1.id },
      { title: 'Заметка', body: 'Удалится с героем.', important: false, tags: [] }
    )
    const snapshot = heroSnapshot(WORLD_A, fixture.heroA1.id, [])
    const game = createGameService({ storage: fixture.storage, initialSnapshot: snapshot })
    harness = createHarness({
      storage: fixture.storage,
      gameService: game,
      campaignService: fixture.campaigns,
      heroService: fixture.heroes
    })
  })

  afterEach(() => {
    fixture.storage.close()
  })

  it('deletes the active hero, clears the pointer and keeps world chat', async () => {
    const result = await harness.call(IpcChannels.heroDelete, {
      worldId: WORLD_A,
      heroId: fixture.heroA1.id
    })

    expect(result).toEqual({ deleted: true })
    expect(fixture.storage.heroes.get(WORLD_A, fixture.heroA1.id)).toBeNull()
    expect((await fixture.campaigns.getWorld(WORLD_A)).activeHeroId).toBeNull()
    expect(await fixture.heroes.getActiveHero(WORLD_A)).toBeNull()
    expect(fixture.storage.chat.list(WORLD_A)).toHaveLength(1)
    expect(fixture.storage.heroes.get(WORLD_A, fixture.heroA2.id)?.id).toBe(fixture.heroA2.id)
  })

  it('is idempotent on a repeat', async () => {
    const first = await harness.call(IpcChannels.heroDelete, {
      worldId: WORLD_A,
      heroId: fixture.heroA1.id
    })
    const second = await harness.call(IpcChannels.heroDelete, {
      worldId: WORLD_A,
      heroId: fixture.heroA1.id
    })

    expect(first).toEqual({ deleted: true })
    expect(second).toEqual({ deleted: false })
  })

  it('denies a hero from another world with a typed error', async () => {
    await expectIpcError(
      () =>
        harness.call(IpcChannels.heroDelete, {
          worldId: WORLD_A,
          heroId: fixture.heroB1.id
        }),
      'hero-cross-world'
    )
    expect(fixture.storage.heroes.get(WORLD_B, fixture.heroB1.id)?.id).toBe(fixture.heroB1.id)
  })

  it('rejects a payload with extra or missing fields', async () => {
    await expectIpcError(
      () =>
        harness.call(IpcChannels.heroDelete, {
          worldId: WORLD_A,
          heroId: fixture.heroA1.id,
          deleteEverything: true
        }),
      'invalid-hero-input'
    )
    await expectIpcError(
      () => harness.call(IpcChannels.heroDelete, { worldId: WORLD_A }),
      'invalid-hero-input'
    )
    expect(fixture.storage.heroes.get(WORLD_A, fixture.heroA1.id)?.id).toBe(fixture.heroA1.id)
  })
})

describe('world delete IPC', () => {
  let fixture: CampaignServicesFixture
  let harness: Harness

  beforeEach(async () => {
    fixture = await createCampaignServicesFixture()
    fixture.storage.chat.append(WORLD_A, {
      id: 'chat-world-a',
      sessionId: 'session-world-a',
      role: 'player',
      text: 'Удалится вместе с миром.',
      createdAt: '2026-11-23T10:00:00.000Z'
    })
    fixture.storage.chat.append(WORLD_B, {
      id: 'chat-world-b',
      sessionId: 'session-world-b',
      role: 'player',
      text: 'Останется.',
      createdAt: '2026-11-23T10:00:00.000Z'
    })
    const game = createGameService({
      storage: fixture.storage,
      initialSnapshot: heroSnapshot(WORLD_A, fixture.heroA1.id, [])
    })
    harness = createHarness({
      storage: fixture.storage,
      gameService: game,
      campaignService: fixture.campaigns,
      heroService: fixture.heroes
    })
  })

  afterEach(() => {
    fixture.storage.close()
  })

  it('deletes the active world, moves the pointer to the next visible world and keeps its chat', async () => {
    const result = await harness.call(IpcChannels.worldDelete, { worldId: WORLD_A })

    expect(result).toEqual({ deleted: true })
    expect(fixture.storage.worlds.get(WORLD_A)).toBeNull()
    expect(countBy(fixture.storage, 'chat_messages', 'campaign_id', WORLD_A)).toBe(0)
    expect((await fixture.campaigns.getActiveWorld())?.id).toBe(WORLD_B)
    expect(fixture.storage.chat.list(WORLD_B)).toHaveLength(1)
    expect(fixture.storage.heroes.get(WORLD_B, fixture.heroB1.id)?.id).toBe(fixture.heroB1.id)
  })

  it('is idempotent on a repeat', async () => {
    const first = await harness.call(IpcChannels.worldDelete, { worldId: WORLD_A })
    const second = await harness.call(IpcChannels.worldDelete, { worldId: WORLD_A })

    expect(first).toEqual({ deleted: true })
    expect(second).toEqual({ deleted: false })
  })

  it('allows deleting the legacy world without a soft-delete step', async () => {
    const result = await harness.call(IpcChannels.worldDelete, {
      worldId: 'campaign-legacy'
    })

    expect(result).toEqual({ deleted: true })
    expect(fixture.storage.worlds.get('campaign-legacy')).toBeNull()
  })

  it('rejects a payload with extra fields or an invalid id', async () => {
    await expectIpcError(
      () =>
        harness.call(IpcChannels.worldDelete, {
          worldId: WORLD_A,
          backup: true
        }),
      'invalid-world-input'
    )
    await expectIpcError(
      () => harness.call(IpcChannels.worldDelete, { worldId: 'not-a-world' }),
      'invalid-world-input'
    )
    expect(fixture.storage.worlds.get(WORLD_A)).not.toBeNull()
  })
})
