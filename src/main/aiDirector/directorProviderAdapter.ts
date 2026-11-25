import { AiProviderError } from '@ai/provider'
import type {
  AiDirectorCompletion,
  AiDirectorCompletionRequest
} from '@shared/ai'

import { AiServiceError } from '../services/aiService'
import { buildDirectorSystemPrompt } from './directorPrompt'
import {
  DirectorProviderError,
  type DirectorProviderCompletionOptions,
  type DirectorProviderOutput,
  type DirectorProviderPort
} from './directorService'
import { MAX_OUTPUT_TOKENS, type DirectorTurnContext } from './directorTurnContext'

/**
 * Adapter from the main-owned director context to the AI service raw port.
 *
 * It sends `worldPrompt.systemPrefix` plus the single response contract and the
 * compiled `userPrompt`; it never calls the legacy narration prompt. The raw
 * envelope is returned untouched so `AiDirectorService` validates it once.
 */

export interface DirectorCompletionSource {
  completeDirector(request: AiDirectorCompletionRequest): Promise<AiDirectorCompletion>
}

export function createDirectorProviderAdapter(
  source: DirectorCompletionSource
): DirectorProviderPort {
  return {
    async complete(
      context: DirectorTurnContext,
      options: DirectorProviderCompletionOptions = {}
    ): Promise<DirectorProviderOutput> {
      let completion: AiDirectorCompletion

      try {
        completion = await source.completeDirector({
          systemPrompt: buildDirectorSystemPrompt(context),
          userPrompt: context.userPrompt,
          maxOutputTokens: options.maxOutputTokens ?? MAX_OUTPUT_TOKENS,
          ...(options.temperature !== undefined
            ? { temperature: options.temperature }
            : {})
        })
      } catch (error: unknown) {
        throw mapProviderError(error)
      }

      if (typeof completion.raw !== 'string' || completion.raw.trim().length === 0) {
        throw new DirectorProviderError(
          'provider-invalid',
          'AI-провайдер вернул пустой ответ.'
        )
      }

      return {
        raw: completion.raw,
        ...(completion.usage !== undefined ? { usage: { ...completion.usage } } : {})
      }
    }
  }
}

function mapProviderError(error: unknown): DirectorProviderError {
  if (error instanceof DirectorProviderError) {
    return error
  }

  if (error instanceof AiServiceError) {
    if (error.code === 'api-key-not-set') {
      return new DirectorProviderError('provider-auth', error.message, { cause: error })
    }
    if (error.code === 'invalid-request') {
      return new DirectorProviderError('provider-invalid', error.message, { cause: error })
    }
    if (error.code === 'invalid-response') {
      return new DirectorProviderError('provider-invalid', error.message, { cause: error })
    }

    if (error.cause instanceof AiProviderError) {
      const cause = error.cause
      switch (cause.code) {
        case 'timeout':
          return new DirectorProviderError('provider-timeout', cause.message, { cause })
        case 'invalid-response':
          return new DirectorProviderError('provider-invalid', cause.message, { cause })
        case 'network':
          return new DirectorProviderError('provider-unavailable', cause.message, { cause })
        case 'http':
          if (cause.status === 429) {
            return new DirectorProviderError('provider-rate-limit', cause.message, { cause })
          }
          if (cause.status === 401 || cause.status === 403) {
            return new DirectorProviderError('provider-auth', cause.message, { cause })
          }
          if (cause.status !== undefined && cause.status >= 500) {
            return new DirectorProviderError('provider-unavailable', cause.message, { cause })
          }
          return new DirectorProviderError('provider-failed', cause.message, { cause })
      }
    }

    return new DirectorProviderError('provider-failed', error.message, { cause: error })
  }

  return new DirectorProviderError('provider-failed', undefined, { cause: error })
}
