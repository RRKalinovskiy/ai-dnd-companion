import type { QualityTier } from '../shared/phase6'
import type { MerchantCategory } from './merchantTiers'

/**
 * Authored merchant archetypes (freeze §6.1).
 *
 * A template is content metadata, not an AI field: `theme` and `categoryPool`
 * are never accepted from the model. The engine expands a template plus a
 * quality tier into a deterministic `merchantInstanceId` and stock.
 *
 * V0 exposes only the common tier for generated stock. Adding uncommon/rare
 * templates later is a content change; the frozen contract already accepts it.
 */
export interface MerchantTemplate {
  id: string
  label: string
  /** Tiers this template may be generated at. */
  tiers: readonly QualityTier[]
  /** Public note safe for prompts/UI; never prices or stock. */
  publicNote: string
  /** Category slots the template can draw from (intersected with the tier). */
  categoryPool: readonly MerchantCategory[]
  /** Content metadata; not accepted from AI. */
  theme: string
}

export const travelingCuriosTemplate: MerchantTemplate = {
  id: 'merchant.traveling-curios',
  label: 'Странствующий торговец диковинами',
  tiers: ['common'],
  publicNote:
    'Небольшой дорожный прилавок: расходники и простое снаряжение для путешественников.',
  categoryPool: ['consumable', 'gear'],
  theme: 'traveling-curios'
}

export const merchantTemplates: readonly MerchantTemplate[] = [travelingCuriosTemplate]

export function findMerchantTemplate(id: string): MerchantTemplate | undefined {
  return merchantTemplates.find((template) => template.id === id)
}

export function assertMerchantTemplate(template: MerchantTemplate): void {
  if (template.id.length < 1 || template.id.length > 100) {
    throw new Error('Merchant template id must be 1..100 characters.')
  }
  if (template.tiers.length === 0) {
    throw new Error(`Merchant template "${template.id}" must allow at least one tier.`)
  }
  if (template.categoryPool.length === 0) {
    throw new Error(`Merchant template "${template.id}" must allow at least one category.`)
  }
}
