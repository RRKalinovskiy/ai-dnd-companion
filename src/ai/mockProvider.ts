import type {
  AiDirectorCompletion,
  AiDirectorCompletionRequest,
  AiProvider
} from '../shared/ai'
import type {
  AiConnectionTest,
  AiNarrationRequest,
  AiNarrationResponse
} from '../shared/contracts'

export interface MockProviderOptions {
  model?: string
  latencyMs?: number
}

const MOCK_SUGGESTIONS = ['Осмотреться', 'Заговорить с NPC', 'Действовать осторожно'] as const

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4))
}

interface MockDirectorPrompt {
  turn?: { turnId?: unknown; seq?: unknown }
  scene?: { summary?: unknown }
  party?: Array<{ name?: unknown }>
}

/**
 * Deterministic provider for tests and local development.
 * It performs no network calls and never reads an API key.
 */
export function createMockAiProvider(options: MockProviderOptions = {}): AiProvider {
  const model = options.model ?? 'mock-dm'
  const latencyMs = options.latencyMs ?? 0

  return {
    async testConnection(): Promise<AiConnectionTest> {
      return {
        ok: true,
        message: `Mock-провайдер доступен. Модель: ${model}.`,
        model,
        latencyMs
      }
    },

    async narrate(request: AiNarrationRequest): Promise<AiNarrationResponse> {
      const narration = [
        `[mock] ${request.scene}`,
        `Игрок действует: ${request.playerIntent}.`,
        request.facts.length > 0 ? `Факты: ${request.facts.join('; ')}.` : '',
        `Тон сцены: ${request.tone}.`
      ]
        .filter((part) => part.length > 0)
        .join(' ')

      return {
        narration,
        addressed: request.party.map((member) => member.name),
        suggestions: [...MOCK_SUGGESTIONS],
        usage: {
          inputTokens: estimateTokens(
            [request.scene, request.playerIntent, request.tone, ...request.facts].join(' ')
          ),
          outputTokens: estimateTokens(narration),
          costUsd: 0
        }
      }
    },

    /**
     * Returns a schema-valid empty director envelope. This is an offline stub
     * for tests/dev; it never proposes a directive.
     */
    async completeDirector(
      request: AiDirectorCompletionRequest
    ): Promise<AiDirectorCompletion> {
      let prompt: MockDirectorPrompt = {}
      try {
        prompt = JSON.parse(request.userPrompt) as MockDirectorPrompt
      } catch {
        // A malformed host prompt still gets a valid empty response.
      }

      const turnId =
        typeof prompt.turn?.turnId === 'string' ? prompt.turn.turnId : 'turn-mock'
      const seq = typeof prompt.turn?.seq === 'number' ? prompt.turn.seq : 0
      const scene =
        typeof prompt.scene?.summary === 'string' ? prompt.scene.summary : 'Сцена без описания.'
      const addressed = (prompt.party ?? [])
        .map((member) => member.name)
        .filter((name): name is string => typeof name === 'string' && name.length > 0)
      const narration =
        `[mock] ${scene} Мастер отмечает действие игрока и ждёт следующего шага. ` +
        'Этот ответ создан офлайн-заглушкой и не содержит предложений.'

      return {
        raw: JSON.stringify({
          v: 1,
          turnId,
          seq,
          narration,
          addressed: addressed.slice(0, 8),
          suggestions: [...MOCK_SUGGESTIONS],
          directives: []
        }),
        usage: {
          inputTokens: estimateTokens(request.systemPrompt + request.userPrompt),
          outputTokens: estimateTokens(narration),
          costUsd: 0
        }
      }
    }
  }
}
