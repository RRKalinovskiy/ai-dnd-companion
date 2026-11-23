import { describe, expect, it, vi } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type {
  AiConnectionTest,
  AiSettings,
  GameIntent,
  GameSnapshot
} from '@shared/contracts'
import { IpcChannels, type IpcChannel } from '@shared/ipc'

import {
  registerIpcHandlers,
  type AiService,
  type GameService,
  type IpcRegistrar,
  type SettingsService
} from '../../src/main/ipc'
import {
  TestSessionService,
  type TestSessionServiceOptions
} from '../../src/main/services/testSessionService'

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

interface Harness {
  handlers: Map<IpcChannel, InvokeHandler>
  gameDispatch: ReturnType<typeof vi.fn>
  narrate: ReturnType<typeof vi.fn>
  call(channel: IpcChannel, payload?: unknown): Promise<unknown>
}

function createHarness(options: {
  testToolsEnabled: boolean
  sessionOptions?: Partial<TestSessionServiceOptions>
}): Harness {
  const snapshot = createInitialSnapshot()
  const handlers = new Map<IpcChannel, InvokeHandler>()

  const gameDispatch = vi.fn(async (_intent: GameIntent): Promise<GameSnapshot> => {
    throw new Error('real game dispatch must not be used by the sandbox')
  })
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

  const narrate = vi.fn(async () => ({
    narration: 'Мастер отвечает.',
    addressed: [],
    suggestions: []
  }))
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
      enabled: options.testToolsEnabled,
      rng: () => 0.5,
      sessionIdFactory: () => 'test-session-1',
      ...options.sessionOptions
    }
  )

  registerIpcHandlers({
    ipc,
    gameService,
    settingsService,
    aiService,
    testSessionService,
    testToolsEnabled: options.testToolsEnabled,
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

describe('Settings test harness IPC', () => {
  it('registers no test:* channels when the build flag is off', async () => {
    const harness = createHarness({ testToolsEnabled: false })

    const registered = [...harness.handlers.keys()].filter((channel) =>
      channel.startsWith('test:')
    )
    expect(registered).toEqual([])
    await expect(
      harness.call(IpcChannels.testStartCombat, { scenarioId: 'goblin-ambush' })
    ).rejects.toThrow(/No IPC handler/)
  })

  it('accepts a strict scenarioId and never touches game.dispatch or AI', async () => {
    const harness = createHarness({ testToolsEnabled: true })

    const state = (await harness.call(IpcChannels.testStartCombat, {
      scenarioId: 'goblin-ambush'
    })) as {
      status: string
      sessionId: string | null
      snapshot: GameSnapshot | null
      combat: { encounterId: string } | null
    }

    expect(state.status).toBe('ready')
    expect(state.sessionId).toBe('test-session-1')
    expect(state.combat?.encounterId).toBe('goblin-ambush')
    expect(state.snapshot?.journal).toEqual([])
    expect(harness.gameDispatch).not.toHaveBeenCalled()
    expect(harness.narrate).not.toHaveBeenCalled()

    const begun = (await harness.call(IpcChannels.testDispatch, {
      sessionId: state.sessionId,
      intent: { type: 'combat.begin' }
    })) as { dirty: boolean; snapshot: GameSnapshot | null }
    expect(begun.dirty).toBe(true)
    expect(begun.snapshot?.combat?.status).toBe('active')
    expect(harness.gameDispatch).not.toHaveBeenCalled()
    expect(harness.narrate).not.toHaveBeenCalled()
  })

  it('rejects extra fields and host-owned ids on start requests', async () => {
    const harness = createHarness({ testToolsEnabled: true })

    await expect(
      harness.call(IpcChannels.testStartCombat, {
        scenarioId: 'goblin-ambush',
        encounterId: 'crown-hall'
      })
    ).rejects.toThrow(/Некорректные данные/)

    await expect(
      harness.call(IpcChannels.testStartCombat, { scenarioId: 'not-a-scenario' })
    ).rejects.toThrow(/Некорректные данные/)

    await expect(
      harness.call(IpcChannels.testStartTrade, {
        merchantId: 'merchant-mirta',
        goods: []
      })
    ).rejects.toThrow(/Некорректные данные/)

    expect(harness.handlers.has(IpcChannels.testStartCombat)).toBe(true)
  })

  it('rejects arbitrary intents and stale session ids on test:dispatch', async () => {
    const harness = createHarness({ testToolsEnabled: true })
    const state = (await harness.call(IpcChannels.testStartCombat, {
      scenarioId: 'goblin-ambush'
    })) as { sessionId: string }

    await expect(
      harness.call(IpcChannels.testDispatch, {
        sessionId: state.sessionId,
        intent: { type: 'inventory.toggle-equip', itemId: 'torch' }
      })
    ).rejects.toThrow(/недоступен в тестовой песочнице/)

    await expect(
      harness.call(IpcChannels.testDispatch, {
        sessionId: 'test-stale',
        intent: { type: 'combat.begin' }
      })
    ).rejects.toThrow(/устарела/)

    await expect(
      harness.call(IpcChannels.testDispatch, {
        sessionId: state.sessionId,
        intent: { type: 'combat.begin' },
        encounterId: 'crown-hall'
      })
    ).rejects.toThrow(/Некорректные данные/)
  })

  it('resets and closes idempotently through the test routes', async () => {
    const harness = createHarness({ testToolsEnabled: true })

    const idle = (await harness.call(IpcChannels.testReset)) as { status: string }
    expect(idle.status).toBe('idle')

    const started = (await harness.call(IpcChannels.testStartTrade, {
      merchantId: 'merchant-mirta'
    })) as { status: string; tradePreview: { engineReady: boolean } | null }

    expect(started.status).toBe('ready')
    expect(started.tradePreview?.engineReady).toBe(false)
    expect(harness.gameDispatch).not.toHaveBeenCalled()
    expect(harness.narrate).not.toHaveBeenCalled()

    const closed = (await harness.call(IpcChannels.testClose)) as { status: string }
    expect(closed.status).toBe('idle')
    const again = (await harness.call(IpcChannels.testClose)) as { status: string }
    expect(again.status).toBe('idle')
  })
})
