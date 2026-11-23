import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { TradeQuoteSchema, TradeTransactionSchema } from '@shared/phase6'

function fixture(relativePath: string): unknown {
  const path = fileURLToPath(new URL(`./fixtures/${relativePath}`, import.meta.url))
  return JSON.parse(readFileSync(path, 'utf8')) as unknown
}

const VALID_QUOTE = fixture('valid/tradeQuote.json')

describe('TradeQuote', () => {
  it('parses an ephemeral quote', () => {
    const parsed = TradeQuoteSchema.safeParse(VALID_QUOTE)

    expect(parsed.success).toBe(true)
    if (!parsed.success) {
      return
    }

    expect(parsed.data.offerId).toBe('9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d')
    expect(parsed.data.totalCp).toBe(2)
  })

  it('rejects AI-supplied price modifiers and unknown fields', () => {
    expect(
      TradeQuoteSchema.safeParse(fixture('invalid/tradeQuote-unknown-field.json')).success
    ).toBe(false)
    expect(
      TradeQuoteSchema.safeParse({
        ...(VALID_QUOTE as Record<string, unknown>),
        attitude: 3
      }).success
    ).toBe(false)
  })

  it('rejects zero-quantity lines and quantities above 99', () => {
    const invalidLine = {
      ...(VALID_QUOTE as Record<string, unknown>),
      lines: [{ itemId: 'torch', qty: 0, unitPriceCp: 1, lineTotalCp: 0 }]
    }
    expect(TradeQuoteSchema.safeParse(invalidLine).success).toBe(false)

    const tooMany = {
      ...(VALID_QUOTE as Record<string, unknown>),
      lines: [{ itemId: 'torch', qty: 100, unitPriceCp: 1, lineTotalCp: 100 }]
    }
    expect(TradeQuoteSchema.safeParse(tooMany).success).toBe(false)
  })
})

describe('TradeTransaction', () => {
  const transaction = {
    id: '1f0e5c8a-9d4b-4f2e-8a6c-7b3d5e1f9a2c',
    offerId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
    merchantId: 'merchant-mirta',
    direction: 'buy',
    lines: [{ itemId: 'torch', qty: 2, unitPriceCp: 1, lineTotalCp: 2 }],
    totalCp: 2,
    walletBefore: { cp: 0, sp: 0, ep: 0, gp: 15, pp: 0 },
    walletAfter: { cp: 0, sp: 0, ep: 0, gp: 14, pp: 0 },
    merchantGoldBefore: 15000,
    merchantGoldAfter: 14998,
    haggle: null,
    priceVersion: 1,
    createdAt: '2026-11-21T00:11:00.000Z'
  }

  it('parses a committed immutable transaction', () => {
    const parsed = TradeTransactionSchema.safeParse(transaction)

    expect(parsed.success).toBe(true)
    if (!parsed.success) {
      return
    }

    expect(parsed.data.offerId).toBe(transaction.offerId)
    expect(parsed.data).not.toHaveProperty('status')
    expect(parsed.data).not.toHaveProperty('acceptedOffer')
  })

  it('rejects quote-only or mutable-entity fields', () => {
    expect(
      TradeTransactionSchema.safeParse({ ...transaction, expiresAt: '2026-11-21T00:20:00.000Z' })
        .success
    ).toBe(false)
    expect(
      TradeTransactionSchema.safeParse({ ...transaction, status: 'accepted' }).success
    ).toBe(false)
  })
})
