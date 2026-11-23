import { afterEach, describe, expect, it, vi } from 'vitest'

import { createAiProvider, AiProviderError } from '@ai/provider'
import { OPENCODE_GO_DEFAULTS } from '@ai/opencode'
import type {
  AiNarrationRequest,
  AiSettings
} from '@shared/contracts'

const API_KEY = 'sk-test-secret-key'

const REQUEST: AiNarrationRequest = {
  scene: 'Таверна «Медный кот», поздний вечер.',
  playerIntent: 'Оглядеться и прислушаться к разговорам.',
  party: [
    { name: 'Лиара', summary: 'бард, внимательная к деталям' },
    { name: 'Кай', summary: 'плут, держится в тени' }
  ],
  facts: ['Дверь на втором этаже заперта.', 'Трактирщик нервничает.'],
  tone: 'mysterious'
}

function makeSettings(overrides: Partial<AiSettings> = {}): AiSettings {
  return { ...OPENCODE_GO_DEFAULTS, headers: {}, ...overrides }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

function chatResponse(
  content: string,
  usage: { prompt_tokens: number; completion_tokens: number } = {
    prompt_tokens: 0,
    completion_tokens: 0
  }
): Response {
  return jsonResponse({
    id: 'chatcmpl-test',
    object: 'chat.completion',
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content },
        finish_reason: 'stop'
      }
    ],
    usage: { ...usage, total_tokens: usage.prompt_tokens + usage.completion_tokens }
  })
}

type FetchMock = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

function installFetch(handler: FetchMock) {
  const fetchMock = vi.fn<FetchMock>(handler)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
    return null
  } catch (error: unknown) {
    return error
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function readBody(init: RequestInit | undefined): Record<string, unknown> {
  return JSON.parse(String(init?.body)) as Record<string, unknown>
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('createAiProvider.narrate', () => {
  it('parses narration JSON, sends the OpenAI-compatible request, and maps usage', async () => {
    const content = JSON.stringify({
      narration: 'Трактирщик бросает взгляд на лестницу и быстро отводит глаза.',
      addressed: ['Лиара', 'Кай'],
      suggestions: ['Подойти к стойке', 'Проверить лестницу']
    })
    const fetchMock = installFetch(async () =>
      chatResponse(content, { prompt_tokens: 120, completion_tokens: 80 })
    )
    const provider = createAiProvider(makeSettings(), API_KEY)

    const result = await provider.narrate(REQUEST)

    expect(result.narration).toBe('Трактирщик бросает взгляд на лестницу и быстро отводит глаза.')
    expect(result.addressed).toEqual(['Лиара', 'Кай'])
    expect(result.suggestions).toEqual(['Подойти к стойке', 'Проверить лестницу'])
    expect(result.usage).toEqual({ inputTokens: 120, outputTokens: 80, costUsd: 0 })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const call = fetchMock.mock.calls[0]
    expect(call).toBeDefined()
    const [url, init] = call!
    expect(String(url)).toBe(
      'https://opencode.ai/inference/go/openai/v1/chat/completions'
    )
    expect(init?.method).toBe('POST')

    const headers = new Headers(init?.headers)
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(headers.get('Authorization')).toBe(`Bearer ${API_KEY}`)
    expect(headers.get('x-opencode-session')).toMatch(/^app-/)

    const body = readBody(init)
    expect(body.model).toBe('deepseek-v4.1-flash')
    expect(body.stream).toBe(false)
    expect(body.temperature).toBe(0.7)
    expect(body.max_tokens).toBe(600)

    const messages = body.messages
    expect(Array.isArray(messages)).toBe(true)
    expect(messages).toHaveLength(2)
  })

  it('never lets custom headers override or leak Authorization', async () => {
    const fetchMock = installFetch(async () =>
      chatResponse('{"narration":"Тишина.","addressed":[],"suggestions":[]}')
    )
    const provider = createAiProvider(
      makeSettings({
        headers: {
          Authorization: 'Bearer attacker',
          'X-Api-Key': 'attacker',
          'X-Custom': 'kept'
        }
      }),
      API_KEY
    )

    await provider.narrate(REQUEST)

    const call = fetchMock.mock.calls[0]
    expect(call).toBeDefined()
    const headers = new Headers(call![1]?.headers)
    expect(headers.get('Authorization')).toBe(`Bearer ${API_KEY}`)
    expect(headers.get('X-Api-Key')).toBeNull()
    expect(headers.get('X-Custom')).toBe('kept')
  })

  it('accepts JSON wrapped in a markdown fence', async () => {
    const payload = {
      narration: 'Ветер хлопает ставнем, и разговор за соседним столом стихает.',
      addressed: ['Лиара'],
      suggestions: ['Прислушаться']
    }
    const fetchMock = installFetch(async () =>
      chatResponse('```json\n' + JSON.stringify(payload) + '\n```')
    )
    const provider = createAiProvider(makeSettings(), API_KEY)

    const result = await provider.narrate(REQUEST)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.narration).toBe(payload.narration)
    expect(result.addressed).toEqual(['Лиара'])
    expect(result.suggestions).toEqual(['Прислушаться'])
  })

  it('falls back to plain text when the model does not return valid JSON', async () => {
    const plainText = 'Дождь стучит по крыше, и трактирщик поднимает взгляд.'
    installFetch(async () => chatResponse(plainText, { prompt_tokens: 10, completion_tokens: 5 }))
    const provider = createAiProvider(makeSettings(), API_KEY)

    const result = await provider.narrate(REQUEST)

    expect(result.narration).toBe(plainText)
    expect(result.addressed).toEqual([])
    expect(result.suggestions).toEqual([])
    expect(result.usage).toEqual({ inputTokens: 10, outputTokens: 5, costUsd: 0 })
  })

  it('returns a readable 401 error without leaking the key or response body', async () => {
    installFetch(async () =>
      jsonResponse(
        {
          error: {
            message: `Incorrect API key provided: ${API_KEY}`,
            type: 'invalid_request_error'
          }
        },
        401
      )
    )
    const provider = createAiProvider(makeSettings(), API_KEY)

    const error = await captureError(provider.narrate(REQUEST))
    const message = errorMessage(error)

    expect(error).toBeInstanceOf(AiProviderError)
    expect((error as AiProviderError).status).toBe(401)
    expect(message).toContain('401')
    expect(message.toLowerCase()).toContain('ключ')
    expect(message).not.toContain(API_KEY)
    expect(message).not.toContain('Incorrect API key')
  })

  it.each([
    [403, '403'],
    [429, '429'],
    [503, '503']
  ])('maps HTTP %i to a readable provider error', async (status, expectedStatus) => {
    installFetch(async () => jsonResponse({ error: { message: 'provider detail' } }, status))
    const provider = createAiProvider(makeSettings(), API_KEY)

    const error = await captureError(provider.narrate(REQUEST))
    const message = errorMessage(error)

    expect(error).toBeInstanceOf(AiProviderError)
    expect((error as AiProviderError).status).toBe(status)
    expect(message).toContain(expectedStatus)
    expect(message).not.toContain('provider detail')
    expect(message).not.toContain(API_KEY)
  })

  it('does not log the key or request headers', async () => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const consoleDebug = vi.spyOn(console, 'debug').mockImplementation(() => undefined)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    installFetch(async () => chatResponse('{"narration":"Тишина."}', { prompt_tokens: 1, completion_tokens: 1 }))
    const provider = createAiProvider(makeSettings(), API_KEY)

    await provider.narrate(REQUEST)

    for (const spy of [consoleLog, consoleInfo, consoleDebug, consoleError]) {
      expect(spy).not.toHaveBeenCalled()
    }
  })
})

describe('createAiProvider.testConnection', () => {
  it('reports the model and latency from GET /models', async () => {
    const fetchMock = installFetch(async () =>
      jsonResponse({ object: 'list', data: [{ id: 'deepseek-v4.1-flash' }] })
    )
    const provider = createAiProvider(makeSettings(), API_KEY)

    const result = await provider.testConnection()

    expect(result.ok).toBe(true)
    expect(result.model).toBe('deepseek-v4.1-flash')
    expect(result.message).toContain('deepseek-v4.1-flash')
    expect(result.latencyMs).toBeGreaterThanOrEqual(0)

    const call = fetchMock.mock.calls[0]
    expect(call).toBeDefined()
    const [url, init] = call!
    expect(String(url)).toBe('https://opencode.ai/inference/go/openai/v1/models')
    expect(init?.method).toBe('GET')
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${API_KEY}`)
  })

  it('falls back to a one-token chat completion when /models returns 404', async () => {
    const fetchMock = installFetch(async (input) => {
      if (String(input).endsWith('/models')) {
        return jsonResponse({ error: { message: 'not found' } }, 404)
      }
      return chatResponse('ok')
    })
    const provider = createAiProvider(makeSettings(), API_KEY)

    const result = await provider.testConnection()

    expect(result.ok).toBe(true)
    expect(result.latencyMs).toBeGreaterThanOrEqual(0)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    const chatCall = fetchMock.mock.calls[1]
    expect(chatCall).toBeDefined()
    const [url, init] = chatCall!
    expect(String(url)).toBe(
      'https://opencode.ai/inference/go/openai/v1/chat/completions'
    )
    const body = readBody(init)
    expect(body.max_tokens).toBe(1)
    expect(body.stream).toBe(false)
  })

  it('returns ok:false with a readable message when the endpoint answers 429', async () => {
    installFetch(async () => jsonResponse({ error: { message: 'slow down' } }, 429))
    const provider = createAiProvider(makeSettings(), API_KEY)

    const result = await provider.testConnection()

    expect(result.ok).toBe(false)
    expect(result.message).toContain('429')
    expect(result.message).not.toContain(API_KEY)
    expect(result.latencyMs).toBeGreaterThanOrEqual(0)
  })
})

describe('createAiProvider.completeDirector', () => {
  it('sends the compiled director prompt and returns raw content plus usage', async () => {
    const raw = JSON.stringify({
      v: 1,
      turnId: 'turn-abc123',
      seq: 0,
      narration: 'Сцена.',
      addressed: [],
      suggestions: [],
      directives: []
    })
    const fetchMock = installFetch(async () =>
      chatResponse(`\`\`\`json\n${raw}\n\`\`\``, {
        prompt_tokens: 210,
        completion_tokens: 90
      })
    )
    const provider = createAiProvider(makeSettings(), API_KEY)

    const result = await provider.completeDirector({
      systemPrompt: 'СИСТЕМА [МИР]',
      userPrompt: '{"turn":{"turnId":"turn-abc123","seq":0}}',
      maxOutputTokens: 1000
    })

    expect(result.raw).toBe(raw)
    expect(result.usage).toEqual({ inputTokens: 210, outputTokens: 90, costUsd: 0 })

    const call = fetchMock.mock.calls[0]
    expect(call).toBeDefined()
    const [, init] = call!
    const body = readBody(init)
    expect(body.messages).toEqual([
      { role: 'system', content: 'СИСТЕМА [МИР]' },
      { role: 'user', content: '{"turn":{"turnId":"turn-abc123","seq":0}}' }
    ])
    expect(body.max_tokens).toBe(1000)
  })

  it('fails on an empty director completion instead of inventing narration', async () => {
    installFetch(async () => chatResponse('   '))
    const provider = createAiProvider(makeSettings(), API_KEY)

    const error = await captureError(
      provider.completeDirector({
        systemPrompt: 'system',
        userPrompt: 'user',
        maxOutputTokens: 1000
      })
    )

    expect(error).toBeInstanceOf(AiProviderError)
    expect((error as AiProviderError).code).toBe('invalid-response')
  })
})
