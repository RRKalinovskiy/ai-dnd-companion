import { z } from 'zod'

import { GenderSchema } from './identity'
import { HeroCreateInputSchema, HeroIdSchema, WorldIdSchema } from './world'
import { HeroCardSchema } from './worldManagement'

/**
 * Hero creation and successor IPC contracts (Phase 7 W3.2).
 *
 * Both requests name their world explicitly because the create screen belongs
 * to one world. The renderer never supplies a character sheet, stats, level,
 * inventory or a successor id: a new hero is built by `HeroService.createHero`
 * from the strict `HeroCreateInput`, and a successor is fully transferred by
 * `DeathService.confirmSuccessor` from the dead predecessor.
 *
 * `HeroCreateInputSchema` is strict and has no `stats`, `level` or
 * `inventory` field, so those extra fields are rejected before a service runs.
 * The successor request is strict too: only a name and a concrete gender are
 * accepted, and the predecessor must be a dead hero of the same world.
 */

/** `hero:create` request. Main creates a draft; activation uses `hero:switch`. */
export const HeroCreateRequestSchema = z
  .object({
    worldId: WorldIdSchema,
    input: HeroCreateInputSchema
  })
  .strict()
export type HeroCreateRequest = z.infer<typeof HeroCreateRequestSchema>

/** `hero:create` response: one renderer-safe draft card. */
export const HeroCreateResultSchema = HeroCardSchema
export type HeroCreateResult = z.infer<typeof HeroCreateResultSchema>

/**
 * `successor:create` request. The predecessor is named because the death flow
 * may keep several dead heroes; main denies a living, foreign or hardcore one.
 */
export const SuccessorCreateRequestSchema = z
  .object({
    worldId: WorldIdSchema,
    predecessorHeroId: HeroIdSchema,
    name: z.string().trim().min(1).max(200),
    gender: GenderSchema
  })
  .strict()
export type SuccessorCreateRequest = z.infer<typeof SuccessorCreateRequestSchema>

/** `successor:create` response: the new active successor card. */
export const SuccessorCreateResultSchema = HeroCardSchema
export type SuccessorCreateResult = z.infer<typeof SuccessorCreateResultSchema>
