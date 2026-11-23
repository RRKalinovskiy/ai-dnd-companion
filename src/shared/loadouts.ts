import { z } from 'zod'

/**
 * Starting-wealth tiers (Phase 6 freeze §11.1).
 *
 * This is the single runtime definition used by both `contracts.ts` and
 * `phase6.ts`; the enum must never be duplicated, because the builder, the
 * content resolver and the UI all key off the same five ids.
 */
export const LoadoutTierSchema = z.enum([
  'pauper',
  'commoner',
  'adventurer',
  'veteran',
  'lord'
])
export type LoadoutTier = z.infer<typeof LoadoutTierSchema>

/** Canonical ordering for deterministic output and the UI card grid. */
export const LOADOUT_TIER_ORDER: readonly LoadoutTier[] = [
  'pauper',
  'commoner',
  'adventurer',
  'veteran',
  'lord'
]
