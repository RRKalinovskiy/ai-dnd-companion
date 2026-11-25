import { z } from 'zod'

import { HeroIdSchema } from './world'

/**
 * Successor availability for the active world (W6.3).
 *
 * Main resolves the active world and dead hero itself; the renderer sends an
 * empty request and receives only this renderer-safe projection. A hero id is
 * present only while a dead candidate exists. `reason` explains a negative
 * answer without exposing records, secrets or mechanics.
 */

export const SUCCESSOR_STATE_REASONS = [
  'ready',
  'no-dead-hero',
  'successor-exists',
  'hardcore',
  'world-not-ending',
  'world-unavailable'
] as const

export const SuccessorStateReasonSchema = z.enum(SUCCESSOR_STATE_REASONS)
export type SuccessorStateReason = z.infer<typeof SuccessorStateReasonSchema>

export const SuccessorStateRequestSchema = z.object({}).strict()
export type SuccessorStateRequest = z.infer<typeof SuccessorStateRequestSchema>

export const SuccessorStateSchema = z
  .object({
    canCreate: z.boolean(),
    heroId: HeroIdSchema.nullable(),
    heroName: z.string().trim().min(1).max(200).nullable(),
    hardcore: z.boolean(),
    reason: SuccessorStateReasonSchema
  })
  .strict()
  .superRefine((state, ctx) => {
    if (state.canCreate && (state.heroId === null || state.heroName === null)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['heroId'],
        message: 'Для доступного наследника нужен погибший герой.'
      })
    }
    if (state.canCreate && state.reason !== 'ready') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reason'],
        message: 'canCreate требует reason=ready.'
      })
    }
    if (state.canCreate && state.hardcore) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['hardcore'],
        message: 'В hardcore-мире наследник недоступен.'
      })
    }
  })
export type SuccessorStateView = z.infer<typeof SuccessorStateSchema>
