import { z } from 'zod'

import { CurrencySchema } from './currency'
import { IsoUtcSchema, UuidV4Schema } from './primitives'
import { QualityTierSchema } from './rarity'

/**
 * Trade contracts (freeze §6.3, Appendix A.3/A.4).
 *
 * This module owns the quote/transaction schemas and the snapshot-side trade
 * slice. It intentionally does not import `contracts.ts`; the snapshot imports
 * the slice from here, so the dependency graph stays one-directional.
 */

export const TradeDirectionSchema = z.enum(['buy', 'sell'])
export type TradeDirection = z.infer<typeof TradeDirectionSchema>

export const TradeLineSchema = z
  .object({
    itemId: z.string().min(1).max(100),
    qty: z.number().int().min(1).max(99),
    unitPriceCp: z.number().int().min(0),
    lineTotalCp: z.number().int().min(0)
  })
  .strict()
export type TradeLine = z.infer<typeof TradeLineSchema>

/** Ephemeral quote. Not persisted; `offerId` is an idempotency key only. */
export const TradeQuoteSchema = z
  .object({
    offerId: UuidV4Schema,
    merchantId: z.string().min(1).max(100),
    direction: TradeDirectionSchema,
    lines: z.array(TradeLineSchema).min(1).max(8),
    subtotalCp: z.number().int().min(0),
    totalCp: z.number().int().min(0),
    priceVersion: z.number().int().min(0),
    expiresAt: IsoUtcSchema
  })
  .strict()
export type TradeQuote = z.infer<typeof TradeQuoteSchema>

/**
 * Shape follows the canonical haggle formula from freeze §6.6. It is kept
 * here because `TradeTransaction` must record the accepted attempt.
 */
export const HaggleResultSchema = z
  .object({
    d20: z.number().int().min(1).max(20),
    bonus: z.number().int(),
    dc: z.number().int().min(1).max(30),
    margin: z.number().int(),
    d10: z.number().int().min(1).max(10),
    priceMultiplier: z.number().min(0.5).max(1.1),
    discountPct: z.number().int().min(0).max(50),
    penaltyPct: z.number().int().min(0).max(10),
    nat20: z.boolean(),
    nat1: z.boolean()
  })
  .strict()
export type HaggleResult = z.infer<typeof HaggleResultSchema>

const TradeWalletSchema = CurrencySchema.strict()

/** Committed, immutable trade. Accepted prices/lines never change. */
export const TradeTransactionSchema = z
  .object({
    id: UuidV4Schema,
    offerId: UuidV4Schema,
    merchantId: z.string().min(1).max(100),
    direction: TradeDirectionSchema,
    lines: z.array(TradeLineSchema).min(1).max(8),
    totalCp: z.number().int().min(0),
    walletBefore: TradeWalletSchema,
    walletAfter: TradeWalletSchema,
    merchantGoldBefore: z.number().int().min(0),
    merchantGoldAfter: z.number().int().min(0),
    haggle: HaggleResultSchema.nullable(),
    priceVersion: z.number().int().min(0),
    createdAt: IsoUtcSchema
  })
  .strict()
export type TradeTransaction = z.infer<typeof TradeTransactionSchema>

/**
 * Snapshot-side view of the active merchant. It carries the authored display
 * identity plus the mutable stock/purse, and per-unit prices computed by the
 * host. It is a read model; the authoritative tuning lives in main.
 */
export const TradeStockLineSchema = z
  .object({
    itemId: z.string().min(1).max(100),
    qty: z.number().int().min(0),
    buyUnitCp: z.number().int().min(0),
    sellUnitCp: z.number().int().min(0)
  })
  .strict()
export type TradeStockLine = z.infer<typeof TradeStockLineSchema>

export const TradeMerchantSchema = z
  .object({
    merchantId: z.string().min(1).max(100),
    merchantInstanceId: z.string().min(1).max(100).optional(),
    authoredId: z.string().min(1).max(100).optional(),
    templateId: z.string().min(1).max(100).optional(),
    generatedSeed: z.string().max(500).optional(),
    name: z.string().min(1).max(200),
    shopName: z.string().min(1).max(200),
    greeting: z.string().max(2000).default(''),
    qualityTier: QualityTierSchema,
    attitude: z.number().int().min(-5).max(5),
    goldCp: z.number().int().min(0),
    stock: z.array(TradeStockLineSchema).max(60),
    haggle: HaggleResultSchema.nullable(),
    priceVersion: z.number().int().min(0)
  })
  .strict()
export type TradeMerchant = z.infer<typeof TradeMerchantSchema>

export const TradeCartLineSchema = z
  .object({
    itemId: z.string().min(1).max(100),
    qty: z.number().int().min(1).max(99)
  })
  .strict()
export type TradeCartLine = z.infer<typeof TradeCartLineSchema>

/** Last commit outcome, so the UI can tell a duplicate from a new deal. */
export const TradeResultSchema = z
  .object({
    status: z.enum(['committed', 'duplicate']),
    offerId: UuidV4Schema,
    transactionId: UuidV4Schema,
    totalCp: z.number().int().min(0),
    createdAt: IsoUtcSchema
  })
  .strict()
export type TradeResult = z.infer<typeof TradeResultSchema>

/**
 * Optional snapshot slice. `null` means no trade window is active; legacy
 * snapshots parse to `null`. The quote is ephemeral but lives here only while
 * the session is open so the renderer never owns prices.
 */
export const TradeSliceSchema = z
  .object({
    merchant: TradeMerchantSchema,
    wallet: TradeWalletSchema,
    cart: z.array(TradeCartLineSchema).max(8).default([]),
    quote: TradeQuoteSchema.nullable().default(null),
    lastResult: TradeResultSchema.nullable().default(null),
    recentTransactions: z.array(TradeTransactionSchema).max(20).default([]),
    visitId: z.string().min(1).max(100)
  })
  .strict()
export type TradeSlice = z.infer<typeof TradeSliceSchema>
