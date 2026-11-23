import type { Currency, Item } from '../../shared/contracts'
import type {
  HaggleResult,
  QualityTier,
  TradeDirection,
  TradeQuote,
  TradeTransaction
} from '../../shared/phase6'

/**
 * Trade runtime types owned by the core.
 *
 * `MerchantState` mirrors freeze §6.3. It intentionally has no `markupPct`,
 * `name`, `greeting` or `goods[]`: authored presentation and tuning live in
 * content/`MerchantPricingProfile`, while the runtime state holds only what
 * changes during play. `qualityTier` is a merchant tier, not item rarity.
 */

export interface MerchantStockLine {
  itemId: string
  qty: number
}

export interface MerchantPriceAdjustment {
  currentMultiplier: number
  adjustedThisVisit: boolean
  expiresAtGameMinute: number | null
}

export interface MerchantState {
  /** Runtime id: authored id or `mi_<16 hex>`. */
  merchantId: string
  authoredId?: string
  merchantInstanceId?: string
  templateId?: string
  qualityTier: QualityTier
  goldCp: number
  /** Engine-owned; -5..5. Never supplied by AI or renderer. */
  attitude: number
  stock: MerchantStockLine[]
  haggle: HaggleResult | null
  /** Engine-owned multiplier, 0.80..1.20. */
  aiPriceMultiplier: number
  priceVersion: number
  theftAttempts: number
  hostile: boolean
  generatedSeed?: string
  visitId: string
  priceAdjustment?: MerchantPriceAdjustment
  updatedAt: string
}

/**
 * Authored/runtime tuning that is not part of `MerchantState`.
 *
 * Generated merchants derive these values deterministically from their seed
 * and tier; authored merchants copy them from the content definition.
 */
export interface MerchantPricingProfile {
  markupPct: number
  greed: number
  haggleResistance: number
  maxDiscount: number
  critDiscount: number
  failurePenalty: number
}

export interface MerchantRuntime {
  state: MerchantState
  pricing: MerchantPricingProfile
}

export interface RequestedTradeLine {
  itemId: string
  qty: number
}

export type TradeErrorCode =
  | 'unknown-merchant'
  | 'unknown-item'
  | 'invalid-quantity'
  | 'too-many-lines'
  | 'out-of-stock'
  | 'insufficient-quantity'
  | 'insufficient-funds'
  | 'merchant-cannot-afford'
  | 'item-equipped'
  | 'not-sellable'
  | 'haggle-used'
  | 'haggle-unavailable'
  | 'stale-quote'
  | 'offer-expired'
  | 'duplicate'
  | 'conflict'
  | 'stock-pool-too-small'
  | 'tier-unavailable'
  | 'invalid-args'

/** Domain failure with a stable code; messages never contain user prices. */
export class TradeError extends Error {
  readonly code: TradeErrorCode
  readonly details?: Readonly<Record<string, unknown>>

  constructor(
    code: TradeErrorCode,
    message: string,
    details?: Readonly<Record<string, unknown>>
  ) {
    super(message)
    this.name = 'TradeError'
    this.code = code
    if (details !== undefined) {
      this.details = details
    }
  }
}

export interface TradeQuoteRequest {
  merchantId: string
  direction: TradeDirection
  lines: readonly RequestedTradeLine[]
  /** Optional caller-provided idempotency key; must be UUID v4. */
  offerId?: string
  /** Quote lifetime in real milliseconds. Defaults to the 10-minute card TTL. */
  expiresInMs?: number
}

export type TradeQuoteOutcome =
  | { status: 'quoted'; quote: TradeQuote }
  | { status: 'rejected'; code: TradeErrorCode; message: string }

export interface TradeCommitRequest {
  offerId: string
  direction: TradeDirection
  lines: readonly RequestedTradeLine[]
  expectedTotalCp: number
}

export type TradeCommitOutcome =
  | {
      status: 'committed'
      transaction: TradeTransaction
      quote: TradeQuote
      wallet: Currency
      inventory: Item[]
      merchant: MerchantState
    }
  | {
      status: 'duplicate'
      code: 'duplicate'
      transaction: TradeTransaction
      wallet: Currency
      inventory: Item[]
      merchant: MerchantState
    }
  | {
      status: 'rejected'
      code: TradeErrorCode
      message: string
      /** A fresh re-quote when the failure was stale pricing/stock. */
      quote?: TradeQuote
    }

export interface TradeHaggleRequest {
  merchantId: string
  /** Player's Persuasion modifier; not an AI attitude value. */
  persuasion: number
  /** Injected for deterministic tests; defaults to the service RNG. */
  rng?: () => number
}

export type TradeHaggleOutcome =
  | { status: 'haggled'; haggle: HaggleResult; merchant: MerchantState }
  | { status: 'rejected'; code: TradeErrorCode; message: string }

export function isTradeDirection(value: unknown): value is TradeDirection {
  return value === 'buy' || value === 'sell'
}
