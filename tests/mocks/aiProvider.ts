import type {
  AiDirectorCompletion,
  AiDirectorCompletionRequest
} from '@shared/ai'
import type {
  AiConnectionTest,
  AiNarrationRequest,
  AiNarrationResponse,
  AiUsage
} from '@shared/contracts'

import {
  DirectorProviderError,
  type DirectorProviderOutput,
  type DirectorProviderPort
} from '../../src/main/aiDirector/directorService'
import type { DirectorTurnContext } from '../../src/main/aiDirector/directorTurnContext'

/**
 * Deterministic AI fixtures for the V0 smoke gate (V0 plan 10.2).
 *
 * The provider is intentionally offline: it never calls `fetch`, reads an API
 * key or touches the filesystem. It only answers with a fixed narration and a
 * scripted directive set, so every smoke run produces the same receipts.
 *
 * Keep this file in `tests/` — it is not a production provider and must not be
 * importable from `src/`.
 */

export type MockDirectorScenario = 'empty' | 'encounter' | 'trade' | 'trade-open-offer'

export type MockDirectorFailure =
  | 'offline'
  | 'timeout'
  | 'rate-limit'
  | 'invalid-json'
  | 'invalid-envelope'

export interface MockDirectorProviderOptions {
  scenario?: MockDirectorScenario
  failure?: MockDirectorFailure
  narration?: string
  usage?: AiUsage
}

const DEFAULT_NARRATION =
  'Дорога уходит в сумерки, и впереди слышен хриплый смех. Мастер внимательно следит за решением игрока и ждёт следующего шага.'

const SCENARIO_DIRECTIVES: Record<MockDirectorScenario, readonly unknown[]> = {
  empty: [],
  encounter: [
    {
      type: 'encounter.start',
      encounterId: 'goblin-ambush',
      reason: 'Гоблины перекрыли дорогу каравану.'
    }
  ],
  trade: [
    {
      type: 'trade.open',
      merchantId: 'merchant-mirta',
      greeting: 'Мирта кивает и приглашает войти в лавку.'
    }
  ],
  'trade-open-offer': [
    {
      type: 'trade.open',
      merchantId: 'merchant-mirta',
      greeting: 'Мирта кивает и приглашает войти в лавку.'
    },
    {
      type: 'trade.offer',
      merchantId: 'merchant-mirta',
      direction: 'buy',
      lines: [{ itemId: 'torch', qty: 1 }]
    }
  ]
}

interface PromptTurn {
  turn?: {
    turnId?: unknown
    seq?: unknown
  }
}

function readPromptTurn(userPrompt: string): { turnId: string; seq: number } {
  try {
    const parsed = JSON.parse(userPrompt) as PromptTurn
    const turnId = parsed.turn?.turnId
    const seq = parsed.turn?.seq

    if (typeof turnId === 'string' && Number.isInteger(seq) && Number(seq) >= 0) {
      return { turnId, seq: Number(seq) }
    }
  } catch {
    // A malformed host prompt still gets a schema-valid fallback envelope.
  }

  return { turnId: 'turn-mock', seq: 0 }
}

function completeFromPrompt(
  userPrompt: string,
  options: MockDirectorProviderOptions
): DirectorProviderOutput {
  switch (options.failure) {
    case 'offline':
      throw new DirectorProviderError('provider-unavailable', 'Mock AI is offline.')
    case 'timeout':
      throw new DirectorProviderError('provider-timeout', 'Mock AI timed out.')
    case 'rate-limit':
      throw new DirectorProviderError('provider-rate-limit', 'Mock AI rate limit.')
    case 'invalid-json':
      return { raw: '{"v":1,' }
    case 'invalid-envelope':
      return {
        raw: JSON.stringify({
          v: 2,
          turnId: 'turn-mock',
          seq: 0,
          narration: DEFAULT_NARRATION,
          addressed: [],
          suggestions: [],
          directives: []
        })
      }
    default:
      break
  }

  const turn = readPromptTurn(userPrompt)
  const scenario = options.scenario ?? 'empty'

  return {
    raw: JSON.stringify({
      v: 1,
      turnId: turn.turnId,
      seq: turn.seq,
      narration: options.narration ?? DEFAULT_NARRATION,
      addressed: [],
      suggestions: [],
      directives: SCENARIO_DIRECTIVES[scenario]
    }),
    ...(options.usage !== undefined ? { usage: { ...options.usage } } : {})
  }
}

/** Director port for unit tests that do not need `GameService`. */
export function createMockDirectorPort(
  options: MockDirectorProviderOptions = {}
): DirectorProviderPort {
  return {
    async complete(context: DirectorTurnContext): Promise<DirectorProviderOutput> {
      return completeFromPrompt(context.userPrompt, options)
    }
  }
}

/**
 * Minimal `AiService` shape used by `createDirectorService`. The production
 * class has private fields, so callers cast this fixture at the composition
 * boundary; it deliberately implements only the director-facing surface.
 */
export interface MockAiService {
  testConnection(): Promise<AiConnectionTest>
  narrate(request: AiNarrationRequest): Promise<AiNarrationResponse>
  completeDirector(request: AiDirectorCompletionRequest): Promise<AiDirectorCompletion>
}

export function createMockAiService(
  options: MockDirectorProviderOptions = {}
): MockAiService {
  return {
    async testConnection(): Promise<AiConnectionTest> {
      return { ok: true, message: 'Mock AI provider.' }
    },

    async narrate(request: AiNarrationRequest): Promise<AiNarrationResponse> {
      return {
        narration: `[mock] ${request.playerIntent}`,
        addressed: [],
        suggestions: []
      }
    },

    async completeDirector(
      request: AiDirectorCompletionRequest
    ): Promise<AiDirectorCompletion> {
      const output = completeFromPrompt(request.userPrompt, options)
      return {
        raw: String(output.raw),
        ...(output.usage !== undefined ? { usage: { ...output.usage } } : {})
      }
    }
  }
}
