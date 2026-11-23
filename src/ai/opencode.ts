import type { AiSettings } from '../shared/contracts'

/**
 * Defaults for OpenCode Go's OpenAI-compatible endpoint.
 * The API key is never part of settings; it is injected by the main process.
 */
export const OPENCODE_GO_DEFAULTS: AiSettings = {
  providerId: 'opencode-go',
  baseUrl: 'https://opencode.ai/inference/go/openai/v1',
  model: 'deepseek-v4.1-flash',
  headers: {},
  temperature: 0.7,
  maxTokens: 600,
  budgetUsd: 0.5
}

/**
 * Short UI hints. They describe choices, not guarantees: availability,
 * pricing, and limits are determined by the user's OpenCode Go account.
 */
export const OPENCODE_GO_MODELS: readonly string[] = [
  'deepseek-v4.1-flash — быстрая модель по умолчанию для рутинных сцен.',
  'Для ключевых сцен укажите другую модель, если она доступна вашему аккаунту.',
  'Актуальный список моделей: GET {baseUrl}/models или документация OpenCode Go.',
  'Цена, лимиты и доступность зависят от тарифа OpenCode Go.'
]
