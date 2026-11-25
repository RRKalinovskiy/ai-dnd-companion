import { randomUUID } from 'node:crypto'
import { z } from 'zod'

import type {
  AiDirectorCompletion,
  AiDirectorCompletionRequest,
  AiProvider,
  AiTextCompletion,
  AiTextCompletionRequest
} from '../shared/ai'
import type {
  AiConnectionTest,
  AiNarrationRequest,
  AiNarrationResponse,
  AiSettings,
  AiUsage
} from '../shared/contracts'
import { buildNarrationMessages, type ChatMessage } from './prompts'

/** Hard limit for a single provider request. */
export const AI_REQUEST_TIMEOUT_MS = 60_000

/**
 * OpenCode Go routes chat completions by session. The models endpoint accepts
 * requests without it, but chat/completions returns MissingSessionID unless a
 * stable per-process session header is present.
 */
const OPENCODE_SESSION_ID = `app-${randomUUID()}`

export type AiProviderErrorCode = 'http' | 'timeout' | 'network' | 'invalid-response'

/**
 * Safe, user-facing provider error. The message never contains the API key,
 * request headers, or the raw provider response body.
 */
export class AiProviderError extends Error {
  readonly code: AiProviderErrorCode
  readonly status?: number

  constructor(message: string, code: AiProviderErrorCode, status?: number) {
    super(message)
    this.name = 'AiProviderError'
    this.code = code
    this.status = status
  }
}

const ChatCompletionSchema = z
  .object({
    choices: z
      .array(
        z
          .object({
            message: z
              .object({
                content: z.string().nullable().optional()
              })
              .passthrough()
          })
          .passthrough()
      )
      .min(1),
    usage: z
      .object({
        prompt_tokens: z.number().int().min(0).nullish(),
        completion_tokens: z.number().int().min(0).nullish(),
        input_tokens: z.number().int().min(0).nullish(),
        output_tokens: z.number().int().min(0).nullish()
      })
      .passthrough()
      .nullish()
  })
  .passthrough()

type ChatCompletion = z.infer<typeof ChatCompletionSchema>

const ModelsResponseSchema = z
  .object({
    data: z.array(z.object({ id: z.string() }).passthrough()).optional()
  })
  .passthrough()

const NarrationPayloadSchema = z
  .object({
    narration: z.string(),
    addressed: z.array(z.string()).optional(),
    suggestions: z.array(z.string()).optional()
  })
  .passthrough()

interface NarrationPayload {
  narration: string
  addressed: string[]
  suggestions: string[]
}

interface ChatCompletionOptions {
  maxTokens?: number
  temperature?: number
}

function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}

const FORBIDDEN_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'x-api-key',
  'api-key',
  'token',
  'secret',
  'cookie',
  'set-cookie'
])

/**
 * Builds the exact headers used for chat and catalogue requests. Exported so
 * the model list in main authenticates the same way as a completion, including
 * the OpenCode session header, without duplicating the key policy.
 */
export function buildProviderHeaders(
  settings: AiSettings,
  apiKey: string
): Record<string, string> {
  const headers: Record<string, string> = {}

  for (const [key, value] of Object.entries(settings.headers)) {
    if (!FORBIDDEN_HEADER_NAMES.has(key.trim().toLowerCase())) {
      headers[key] = value
    }
  }

  // Provider-controlled headers win over user-defined headers so a custom
  // header can never replace or exfiltrate the API key.
  headers['Content-Type'] = 'application/json'
  headers.Accept = 'application/json'
  headers.Authorization = `Bearer ${apiKey}`

  try {
    if (new URL(settings.baseUrl).origin === 'https://opencode.ai') {
      headers['x-opencode-session'] = OPENCODE_SESSION_ID
    }
  } catch {
    // Malformed URLs are handled by the request itself; do not add the header.
  }

  return headers
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}

function httpError(status: number): AiProviderError {
  if (status === 401) {
    return new AiProviderError(
      'Неверный или просроченный API-ключ (HTTP 401). Проверьте ключ в настройках AI.',
      'http',
      status
    )
  }
  if (status === 403) {
    return new AiProviderError(
      'Доступ запрещён (HTTP 403). Проверьте права ключа и доступ к выбранной модели.',
      'http',
      status
    )
  }
  if (status === 404) {
    return new AiProviderError(
      'Endpoint не найден (HTTP 404). Проверьте baseUrl и имя модели в настройках AI.',
      'http',
      status
    )
  }
  if (status === 429) {
    return new AiProviderError(
      'Превышен лимит запросов (HTTP 429). Подождите немного и повторите.',
      'http',
      status
    )
  }
  if (status >= 500) {
    return new AiProviderError(
      `AI-провайдер временно недоступен (HTTP ${status}). Повторите запрос позже.`,
      'http',
      status
    )
  }
  return new AiProviderError(
    `AI-провайдер отклонил запрос (HTTP ${status}). Проверьте модель и настройки.`,
    'http',
    status
  )
}

async function withTimeout<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), AI_REQUEST_TIMEOUT_MS)

  try {
    return await operation(controller.signal)
  } catch (error: unknown) {
    if (error instanceof AiProviderError) {
      throw error
    }
    if (isAbortError(error)) {
      throw new AiProviderError(
        `AI-провайдер не ответил за ${Math.round(AI_REQUEST_TIMEOUT_MS / 1000)} секунд. Повторите запрос.`,
        'timeout'
      )
    }
    throw new AiProviderError(
      'Не удалось подключиться к AI-провайдеру. Проверьте baseUrl и сеть.',
      'network'
    )
  } finally {
    clearTimeout(timer)
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch (error: unknown) {
    if (isAbortError(error)) {
      throw error
    }
    throw new AiProviderError('AI-провайдер вернул некорректный JSON.', 'invalid-response')
  }
}

async function requestChatCompletion(
  settings: AiSettings,
  apiKey: string,
  messages: ChatMessage[],
  options: ChatCompletionOptions = {}
): Promise<ChatCompletion> {
  return withTimeout(async (signal) => {
    const response = await fetch(joinUrl(settings.baseUrl, 'chat/completions'), {
      method: 'POST',
      headers: buildProviderHeaders(settings, apiKey),
      body: JSON.stringify({
        model: settings.model,
        messages,
        temperature: options.temperature ?? settings.temperature,
        max_tokens: options.maxTokens ?? settings.maxTokens,
        stream: false
      }),
      signal
    })

    if (!response.ok) {
      throw httpError(response.status)
    }

    const parsed = ChatCompletionSchema.safeParse(await readJson(response))
    if (!parsed.success) {
      throw new AiProviderError(
        'AI-провайдер вернул ответ неожиданного формата.',
        'invalid-response'
      )
    }
    return parsed.data
  })
}

function stripMarkdownFence(text: string): string {
  const match = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(text.trim())
  return match?.[1]?.trim() ?? text.trim()
}

function parseNarrationPayload(content: string): NarrationPayload | null {
  const trimmed = content.trim()
  const candidates = [stripMarkdownFence(trimmed)]

  const firstBrace = trimmed.indexOf('{')
  const lastBrace = trimmed.lastIndexOf('}')
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1))
  }

  for (const candidate of candidates) {
    try {
      const json: unknown = JSON.parse(candidate)
      const parsed = NarrationPayloadSchema.safeParse(json)
      if (parsed.success) {
        return {
          narration: parsed.data.narration,
          addressed: parsed.data.addressed ?? [],
          suggestions: parsed.data.suggestions ?? []
        }
      }
    } catch {
      // Try the next candidate; a plain-text answer falls back below.
    }
  }

  return null
}

function usageFrom(completion: ChatCompletion): AiUsage {
  return {
    inputTokens: completion.usage?.prompt_tokens ?? completion.usage?.input_tokens ?? 0,
    outputTokens: completion.usage?.completion_tokens ?? completion.usage?.output_tokens ?? 0,
    costUsd: 0
  }
}

/**
 * Creates an OpenAI-compatible provider for the configured endpoint.
 * The API key stays in this closure and is never logged or returned.
 */
export function createAiProvider(settings: AiSettings, apiKey: string): AiProvider {
  const config: AiSettings = { ...settings, headers: { ...settings.headers } }

  return {
    async testConnection(): Promise<AiConnectionTest> {
      const startedAt = Date.now()

      try {
        const probe = await withTimeout<{ status: 'ok'; model?: string } | { status: 'not-found' }>(
          async (signal) => {
            const response = await fetch(joinUrl(config.baseUrl, 'models'), {
              method: 'GET',
              headers: buildProviderHeaders(config, apiKey),
              signal
            })

            if (response.status === 404) {
              return { status: 'not-found' }
            }
            if (!response.ok) {
              throw httpError(response.status)
            }

            const parsed = ModelsResponseSchema.safeParse(await readJson(response))
            return {
              status: 'ok',
              model: parsed.success ? parsed.data.data?.[0]?.id : undefined
            }
          }
        )

        let model: string | undefined

        if (probe.status === 'ok') {
          model = probe.model
        } else {
          await requestChatCompletion(
            config,
            apiKey,
            [{ role: 'user', content: 'ping' }],
            { maxTokens: 1, temperature: 0 }
          )
          model = config.model
        }

        const resolvedModel = model ?? config.model
        return {
          ok: true,
          message: `Подключение установлено. Модель: ${resolvedModel}.`,
          model: resolvedModel,
          latencyMs: Date.now() - startedAt
        }
      } catch (error: unknown) {
        return {
          ok: false,
          message:
            error instanceof AiProviderError
              ? error.message
              : 'Не удалось проверить подключение к AI-провайдеру.',
          latencyMs: Date.now() - startedAt
        }
      }
    },

    async narrate(request: AiNarrationRequest): Promise<AiNarrationResponse> {
      const completion = await requestChatCompletion(
        config,
        apiKey,
        buildNarrationMessages(request)
      )
      const content = completion.choices[0]?.message.content

      if (typeof content !== 'string' || content.trim().length === 0) {
        throw new AiProviderError('AI-провайдер вернул пустой ответ.', 'invalid-response')
      }

      const payload = parseNarrationPayload(content) ?? {
        narration: content.trim(),
        addressed: [],
        suggestions: []
      }

      return {
        ...payload,
        usage: usageFrom(completion)
      }
    },

    /**
     * Raw director completion: sends the compiled system/user prompt and
     * returns the assistant content untouched. Parsing and validation belong
     * to `AiDirectorService`, so there is exactly one director envelope.
     */
    async completeDirector(
      request: AiDirectorCompletionRequest
    ): Promise<AiDirectorCompletion> {
      const completion = await requestChatCompletion(
        config,
        apiKey,
        [
          { role: 'system', content: request.systemPrompt },
          { role: 'user', content: request.userPrompt }
        ],
        {
          maxTokens: request.maxOutputTokens ?? 1000,
          temperature: request.temperature ?? 0.3
        }
      )
      const content = completion.choices[0]?.message.content

      if (typeof content !== 'string' || content.trim().length === 0) {
        throw new AiProviderError('AI-провайдер вернул пустой ответ.', 'invalid-response')
      }

      return {
        raw: stripMarkdownFence(content),
        usage: usageFrom(completion)
      }
    },

    /**
     * Plain-text completion: the host owns both messages, so the model is not
     * asked for the narration or director JSON envelope.
     */
    async completeText(request: AiTextCompletionRequest): Promise<AiTextCompletion> {
      const completion = await requestChatCompletion(
        config,
        apiKey,
        [
          { role: 'system', content: request.systemPrompt },
          { role: 'user', content: request.userPrompt }
        ],
        {
          maxTokens: request.maxOutputTokens ?? 800,
          temperature: request.temperature ?? 0.7
        }
      )
      const content = completion.choices[0]?.message.content

      if (typeof content !== 'string' || content.trim().length === 0) {
        throw new AiProviderError('AI-провайдер вернул пустой ответ.', 'invalid-response')
      }

      return {
        text: content.trim(),
        usage: usageFrom(completion)
      }
    }
  }
}
