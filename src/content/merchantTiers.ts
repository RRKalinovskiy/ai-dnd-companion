import type { ItemRarity, QualityTier } from '../shared/phase6'
import type {
  MerchantDefinition,
  MerchantQualityTier,
  TradeGood,
  TradeGoodCategory
} from './tradeGoods'

/**
 * Merchant quality tier matrix (freeze §6.2).
 *
 * This is the single source of truth for generated stock bounds, markup,
 * greed, haggle resistance and item rarity caps. The AI-director table is
 * presentation only and must match this file.
 *
 * The numbers are tuning, not official 5e rules. `qualityTier` is a merchant
 * property and is intentionally not the same enum as `ItemRarity`.
 */

/** Category slots that a tier/template pool can draw from. */
export type MerchantCategory =
  | 'consumable'
  | 'gear'
  | 'tool'
  | 'scroll'
  | 'wondrous'
  | 'legendary'

export interface MerchantTierDefinition {
  tier: QualityTier
  /** Human-readable tier label (UI/presentation). */
  label: string
  /** Distinct positions in a generated stock. */
  itemCountMin: number
  itemCountMax: number
  /** Cumulative category pool for this tier. */
  categoryPool: readonly MerchantCategory[]
  /** Maximum item rarity that generated stock may contain. */
  maxItemRarity: ItemRarity
  /** Units per position in a generated stock. */
  stockMin: number
  stockMax: number
  /** Percentage added to the official base price. */
  markupPctMin: number
  markupPctMax: number
  greedMin: number
  greedMax: number
  haggleResistanceMin: number
  haggleResistanceMax: number
  /** `haggleDC` range at `attitude = 0`; derived from greed/resistance. */
  haggleDcAtAttitude0Min: number
  haggleDcAtAttitude0Max: number
  /** V0 generates only the common tier (V0 plan §1, PD-V0-5). */
  generatedInV0: boolean
}

const COMMON_POOL = ['consumable', 'gear'] as const
const UNCOMMON_POOL = [...COMMON_POOL, 'tool'] as const
const RARE_POOL = [...UNCOMMON_POOL, 'scroll'] as const
const VERY_RARE_POOL = [...RARE_POOL, 'wondrous'] as const
const LEGENDARY_POOL = [...VERY_RARE_POOL, 'legendary'] as const

export const MERCHANT_TIERS: Readonly<Record<QualityTier, MerchantTierDefinition>> = {
  common: {
    tier: 'common',
    label: 'Обычный',
    itemCountMin: 3,
    itemCountMax: 5,
    categoryPool: COMMON_POOL,
    maxItemRarity: 'common',
    stockMin: 3,
    stockMax: 8,
    markupPctMin: 0,
    markupPctMax: 5,
    greedMin: 2,
    greedMax: 4,
    haggleResistanceMin: 0,
    haggleResistanceMax: 2,
    haggleDcAtAttitude0Min: 14,
    haggleDcAtAttitude0Max: 20,
    generatedInV0: true
  },
  uncommon: {
    tier: 'uncommon',
    label: 'Необычный',
    itemCountMin: 6,
    itemCountMax: 8,
    categoryPool: UNCOMMON_POOL,
    maxItemRarity: 'uncommon',
    stockMin: 2,
    stockMax: 6,
    markupPctMin: 5,
    markupPctMax: 10,
    greedMin: 3,
    greedMax: 5,
    haggleResistanceMin: 0,
    haggleResistanceMax: 3,
    haggleDcAtAttitude0Min: 16,
    haggleDcAtAttitude0Max: 23,
    generatedInV0: false
  },
  rare: {
    tier: 'rare',
    label: 'Редкий',
    itemCountMin: 9,
    itemCountMax: 12,
    categoryPool: RARE_POOL,
    maxItemRarity: 'rare',
    stockMin: 1,
    stockMax: 4,
    markupPctMin: 10,
    markupPctMax: 18,
    greedMin: 5,
    greedMax: 7,
    haggleResistanceMin: 2,
    haggleResistanceMax: 5,
    haggleDcAtAttitude0Min: 22,
    haggleDcAtAttitude0Max: 29,
    generatedInV0: false
  },
  'very-rare': {
    tier: 'very-rare',
    label: 'Очень редкий',
    itemCountMin: 13,
    itemCountMax: 16,
    categoryPool: VERY_RARE_POOL,
    maxItemRarity: 'very-rare',
    stockMin: 1,
    stockMax: 3,
    markupPctMin: 15,
    markupPctMax: 25,
    greedMin: 7,
    greedMax: 9,
    haggleResistanceMin: 4,
    haggleResistanceMax: 7,
    haggleDcAtAttitude0Min: 28,
    haggleDcAtAttitude0Max: 30,
    generatedInV0: false
  },
  legendary: {
    tier: 'legendary',
    label: 'Легендарный',
    itemCountMin: 17,
    itemCountMax: 20,
    categoryPool: LEGENDARY_POOL,
    maxItemRarity: 'legendary',
    stockMin: 1,
    stockMax: 2,
    markupPctMin: 20,
    markupPctMax: 35,
    greedMin: 8,
    greedMax: 10,
    haggleResistanceMin: 6,
    haggleResistanceMax: 8,
    haggleDcAtAttitude0Min: 30,
    haggleDcAtAttitude0Max: 30,
    generatedInV0: false
  }
}

/** Ordered list for matrix tests and allowlists. */
export const MERCHANT_TIER_ORDER: readonly QualityTier[] = [
  'common',
  'uncommon',
  'rare',
  'very-rare',
  'legendary'
]

const RARITY_RANK: Readonly<Record<ItemRarity, number>> = {
  common: 0,
  uncommon: 1,
  rare: 2,
  'very-rare': 3,
  legendary: 4
}

export function rarityRank(rarity: ItemRarity): number {
  return RARITY_RANK[rarity]
}

export function isItemRarityAtMost(item: ItemRarity, cap: ItemRarity): boolean {
  return rarityRank(item) <= rarityRank(cap)
}

export function isQualityTier(value: string): value is QualityTier {
  return Object.prototype.hasOwnProperty.call(MERCHANT_TIERS, value)
}

export function merchantTier(tier: QualityTier): MerchantTierDefinition {
  const row = MERCHANT_TIERS[tier]
  if (row === undefined) {
    throw new Error(`Unknown merchant quality tier: ${String(tier)}.`)
  }
  return row
}

/** Historical/canonical alias used by trade backlog acceptance. */
export const tierDefaults = merchantTier

/**
 * The only tier the V0 generator may produce. Uncommon/rare/very-rare and
 * legendary generated stock are V1, after their pools pass content tests.
 */
export const V0_GENERATED_TIER: QualityTier = 'common'

export function assertGeneratedTier(tier: QualityTier): MerchantTierDefinition {
  const definition = merchantTier(tier)
  if (!definition.generatedInV0) {
    throw new Error(
      `Generated stock for quality tier "${tier}" is not enabled in V0; only "${V0_GENERATED_TIER}" is generated.`
    )
  }
  return definition
}

/**
 * Maps a trade-good category onto the tier matrix vocabulary. The catalogue
 * uses `equipment`; the freeze table calls the same slot "gear".
 */
export function merchantCategoryForGood(category: TradeGoodCategory): MerchantCategory {
  return category === 'consumable' ? 'consumable' : 'gear'
}

export function tierAllowsCategory(
  tier: MerchantTierDefinition,
  category: TradeGoodCategory
): boolean {
  return tier.categoryPool.includes(merchantCategoryForGood(category))
}

/**
 * Validates authored merchant tuning caps. Authored merchants may be smaller
 * than the generated tier range (Mirta: 6 authored rare goods vs 9–12), but
 * their caps still obey the frozen limits.
 */
export function assertAuthoredMerchantDefinition(definition: MerchantDefinition): void {
  if (!isQualityTier(definition.qualityTier)) {
    throw new Error(`Unknown merchant quality tier: ${String(definition.qualityTier)}.`)
  }
  if (!Number.isInteger(definition.attitude) || definition.attitude < -5 || definition.attitude > 5) {
    throw new Error(`Merchant "${definition.id}" attitude must be an integer in -5..5.`)
  }
  if (!Number.isInteger(definition.greed) || definition.greed < 0 || definition.greed > 10) {
    throw new Error(`Merchant "${definition.id}" greed must be an integer in 0..10.`)
  }
  if (
    !Number.isInteger(definition.haggleResistance) ||
    definition.haggleResistance < 0 ||
    definition.haggleResistance > 10
  ) {
    throw new Error(
      `Merchant "${definition.id}" haggleResistance must be an integer in 0..10.`
    )
  }
  if (
    !Number.isInteger(definition.maxDiscount) ||
    definition.maxDiscount < 0 ||
    definition.maxDiscount > 20
  ) {
    throw new Error(`Merchant "${definition.id}" maxDiscount must be an integer in 0..20.`)
  }
  if (
    !Number.isInteger(definition.critDiscount) ||
    definition.critDiscount < 0 ||
    definition.critDiscount > 50
  ) {
    throw new Error(`Merchant "${definition.id}" critDiscount must be an integer in 0..50.`)
  }
  if (
    !Number.isInteger(definition.failurePenalty) ||
    definition.failurePenalty < 0 ||
    definition.failurePenalty > 10
  ) {
    throw new Error(
      `Merchant "${definition.id}" failurePenalty must be an integer in 0..10.`
    )
  }
  if (
    !Number.isInteger(definition.markupPct) ||
    definition.markupPct < 0 ||
    definition.markupPct > 50
  ) {
    throw new Error(`Merchant "${definition.id}" markupPct must be an integer in 0..50.`)
  }
  if (!Number.isSafeInteger(definition.goldCp) || definition.goldCp < 0) {
    throw new Error(`Merchant "${definition.id}" goldCp must be a non-negative safe integer.`)
  }
  if (definition.goods.length < 1 || definition.goods.length > 60) {
    throw new Error(`Merchant "${definition.id}" must have 1..60 goods.`)
  }

  const ids = new Set<string>()
  for (const good of definition.goods) {
    if (ids.has(good.id)) {
      throw new Error(`Merchant "${definition.id}" has a duplicate good id: ${good.id}.`)
    }
    ids.add(good.id)
    if (!Number.isSafeInteger(good.priceCp) || good.priceCp < 1) {
      throw new Error(`Good "${good.id}" must have a positive safe-integer priceCp.`)
    }
    if (!Number.isInteger(good.stock) || good.stock < 1) {
      throw new Error(`Good "${good.id}" must have a positive integer seed stock.`)
    }
    if (!isItemRarityAtMost(good.rarity, merchantTier(definition.qualityTier).maxItemRarity)) {
      throw new Error(
        `Good "${good.id}" rarity ${good.rarity} exceeds authored tier ${definition.qualityTier} cap ${merchantTier(definition.qualityTier).maxItemRarity}.`
      )
    }
  }
}

/** Convenience: authored definition -> its matrix row. */
export function authoredMerchantTier(
  definition: MerchantDefinition
): MerchantTierDefinition {
  return merchantTier(definition.qualityTier)
}

/** Type guard that also keeps the content tier alias aligned with the freeze enum. */
export function isMerchantQualityTier(value: string): value is MerchantQualityTier {
  return isQualityTier(value)
}

/** A single catalogue entry is eligible for a generated stock if all filters pass. */
export function isPoolGood(
  good: TradeGood,
  tier: MerchantTierDefinition,
  templateCategories: readonly MerchantCategory[]
): boolean {
  return (
    tierAllowsCategory(tier, good.category) &&
    templateCategories.includes(merchantCategoryForGood(good.category)) &&
    isItemRarityAtMost(good.rarity, tier.maxItemRarity) &&
    Number.isSafeInteger(good.priceCp) &&
    good.priceCp > 0
  )
}
