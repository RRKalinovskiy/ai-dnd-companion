import { describe, expect, it, vi, type Mock } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type {
  AiConnectionTest,
  AiSettings,
  GameIntent,
  GameSnapshot
} from '@shared/contracts'
import type { ChatAppendRequest } from '@shared/chat'
import { IpcChannels, type IpcChannel } from '@shared/ipc'
import {
  ChatMessageSchema,
  WorldRecapSchema,
  type ChatMessage,
  type WorldId,
  type WorldRecap
} from '@shared/world'

import {
  registerIpcHandlers,
  type ActiveWorldServicePort,
  type AiService,
  type ChatServicePort,
  type GameService,
  type IpcRegistrar,
  type SettingsService
} from '../../src/main/ipc'
import { ChatServiceError } from '../../src/main/services/chatService'

type InvokeHandler = (event: unknown, ...args: unknown[]) => Promise<unknown>

const WORLD_A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const WORLD_B = '0a8a6f6e-4e3f-4f3e-9f54-3f14a8a4b0c1'
const CREATED_AT = '2026-11-23T10:00:00.000Z'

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

interface ChatMocks {
  latest: Mock<(worldId: WorldId, limit?: number) => Promise<ChatMessage[]>>
  append: Mock<(worldId: WorldId, input: ChatAppendRequest) => Promise<ChatMessage>>
  page: Mock<
    (
      worldId: WorldId,
      options?: { beforeSeq?: number; limit?: number }
    ) => Promise<ChatMessage[]>
  >
  getRecap: Mock<(worldId: WorldId) => Promise<WorldRecap | null>>
}

interface Harness {
  handlers: Map<IpcChannel, InvokeHandler>
  chat: ChatMocks
  getActiveWorld: Mock<() => Promise<{ id: WorldId } | null>>
  setActiveWorld(worldId: WorldId | null): void
  setRecap(recap: WorldRecap | null): void
  call(channel: IpcChannel, payload?: unknown): Promise<unknown>
}

function makeMessage(
  worldId: WorldId,
  seq: number,
  overrides: Partial<ChatMessage> = {}
): ChatMessage {
  return ChatMessageSchema.parse({
    id: `chat-${seq}`,
    worldId,
    sessionId: worldId,
    role: 'player',
    text: `Сообщение ${seq}`,
    addressed: [],
    suggestions: [],
    seq,
    createdAt: CREATED_AT,
    ...overrides
  })
}

function makeRecap(worldId: WorldId, throughSeq = 1): WorldRecap {
  return WorldRecapSchema.parse({
    worldId,
    throughSeq,
    text: `Ходы 1–${throughSeq}.`,
    createdAt: CREATED_AT
  })
}

function createHarness(options: {
  activeWorldId?: WorldId | null
  messages?: readonly ChatMessage[]
  recap?: WorldRecap | null
} = {}): Harness {
  const handlers = new Map<IpcChannel, InvokeHandler>()
  const messages = [...(options.messages ?? [])]
  const stored = new Map(messages.map((message) => [message.id, message]))
  let nextSeq = messages.reduce((max, message) => Math.max(max, message.seq), 0)
  let activeWorldId = options.activeWorldId === undefined ? WORLD_A : options.activeWorldId
  let recap = options.recap ?? null

  const latest = vi.fn(
    async (worldId: WorldId, limit = 200): Promise<ChatMessage[]> =>
      messages.filter((message) => message.worldId === worldId).slice(-limit)
  )
  const append = vi.fn(
    async (worldId: WorldId, input: ChatAppendRequest): Promise<ChatMessage> => {
      const existing = stored.get(input.id)
      if (existing !== undefined) {
        return existing
      }

      nextSeq += 1
      const message = ChatMessageSchema.parse({
        id: input.id,
        worldId,
        sessionId: input.sessionId ?? worldId,
        role: input.role,
        text: input.text,
        addressed: input.addressed ?? [],
        suggestions: input.suggestions ?? [],
        seq: nextSeq,
        createdAt: CREATED_AT
      })
      messages.push(message)
      stored.set(message.id, message)
      return message
    }
  )
  const page = vi.fn(
    async (
      worldId: WorldId,
      request: { beforeSeq?: number; limit?: number } = {}
    ): Promise<ChatMessage[]> => {
      const beforeSeq = request.beforeSeq ?? nextSeq + 1
      const limit = request.limit ?? 50
      return messages
        .filter((message) => message.worldId === worldId && message.seq < beforeSeq)
        .slice(-limit)
    }
  )
  const getRecap = vi.fn(async (): Promise<WorldRecap | null> => recap)
  const getActiveWorld = vi.fn(
    async (): Promise<{ id: WorldId } | null> =>
      activeWorldId === null ? null : { id: activeWorldId }
  )

  const chatService: ChatServicePort = { latest, append, page, getRecap }
  const campaignService: ActiveWorldServicePort = { getActiveWorld }

  const snapshot = createInitialSnapshot()
  const gameDispatch = vi.fn(async (_intent: GameIntent): Promise<GameSnapshot> => {
    throw new Error('game.dispatch is not part of the chat IPC')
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
  const aiService: AiService = {
    testConnection: async () => CONNECTION,
    narrate: async () => ({ narration: 'Ответ.', addressed: [], suggestions: [] })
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
    chatService,
    campaignService,
    getVersion: () => 'test'
  })

  return {
    handlers,
    chat: { latest, append, page, getRecap },
    getActiveWorld,
    setActiveWorld: (worldId) => {
      activeWorldId = worldId
    },
    setRecap: (next) => {
      recap = next
    },
    call: async (channel, payload) => {
      const handler = handlers.get(channel)
      if (handler === undefined) {
        throw new Error(`No IPC handler registered for ${channel}`)
      }
      return handler(undefined, payload)
    }
  }
}

describe('World chat IPC', () => {
  it('registers all chat channels and loads the latest active-world history', async () => {
    const harness = createHarness({
      messages: [makeMessage(WORLD_A, 1), makeMessage(WORLD_A, 2)]
    })

    expect(harness.handlers.has(IpcChannels.chatLoad)).toBe(true)
    expect(harness.handlers.has(IpcChannels.chatAppend)).toBe(true)
    expect(harness.handlers.has(IpcChannels.chatPage)).toBe(true)
    expect(harness.handlers.has(IpcChannels.chatRecap)).toBe(true)

    const loaded = (await harness.call(IpcChannels.chatLoad)) as ChatMessage[]
    expect(loaded.map((message) => message.seq)).toEqual([1, 2])
    expect(harness.chat.latest).toHaveBeenCalledWith(WORLD_A, 200)
    expect(harness.getActiveWorld).toHaveBeenCalledTimes(1)

    await harness.call(IpcChannels.chatLoad, { limit: 1 })
    expect(harness.chat.latest).toHaveBeenLastCalledWith(WORLD_A, 1)
  })

  it('rejects renderer-supplied world ids and malformed limits before the service', async () => {
    const harness = createHarness()

    await expect(
      harness.call(IpcChannels.chatLoad, { limit: 10, worldId: WORLD_B })
    ).rejects.toMatchObject({ code: 'invalid-chat-input' })
    await expect(harness.call(IpcChannels.chatLoad, { limit: 0 })).rejects.toMatchObject({
      code: 'invalid-chat-input'
    })
    await expect(
      harness.call(IpcChannels.chatPage, { beforeSeq: 2, worldId: WORLD_B })
    ).rejects.toMatchObject({ code: 'invalid-chat-input' })

    expect(harness.chat.latest).not.toHaveBeenCalled()
    expect(harness.chat.page).not.toHaveBeenCalled()
  })

  it('appends with the active world, a stable id and idempotent repeats', async () => {
    const harness = createHarness()
    const input: ChatAppendRequest = {
      id: 'stable-message-1',
      role: 'player',
      text: 'Я вхожу в таверну.',
      sessionId: 'session-42',
      addressed: ['Мирта'],
      suggestions: ['Осмотреться']
    }

    const first = (await harness.call(IpcChannels.chatAppend, input)) as ChatMessage
    const second = (await harness.call(IpcChannels.chatAppend, input)) as ChatMessage

    expect(first.id).toBe('stable-message-1')
    expect(first.worldId).toBe(WORLD_A)
    expect(first.sessionId).toBe('session-42')
    expect(first.addressed).toEqual(['Мирта'])
    expect(first.suggestions).toEqual(['Осмотреться'])
    expect(second).toEqual(first)
    expect(harness.chat.append).toHaveBeenCalledTimes(2)
    expect(harness.chat.append).toHaveBeenNthCalledWith(1, WORLD_A, input)

    const stored = (await harness.call(IpcChannels.chatLoad)) as ChatMessage[]
    expect(stored.filter((message) => message.id === input.id)).toHaveLength(1)
  })

  it('rejects a renderer world id on append and never touches the service', async () => {
    const harness = createHarness()

    await expect(
      harness.call(IpcChannels.chatAppend, {
        id: 'stable-1',
        role: 'player',
        text: 'Привет',
        worldId: WORLD_B
      })
    ).rejects.toMatchObject({ code: 'invalid-chat-input' })

    expect(harness.chat.append).not.toHaveBeenCalled()
  })

  it('uses the new active world after a switch', async () => {
    const harness = createHarness()

    await harness.call(IpcChannels.chatAppend, {
      id: 'in-world-a',
      role: 'player',
      text: 'Мир А'
    })
    harness.setActiveWorld(WORLD_B)
    const inWorldB = (await harness.call(IpcChannels.chatAppend, {
      id: 'in-world-b',
      role: 'player',
      text: 'Мир Б'
    })) as ChatMessage

    expect(harness.chat.append).toHaveBeenNthCalledWith(
      1,
      WORLD_A,
      expect.objectContaining({ id: 'in-world-a' })
    )
    expect(harness.chat.append).toHaveBeenNthCalledWith(
      2,
      WORLD_B,
      expect.objectContaining({ id: 'in-world-b' })
    )
    expect(inWorldB.worldId).toBe(WORLD_B)
  })

  it('pages older history with beforeSeq/limit for the active world only', async () => {
    const harness = createHarness({
      messages: [
        makeMessage(WORLD_A, 1),
        makeMessage(WORLD_A, 2),
        makeMessage(WORLD_A, 3),
        makeMessage(WORLD_A, 4)
      ]
    })

    const page = (await harness.call(IpcChannels.chatPage, {
      beforeSeq: 4,
      limit: 2
    })) as ChatMessage[]

    expect(page.map((message) => message.seq)).toEqual([2, 3])
    expect(harness.chat.page).toHaveBeenCalledWith(WORLD_A, {
      beforeSeq: 4,
      limit: 2
    })
  })

  it('returns the latest recap and rejects a recap from another world', async () => {
    const harness = createHarness({ recap: makeRecap(WORLD_A, 2) })

    expect(await harness.call(IpcChannels.chatRecap)).toEqual(makeRecap(WORLD_A, 2))

    harness.setRecap(null)
    expect(await harness.call(IpcChannels.chatRecap)).toBeNull()

    const foreign = createHarness({ recap: makeRecap(WORLD_B, 1) })
    await expect(foreign.call(IpcChannels.chatRecap)).rejects.toMatchObject({
      code: 'chat-state-invalid'
    })
  })

  it('returns empty chat/recap and blocks appends when no world is active', async () => {
    const harness = createHarness({ activeWorldId: null })

    expect(await harness.call(IpcChannels.chatLoad)).toEqual([])
    expect(await harness.call(IpcChannels.chatPage)).toEqual([])
    expect(await harness.call(IpcChannels.chatRecap)).toBeNull()
    await expect(
      harness.call(IpcChannels.chatAppend, {
        id: 'no-world',
        role: 'player',
        text: 'Привет'
      })
    ).rejects.toMatchObject({ code: 'no-active-world' })

    expect(harness.chat.latest).not.toHaveBeenCalled()
    expect(harness.chat.append).not.toHaveBeenCalled()
  })

  it('maps typed service failures and never logs their causes or secrets', async () => {
    const harness = createHarness()
    harness.chat.append.mockRejectedValueOnce(
      new ChatServiceError('world-archived', 'Мир архивирован: новые сообщения недоступны.', {
        cause: new Error('SECRET_MARKER')
      })
    )
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    await expect(
      harness.call(IpcChannels.chatAppend, {
        id: 'archived-world',
        role: 'player',
        text: 'Привет'
      })
    ).rejects.toMatchObject({
      code: 'world-archived',
      message: 'Мир архивирован: новые сообщения недоступны.'
    })

    const logged = consoleError.mock.calls.flat().join(' ')
    expect(logged).toContain('chat:append')
    expect(logged).toContain('world-archived')
    expect(logged).not.toContain('SECRET_MARKER')
    expect(logged).not.toContain('Мир архивирован')
    consoleError.mockRestore()
  })

  it('rejects a service response from another world instead of leaking it', async () => {
    const harness = createHarness()
    harness.chat.latest.mockResolvedValueOnce([makeMessage(WORLD_B, 1)])
    harness.chat.append.mockResolvedValueOnce(makeMessage(WORLD_B, 2))

    await expect(harness.call(IpcChannels.chatLoad)).rejects.toMatchObject({
      code: 'chat-state-invalid'
    })
    await expect(
      harness.call(IpcChannels.chatAppend, {
        id: 'foreign',
        role: 'player',
        text: 'Чужое сообщение'
      })
    ).rejects.toMatchObject({ code: 'chat-state-invalid' })
  })
})
