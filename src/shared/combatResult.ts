import { z } from 'zod'

import { UuidV4Schema } from './primitives'

/**
 * Combat result contracts (freeze §7.2).
 *
 * This module has no dependency on `contracts.ts` so `CombatState` can embed
 * the result without creating a module cycle. `phase6.ts` re-exports every
 * symbol for the Phase 6 import sites.
 */

export const CombatOutcomeSchema = z.enum([
  'victory',
  'defeat',
  'retreat',
  'enemies-fled',
  'character-death',
  'tpk'
])
export type CombatOutcome = z.infer<typeof CombatOutcomeSchema>

export const CombatPartyMemberStateSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(200),
    hp: z.number().int(),
    maxHp: z.number().int().min(1),
    conditions: z.array(z.string().max(100)).max(30).default([]),
    alive: z.boolean()
  })
  .strict()
export type CombatPartyMemberState = z.infer<typeof CombatPartyMemberStateSchema>

export const CombatEnemyResultSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(200),
    defeated: z.boolean()
  })
  .strict()
export type CombatEnemyResult = z.infer<typeof CombatEnemyResultSchema>

export const CombatLootLineSchema = z
  .object({
    itemId: z.string().min(1).max(100),
    quantity: z.number().int().min(1).max(999)
  })
  .strict()
export type CombatLootLine = z.infer<typeof CombatLootLineSchema>

export const CombatObjectiveResultSchema = z.enum(['complete', 'partial', 'failed', 'none'])
export type CombatObjectiveResult = z.infer<typeof CombatObjectiveResultSchema>

/**
 * One finished combat. `resultId` is the idempotency key; this contract never
 * ends, deletes or rewrites a campaign (freeze §7.2/§7.3).
 */
export const CombatResultSchema = z
  .object({
    resultId: UuidV4Schema,
    combatId: z.string().min(1).max(100),
    encounterId: z.string().min(1).max(100),
    outcome: CombatOutcomeSchema,
    rounds: z.number().int().min(0),
    partyBefore: z.array(CombatPartyMemberStateSchema).max(12),
    partyAfter: z.array(CombatPartyMemberStateSchema).max(12),
    enemies: z.array(CombatEnemyResultSchema).max(64),
    loot: z.array(CombatLootLineSchema).max(100),
    xp: z.number().int().min(0),
    objective: CombatObjectiveResultSchema,
    keyEvents: z.array(z.string().min(1).max(500)).max(50),
    digest: z.string().min(1).max(200)
  })
  .strict()
export type CombatResult = z.infer<typeof CombatResultSchema>
