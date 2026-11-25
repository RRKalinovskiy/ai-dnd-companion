import { afterEach, describe, expect, it, vi } from 'vitest'

import { AiSettingsSchema, type AiSettings } from '@shared/contracts'
import { IpcChannels } from '@shared/ipc'
import type { AiModelListResult } from '@shared/models'

import {
  registerIpcHandlers,
  type AiService as IpcAiService,
  type GameService,
  type IpcRegistrar,
  type SettingsService
} from '../../src/main/ipc'
import { AiService } from '../../src/main/services/aiService'
import {
  ModelCatalog,
  type ModelCatalogSource
} from '../../src/main/services/modelCatalog'

const KEY = 'sk-test-secret-value'
const OPENCODE_SETTINGS: AiSettings = AiSettingsSchema.parse({
  baseUrl: 'https://opencode.ai/inference/go/openai/v1',
  model: 'deepseek-v4.1-flash',
  headers: { 'X-Custom': 'custom-value' }
})

function cloneSettings(settings: AiSettings): AiSettings {
  return { ...settings, headers: { ...settings.headers } }
}

function createSource(
  settings: AiSettings = OPENCODE_SETTINGS,
  key: string | null = KEY
): ModelCatalogSource {
  return {
    getSettings: async () => cloneSettings(settings),
    getApiKey: async () => key
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

interface FetchHarness {
  fetchImpl: typeof fetch
  calls: Array<{ url: string; init: RequestInit | undefined }>
}

function recordingFetch(
  handler: (url: string, init: RequestInit | undefined) => Promise<Response>
): FetchHarness {
  const calls: FetchHarness['calls'] = []
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    calls.push({ url, init })
    return handler(url, init)
  }) as typeof fetch
  return { fetchImpl, calls }
}

function abortedError(): Error {
  const error = new Error('aborted')
  error.name = 'AbortError'
  return error
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ModelCatalog.listModels', () => {
  it('returns the OpenAI-compatible model list from GET {baseUrl}/models', async () => {
    const harness = recordingFetch(async () =>
      jsonResponse({
        object: 'list',
        data: [
          { id: 'model-a', name: 'Model A', object: 'model' },
          { id: 'model-b' }
        ]
      })
    )
    const catalog = new ModelCatalog(createSource(), { fetchImpl: harness.fetchImpl })

    const result = await catalog.listModels()

    expect(result).toEqual({
      source: 'remote',
      models: [{ id: 'model-a', name: 'Model A' }, { id: 'model-b' }]
    })
    expect(harness.calls).toHaveLength(1)
    expect(harness.calls[0]?.url).toBe(
      'https://opencode.ai/inference/go/openai/v1/models'
    )
  })

  it('sends the same auth headers as chat, including x-opencode-session', async () => {
    const harness = recordingFetch(async () => jsonResponse({ data: [{ id: 'model-a' }] }))
    const catalog = new ModelCatalog(createSource(), { fetchImpl: harness.fetchImpl })

    await catalog.listModels()

    const headers = new Headers(harness.calls[0]?.init?.headers)
    expect(harness.calls[0]?.init?.method).toBe('GET')
    expect(headers.get('authorization')).toBe(`Bearer ${KEY}`)
    expect(headers.get('accept')).toBe('application/json')
    expect(headers.get('x-custom')).toBe('custom-value')
    expect(headers.get('x-opencode-session')).toMatch(/^app-/)
  })

  it('adds the OpenCode session header only for the OpenCode origin', async () => {
    const harness = recordingFetch(async () => jsonResponse({ data: [{ id: 'model-a' }] }))
    const catalog = new ModelCatalog(
      createSource(
        AiSettingsSchema.parse({ baseUrl: 'https://example.com/v1' })
      ),
      { fetchImpl: harness.fetchImpl }
    )

    await catalog.listModels()

    const headers = new Headers(harness.calls[0]?.init?.headers)
    expect(headers.has('x-opencode-session')).toBe(false)
  })

  it('reports 401 as a typed unauthorized result', async () => {
    const catalog = new ModelCatalog(createSource(), {
      fetchImpl: async () => jsonResponse({ error: 'invalid key' }, 401)
    })

    await expect(catalog.listModels()).resolves.toEqual({
      models: [],
      source: 'unavailable',
      code: 'unauthorized'
    })
  })

  it('reports 404 as an unsupported endpoint without inventing models', async () => {
    const catalog = new ModelCatalog(createSource(), {
      fetchImpl: async () => jsonResponse({ error: 'not found' }, 404)
    })

    await expect(catalog.listModels()).resolves.toEqual({
      models: [],
      source: 'unavailable',
      code: 'not-found'
    })
  })

  it('times out and returns a typed result instead of throwing', async () => {
    const fetchImpl = ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(abortedError()))
      })) as typeof fetch
    const catalog = new ModelCatalog(createSource(), { fetchImpl, timeoutMs: 20 })

    await expect(catalog.listModels()).resolves.toEqual({
      models: [],
      source: 'unavailable',
      code: 'timeout'
    })
  })

  it('maps network and malformed-response failures to typed codes', async () => {
    const network = new ModelCatalog(createSource(), {
      fetchImpl: async () => {
        throw new Error('connect ECONNREFUSED')
      }
    })
    await expect(network.listModels()).resolves.toMatchObject({
      source: 'unavailable',
      code: 'network'
    })

    const badJson = new ModelCatalog(createSource(), {
      fetchImpl: async () => new Response('not json', { status: 200 })
    })
    await expect(badJson.listModels()).resolves.toMatchObject({
      source: 'unavailable',
      code: 'invalid-response'
    })

    const badShape = new ModelCatalog(createSource(), {
      fetchImpl: async () => jsonResponse({ data: 'nope' })
    })
    await expect(badShape.listModels()).resolves.toMatchObject({
      source: 'unavailable',
      code: 'invalid-response'
    })

    const serverError = new ModelCatalog(createSource(), {
      fetchImpl: async () => jsonResponse({ error: 'boom' }, 500)
    })
    await expect(serverError.listModels()).resolves.toMatchObject({
      source: 'unavailable',
      code: 'http'
    })
  })

  it('does not call the network without an API key', async () => {
    const harness = recordingFetch(async () => jsonResponse({ data: [] }))
    const catalog = new ModelCatalog(createSource(OPENCODE_SETTINGS, null), {
      fetchImpl: harness.fetchImpl
    })

    await expect(catalog.listModels()).resolves.toEqual({
      models: [],
      source: 'unavailable',
      code: 'api-key-not-set'
    })
    expect(harness.calls).toHaveLength(0)
  })

  it('returns settings-unavailable when the encrypted key or settings cannot be read', async () => {
    const catalog = new ModelCatalog({
      getSettings: async () => {
        throw new Error('unreadable')
      },
      getApiKey: async () => KEY
    })

    await expect(catalog.listModels()).resolves.toEqual({
      models: [],
      source: 'unavailable',
      code: 'settings-unavailable'
    })
  })
})

describe('ModelCatalog cache', () => {
  it('serves a successful list for five minutes and refetches afterwards', async () => {
    let clock = 1_000
    const harness = recordingFetch(async () => jsonResponse({ data: [{ id: 'model-a' }] }))
    const catalog = new ModelCatalog(createSource(), {
      fetchImpl: harness.fetchImpl,
      now: () => clock
    })

    await catalog.listModels()
    await catalog.listModels()
    expect(harness.calls).toHaveLength(1)

    clock += 299_999
    await catalog.listModels()
    expect(harness.calls).toHaveLength(1)

    clock += 1
    await catalog.listModels()
    expect(harness.calls).toHaveLength(2)
  })

  it('deduplicates concurrent requests for the same settings', async () => {
    let release: (response: Response) => void = () => undefined
    const harness = recordingFetch(
      async () =>
        new Promise<Response>((resolve) => {
          release = resolve
        })
    )
    const catalog = new ModelCatalog(createSource(), { fetchImpl: harness.fetchImpl })

    const first = catalog.listModels()
    const second = catalog.listModels()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(harness.calls).toHaveLength(1)

    release(jsonResponse({ data: [{ id: 'model-a' }] }))
    await expect(Promise.all([first, second])).resolves.toEqual([
      { source: 'remote', models: [{ id: 'model-a' }] },
      { source: 'remote', models: [{ id: 'model-a' }] }
    ])
  })

  it('does not cache failures', async () => {
    const harness = recordingFetch(async () => jsonResponse({ error: 'boom' }, 500))
    const catalog = new ModelCatalog(createSource(), { fetchImpl: harness.fetchImpl })

    await catalog.listModels()
    await catalog.listModels()

    expect(harness.calls).toHaveLength(2)
  })

  it('does not expose the key in the result or logs', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const harness = recordingFetch(async () => jsonResponse({ data: [{ id: 'model-a' }] }))
    const catalog = new ModelCatalog(createSource(), { fetchImpl: harness.fetchImpl })
    const result = await catalog.listModels()

    expect(JSON.stringify(result)).not.toContain(KEY)
    expect(log).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })
})

describe('AiService model discovery', () => {
  it('delegates to the injected catalogue without touching the chat path', async () => {
    const harness = recordingFetch(async () => jsonResponse({ data: [{ id: 'model-a' }] }))
    const source = createSource()
    const catalog = new ModelCatalog(source, { fetchImpl: harness.fetchImpl })
    const service = new AiService(source, undefined, catalog)

    await expect(service.listModels()).resolves.toEqual({
      source: 'remote',
      models: [{ id: 'model-a' }]
    })
  })
})

describe('settings:list-models IPC', () => {
  type Invoke = (event: unknown, ...args: unknown[]) => Promise<unknown>

  function createIpcHarness(listModels?: () => Promise<AiModelListResult>): {
    call: Invoke
  } {
    const handlers = new Map<string, Invoke>()

    const registrar = {
      handle: (channel: string, listener: Invoke) => {
        handlers.set(channel, listener)
      }
    } as unknown as IpcRegistrar

    const settingsService: SettingsService = {
      getSettings: async () => cloneSettings(OPENCODE_SETTINGS),
      saveSettings: async (settings) => settings,
      hasApiKey: async () => true,
      setApiKey: async () => undefined,
      importOpenCodeKey: async () => undefined
    }
    const gameService: GameService = {
      getSnapshot: async () => {
        throw new Error('unused in this test')
      },
      dispatch: async () => {
        throw new Error('unused in this test')
      }
    }
    const aiService: IpcAiService = {
      testConnection: async () => ({ ok: true, message: 'ok' }),
      narrate: async () => ({ narration: 'ok', addressed: [], suggestions: [] }),
      ...(listModels === undefined ? {} : { listModels })
    }

    registerIpcHandlers({
      ipc: registrar,
      gameService,
      settingsService,
      aiService,
      getVersion: () => '1.0.0'
    })

    const handler = handlers.get(IpcChannels.settingsListModels)
    if (handler === undefined) {
      throw new Error('settings:list-models is not registered')
    }
    return { call: handler }
  }

  it('returns the catalogue without arguments', async () => {
    const harness = createIpcHarness(async () => ({
      source: 'remote',
      models: [{ id: 'model-a' }]
    }))

    await expect(harness.call(undefined)).resolves.toEqual({
      source: 'remote',
      models: [{ id: 'model-a' }]
    })
  })

  it('rejects a payload and reports not-supported without a catalogue', async () => {
    const withPayload = createIpcHarness(async () => ({
      source: 'remote',
      models: [{ id: 'model-a' }]
    }))
    await expect(withPayload.call(undefined, {})).rejects.toThrow(/Некорректные данные/)

    const withoutService = createIpcHarness()
    await expect(withoutService.call(undefined)).resolves.toEqual({
      models: [],
      source: 'unavailable',
      code: 'not-supported'
    })
  })
})
