import { z } from 'zod'

/**
 * Rarity and merchant quality tiers (freeze §6.1/§6.7).
 *
 * They live outside `phase6.ts` because the trade slice in `contracts.ts`
 * needs the tier enum without importing the whole Phase 6 module (which
 * imports `contracts.ts`). `phase6.ts` re-exports them unchanged.
 */

/** Item rarity. Merchant quality tier is a separate enum below. */
export const ItemRaritySchema = z.enum([
  'common',
  'uncommon',
  'rare',
  'very-rare',
  'legendary'
])
export type ItemRarity = z.infer<typeof ItemRaritySchema>

/** Merchant stock/quality tier. Not the same concept as `ItemRarity`. */
export const QualityTierSchema = z.enum([
  'common',
  'uncommon',
  'rare',
  'very-rare',
  'legendary'
])
export type QualityTier = z.infer<typeof QualityTierSchema>
