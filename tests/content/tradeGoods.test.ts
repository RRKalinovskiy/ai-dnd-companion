import { describe, expect, it } from 'vitest'
import { findTradeGood, travelingMerchant } from '../../src/content/tradeGoods'

const ICON_IDS = new Set([
  'potion-of-healing',
  'scroll-of-protection',
  'antitoxin',
  'torch',
  'hempen-rope',
  'explorers-pack'
])

const EXPECTED_PRICES = [
  {
    id: 'potion-of-healing',
    priceCp: 5000,
    priceSource: 'PHB'
  },
  {
    id: 'scroll-of-protection',
    priceCp: 250000,
    priceSource: 'homebrew'
  },
  {
    id: 'antitoxin',
    priceCp: 5000,
    priceSource: 'PHB'
  },
  {
    id: 'torch',
    priceCp: 1,
    priceSource: 'PHB'
  },
  {
    id: 'hempen-rope',
    priceCp: 100,
    priceSource: 'PHB'
  },
  {
    id: 'explorers-pack',
    priceCp: 1000,
    priceSource: 'PHB'
  }
] as const

describe('traveling merchant catalogue', () => {
  it('matches the shop reference', () => {
    expect(travelingMerchant.shopName).toBe('Лавка странника')
    expect(travelingMerchant.name).toBe('Мирта')
    expect(travelingMerchant.attitude).toBe(1)
    expect(travelingMerchant.goldCp).toBe(15000)
    expect(travelingMerchant.theftDC).toBe(15)
    expect(travelingMerchant.qualityTier).toBe('rare')
    expect(travelingMerchant.greed).toBe(5)
    expect(travelingMerchant.haggleResistance).toBe(2)
    expect(travelingMerchant.maxDiscount).toBe(20)
    expect(travelingMerchant.critDiscount).toBe(50)
    expect(travelingMerchant.failurePenalty).toBe(10)
    expect(travelingMerchant.markupPct).toBe(0)
    expect(travelingMerchant.goods.map((good) => good.name)).toEqual([
      'Зелье лечения',
      'Свиток защиты',
      'Противоядие',
      'Факел',
      'Пеньковая верёвка',
      'Набор путешественника'
    ])
  })

  it('uses official or explicitly homebrew base prices with sources', () => {
    expect(
      travelingMerchant.goods.map((good) => ({
        id: good.id,
        priceCp: good.priceCp,
        priceSource: good.priceSource
      }))
    ).toEqual(EXPECTED_PRICES)

    for (const good of travelingMerchant.goods) {
      expect(good.priceCp).toBeGreaterThan(0)
      expect(Number.isSafeInteger(good.priceCp)).toBe(true)
      expect(good.stock).toBeGreaterThan(0)
      expect(good.description.length).toBeGreaterThan(0)
      expect(good.priceNote.trim().length).toBeGreaterThan(0)
      expect(good.edition).toBe('5e-2014')
      expect(good.rarity).toBeDefined()
      expect(ICON_IDS.has(good.iconId)).toBe(true)
    }
  })

  it('does not present the homebrew scroll price as SRD or PHB', () => {
    const scroll = findTradeGood('scroll-of-protection')
    expect(scroll?.priceSource).toBe('homebrew')
    expect(scroll?.priceNote).toContain('not SRD/PHB')
    expect(scroll?.priceCp).toBe(250000)
    expect(scroll?.rarity).toBe('rare')
  })

  it('keeps ids unique', () => {
    const ids = new Set(travelingMerchant.goods.map((good) => good.id))
    expect(ids.size).toBe(travelingMerchant.goods.length)
  })

  it('finds goods by id and returns undefined for unknown ids', () => {
    expect(findTradeGood('potion-of-healing')?.priceCp).toBe(5000)
    expect(findTradeGood('scroll-of-protection')?.priceCp).toBe(250000)
    expect(findTradeGood('torch')?.priceCp).toBe(1)
    expect(findTradeGood('does-not-exist')).toBeUndefined()
  })
})
