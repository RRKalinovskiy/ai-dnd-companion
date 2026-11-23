import { describe, expect, it } from 'vitest'

import { travelingCuriosTemplate } from '../../src/content/merchantTemplates'
import { merchantTier, isPoolGood } from '../../src/content/merchantTiers'
import { travelingMerchant, findTradeGood } from '../../src/content/tradeGoods'
import {
  GENERATED_MERCHANT_GOLD_CP,
  assertMerchantState,
  createAuthoredMerchantRuntime,
  createGeneratedMerchantRuntime,
  deriveMerchantInstanceId,
  generateMerchantStock,
  generatedPricingProfile,
  hashString64,
  merchantSeed,
  pricingProfileForMerchantState,
  runtimeForMerchantState,
  stableHex16
} from '../../src/core/trade/stock'
import { TradeError } from '../../src/core/trade/types'

const NOW = new Date('2026-11-21T00:00:00.000Z')

function expectTradeError(fn: () => unknown, code: string): void {
  try {
    fn()
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(TradeError)
    expect((error as TradeError).code).toBe(code)
    return
  }
  throw new Error(`Expected TradeError ${code}.`)
}

describe('deterministic generated stock', () => {
  it('derives the same merchant id and stock from the same seed tuple', () => {
    const seed = merchantSeed({
      sessionId: 'session-1',
      sceneId: 'scene-forest-road',
      merchantTemplateId: travelingCuriosTemplate.id,
      qualityTier: 'common'
    })

    const first = generateMerchantStock({
      seed,
      template: travelingCuriosTemplate,
      tier: 'common'
    })
    const second = generateMerchantStock({
      seed,
      template: travelingCuriosTemplate,
      tier: 'common'
    })

    expect(first).toEqual(second)
    expect(first.merchantInstanceId).toBe(deriveMerchantInstanceId(seed))
    expect(first.merchantInstanceId).toMatch(/^mi_[0-9a-f]{16}$/)
    expect(first.lines).toHaveLength(
      new Set(first.lines.map((line) => line.itemId)).size
    )
  })

  it('stays inside common tier bounds across 200 seeds and differs by scene', () => {
    const ids = new Set<string>()
    const signatures = new Set<string>()
    const tier = merchantTier('common')

    for (let index = 0; index < 200; index += 1) {
      const seed = merchantSeed({
        sessionId: 'session-1',
        sceneId: `scene-${index}`,
        merchantTemplateId: travelingCuriosTemplate.id,
        qualityTier: 'common'
      })
      const stock = generateMerchantStock({
        seed,
        template: travelingCuriosTemplate,
        tier: 'common'
      })

      ids.add(stock.merchantInstanceId)
      signatures.add(JSON.stringify(stock.lines))

      expect(stock.lines.length).toBeGreaterThanOrEqual(tier.itemCountMin)
      expect(stock.lines.length).toBeLessThanOrEqual(tier.itemCountMax)
      expect(stock.lines.length).toBeLessThanOrEqual(
        travelingMerchant.goods.filter((good) =>
          isPoolGood(good, tier, travelingCuriosTemplate.categoryPool)
        ).length
      )

      for (const line of stock.lines) {
        const good = findTradeGood(line.itemId)
        expect(good).toBeDefined()
        expect(good?.rarity).toBe('common')
        expect(good?.category === 'consumable' || good?.category === 'equipment').toBe(
          true
        )
        expect(line.qty).toBeGreaterThanOrEqual(tier.stockMin)
        expect(line.qty).toBeLessThanOrEqual(tier.stockMax)
      }
    }

    expect(ids.size).toBe(200)
    expect(signatures.size).toBeGreaterThan(1)
  })

  it('keeps generated pricing inside the tier matrix', () => {
    const tier = merchantTier('common')
    for (let index = 0; index < 50; index += 1) {
      const profile = generatedPricingProfile('common', `pricing-${index}`)
      expect(profile.markupPct).toBeGreaterThanOrEqual(tier.markupPctMin)
      expect(profile.markupPct).toBeLessThanOrEqual(tier.markupPctMax)
      expect(profile.greed).toBeGreaterThanOrEqual(tier.greedMin)
      expect(profile.greed).toBeLessThanOrEqual(tier.greedMax)
      expect(profile.haggleResistance).toBeGreaterThanOrEqual(
        tier.haggleResistanceMin
      )
      expect(profile.haggleResistance).toBeLessThanOrEqual(tier.haggleResistanceMax)
      expect(profile.maxDiscount).toBeLessThanOrEqual(20)
      expect(profile.critDiscount).toBeLessThanOrEqual(50)
      expect(profile.failurePenalty).toBeLessThanOrEqual(10)
    }
  })

  it('fails loudly when the pool is below the tier minimum', () => {
    expectTradeError(
      () =>
        generateMerchantStock({
          seed: 'tiny-pool',
          template: travelingCuriosTemplate,
          tier: 'common',
          catalog: [travelingMerchant.goods.find((good) => good.id === 'torch')!]
        }),
      'stock-pool-too-small'
    )
  })

  it('rejects tiers that are not generated in V0 and template/tier mismatches', () => {
    expectTradeError(
      () =>
        generateMerchantStock({
          seed: 'uncommon-seed',
          template: { ...travelingCuriosTemplate, tiers: ['uncommon'] },
          tier: 'uncommon'
        }),
      'tier-unavailable'
    )
    expectTradeError(
      () =>
        generateMerchantStock({
          seed: 'rare-template',
          template: { ...travelingCuriosTemplate, tiers: ['rare'] },
          tier: 'common'
        }),
      'tier-unavailable'
    )
  })

  it('creates a generated runtime with a stable id, purse and stock', () => {
    const input = {
      sessionId: 'session-1',
      sceneId: 'scene-market',
      template: travelingCuriosTemplate,
      tier: 'common' as const,
      now: NOW
    }
    const first = createGeneratedMerchantRuntime(input)
    const second = createGeneratedMerchantRuntime(input)

    expect(first).toEqual(second)
    expect(first.state.merchantInstanceId).toMatch(/^mi_[0-9a-f]{16}$/)
    expect(first.state.merchantId).toBe(first.state.merchantInstanceId)
    expect(first.state.authoredId).toBeUndefined()
    expect(first.state.goldCp).toBe(GENERATED_MERCHANT_GOLD_CP)
    expect(first.state.attitude).toBe(0)
    expect(first.state.haggle).toBeNull()
    expect(first.state.aiPriceMultiplier).toBe(1)
    expect(first.state.priceVersion).toBe(0)
    expect(first.state.generatedSeed).toContain('trade-merchant-v1')
    expect(() => assertMerchantState(first.state)).not.toThrow()

    const differentScene = createGeneratedMerchantRuntime({
      ...input,
      sceneId: 'scene-temple'
    })
    expect(differentScene.state.merchantInstanceId).not.toBe(
      first.state.merchantInstanceId
    )

    expect(pricingProfileForMerchantState(first.state)).toEqual(first.pricing)
    expect(runtimeForMerchantState(first.state)).toEqual(first)
  })

  it('has stable hash helpers and unique instance ids', () => {
    expect(stableHex16('same')).toBe(stableHex16('same'))
    expect(stableHex16('same')).not.toBe(stableHex16('different'))
    expect(hashString64('same')).toBe(hashString64('same'))
    expect(stableHex16('same')).toMatch(/^[0-9a-f]{16}$/)
  })
})

describe('authored Mirta runtime', () => {
  it('starts from the authored stock, gold, attitude and zero price version', () => {
    const runtime = createAuthoredMerchantRuntime(travelingMerchant, { now: NOW })

    expect(() => assertMerchantState(runtime.state)).not.toThrow()
    expect(runtime.state.merchantId).toBe('merchant-mirta')
    expect(runtime.state.authoredId).toBe('merchant-mirta')
    expect(runtime.state.merchantInstanceId).toBeUndefined()
    expect(runtime.state.qualityTier).toBe('rare')
    expect(runtime.state.goldCp).toBe(15000)
    expect(runtime.state.attitude).toBe(1)
    expect(runtime.state.stock).toEqual([
      { itemId: 'potion-of-healing', qty: 5 },
      { itemId: 'scroll-of-protection', qty: 2 },
      { itemId: 'antitoxin', qty: 3 },
      { itemId: 'torch', qty: 12 },
      { itemId: 'hempen-rope', qty: 4 },
      { itemId: 'explorers-pack', qty: 2 }
    ])
    expect(runtime.state.haggle).toBeNull()
    expect(runtime.state.priceVersion).toBe(0)
    expect(runtime.pricing.markupPct).toBe(0)
    expect(runtime.pricing.greed).toBe(5)
    expect(runtime.pricing.haggleResistance).toBe(2)
    expect(pricingProfileForMerchantState(runtime.state)).toEqual(runtime.pricing)
  })
})
