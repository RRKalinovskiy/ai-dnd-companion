import { createHash } from 'node:crypto'
import { z } from 'zod'

import { buildProviderHeaders } from '@ai/provider'
import type { AiSettings } from '@shared/contracts'
import {
  normalizeAiModels,
  type AiModelInfo,
  type AiModelListErrorCode,
  type AiModelListResult
} from '@shared/models'

/**
 * Remote model catalogue for an OpenAI-compatible endpoint.
 *
 * The saved settings and the encrypted key are read in main; the key is only
 * put into the request headers. Neither the key nor any header value is
 * cached, logged, or returned. A failed discovery is a result, not a throw, so
 * the settings form keeps working with manual model input.
 */

/** Hard limit for one `/models` request; the task allows 8–10 seconds. */
export const MODEL_LIST_TIMEOUT_MS = 9_000
/** A successful catalogue is reused for five minutes. */
export const MODEL_LIST_CACHE_TTL_MS = 5 * 60_000

export interface ModelCatalogSource {
  getSettings(): Promise<AiSettings>
  /** Main process only; never exposed through IPC. */
  getApiKey(): Promise<string | null>
}

export interface ModelCatalogOptions {
  /** Overrides global `fetch`, mainly for tests. */
  fetchImpl?: typeof fetch
  /** Overrides the request timeout, mainly for tests. */
  timeoutMs?: number
  /** Overrides the success cache TTL, mainly for tests. */
  ttlMs?: number
  /** Overrides the clock used by the cache, mainly for tests. */
  now?: () => number
}

const ModelsResponseSchema = z
  .object({
    data: z
      .array(
        z
          .object({
            id: z.string().min(1).max(200),
            name: z.string().max(200).nullish()
          })
          .passthrough()
      )
  })
  .passthrough()

interface CacheEntry {
  readonly fingerprint: string
  readonly models: readonly AiModelInfo[]
  readonly expiresAt: number
}

interface InflightRequest {
  readonly fingerprint: string
  readonly promise: Promise<AiModelListResult>
}

function unavailable(code: AiModelListErrorCode): AiModelListResult {
  return { models: [], source: 'unavailable', code }
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  )
}

function modelsUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/models`
}

/**
 * Cache identity. The key is represented by a digest only, so switching
 * accounts cannot reuse another account's catalogue and no secret is stored.
 */
function fingerprint(settings: AiSettings, apiKey: string): string {
  const headers = Object.entries(settings.headers).sort(([left], [right]) =>
    left.localeCompare(right)
  )
  const keyDigest = createHash('sha256').update(apiKey).digest('hex')
  return JSON.stringify([settings.baseUrl, headers, keyDigest])
}

function cloneModels(models: readonly AiModelInfo[]): AiModelInfo[] {
  return models.map((model) =>
    model.name === undefined ? { id: model.id } : { id: model.id, name: model.name }
  )
}

export class ModelCatalog {
  private readonly source: ModelCatalogSource
  private readonly fetchImpl: typeof fetch
  private readonly timeoutMs: number
  private readonly ttlMs: number
  private readonly now: () => number

  private cache: CacheEntry | null = null
  private inflight: InflightRequest | null = null

  constructor(source: ModelCatalogSource, options: ModelCatalogOptions = {}) {
    this.source = source
    this.fetchImpl = options.fetchImpl ?? fetch
    this.timeoutMs = options.timeoutMs ?? MODEL_LIST_TIMEOUT_MS
    this.ttlMs = options.ttlMs ?? MODEL_LIST_CACHE_TTL_MS
    this.now = options.now ?? Date.now
  }

  /** Never throws for an expected discovery failure; the caller renders `code`. */
  async listModels(): Promise<AiModelListResult> {
    let settings: AiSettings
    let apiKey: string | null
    try {
      settings = await this.source.getSettings()
      apiKey = await this.source.getApiKey()
    } catch {
      return unavailable('settings-unavailable')
    }

    if (apiKey === null || apiKey.trim().length === 0) {
      return unavailable('api-key-not-set')
    }

    const cacheKey = fingerprint(settings, apiKey)
    if (
      this.cache !== null &&
      this.cache.fingerprint === cacheKey &&
      this.cache.expiresAt > this.now()
    ) {
      return { models: cloneModels(this.cache.models), source: 'remote' }
    }

    if (this.inflight !== null && this.inflight.fingerprint === cacheKey) {
      return this.inflight.promise
    }

    const promise = this.fetchModels(settings, apiKey)
    this.inflight = { fingerprint: cacheKey, promise }

    try {
      const result = await promise
      if (result.source === 'remote') {
        this.cache = {
          fingerprint: cacheKey,
          models: cloneModels(result.models),
          expiresAt: this.now() + this.ttlMs
        }
      } else {
        this.cache = null
      }
      return result
    } finally {
      if (this.inflight?.promise === promise) {
        this.inflight = null
      }
    }
  }

  private async fetchModels(
    settings: AiSettings,
    apiKey: string
  ): Promise<AiModelListResult> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)

    try {
      let response: Response
      try {
        response = await this.fetchImpl(modelsUrl(settings.baseUrl), {
          method: 'GET',
          headers: buildProviderHeaders(settings, apiKey),
          signal: controller.signal
        })
      } catch (error: unknown) {
        return unavailable(isAbortError(error) ? 'timeout' : 'network')
      }

      if (response.status === 401 || response.status === 403) {
        return unavailable('unauthorized')
      }
      if (response.status === 404 || response.status === 405) {
        return unavailable('not-found')
      }
      if (!response.ok) {
        return unavailable('http')
      }

      let payload: unknown
      try {
        payload = await response.json()
      } catch (error: unknown) {
        return unavailable(isAbortError(error) ? 'timeout' : 'invalid-response')
      }

      const parsed = ModelsResponseSchema.safeParse(payload)
      if (!parsed.success) {
        return unavailable('invalid-response')
      }

      const models = normalizeAiModels(
        parsed.data.data.map((entry) => ({
          id: entry.id,
          ...(typeof entry.name === 'string' && entry.name.trim().length > 0
            ? { name: entry.name }
            : {})
        }))
      )

      return { models, source: 'remote' }
    } finally {
      clearTimeout(timer)
    }
  }
}
