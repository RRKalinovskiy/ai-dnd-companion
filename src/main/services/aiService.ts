import { createAiProvider } from '@ai/provider'
import {
  AiDirectorCompletionRequestSchema,
  AiTextCompletionRequestSchema,
  type AiDirectorCompletion,
  type AiDirectorCompletionRequest,
  type AiProvider,
  type AiProviderFactory,
  type AiTextCompletion,
  type AiTextCompletionRequest
} from '@shared/ai'
import type { ZodError } from 'zod'
import {
  AiConnectionTestSchema,
  AiNarrationRequestSchema,
  AiNarrationResponseSchema,
  type AiConnectionTest,
  type AiNarrationRequest,
  type AiNarrationResponse,
  type AiSettings
} from '@shared/contracts'
import type { AiModelListResult } from '@shared/models'
import { ModelCatalog } from './modelCatalog'

/** Tolerant director JSON helper, exposed at the AI service boundary too. */
export { extractJsonObject, parseDirectorJson } from '../aiDirector/jsonExtract'

/**
 * Main-process bridge between local AI settings and the provider package.
 *
 * The provider is created on demand from the current settings and the decrypted
 * key, so changing the key or model takes effect on the next request without a
 * restart. No secret is ever returned to the caller or included in an error.
 */

/** The only part of `SettingsService` that AI requests need. */
export interface AiSettingsSource {
  getSettings(): Promise<AiSettings>
  /** Main process only. Must never be exposed through IPC. */
  getApiKey(): Promise<string | null>
}

export type AiServiceErrorCode =
  | 'api-key-not-set'
  | 'invalid-request'
  | 'invalid-response'
  | 'provider-failed'

/** Human-readable AI failure. The message never contains the API key. */
export class AiServiceError extends Error {
  readonly code: AiServiceErrorCode

  constructor(code: AiServiceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'AiServiceError'
    this.code = code
  }
}

const MAX_ERROR_DETAIL_LENGTH = 240
const REDACTED = '[redacted]'

/**
 * Director output floor.
 *
 * A director reply is one JSON envelope containing 80–1800 characters of
 * narration plus directives. The settings default of 600 output tokens
 * truncates that envelope mid-string, which the validator can only report as
 * `invalid-json`. Director turns therefore use at least this many output
 * tokens even when the user saved a lower `maxTokens`; the stored setting is
 * never rewritten and narration requests keep using it unchanged.
 *
 * The upper clamp mirrors `AiDirectorCompletionRequestSchema.maxOutputTokens`
 * so a large user setting cannot produce an invalid host request.
 */
export const DIRECTOR_MIN_OUTPUT_TOKENS = 1600
export const DIRECTOR_MAX_OUTPUT_TOKENS = 4000

/** Floor for short host-owned prose such as a world introduction. */
export const TEXT_MIN_OUTPUT_TOKENS = 600

export class AiService {
  private readonly modelCatalog: ModelCatalog

  constructor(
    private readonly settingsService: AiSettingsSource,
    private readonly providerFactory: AiProviderFactory = createAiProvider,
    modelCatalog?: ModelCatalog
  ) {
    this.modelCatalog = modelCatalog ?? new ModelCatalog(settingsService)
  }

  /**
   * Discovers the provider's models with the saved settings and key.
   *
   * This is a settings-only read: chat, narration and director requests never
   * depend on it. Network, auth and unsupported-endpoint failures come back as
   * a typed `unavailable` result so the form keeps its manual model input.
   */
  async listModels(): Promise<AiModelListResult> {
    return this.modelCatalog.listModels()
  }

  /**
   * Tests the provider configuration.
   *
   * Remote failures are reported as `{ ok: false, message }` because the caller
   * renders them in the settings UI. Local configuration problems, including a
   * missing key, are typed errors (`api-key-not-set`).
   */
  async testConnection(): Promise<AiConnectionTest> {
    const { provider, apiKey } = await this.createProvider()

    try {
      const parsed = AiConnectionTestSchema.safeParse(await provider.testConnection())
      if (!parsed.success) {
        return {
          ok: false,
          message: 'The AI provider returned an invalid connection test result.'
        }
      }
      return parsed.data
    } catch (error: unknown) {
      return {
        ok: false,
        message: providerErrorMessage(error, apiKey, 'The AI connection test failed.')
      }
    }
  }

  /** Produces one narration. The request is validated before it leaves main. */
  async narrate(request: AiNarrationRequest): Promise<AiNarrationResponse> {
    const parsedRequest = AiNarrationRequestSchema.safeParse(request)
    if (!parsedRequest.success) {
      throw new AiServiceError(
        'invalid-request',
        formatIssues('Invalid narration request', parsedRequest.error),
        { cause: parsedRequest.error }
      )
    }

    const { provider, apiKey } = await this.createProvider()

    let raw: unknown
    try {
      raw = await provider.narrate(parsedRequest.data)
    } catch (error: unknown) {
      throw new AiServiceError(
        'provider-failed',
        providerErrorMessage(error, apiKey, 'The AI provider request failed.')
      )
    }

    const parsedResponse = AiNarrationResponseSchema.safeParse(raw)
    if (!parsedResponse.success) {
      throw new AiServiceError(
        'invalid-response',
        'The AI provider returned an invalid narration response.',
        { cause: parsedResponse.error }
      )
    }

    return parsedResponse.data
  }

  /**
   * Raw director completion. The response is deliberately not parsed as
   * `AiNarrationResponse`: the director validator owns the single frozen
   * `AiDirectorResponse` envelope and usage stays host telemetry.
   */
  async completeDirector(
    request: AiDirectorCompletionRequest
  ): Promise<AiDirectorCompletion> {
    const parsedRequest = AiDirectorCompletionRequestSchema.safeParse(request)
    if (!parsedRequest.success) {
      throw new AiServiceError(
        'invalid-request',
        formatIssues('Invalid director completion request', parsedRequest.error),
        { cause: parsedRequest.error }
      )
    }

    const { provider, apiKey, settings } = await this.createProvider()

    // `max(settings.maxTokens, request, 1600)`; the request term can only raise
    // the floor (the repair retry asks for 1600 explicitly). The saved setting
    // stays untouched.
    const maxOutputTokens = Math.min(
      DIRECTOR_MAX_OUTPUT_TOKENS,
      Math.max(
        settings.maxTokens,
        parsedRequest.data.maxOutputTokens ?? 0,
        DIRECTOR_MIN_OUTPUT_TOKENS
      )
    )

    let result: AiDirectorCompletion
    try {
      result = await provider.completeDirector({
        ...parsedRequest.data,
        maxOutputTokens
      })
    } catch (error: unknown) {
      throw new AiServiceError(
        'provider-failed',
        providerErrorMessage(error, apiKey, 'The AI provider request failed.'),
        { cause: error }
      )
    }

    if (typeof result.raw !== 'string' || result.raw.trim().length === 0) {
      throw new AiServiceError(
        'invalid-response',
        'The AI provider returned an empty director response.'
      )
    }

    return {
      raw: result.raw,
      ...(result.usage !== undefined ? { usage: { ...result.usage } } : {})
    }
  }

  /**
   * Plain-text completion for short host-owned prose. The system/user prompts
   * are built in main; the response is returned untouched so the caller owns
   * its own sanitization and length policy.
   */
  async completeText(request: AiTextCompletionRequest): Promise<AiTextCompletion> {
    const parsedRequest = AiTextCompletionRequestSchema.safeParse(request)
    if (!parsedRequest.success) {
      throw new AiServiceError(
        'invalid-request',
        formatIssues('Invalid text completion request', parsedRequest.error),
        { cause: parsedRequest.error }
      )
    }

    const { provider, apiKey, settings } = await this.createProvider()
    if (typeof provider.completeText !== 'function') {
      throw new AiServiceError(
        'provider-failed',
        'The AI provider does not support plain-text completions.'
      )
    }

    // A short intro still needs a few hundred Russian characters; a low saved
    // maxTokens would truncate it mid-sentence. The request may only raise the
    // floor, and the saved setting is never rewritten.
    const maxOutputTokens = Math.min(
      2000,
      Math.max(
        settings.maxTokens,
        parsedRequest.data.maxOutputTokens ?? 0,
        TEXT_MIN_OUTPUT_TOKENS
      )
    )

    let result: AiTextCompletion
    try {
      result = await provider.completeText({
        ...parsedRequest.data,
        maxOutputTokens
      })
    } catch (error: unknown) {
      throw new AiServiceError(
        'provider-failed',
        providerErrorMessage(error, apiKey, 'The AI provider request failed.'),
        { cause: error }
      )
    }

    if (typeof result.text !== 'string' || result.text.trim().length === 0) {
      throw new AiServiceError(
        'invalid-response',
        'The AI provider returned an empty text response.'
      )
    }

    return {
      text: result.text,
      ...(result.usage !== undefined ? { usage: { ...result.usage } } : {})
    }
  }

  private async createProvider(): Promise<{
    provider: AiProvider
    apiKey: string
    settings: AiSettings
  }> {
    const settings = await this.settingsService.getSettings()
    const apiKey = await this.settingsService.getApiKey()

    if (apiKey === null) {
      throw new AiServiceError('api-key-not-set', 'API key is not set.')
    }

    return {
      provider: this.providerFactory(settings, apiKey),
      apiKey,
      settings
    }
  }
}

function providerErrorMessage(error: unknown, apiKey: string, fallback: string): string {
  if (!(error instanceof Error)) {
    return fallback
  }

  const detail = redact(error.message.trim(), apiKey).slice(0, MAX_ERROR_DETAIL_LENGTH)
  if (detail.length === 0) {
    return fallback
  }

  return detail
}

function redact(message: string, secret: string): string {
  if (secret.length === 0 || !message.includes(secret)) {
    return message
  }
  return message.split(secret).join(REDACTED)
}

function formatIssues(context: string, error: ZodError): string {
  const issue = error.issues[0]
  if (issue === undefined) {
    return `${context}.`
  }

  const path = issue.path.length > 0 ? issue.path.join('.') : '<root>'
  return `${context}: ${path}: ${issue.message}.`
}
