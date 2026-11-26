import { z } from 'zod'

import {
  HeroIdSchema,
  HeroStatusSchema,
  WorldIdSchema,
  WorldStatusSchema
} from './world'

/**
 * Renderer-safe lifecycle projection for the active world. Main resolves the
 * active world itself; the renderer never chooses a world id.
 *
 * `readOnly` is true for every ended or archived world: history stays visible,
 * but the chat composer cannot append. `canFinalize` is true only for a
 * hardcore ending world with a dead hero and no successor.
 */
export const SessionStatusSchema = z
  .object({
    worldId: WorldIdSchema.nullable(),
    worldStatus: WorldStatusSchema.nullable(),
    heroId: HeroIdSchema.nullable(),
    heroStatus: HeroStatusSchema.nullable(),
    readOnly: z.boolean(),
    archived: z.boolean(),
    hardcore: z.boolean(),
    canFinalize: z.boolean()
  })
  .strict()
export type SessionStatusView = z.infer<typeof SessionStatusSchema>

export const SessionStatusRequestSchema = z.object({}).strict()
export type SessionStatusRequest = z.infer<typeof SessionStatusRequestSchema>

/** A fresh install has no active world; this is not an error. */
export function emptySessionStatus(): SessionStatusView {
  return {
    worldId: null,
    worldStatus: null,
    heroId: null,
    heroStatus: null,
    readOnly: false,
    archived: false,
    hardcore: false,
    canFinalize: false
  }
}
