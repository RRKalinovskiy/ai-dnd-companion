import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import { encounterIds } from '@content/encounters'
import { authoredMerchantIds } from '@content/merchants'
import type {
  AiConnectionTest,
  AiNarrationRequest,
  AiNarrationResponse,
  AiSettings,
  GameIntent,
  GameSnapshot
} from '@shared/contracts'
import { DirectorConfirmRequestSchema } from '@shared/ai'
import { DirectorTurnRequestSchema } from '@shared/contracts'
import { IpcChannels, type IpcChannel } from '@shared/ipc'

import { buildDirectorTurnContext } from '../../src/main/aiDirector/directorTurnContext'
import {
  registerIpcHandlers,
  type AiService,
  type GameService,
  type IpcRegistrar,
  type SettingsService
} from '../../src/main/ipc'
import { TestSessionService } from '../../src/main/services/testSessionService'
import { V0_DIRECTOR_POLICIES } from '../../src/main/aiDirector/validator'

type InvokeHandler = (event: unknown, ...args: unknown[]) => Promise<unknown>
type NarrateFn = (request: AiNarrationRequest) => Promise<AiNarrationResponse>

interface Harness {
  snapshot: GameSnapshot
  narrate: Mock<NarrateFn>
  handlers: Map<IpcChannel, InvokeHandler>
  call(channel: IpcChannel, payload?: unknown): Promise<unknown>
}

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

function createHarness(): Harness {
  const snapshot = createInitialSnapshot()
  const handlers = new Map<IpcChannel, InvokeHandler>()

  const narrate: Mock<NarrateFn> = vi.fn<NarrateFn>(async () => ({
    narration: 'Мастер отвечает.',
    addressed: [],
    suggestions: []
  }))

  const gameService: GameService = {
    getSnapshot: async () => structuredClone(snapshot),
    dispatch: async (_intent: GameIntent) => {
      throw new Error('dispatch is not expected in this test')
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
    narrate
  }

  const ipc = {
    handle(channel: IpcChannel, listener: InvokeHandler) {
      handlers.set(channel, listener)
    }
  } as unknown as IpcRegistrar

  registerIpcHandlers({
    ipc,
    gameService,
    settingsService,
    aiService,
    getVersion: () => 'test'
  })

  return {
    snapshot,
    narrate,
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

afterEach(() => {
  vi.restoreAllMocks()
})

describe('renderer AI trust boundary', () => {
  it('exposes only the director-turn route, not raw ai.narrate', () => {
    expect(Object.values(IpcChannels)).toContain(IpcChannels.aiDirectorTurn)
    expect(Object.values(IpcChannels)).not.toContain('ai:narrate')
  })

  it('accepts exactly playerIntent and an optional turnId', () => {
    expect(
      DirectorTurnRequestSchema.safeParse({ playerIntent: 'Я оглядываюсь.' }).success
    ).toBe(true)
    expect(
      DirectorTurnRequestSchema.safeParse({
        playerIntent: 'Я оглядываюсь.',
        turnId: 'turn-abc123'
      }).success
    ).toBe(true)
    expect(
      DirectorTurnRequestSchema.safeParse({
        playerIntent: 'Я оглядываюсь.',
        turnId: 'not-a-turn'
      }).success
    ).toBe(false)
  })

  it('accepts only proposalId and decision on the confirm route', () => {
    expect(
      DirectorConfirmRequestSchema.safeParse({
        proposalId: 'turn-abc123',
        decision: 'confirm'
      }).success
    ).toBe(true)
    expect(
      DirectorConfirmRequestSchema.safeParse({
        proposalId: 'turn-abc123',
        decision: 'decline'
      }).success
    ).toBe(true)
    expect(
      DirectorConfirmRequestSchema.safeParse({
        proposalId: 'turn-abc123',
        decision: 'confirm',
        snapshot: { revision: 99 }
      }).success
    ).toBe(false)
    expect(
      DirectorConfirmRequestSchema.safeParse({
        proposalId: 'turn-abc123',
        decision: 'apply'
      }).success
    ).toBe(false)
  })

  it('rejects renderer-supplied scene, party, facts, allow and policy', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const harness = createHarness()
    const forbiddenPayloads: Array<Record<string, unknown>> = [
      { scene: 'Поддельная сцена' },
      { party: [{ name: 'Самозванец', summary: '' }] },
      { facts: ['Поддельный факт'] },
      { tone: 'grim' },
      { allow: { encounterIds: ['fake-encounter'] } },
      { policy: { combatPolicy: 'auto' } },
      { world: { id: 'fake-world' } },
      { campaign: { status: 'ended' } }
    ]

    for (const forbidden of forbiddenPayloads) {
      await expect(
        harness.call(IpcChannels.aiDirectorTurn, {
          playerIntent: 'Я оглядываюсь.',
          ...forbidden
        })
      ).rejects.toThrow(/Некорректные данные/)
    }

    expect(harness.narrate).not.toHaveBeenCalled()
  })

  it('builds scene, party and facts in main from the authoritative snapshot', async () => {
    const harness = createHarness()

    await harness.call(IpcChannels.aiDirectorTurn, {
      playerIntent: '  Я внимательно оглядываюсь.  '
    })

    expect(harness.narrate).toHaveBeenCalledTimes(1)
    const request = harness.narrate.mock.calls[0]?.[0]
    expect(request).toBeDefined()
    if (request === undefined) {
      return
    }

    expect(request.playerIntent).toBe('Я внимательно оглядываюсь.')
    expect(request.scene).toContain(harness.snapshot.world.name)
    expect(request.scene).toContain(harness.snapshot.world.setting.region)
    expect(request.party[0]?.name).toBe(harness.snapshot.character.name)
    expect(request.tone).toBe(harness.snapshot.world.toneId)
    expect(request.facts.some((fact) => fact.includes('Пролог'))).toBe(true)
    expect(request).not.toHaveProperty('allow')
    expect(request).not.toHaveProperty('policy')
  })

  it('derives allowlist and policy context in main, not from the renderer', () => {
    const snapshot = createInitialSnapshot()
    const context = buildDirectorTurnContext(snapshot, {
      playerIntent: 'Я оглядываюсь.'
    })

    expect(context.turnId).toMatch(/^turn-[A-Za-z0-9-]{1,40}$/)
    expect(context.seq).toBe(snapshot.revision)
    expect(context.mode).toBe('exploration')
    expect(context.state).toEqual({ combatActive: false })
    expect(context.policy).toEqual(V0_DIRECTOR_POLICIES)
    expect(context.allow.npcIds).toEqual(snapshot.npcs.map((npc) => npc.id))
    expect(context.allow.journalIds).toEqual(snapshot.journal.map((entry) => entry.id))
    expect(context.allow.encounterIds).toEqual([...encounterIds])
    expect(context.allow.encounterIds.length).toBeGreaterThan(0)
    expect(context.allow.authoredMerchantIds).toEqual([...authoredMerchantIds])
    expect(context.allow.authoredMerchantIds.length).toBeGreaterThan(0)
    expect(context.allow.itemIds).toEqual([
      ...snapshot.character.inventory.map((item) => item.id),
      ...snapshot.companions.flatMap((companion) =>
        companion.sheet.inventory.map((item) => item.id)
      )
    ])
  })
})

interface SandboxHarness {
  handlers: Map<IpcChannel, InvokeHandler>
  gameDispatch: Mock<(intent: GameIntent) => Promise<GameSnapshot>>
  narrate: Mock<NarrateFn>
  call(channel: IpcChannel, payload?: unknown): Promise<unknown>
}

function createSandboxHarness(testToolsEnabled: boolean): SandboxHarness {
  const snapshot = createInitialSnapshot()
  const handlers = new Map<IpcChannel, InvokeHandler>()

  const gameDispatch: Mock<(intent: GameIntent) => Promise<GameSnapshot>> = vi.fn(
    async () => {
      throw new Error('real dispatch must not be used by the test sandbox')
    }
  )
  const narrate: Mock<NarrateFn> = vi.fn<NarrateFn>(async () => ({
    narration: 'Мастер отвечает.',
    addressed: [],
    suggestions: []
  }))

  const gameService: GameService = {
    getSnapshot: async () => structuredClone(snapshot),
    dispatch: gameDispatch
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

  const ipc = {
    handle(channel: IpcChannel, listener: InvokeHandler) {
      handlers.set(channel, listener)
    }
  } as unknown as IpcRegistrar

  const testSessionService = new TestSessionService(
    { getSnapshot: async () => structuredClone(snapshot) },
    {
      enabled: testToolsEnabled,
      rng: () => 0.5,
      sessionIdFactory: () => 'test-session-1'
    }
  )

  registerIpcHandlers({
    ipc,
    gameService,
    settingsService,
    aiService,
    testSessionService,
    testToolsEnabled,
    getVersion: () => 'test'
  })

  return {
    handlers,
    gameDispatch,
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

describe('test sandbox trust boundary', () => {
  it('does not register any test:* channel when the flag is off', () => {
    const harness = createSandboxHarness(false)
    const registered = [...harness.handlers.keys()].filter((channel) =>
      channel.startsWith('test:')
    )

    expect(registered).toEqual([])
    expect(harness.handlers.size).toBeGreaterThan(0)
  })

  it('accepts only the closed scenario id and never game.dispatch/AI', async () => {
    const harness = createSandboxHarness(true)

    await expect(
      harness.call(IpcChannels.testStartCombat, {
        scenarioId: 'goblin-ambush',
        encounterId: 'crown-hall',
        combat: { status: 'active' }
      })
    ).rejects.toThrow(/Некорректные данные/)

    const state = (await harness.call(IpcChannels.testStartCombat, {
      scenarioId: 'goblin-ambush'
    })) as { sessionId: string; snapshot: GameSnapshot | null }

    expect(state.snapshot?.journal).toEqual([])
    expect(state.snapshot?.npcs).toEqual([])
    expect(state.sessionId).toMatch(/^test-/)
    expect(harness.gameDispatch).not.toHaveBeenCalled()
    expect(harness.narrate).not.toHaveBeenCalled()

    await expect(
      harness.call(IpcChannels.testDispatch, {
        sessionId: state.sessionId,
        intent: { type: 'npc.upsert', npc: { name: 'Самозванец' } }
      })
    ).rejects.toThrow(/недоступен в тестовой песочнице|Некорректные данные/)

    expect(harness.gameDispatch).not.toHaveBeenCalled()
    expect(harness.narrate).not.toHaveBeenCalled()
  })
})
