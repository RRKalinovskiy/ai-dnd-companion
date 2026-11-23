import { describe, expect, it } from 'vitest'

import { travelingMerchant, findTradeGood } from '../../src/content/tradeGoods'
import {
  buyPriceBreakdown,
  haggleDc,
  halfUp,
  markedBasePriceCp,
  resolveHaggle,
  sellPriceBreakdown,
  validatePricingProfile
} from '../../src/core/trade/pricing'
import type { MerchantPricingProfile } from '../../src/core/trade/types'

const MIRTA_PROFILE: MerchantPricingProfile = {
  markupPct: 0,
  greed: 5,
  haggleResistance: 2,
  maxDiscount: 20,
  critDiscount: 50,
  failurePenalty: 10
}

const NEUTRAL_PROFILE: MerchantPricingProfile = {
  markupPct: 0,
  greed: 2,
  haggleResistance: 0,
  maxDiscount: 20,
  critDiscount: 50,
  failurePenalty: 10
}

const EXPECTED_PRICES = [
  { id: 'potion-of-healing', priceCp: 5000, priceSource: 'PHB' },
  { id: 'scroll-of-protection', priceCp: 250000, priceSource: 'homebrew' },
  { id: 'antitoxin', priceCp: 5000, priceSource: 'PHB' },
  { id: 'torch', priceCp: 1, priceSource: 'PHB' },
  { id: 'hempen-rope', priceCp: 100, priceSource: 'PHB' },
  { id: 'explorers-pack', priceCp: 1000, priceSource: 'PHB' }
] as const

function priceWithHaggle(
  haggleMultiplier: number,
  basePriceCp = 100,
  attitude = 0,
  aiPriceMultiplier = 1
) {
  return buyPriceBreakdown({
    basePriceCp,
    markupPct: 0,
    attitude,
    aiPriceMultiplier,
    haggleMultiplier
  }).finalBuyCp
}

describe('trade prices come only from the content catalogue', () => {
  it('keeps the six official/homebrew source pairs', () => {
    expect(
      travelingMerchant.goods.map((good) => ({
        id: good.id,
        priceCp: good.priceCp,
        priceSource: good.priceSource
      }))
    ).toEqual(EXPECTED_PRICES)

    for (const expected of EXPECTED_PRICES) {
      expect(findTradeGood(expected.id)?.priceCp).toBe(expected.priceCp)
      expect(findTradeGood(expected.id)?.priceSource).toBe(expected.priceSource)
    }
  })

  it('applies markup before attitude without changing the authored base price', () => {
    expect(markedBasePriceCp(100, 0)).toBe(100)
    expect(markedBasePriceCp(100, 10)).toBe(110)
    expect(markedBasePriceCp(5, 5)).toBe(5)
    expect(halfUp(0.5)).toBe(1)
    expect(halfUp(100.49)).toBe(100)
  })
})

describe('haggle formula', () => {
  it('derives Mirta DC 21 from greed 5, resistance 2, attitude +1', () => {
    expect(haggleDc(MIRTA_PROFILE, 1)).toBe(21)
  })

  it('maps a neutral 100 cp test price to 50/80/100/110', () => {
    const crit = resolveHaggle({
      profile: NEUTRAL_PROFILE,
      attitude: 0,
      persuasion: 0,
      d20: 20,
      d10: 1
    })
    const success = resolveHaggle({
      profile: NEUTRAL_PROFILE,
      attitude: 0,
      persuasion: 0,
      d20: 14,
      d10: 10
    })
    const fail = resolveHaggle({
      profile: NEUTRAL_PROFILE,
      attitude: 0,
      persuasion: 0,
      d20: 13,
      d10: 10
    })
    const hardFail = resolveHaggle({
      profile: NEUTRAL_PROFILE,
      attitude: 0,
      persuasion: 0,
      d20: 9,
      d10: 10
    })

    expect(crit).toMatchObject({ nat20: true, nat1: false, discountPct: 50 })
    expect(success).toMatchObject({ margin: 0, discountPct: 20, penaltyPct: 0 })
    expect(fail).toMatchObject({ margin: -1, priceMultiplier: 1, penaltyPct: 0 })
    expect(hardFail).toMatchObject({ margin: -5, priceMultiplier: 1.1, penaltyPct: 10 })

    expect(priceWithHaggle(crit.priceMultiplier)).toBe(50)
    expect(priceWithHaggle(success.priceMultiplier)).toBe(80)
    expect(priceWithHaggle(fail.priceMultiplier)).toBe(100)
    expect(priceWithHaggle(hardFail.priceMultiplier)).toBe(110)

    // 110% is the coefficient 1.10, never DC 110 or 110 resistance.
    expect(hardFail.priceMultiplier).toBe(1.1)
  })

  it('treats nat 1 as a failure even when the total beats the DC', () => {
    const result = resolveHaggle({
      profile: NEUTRAL_PROFILE,
      attitude: 0,
      persuasion: 30,
      d20: 1,
      d10: 10
    })

    expect(result.nat1).toBe(true)
    expect(result.nat20).toBe(false)
    expect(result.discountPct).toBe(0)
    expect(result.priceMultiplier).toBe(1)
  })

  it('clamps formula caps to 20/50/10 and rejects them in content validation', () => {
    const crit = resolveHaggle({
      profile: { ...MIRTA_PROFILE, critDiscount: 80 },
      attitude: 1,
      persuasion: 0,
      d20: 20,
      d10: 10
    })
    const success = resolveHaggle({
      profile: { ...MIRTA_PROFILE, greed: 2, maxDiscount: 50 },
      attitude: 1,
      persuasion: 0,
      d20: 15,
      d10: 10
    })

    expect(crit.discountPct).toBe(50)
    expect(success.discountPct).toBe(20)

    // Authored content still cannot store tuning above the frozen caps.
    expect(() =>
      validatePricingProfile({ ...MIRTA_PROFILE, maxDiscount: 50 })
    ).toThrow()
    expect(() =>
      validatePricingProfile({ ...MIRTA_PROFILE, critDiscount: 80 })
    ).toThrow()
    expect(() =>
      validatePricingProfile({ ...MIRTA_PROFILE, failurePenalty: 11 })
    ).toThrow()
  })

  it('matches Mirta potion examples: 4900 / 3920 / 2450 / 4900 / 5390 / 1450', () => {
    const potion = findTradeGood('potion-of-healing')!
    const baseBuy = buyPriceBreakdown({
      basePriceCp: potion.priceCp,
      markupPct: MIRTA_PROFILE.markupPct,
      attitude: 1
    })
    const success = buyPriceBreakdown({
      basePriceCp: potion.priceCp,
      markupPct: 0,
      attitude: 1,
      haggleMultiplier: 0.8
    })
    const crit = buyPriceBreakdown({
      basePriceCp: potion.priceCp,
      markupPct: 0,
      attitude: 1,
      haggleMultiplier: 0.5
    })
    const fail = buyPriceBreakdown({
      basePriceCp: potion.priceCp,
      markupPct: 0,
      attitude: 1,
      haggleMultiplier: 1
    })
    const hardFail = buyPriceBreakdown({
      basePriceCp: potion.priceCp,
      markupPct: 0,
      attitude: 1,
      haggleMultiplier: 1.1
    })
    const sell = sellPriceBreakdown({
      basePriceCp: potion.priceCp,
      markupPct: 0,
      attitude: 1
    })

    expect(baseBuy.baseBuyCp).toBe(4900)
    expect(success.finalBuyCp).toBe(3920)
    expect(crit.finalBuyCp).toBe(2450)
    expect(fail.finalBuyCp).toBe(4900)
    expect(hardFail.finalBuyCp).toBe(5390)
    expect(sell.finalSellCp).toBe(1450)
  })
})

describe('price floors and no-negative invariants', () => {
  it('never allows buy→sell arbitrage across attitudes, haggle states, AI multipliers and goods', () => {
    const haggleMultipliers = [0.5, 0.8, 1, 1.1]
    const aiMultipliers = [0.8, 1, 1.2]
    const markups = [0, 5, 18, 35]

    for (const good of travelingMerchant.goods) {
      for (let attitude = -5; attitude <= 5; attitude += 1) {
        for (const markupPct of markups) {
          for (const haggleMultiplier of haggleMultipliers) {
            for (const aiPriceMultiplier of aiMultipliers) {
              const buy = buyPriceBreakdown({
                basePriceCp: good.priceCp,
                markupPct,
                attitude,
                aiPriceMultiplier,
                haggleMultiplier
              })
              const sell = sellPriceBreakdown({
                basePriceCp: good.priceCp,
                markupPct,
                attitude
              })

              expect(Number.isInteger(buy.finalBuyCp)).toBe(true)
              expect(Number.isInteger(sell.finalSellCp)).toBe(true)
              expect(buy.finalBuyCp).toBeGreaterThan(0)
              expect(sell.finalSellCp).toBeGreaterThanOrEqual(0)
              expect(buy.finalBuyCp).toBeGreaterThanOrEqual(
                Math.ceil(buy.markedBaseCp * 0.4)
              )
              expect(sell.finalSellCp).toBeLessThanOrEqual(
                Math.floor(sell.markedBaseCp * 0.35)
              )
              expect(buy.finalBuyCp).toBeGreaterThan(sell.finalSellCp)
            }
          }
        }
      }
    }
  })

  it('rejects non-integer or negative base prices instead of producing negative prices', () => {
    expect(() => markedBasePriceCp(0, 0)).toThrow()
    expect(() => markedBasePriceCp(-1, 0)).toThrow()
    expect(() => markedBasePriceCp(1.5, 0)).toThrow()
    expect(() =>
      buyPriceBreakdown({
        basePriceCp: 100,
        markupPct: 51,
        attitude: 0
      })
    ).toThrow()
    expect(() =>
      buyPriceBreakdown({
        basePriceCp: 100,
        markupPct: 0,
        attitude: 0,
        aiPriceMultiplier: Number.NaN
      })
    ).toThrow()
    expect(() =>
      buyPriceBreakdown({
        basePriceCp: 100,
        markupPct: 0,
        attitude: 0,
        haggleMultiplier: Number.POSITIVE_INFINITY
      })
    ).toThrow()
  })
})
