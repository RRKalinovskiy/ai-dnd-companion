import { describe, expect, it } from 'vitest'

import { travelingMerchant } from '../../src/content/tradeGoods'
import {
  applyTradeQuote,
  buildTradeQuote,
  normalizeTradeLines
} from '../../src/core/trade/quote'
import { createAuthoredMerchantRuntime } from '../../src/core/trade/stock'
import { TradeError, type MerchantState } from '../../src/core/trade/types'
import type { Currency, Item } from '../../src/shared/contracts'
import { TradeQuoteSchema, TradeTransactionSchema } from '../../src/shared/phase6'

const NOW = new Date('2026-11-21T00:00:00.000Z')
const OFFER_ID = '00000000-0000-4000-8000-000000000001'
const TX_ID = '00000000-0000-4000-8000-000000000002'

function wallet(gp: number): Currency {
  return { cp: 0, sp: 0, ep: 0, gp, pp: 0 }
}

function inventory(): Item[] {
  return [
    {
      id: 'torch',
      name: 'Факел',
      type: 'gear',
      quantity: 1,
      equipped: false,
      description: '',
      properties: {}
    }
  ]
}

function potionInventory(): Item[] {
  return [
    {
      id: 'potion-of-healing',
      name: 'Зелье лечения',
      type: 'consumable',
      quantity: 1,
      equipped: false,
      description: '',
      properties: {}
    }
  ]
}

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

describe('ephemeral TradeQuote', () => {
  it('prices a buy quote from the official base price and parses as the shared contract', () => {
    const runtime = createAuthoredMerchantRuntime(travelingMerchant, { now: NOW })
    const quote = buildTradeQuote({
      merchant: runtime.state,
      pricing: runtime.pricing,
      direction: 'buy',
      lines: [{ itemId: 'torch', qty: 2 }],
      offerId: OFFER_ID,
      now: NOW
    })

    expect(TradeQuoteSchema.parse(quote)).toEqual(quote)
    expect(quote).toMatchObject({
      offerId: OFFER_ID,
      merchantId: 'merchant-mirta',
      direction: 'buy',
      priceVersion: 0,
      subtotalCp: 2,
      totalCp: 2,
      expiresAt: new Date(NOW.getTime() + 10 * 60 * 1000).toISOString()
    })
    expect(quote.lines).toEqual([
      { itemId: 'torch', qty: 2, unitPriceCp: 1, lineTotalCp: 2 }
    ])
  })

  it('merges duplicate lines and rejects empty/oversized carts', () => {
    expect(
      normalizeTradeLines([
        { itemId: 'torch', qty: 1 },
        { itemId: 'torch', qty: 2 }
      ])
    ).toEqual([{ itemId: 'torch', qty: 3 }])

    expectTradeError(() => normalizeTradeLines([]), 'invalid-quantity')
    expectTradeError(
      () => normalizeTradeLines([{ itemId: 'torch', qty: 100 }]),
      'invalid-quantity'
    )
    expectTradeError(
      () =>
        normalizeTradeLines([
          { itemId: 'a', qty: 1 },
          { itemId: 'b', qty: 1 },
          { itemId: 'c', qty: 1 },
          { itemId: 'd', qty: 1 },
          { itemId: 'e', qty: 1 },
          { itemId: 'f', qty: 1 },
          { itemId: 'g', qty: 1 },
          { itemId: 'h', qty: 1 },
          { itemId: 'i', qty: 1 }
        ]),
      'too-many-lines'
    )
  })

  it('rejects unknown items, zero stock, equipped goods and zero-value sales at quote time', () => {
    const runtime = createAuthoredMerchantRuntime(travelingMerchant, { now: NOW })
    const emptyStock: MerchantState = {
      ...runtime.state,
      stock: runtime.state.stock.map((line) =>
        line.itemId === 'torch' ? { ...line, qty: 0 } : line
      )
    }

    expectTradeError(
      () =>
        buildTradeQuote({
          merchant: runtime.state,
          pricing: runtime.pricing,
          direction: 'buy',
          lines: [{ itemId: 'missing', qty: 1 }],
          offerId: OFFER_ID,
          now: NOW
        }),
      'unknown-item'
    )
    expectTradeError(
      () =>
        buildTradeQuote({
          merchant: emptyStock,
          pricing: runtime.pricing,
          direction: 'buy',
          lines: [{ itemId: 'torch', qty: 1 }],
          offerId: OFFER_ID,
          now: NOW
        }),
      'out-of-stock'
    )
    expectTradeError(
      () =>
        buildTradeQuote({
          merchant: runtime.state,
          pricing: runtime.pricing,
          direction: 'sell',
          lines: [{ itemId: 'torch', qty: 1 }],
          inventory: [{ ...inventory()[0]!, equipped: true }],
          offerId: OFFER_ID,
          now: NOW
        }),
      'item-equipped'
    )
    expectTradeError(
      () =>
        buildTradeQuote({
          merchant: runtime.state,
          pricing: runtime.pricing,
          direction: 'sell',
          lines: [{ itemId: 'torch', qty: 1 }],
          inventory: inventory(),
          offerId: OFFER_ID,
          now: NOW
        }),
      'not-sellable'
    )
    expectTradeError(
      () =>
        buildTradeQuote({
          merchant: runtime.state,
          pricing: runtime.pricing,
          direction: 'sell',
          lines: [{ itemId: 'potion-of-healing', qty: 2 }],
          inventory: potionInventory(),
          offerId: OFFER_ID,
          now: NOW
        }),
      'insufficient-quantity'
    )
  })
})

describe('committed TradeTransaction', () => {
  it('applies a buy atomically: stock down, inventory merged, wallet and merchant gold updated', () => {
    const runtime = createAuthoredMerchantRuntime(travelingMerchant, { now: NOW })
    const beforeMerchant = structuredClone(runtime.state)
    const beforeInventory = inventory()
    const quote = buildTradeQuote({
      merchant: runtime.state,
      pricing: runtime.pricing,
      direction: 'buy',
      lines: [{ itemId: 'torch', qty: 2 }],
      offerId: OFFER_ID,
      now: NOW
    })

    const applied = applyTradeQuote({
      merchant: runtime.state,
      pricing: runtime.pricing,
      direction: 'buy',
      quote,
      wallet: wallet(25),
      inventory: beforeInventory,
      transactionId: TX_ID,
      createdAt: NOW
    })

    expect(TradeTransactionSchema.parse(applied.transaction)).toEqual(
      applied.transaction
    )
    expect(applied.wallet).toEqual({ cp: 8, sp: 9, ep: 0, gp: 24, pp: 0 })
    expect(applied.merchant.goldCp).toBe(15002)
    expect(
      applied.merchant.stock.find((line) => line.itemId === 'torch')?.qty
    ).toBe(10)
    expect(applied.inventory.find((item) => item.id === 'torch')?.quantity).toBe(3)
    expect(applied.transaction).toMatchObject({
      offerId: OFFER_ID,
      direction: 'buy',
      totalCp: 2,
      walletBefore: wallet(25),
      walletAfter: { cp: 8, sp: 9, ep: 0, gp: 24, pp: 0 },
      merchantGoldBefore: 15000,
      merchantGoldAfter: 15002,
      priceVersion: 0,
      haggle: null
    })

    // Inputs are not mutated.
    expect(runtime.state).toEqual(beforeMerchant)
    expect(beforeInventory).toEqual(inventory())
    expect(quote.totalCp).toBe(2)
  })

  it('applies a sell atomically: stock up, inventory removed, wallet and merchant gold updated', () => {
    const runtime = createAuthoredMerchantRuntime(travelingMerchant, { now: NOW })
    const quote = buildTradeQuote({
      merchant: runtime.state,
      pricing: runtime.pricing,
      direction: 'sell',
      lines: [{ itemId: 'potion-of-healing', qty: 1 }],
      inventory: potionInventory(),
      offerId: OFFER_ID,
      now: NOW
    })

    const applied = applyTradeQuote({
      merchant: runtime.state,
      pricing: runtime.pricing,
      direction: 'sell',
      quote,
      wallet: wallet(0),
      inventory: potionInventory(),
      transactionId: TX_ID,
      createdAt: NOW
    })

    expect(quote.totalCp).toBe(1450)
    expect(applied.wallet).toEqual({ cp: 0, sp: 5, ep: 0, gp: 14, pp: 0 })
    expect(applied.merchant.goldCp).toBe(13550)
    expect(
      applied.merchant.stock.find((line) => line.itemId === 'potion-of-healing')
        ?.qty
    ).toBe(6)
    expect(applied.inventory).toEqual([])
    expect(applied.transaction.direction).toBe('sell')
    expect(applied.transaction.totalCp).toBe(1450)
  })

  it('rejects stale price versions and never mutates inputs on failure', () => {
    const runtime = createAuthoredMerchantRuntime(travelingMerchant, { now: NOW })
    const quote = buildTradeQuote({
      merchant: runtime.state,
      pricing: runtime.pricing,
      direction: 'buy',
      lines: [{ itemId: 'potion-of-healing', qty: 1 }],
      offerId: OFFER_ID,
      now: NOW
    })
    const stale: MerchantState = { ...runtime.state, priceVersion: 1 }
    const before = {
      merchant: structuredClone(stale),
      wallet: wallet(50),
      inventory: inventory(),
      quote: structuredClone(quote)
    }

    expectTradeError(
      () =>
        applyTradeQuote({
          merchant: stale,
          pricing: runtime.pricing,
          direction: 'buy',
          quote,
          wallet: wallet(50),
          inventory: inventory(),
          transactionId: TX_ID,
          createdAt: NOW
        }),
      'stale-quote'
    )

    expect(stale).toEqual(before.merchant)
    expect(before.wallet).toEqual(wallet(50))
    expect(before.inventory).toEqual(inventory())
    expect(before.quote).toEqual(quote)
  })

  it('rejects insufficient funds and merchant gold without partial mutation', () => {
    const runtime = createAuthoredMerchantRuntime(travelingMerchant, { now: NOW })
    const buyQuote = buildTradeQuote({
      merchant: runtime.state,
      pricing: runtime.pricing,
      direction: 'buy',
      lines: [{ itemId: 'potion-of-healing', qty: 1 }],
      offerId: OFFER_ID,
      now: NOW
    })
    expectTradeError(
      () =>
        applyTradeQuote({
          merchant: runtime.state,
          pricing: runtime.pricing,
          direction: 'buy',
          quote: buyQuote,
          wallet: wallet(0),
          inventory: inventory(),
          transactionId: TX_ID,
          createdAt: NOW
        }),
      'insufficient-funds'
    )

    const sellQuote = buildTradeQuote({
      merchant: runtime.state,
      pricing: runtime.pricing,
      direction: 'sell',
      lines: [{ itemId: 'potion-of-healing', qty: 1 }],
      inventory: potionInventory(),
      offerId: OFFER_ID,
      now: NOW
    })
    const poorMerchant: MerchantState = { ...runtime.state, goldCp: 100 }
    expectTradeError(
      () =>
        applyTradeQuote({
          merchant: poorMerchant,
          pricing: runtime.pricing,
          direction: 'sell',
          quote: sellQuote,
          wallet: wallet(0),
          inventory: potionInventory(),
          transactionId: TX_ID,
          createdAt: NOW
        }),
      'merchant-cannot-afford'
    )

    expect(runtime.state.goldCp).toBe(15000)
    expect(runtime.state.stock.find((line) => line.itemId === 'torch')?.qty).toBe(12)
  })
})
