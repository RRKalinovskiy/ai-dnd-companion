import { z } from 'zod'

/**
 * Shared scalar primitives used by Phase 6 contracts.
 *
 * They live in their own module so `contracts.ts` can depend on the world /
 * campaign schemas without importing `phase6.ts` (which itself imports
 * `contracts.ts`). `phase6.ts` re-exports them for backwards compatibility.
 */

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export const UuidV4Schema = z
  .string()
  .regex(UUID_V4_PATTERN, 'Ожидается UUID v4.')
export type UuidV4 = z.infer<typeof UuidV4Schema>

export const IsoUtcSchema = z.string().datetime()
export type IsoUtc = z.infer<typeof IsoUtcSchema>

/**
 * Host-issued AI turn id (freeze §2.1). Defined here so both the public
 * director-turn request and the internal AI envelope can share one regex
 * without `contracts.ts` importing `director.ts`.
 */
export const TurnIdSchema = z
  .string()
  .regex(/^turn-[A-Za-z0-9-]{1,40}$/, 'Некорректный turnId.')
export type TurnId = z.infer<typeof TurnIdSchema>
