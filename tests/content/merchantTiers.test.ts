import { describe, expect, it } from 'vitest'

import {
  MERCHANT_TIERS,
  MERCHANT_TIER_ORDER,
  assertAuthoredMerchantDefinition,
  authoredMerchantTier,
  isItemRarityAtMost,
  isPoolGood,
  merchantCategoryForGood,
  merchantTier
} from '../../src/content/merchantTiers'
import { travelingMerchant } from '../../src/content/tradeGoods'
import {
  authoredMerchantIds,
  findMerchant,
  merchantGoods
} from '../../src/content/merchants'
import { haggleDc } from '../../src/core/trade/pricing'
import type { MerchantPricingProfile } from '../../src/core/trade/types'

const EXPECTED_MATRIX = [
  {
    tier: 'common',
    count: [3, 5],
    pool: ['consumable', 'gear'],
    maxRarity: 'common',
    stock: [3, 8],
    markup: [0, 5],
    greed: [2, 4],
    resistance: [0, 2],
    dc: [14, 20],
    generated: true
  },
  {
    tier: 'uncommon',
    count: [6, 8],
    pool: ['consumable', 'gear', 'tool'],
    maxRarity: 'uncommon',
    stock: [2, 6],
    markup: [5, 10],
    greed: [3, 5],
    resistance: [0, 3],
    dc: [16, 23],
    generated: false
  },
  {
    tier: 'rare',
    count: [9, 12],
    pool: ['consumable', 'gear', 'tool', 'scroll'],
    maxRarity: 'rare',
    stock: [1, 4],
    markup: [10, 18],
    greed: [5, 7],
    resistance: [2, 5],
    dc: [22, 29],
    generated: false
  },
  {
    tier: 'very-rare',
    count: [13, 16],
    pool: ['consumable', 'gear', 'tool', 'scroll', 'wondrous'],
    maxRarity: 'very-rare',
    stock: [1, 3],
    markup: [15, 25],
    greed: [7, 9],
    resistance: [4, 7],
    dc: [28, 30],
    generated: false
  },
  {
    tier: 'legendary',
    count: [17, 20],
    pool: ['consumable', 'gear', 'tool', 'scroll', 'wondrous', 'legendary'],
    maxRarity: 'legendary',
    stock: [1, 2],
    markup: [20, 35],
    greed: [8, 10],
    resistance: [6, 8],
    dc: [30, 30],
    generated: false
  }
] as const

function profileFor(row: (typeof EXPECTED_MATRIX)[number], greed: number, resistance: number) {
  const profile: MerchantPricingProfile = {
    markupPct: row.markup[0],
    greed,
    haggleResistance: resistance,
    maxDiscount: 20,
    critDiscount: 50,
    failurePenalty: 10
  }
  return profile
}

describe('merchant tier matrix', () => {
  it('matches the frozen freeze §6.2 table', () => {
    expect(MERCHANT_TIER_ORDER).toEqual([
      'common',
      'uncommon',
      'rare',
      'very-rare',
      'legendary'
    ])

    for (const expected of EXPECTED_MATRIX) {
      const row = merchantTier(expected.tier)

      expect([row.itemCountMin, row.itemCountMax]).toEqual(expected.count)
      expect(row.categoryPool).toEqual(expected.pool)
      expect(row.maxItemRarity).toBe(expected.maxRarity)
      expect([row.stockMin, row.stockMax]).toEqual(expected.stock)
      expect([row.markupPctMin, row.markupPctMax]).toEqual(expected.markup)
      expect([row.greedMin, row.greedMax]).toEqual(expected.greed)
      expect([row.haggleResistanceMin, row.haggleResistanceMax]).toEqual(expected.resistance)
      expect([row.haggleDcAtAttitude0Min, row.haggleDcAtAttitude0Max]).toEqual(expected.dc)
      expect(row.generatedInV0).toBe(expected.generated)
    }

    expect(Object.keys(MERCHANT_TIERS)).toHaveLength(5)
  })

  it('derives the frozen DC range at attitude 0 from greed and resistance', () => {
    for (const expected of EXPECTED_MATRIX) {
      const row = merchantTier(expected.tier)
      const minDc = haggleDc(
        profileFor(expected, row.greedMin, row.haggleResistanceMin),
        0
      )
      const maxDc = haggleDc(
        profileFor(expected, row.greedMax, row.haggleResistanceMax),
        0
      )

      expect(minDc).toBe(expected.dc[0])
      expect(maxDc).toBe(expected.dc[1])
    }
  })

  it('accepts authored Mirta as a rare exception with six goods', () => {
    expect(() => assertAuthoredMerchantDefinition(travelingMerchant)).not.toThrow()
    expect(travelingMerchant.qualityTier).toBe('rare')
    expect(travelingMerchant.goods).toHaveLength(6)
    expect(authoredMerchantTier(travelingMerchant).tier).toBe('rare')
    expect(authoredMerchantIds).toEqual(['merchant-mirta'])
    expect(findMerchant('merchant-mirta')).toBe(travelingMerchant)
    expect(findMerchant('missing')).toBeUndefined()
    expect(merchantGoods('merchant-mirta')).toHaveLength(6)
    expect(merchantGoods('missing')).toEqual([])

    // Authored merchants may be smaller than the generated 9–12 range.
    expect(travelingMerchant.goods.length).toBeLessThan(
      merchantTier('rare').itemCountMin
    )
  })

  it('rejects authored tier/cap violations', () => {
    expect(() =>
      assertAuthoredMerchantDefinition({ ...travelingMerchant, maxDiscount: 21 })
    ).toThrow()
    expect(() =>
      assertAuthoredMerchantDefinition({ ...travelingMerchant, critDiscount: 51 })
    ).toThrow()
    expect(() =>
      assertAuthoredMerchantDefinition({ ...travelingMerchant, failurePenalty: 11 })
    ).toThrow()
    expect(() =>
      assertAuthoredMerchantDefinition({ ...travelingMerchant, greed: 11 })
    ).toThrow()
    expect(() =>
      assertAuthoredMerchantDefinition({ ...travelingMerchant, qualityTier: 'common' })
    ).toThrow()
    expect(() =>
      assertAuthoredMerchantDefinition({
        ...travelingMerchant,
        goods: [...travelingMerchant.goods, travelingMerchant.goods[0]!]
      })
    ).toThrow()
  })

  it('keeps quality tier separate from item rarity and filters the common V0 pool', () => {
    const common = merchantTier('common')
    const scroll = travelingMerchant.goods.find(
      (good) => good.id === 'scroll-of-protection'
    )
    const torch = travelingMerchant.goods.find((good) => good.id === 'torch')

    expect(scroll?.rarity).toBe('rare')
    expect(torch?.rarity).toBe('common')
    expect(isItemRarityAtMost('common', 'common')).toBe(true)
    expect(isItemRarityAtMost('rare', 'common')).toBe(false)
    expect(merchantCategoryForGood('equipment')).toBe('gear')

    expect(isPoolGood(scroll!, common, ['consumable', 'gear'])).toBe(false)
    expect(isPoolGood(torch!, common, ['consumable', 'gear'])).toBe(true)

    const commonPool = travelingMerchant.goods.filter((good) =>
      isPoolGood(good, common, ['consumable', 'gear'])
    )
    expect(commonPool.map((good) => good.id)).toEqual([
      'potion-of-healing',
      'antitoxin',
      'torch',
      'hempen-rope',
      'explorers-pack'
    ])
    expect(commonPool.every((good) => good.rarity === 'common')).toBe(true)
  })
})
