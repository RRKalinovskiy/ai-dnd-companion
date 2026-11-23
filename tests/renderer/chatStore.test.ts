import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ChatAppendRequest } from '@shared/chat'
import type { AiSettings, GameSnapshot } from '@shared/contracts'
import { ChatMessageSchema, type ChatMessage as HostChatMessage } from '@shared/world'
import type { DndApi } from '@shared/ipc'

import { createMockSnapshot } from '../../src/renderer/mock/mockApi'
import { useGameStore } from '../../src/renderer/store/gameStore'

const WORLD_ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const CREATED_AT = '2026-11-23T10:00:00.000Z'

interface FakeHost {
  api: DndApi
  load: ReturnType<typeof vi.fn>
  append: ReturnType<typeof vi.fn>
  page: ReturnType<typeof vi.fn>
  recap: ReturnType<typeof vi.fn>
  getSnapshot: ReturnType<typeof vi.fn>
  directorTurn: ReturnType<typeof vi.fn>
}

function makeHostMessage(seq: number, text = `Сообщение ${seq}`): HostChatMessage {
  return ChatMessageSchema.parse({
    id: `host-${seq}`,
    worldId: WORLD_ID,
    sessionId: WORLD_ID,
    role: seq % 2 === 0 ? 'assistant' : 'player',
    text,
    addressed: [],
    suggestions: [],
    seq,
    createdAt: CREATED_AT
  })
}

function installFakeHost(
  options: {
    messages?: readonly HostChatMessage[]
    appendError?: Error
    loadError?: Error
    directorError?: Error
  } = {}
): FakeHost {
  const stored = new Map<string, HostChatMessage>(
    (options.messages ?? []).map((message) => [message.id, message])
  )
  let seq = [...stored.values()].reduce((max, message) => Math.max(max, message.seq), 0)

  const load = vi.fn(async () => {
    if (options.loadError !== undefined) throw options.loadError
    return [...stored.values()].sort((left, right) => left.seq - right.seq)
  })
  const append = vi.fn(async (request: ChatAppendRequest): Promise<HostChatMessage> => {
    if (options.appendError !== undefined) throw options.appendError
    const existing = stored.get(request.id)
    if (existing !== undefined) return existing

    seq += 1
    const message = ChatMessageSchema.parse({
      id: request.id,
      worldId: WORLD_ID,
      sessionId: request.sessionId ?? WORLD_ID,
      role: request.role,
      text: request.text,
      addressed: request.addressed ?? [],
      suggestions: request.suggestions ?? [],
      seq,
      createdAt: CREATED_AT
    })
    stored.set(message.id, message)
    return message
  })
  const page = vi.fn(async () => [])
  const recap = vi.fn(async () => null)
  const getSnapshot = vi.fn(async (): Promise<GameSnapshot> => createMockSnapshot())
  const directorTurn = vi.fn(async () => {
    if (options.directorError !== undefined) throw options.directorError
    return {
      narration: 'Мастер отвечает сценой.',
      addressed: ['Мирта'],
      suggestions: ['Осмотреться', 'Спросить о relic'],
      proposal: null,
      usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.001 }
    }
  })

  const settings: AiSettings = {
    providerId: 'test',
    baseUrl: 'https://example.com/v1',
    model: 'test-model',
    headers: {},
    temperature: 0.7,
    maxTokens: 100,
    budgetUsd: 1
  }

  const api = {
    game: {
      getSnapshot,
      dispatch: vi.fn()
    },
    ai: {
      getSettings: vi.fn(async () => settings),
      saveSettings: vi.fn(async () => settings),
      hasApiKey: vi.fn(async () => true),
      setApiKey: vi.fn(async () => undefined),
      importOpenCodeKey: vi.fn(async () => undefined),
      testConnection: vi.fn(async () => ({ ok: true, message: 'ok' })),
      directorTurn,
      directorConfirm: vi.fn()
    },
    chat: { load, append, page, recap },
    app: { getVersion: vi.fn(async () => 'test') }
  } as unknown as DndApi

  const globalRef = globalThis as unknown as {
    window?: { dnd: DndApi }
  }
  globalRef.window = { dnd: api }

  return { api, load, append, page, recap, getSnapshot, directorTurn }
}

function resetStore(): void {
  useGameStore.setState({
    snapshot: null,
    loading: false,
    error: null,
    chat: [],
    lastNarration: null,
    isNarrating: false,
    lastRoll: null,
    isRolling: false,
    usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
    proposal: null,
    isResolvingProposal: false,
    proposalError: null
  })
}

describe('gameStore world chat', () => {
  beforeEach(() => {
    resetStore()
  })

  afterEach(() => {
    const globalRef = globalThis as unknown as { window?: unknown }
    delete globalRef.window
  })

  it('hydrates on boot with a replace and an empty database clears the chat', async () => {
    const host = installFakeHost({
      messages: [makeHostMessage(1), makeHostMessage(2)]
    })
    useGameStore.setState({
      chat: [
        {
          id: 'local-before-boot',
          role: 'system',
          text: 'Не должно остаться',
          createdAt: CREATED_AT,
          addressed: [],
          suggestions: []
        }
      ]
    })

    await useGameStore.getState().load()

    expect(host.getSnapshot).toHaveBeenCalledTimes(1)
    expect(host.load).toHaveBeenCalledWith({ limit: 200 })
    expect(useGameStore.getState().snapshot).not.toBeNull()
    expect(useGameStore.getState().chat.map((message) => message.id)).toEqual([
      'host-1',
      'host-2'
    ])
    expect(
      useGameStore.getState().chat.some((message) => message.id === 'local-before-boot')
    ).toBe(false)
  })

  it('keeps the transcript empty when the host database has no chat', async () => {
    installFakeHost()

    await useGameStore.getState().reloadChat()

    expect(useGameStore.getState().chat).toEqual([])
  })

  it('appends locally first, persists the stable id and does not duplicate it', async () => {
    const host = installFakeHost()

    const first = await useGameStore
      .getState()
      .appendChat('player', 'Иду вперёд.', { id: 'stable-id-1' })

    expect(host.append).toHaveBeenCalledWith({
      id: 'stable-id-1',
      role: 'player',
      text: 'Иду вперёд.'
    })
    expect(first?.id).toBe('stable-id-1')
    expect(useGameStore.getState().chat).toHaveLength(1)
    expect(useGameStore.getState().chat[0]?.seq).toBe(1)

    await useGameStore.getState().appendChat('player', 'Иду вперёд.', { id: 'stable-id-1' })

    expect(host.append).toHaveBeenCalledTimes(2)
    expect(
      useGameStore.getState().chat.filter((message) => message.id === 'stable-id-1')
    ).toHaveLength(1)
  })

  it('keeps a local message and shows a notice when the IPC write fails', async () => {
    installFakeHost({ appendError: new Error('Хранилище недоступно.') })

    const sent = await useGameStore
      .getState()
      .appendChat('player', 'Это важно.', { id: 'unsaved-1' })

    const chat = useGameStore.getState().chat
    expect(sent?.id).toBe('unsaved-1')
    expect(chat.some((message) => message.id === 'unsaved-1')).toBe(true)
    expect(chat.some((message) => message.role === 'system')).toBe(true)
    expect(chat.find((message) => message.role === 'system')?.text).toContain(
      'Хранилище недоступно.'
    )
    expect(useGameStore.getState().error).toContain('Хранилище недоступно.')
  })

  it('keeps an existing transcript when hydration fails', async () => {
    installFakeHost({ loadError: new Error('Нет связи с чатом.') })
    useGameStore.setState({
      chat: [
        {
          id: 'local-kept',
          role: 'player',
          text: 'Остаётся на месте.',
          createdAt: CREATED_AT,
          addressed: [],
          suggestions: []
        }
      ]
    })

    await useGameStore.getState().reloadChat()

    expect(useGameStore.getState().chat.map((message) => message.id)).toEqual(['local-kept'])
    expect(useGameStore.getState().error).toContain('Нет связи с чатом.')
  })

  it('persists the player turn and the assistant reply with their display ids', async () => {
    const host = installFakeHost()

    await useGameStore.getState().narrate('Я осматриваю комнату.')

    const requests = host.append.mock.calls.map(([request]) => request as ChatAppendRequest)
    const chat = useGameStore.getState().chat

    expect(requests.map((request) => request.role)).toEqual(['player', 'assistant'])
    expect(requests[1]).toMatchObject({
      text: 'Мастер отвечает сценой.',
      addressed: ['Мирта'],
      suggestions: ['Осмотреться', 'Спросить о relic']
    })
    expect(requests.map((request) => request.id)).toEqual(chat.map((message) => message.id))
    expect(chat.map((message) => message.role)).toEqual(['player', 'assistant'])
    expect(useGameStore.getState().lastNarration).toBe('Мастер отвечает сценой.')
    expect(useGameStore.getState().isNarrating).toBe(false)
  })

  it('persists the failure notice when the AI turn fails', async () => {
    const host = installFakeHost({ directorError: new Error('Провайдер не ответил.') })

    await useGameStore.getState().narrate('Я жду.')

    const requests = host.append.mock.calls.map(([request]) => request as ChatAppendRequest)
    expect(requests.map((request) => request.role)).toEqual(['player', 'system'])
    expect(requests[1]?.text).toContain('Провайдер не ответил.')
    expect(useGameStore.getState().chat.map((message) => message.role)).toEqual([
      'player',
      'system'
    ])
    expect(useGameStore.getState().isNarrating).toBe(false)
  })
})
