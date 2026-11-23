import { describe, expect, it } from 'vitest'

import type { Item } from '@shared/contracts'
import type { TradeSlice } from '@shared/phase6'

import {
  RARITY_LABELS,
  addCartLine,
  buildBuyRows,
  buildSellRows,
  cartQty,
  cartTotalCp,
  changeCartQty,
  describeTradeAvailability,
  describeTradeError,
  filterTradeRows,
  formatCp,
  formatWallet,
  formatWeightLb,
  packContents,
  quoteMatchesCart,
  tradeItemDetails,
  type TradeRow
} from '../../src/renderer/components/tradeWindowModel'

function makeSlice(overrides: Partial<TradeSlice> = {}): TradeSlice {
  return {
    merchant: {
      merchantId: 'merchant-mirta',
      authoredId: 'merchant-mirta',
      name: 'Мирта',
      shopName: 'Лавка странника',
      greeting: 'Цены честные.',
      qualityTier: 'rare',
      attitude: 1,
      goldCp: 15000,
      stock: [
        { itemId: 'potion-of-healing', qty: 5, buyUnitCp: 4900, sellUnitCp: 1421 },
        { itemId: 'scroll-of-protection', qty: 2, buyUnitCp: 245000, sellUnitCp: 71050 },
        { itemId: 'antitoxin', qty: 3, buyUnitCp: 4900, sellUnitCp: 1421 },
        { itemId: 'torch', qty: 12, buyUnitCp: 1, sellUnitCp: 0 },
        { itemId: 'hempen-rope', qty: 4, buyUnitCp: 98, sellUnitCp: 29 },
        { itemId: 'explorers-pack', qty: 0, buyUnitCp: 980, sellUnitCp: 284 }
      ],
      haggle: null,
      priceVersion: 0
    },
    wallet: { cp: 0, sp: 0, ep: 0, gp: 25, pp: 0 },
    cart: [],
    quote: null,
    lastResult: null,
    recentTransactions: [],
    visitId: 'visit-test',
    ...overrides
  }
}

function item(id: string, name: string, quantity: number, equipped = false): Item {
  return {
    id,
    name,
    type: 'gear',
    quantity,
    equipped,
    description: '',
    properties: {}
  }
}

describe('tradeWindowModel stock rows', () => {
  it('projects all six Mirta goods and marks sold-out rows unavailable', () => {
    const rows = buildBuyRows(makeSlice())

    expect(rows).toHaveLength(6)
    expect(rows[0]).toMatchObject({
      itemId: 'potion-of-healing',
      name: 'Зелье лечения',
      rarity: 'common',
      category: 'consumable',
      available: 5,
      unitPriceCp: 4900,
      selectable: true
    })
    expect(rows.find((row) => row.itemId === 'explorers-pack')).toMatchObject({
      available: 0,
      selectable: false,
      reason: 'Нет в наличии'
    })
  })

  it('aggregates inventory for selling and blocks equipped rows', () => {
    const rows = buildSellRows(makeSlice(), [
      item('potion-of-healing', 'Зелье лечения', 1, true),
      item('hempen-rope', 'Пеньковая верёвка', 3),
      item('unknown-trinket', 'Безделушка', 1)
    ])

    expect(rows.map((row) => row.itemId)).toEqual(['potion-of-healing', 'hempen-rope'])
    expect(rows[0]).toMatchObject({
      available: 1,
      unitPriceCp: 1421,
      selectable: false,
      reason: 'Сначала снимите снаряжение'
    })
    expect(rows[1]).toMatchObject({
      available: 3,
      unitPriceCp: 29,
      selectable: true
    })
  })

  it('filters by search and category', () => {
    const rows = buildBuyRows(makeSlice())

    expect(filterTradeRows(rows, 'зелье', 'all').map((row) => row.itemId)).toEqual([
      'potion-of-healing'
    ])
    expect(filterTradeRows(rows, '', 'consumable').map((row) => row.itemId)).toEqual([
      'potion-of-healing',
      'scroll-of-protection',
      'antitoxin'
    ])
    expect(filterTradeRows(rows, 'факел', 'all').map((row) => row.itemId)).toEqual([
      'torch'
    ])
  })
})

describe('tradeWindowModel cart and quote gate', () => {
  it('adds, clamps and removes cart lines', () => {
    let cart = addCartLine([], 'torch', 2)
    expect(cart).toEqual([{ itemId: 'torch', qty: 1 }])
    cart = addCartLine(cart, 'torch', 2)
    expect(cart).toEqual([{ itemId: 'torch', qty: 2 }])
    expect(addCartLine(cart, 'torch', 2)).toEqual(cart)
    expect(cartQty(cart, 'torch')).toBe(2)

    cart = changeCartQty(cart, 'torch', 1, 2)
    expect(cart).toEqual([{ itemId: 'torch', qty: 2 }])
    cart = changeCartQty(cart, 'torch', -1, 2)
    expect(cart).toEqual([{ itemId: 'torch', qty: 1 }])
    cart = changeCartQty(cart, 'torch', -1, 2)
    expect(cart).toEqual([])
  })

  it('computes buy and sell totals from host prices', () => {
    const slice = makeSlice()
    expect(cartTotalCp(slice, 'buy', [{ itemId: 'torch', qty: 2 }])).toBe(2)
    expect(
      cartTotalCp(slice, 'sell', [
        { itemId: 'hempen-rope', qty: 2 },
        { itemId: 'potion-of-healing', qty: 1 }
      ])
    ).toBe(29 * 2 + 1421)
  })

  it('accepts only a live quote that matches direction, merchant and cart', () => {
    const slice = makeSlice()
    const cart = [{ itemId: 'torch', qty: 2 }]
    const quote = {
      offerId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      merchantId: 'merchant-mirta',
      direction: 'buy' as const,
      lines: [{ itemId: 'torch', qty: 2, unitPriceCp: 1, lineTotalCp: 2 }],
      subtotalCp: 2,
      totalCp: 2,
      priceVersion: 0,
      expiresAt: '2099-01-01T00:00:00.000Z'
    }

    expect(quoteMatchesCart(slice, 'buy', cart, Date.parse('2026-11-21T00:00:00.000Z'))).toBe(
      false
    )
    expect(
      quoteMatchesCart(
        { ...slice, quote },
        'buy',
        cart,
        Date.parse('2026-11-21T00:00:00.000Z')
      )
    ).toBe(true)
    expect(
      quoteMatchesCart(
        { ...slice, quote },
        'sell',
        cart,
        Date.parse('2026-11-21T00:00:00.000Z')
      )
    ).toBe(false)
    expect(
      quoteMatchesCart(
        { ...slice, quote },
        'buy',
        [{ itemId: 'torch', qty: 1 }],
        Date.parse('2026-11-21T00:00:00.000Z')
      )
    ).toBe(false)
    expect(
      quoteMatchesCart(
        { ...slice, quote, merchant: { ...slice.merchant, priceVersion: 1 } },
        'buy',
        cart,
        Date.parse('2026-11-21T00:00:00.000Z')
      )
    ).toBe(false)
  })
})

describe('tradeWindowModel labels and errors', () => {
  it('formats copper money and wallets', () => {
    expect(formatCp(0)).toBe('0 мм')
    expect(formatCp(1)).toBe('1 мм')
    expect(formatCp(100)).toBe('1 зм')
    expect(formatCp(2498)).toBe('24 зм 98 мм')
    expect(formatCp(15000)).toBe('150 зм')
    expect(formatWallet({ cp: 8, sp: 9, ep: 0, gp: 24, pp: 0 })).toBe('24 зм 98 мм')
  })

  it('maps host trade codes to Russian notices and keeps stale distinct', () => {
    expect(describeTradeError('trade.commit: stale-quote: Prices changed.')).toMatchObject({
      kind: 'stale'
    })
    expect(describeTradeError('trade.commit: insufficient-funds: no money')).toMatchObject({
      kind: 'error',
      text: 'Не хватает монет для покупки.'
    })
    expect(describeTradeError('trade.quote: out-of-stock: gone')).toMatchObject({
      kind: 'error',
      text: 'У торговца не осталось этого товара. Обновите расчёт.'
    })
    expect(describeTradeError('совсем другая ошибка')).toEqual({
      kind: 'error',
      text: 'совсем другая ошибка'
    })
    expect(describeTradeError(null)).toBeNull()
  })

  it('exposes all five rarity labels', () => {
    expect(Object.keys(RARITY_LABELS)).toEqual([
      'common',
      'uncommon',
      'rare',
      'very-rare',
      'legendary'
    ])
  })
})

describe('tradeWindowModel item details', () => {
  function rowFor(id: string): TradeRow {
    const row = buildBuyRows(makeSlice()).find((candidate) => candidate.itemId === id)
    if (row === undefined) {
      throw new Error(`missing test row: ${id}`)
    }
    return row
  }

  it('projects description, mechanical effect, usage and weight', () => {
    const details = tradeItemDetails(rowFor('potion-of-healing'))

    expect(details).toEqual({
      itemId: 'potion-of-healing',
      description:
        'Стеклянный флакон с алой жидкостью, которая слабо светится, если его встряхнуть.',
      effect: 'Восстанавливает 2к4+2 хита.',
      usage: 'Выпить — одно действие. Зелье расходуется полностью.',
      weightLabel: '0,5 фунта',
      contents: []
    })
  })

  it('exposes the Explorer pack composition so the bundle is understandable', () => {
    const details = tradeItemDetails(rowFor('explorers-pack'))

    expect(details.contents.map((entry) => entry.name)).toEqual([
      'Рюкзак',
      'Спальник',
      'Набор посуды',
      'Трутница',
      'Факелы',
      'Пайки',
      'Бурдюк',
      'Пеньковая верёвка'
    ])
    expect(details.contents.find((entry) => entry.name === 'Факелы')).toEqual({
      name: 'Факелы',
      amount: '10 шт.'
    })
    expect(details.contents.find((entry) => entry.name === 'Пеньковая верёвка')).toEqual({
      name: 'Пеньковая верёвка',
      amount: '50 футов'
    })
    expect(details.weightLabel).toBe('59 фунтов')
    expect(details.usage).toContain('Набор продаётся целиком')
  })

  it('returns empty contents for non-packs and falls back for unknown stock ids', () => {
    expect(packContents('torch')).toEqual([])
    expect(packContents('unknown-trinket')).toEqual([])

    const details = tradeItemDetails({
      itemId: 'unknown-trinket',
      name: 'Безделушка',
      description: 'Товар без описания.',
      rarity: 'common',
      category: 'equipment',
      iconId: null,
      available: 1,
      unitPriceCp: 25,
      selectable: true
    })

    expect(details).toMatchObject({
      itemId: 'unknown-trinket',
      description: 'Товар без описания.',
      effect: null,
      usage: null,
      weightLabel: null,
      contents: []
    })
  })

  it('formats weight and availability without touching host prices', () => {
    expect(formatWeightLb(0.5)).toBe('0,5 фунта')
    expect(formatWeightLb(1)).toBe('1 фунт')
    expect(formatWeightLb(2)).toBe('2 фунта')
    expect(formatWeightLb(5)).toBe('5 фунтов')
    expect(formatWeightLb(21)).toBe('21 фунт')
    expect(formatWeightLb(undefined)).toBeNull()
    expect(formatWeightLb(Number.NaN)).toBeNull()

    expect(describeTradeAvailability(rowFor('torch'), 'buy')).toBe('В наличии: 12')
    expect(describeTradeAvailability(rowFor('explorers-pack'), 'buy')).toBe('Нет в наличии')
    expect(describeTradeAvailability(rowFor('torch'), 'sell')).toBe('У вас: 12')
  })
})
