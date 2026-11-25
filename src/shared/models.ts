import { z } from 'zod'

/**
 * Model catalogue shared by main, preload and the settings UI.
 *
 * The list is discovery data only: the saved model stays a free-form string so
 * an endpoint without `/models` (or a model missing from the list) never blocks
 * saving the rest of the settings.
 */

export const AI_MODEL_ID_MAX_LENGTH = 200
export const AI_MODEL_LIST_MAX_ITEMS = 500

export const AiModelInfoSchema = z
  .object({
    id: z.string().min(1).max(AI_MODEL_ID_MAX_LENGTH),
    name: z.string().min(1).max(AI_MODEL_ID_MAX_LENGTH).optional()
  })
  .strict()
export type AiModelInfo = z.infer<typeof AiModelInfoSchema>

/**
 * Why a remote catalogue could not be produced. `not-found` means the endpoint
 * does not support `/models`; the UI then keeps the manual model field.
 */
export const AI_MODEL_LIST_ERROR_CODES = [
  'api-key-not-set',
  'unauthorized',
  'not-found',
  'timeout',
  'network',
  'invalid-response',
  'http',
  'settings-unavailable',
  'not-supported'
] as const

export const AiModelListErrorCodeSchema = z.enum(AI_MODEL_LIST_ERROR_CODES)
export type AiModelListErrorCode = z.infer<typeof AiModelListErrorCodeSchema>

export const AiModelListResultSchema = z.union([
  z
    .object({
      source: z.literal('remote'),
      models: z.array(AiModelInfoSchema).max(AI_MODEL_LIST_MAX_ITEMS)
    })
    .strict(),
  z
    .object({
      source: z.literal('unavailable'),
      models: z.array(AiModelInfoSchema).max(0),
      code: AiModelListErrorCodeSchema
    })
    .strict()
])
export type AiModelListResult = z.infer<typeof AiModelListResultSchema>

/** Stable, duplicate-free projection of provider data. */
export function normalizeAiModels(models: readonly AiModelInfo[]): AiModelInfo[] {
  const seen = new Set<string>()
  const normalized: AiModelInfo[] = []

  for (const model of models) {
    const id = model.id.trim()
    if (id.length === 0 || seen.has(id)) {
      continue
    }
    seen.add(id)

    const name = model.name?.trim()
    normalized.push(
      name !== undefined && name.length > 0 ? { id, name } : { id }
    )

    if (normalized.length >= AI_MODEL_LIST_MAX_ITEMS) {
      break
    }
  }

  return normalized
}
