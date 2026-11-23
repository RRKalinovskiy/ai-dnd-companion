import { randomUUID } from 'node:crypto'

import {
  DEFAULT_QUOTE_TTL_MS,
  TradeError,
  applyTradeQuote,
  assertMerchantState,
  assertUuidV4,
  buildTradeQuote,
  isTradeDirection,
  normalizeTradeLines,
  rollHaggle,
  validatePricingProfile,
  type MerchantRuntime,
  type MerchantState,
  type RequestedTradeLine,
  type TradeCommitOutcome,
  type TradeCommitRequest,
  type TradeErrorCode,
  type TradeHaggleOutcome,
  type TradeHaggleRequest,
  type TradeQuoteOutcome,
  type TradeQuoteRequest
} from '@core/trade'
import { currencyToCp } from '@core/startingLoadout'
import type { Currency, Item } from '@shared/contracts'
import type { TradeQuote, TradeTransaction } from '@shared/phase6'

/**
 * Thin transactional service over `src/core/trade` (freeze Appendix A.1).
 *
 * V0 scope: in-memory authoritative state and ledger, no storage/UI/AI. The
 * service validates the commit request, keeps `offerId` idempotent, and only
 * assigns wallet/inventory/merchant/ledger after every check passed. Storage
 * integration belongs to the shell task; this class is the seam it will wrap.
 */

export interface TradeServiceOptions {
  merchants: readonly MerchantRuntime[]
  wallet: Currency
  inventory: readonly Item[]
  /** Injected for deterministic tests. */
  now?: () => Date
  /** Injected for deterministic offer/transaction ids. */
  newId?: () => string
  /** Injected for the one haggle roll. */
  rng?: () => number
  quoteTtlMs?: number
}

interface QuoteEntry {
  quote: TradeQuote
  direction: 'buy' | 'sell'
  lines: RequestedTradeLine[]
}

function clone<T>(value: T): T {
  return structuredClone(value)
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null) {
    return value
  }
  for (const nested of Object.values(value as Record<string, unknown>)) {
    deepFreeze(nested)
  }
  return Object.freeze(value)
}

function sameLines(
  left: readonly RequestedTradeLine[],
  right: readonly RequestedTradeLine[]
): boolean {
  if (left.length !== right.length) return false
  const leftByItem = new Map(left.map((line) => [line.itemId, line.qty]))
  return right.every((line) => leftByItem.get(line.itemId) === line.qty)
}

function rejected(error: unknown): {
  status: 'rejected'
  code: TradeErrorCode
  message: string
} {
  if (error instanceof TradeError) {
    return { status: 'rejected', code: error.code, message: error.message }
  }
  throw error
}

export class TradeService {
  private readonly now: () => Date
  private readonly newId: () => string
  private readonly rng: () => number
  private readonly quoteTtlMs: number
  private readonly merchants = new Map<string, MerchantRuntime>()
  private readonly quotes = new Map<string, QuoteEntry>()
  private readonly transactions: TradeTransaction[] = []
  private readonly transactionsByOfferId = new Map<string, TradeTransaction>()
  private wallet: Currency
  private inventory: Item[]

  constructor(options: TradeServiceOptions) {
    this.now = options.now ?? (() => new Date())
    this.newId = options.newId ?? randomUUID
    this.rng = options.rng ?? Math.random
    this.quoteTtlMs = options.quoteTtlMs ?? DEFAULT_QUOTE_TTL_MS

    if (!Number.isSafeInteger(this.quoteTtlMs) || this.quoteTtlMs < 1) {
      throw new TradeError('invalid-args', 'quoteTtlMs must be a positive integer.')
    }

    for (const runtime of options.merchants) {
      assertMerchantState(runtime.state)
      validatePricingProfile(runtime.pricing)
      if (this.merchants.has(runtime.state.merchantId)) {
        throw new TradeError(
          'invalid-args',
          `Duplicate merchant runtime: ${runtime.state.merchantId}.`
        )
      }
      this.merchants.set(runtime.state.merchantId, {
        state: clone(runtime.state),
        pricing: clone(runtime.pricing)
      })
    }

    // Throws on negative/float currency, so a malformed account never starts.
    currencyToCp(options.wallet)
    this.wallet = clone(options.wallet)
    this.inventory = clone([...options.inventory])
  }

  getMerchant(merchantId: string): MerchantState | null {
    const runtime = this.merchants.get(merchantId)
    return runtime === undefined ? null : clone(runtime.state)
  }

  listMerchants(): MerchantState[] {
    return [...this.merchants.values()].map((runtime) => clone(runtime.state))
  }

  getWallet(): Currency {
    return clone(this.wallet)
  }

  getInventory(): Item[] {
    return clone(this.inventory)
  }

  listTransactions(): TradeTransaction[] {
    return this.transactions.map((transaction) => clone(transaction))
  }

  /** Snapshot-shaped projection: the freeze caps `TradeSlice.recentTransactions` at 20. */
  recentTransactions(limit = 20): TradeTransaction[] {
    const requested = Number.isFinite(limit) ? Math.trunc(limit) : 20
    const safeLimit = Math.max(0, Math.min(20, requested))
    if (safeLimit === 0) return []
    return this.transactions.slice(-safeLimit).map((transaction) => clone(transaction))
  }

  findTransactionByOfferId(offerId: string): TradeTransaction | null {
    const transaction = this.transactionsByOfferId.get(offerId)
    return transaction === undefined ? null : clone(transaction)
  }

  /** Creates an ephemeral quote and stores it for commit validation. */
  quote(request: TradeQuoteRequest): TradeQuoteOutcome {
    try {
      const runtime = this.requireMerchant(request.merchantId)
      if (!isTradeDirection(request.direction)) {
        throw new TradeError('invalid-args', 'Trade direction must be "buy" or "sell".')
      }
      const lines = normalizeTradeLines(request.lines)
      const offerId = request.offerId ?? this.newId()
      assertUuidV4(offerId, 'offerId')

      const existing = this.quotes.get(offerId)
      if (existing !== undefined) {
        if (
          existing.direction === request.direction &&
          existing.quote.merchantId === request.merchantId &&
          sameLines(existing.lines, lines)
        ) {
          return { status: 'quoted', quote: clone(existing.quote) }
        }
        throw new TradeError('conflict', 'offerId already belongs to another quote.')
      }

      const quote = buildTradeQuote({
        merchant: runtime.state,
        pricing: runtime.pricing,
        direction: request.direction,
        lines,
        inventory: this.inventory,
        offerId,
        now: this.now(),
        expiresInMs: request.expiresInMs ?? this.quoteTtlMs
      })

      this.quotes.set(offerId, {
        quote: deepFreeze(clone(quote)),
        direction: request.direction,
        lines
      })
      return { status: 'quoted', quote: clone(quote) }
    } catch (error: unknown) {
      return rejected(error)
    }
  }

  /** One haggle attempt per visit; a second call never consumes RNG. */
  haggle(request: TradeHaggleRequest): TradeHaggleOutcome {
    try {
      const runtime = this.requireMerchant(request.merchantId)
      if (runtime.state.hostile) {
        throw new TradeError('haggle-unavailable', 'The merchant refuses to haggle.')
      }
      if (runtime.state.haggle !== null) {
        throw new TradeError('haggle-used', 'This merchant already named a final price.')
      }
      if (!Number.isSafeInteger(request.persuasion)) {
        throw new TradeError('invalid-args', 'Persuasion bonus must be a safe integer.')
      }

      const haggle = rollHaggle({
        profile: runtime.pricing,
        attitude: runtime.state.attitude,
        persuasion: request.persuasion,
        rng: request.rng ?? this.rng
      })

      runtime.state = {
        ...runtime.state,
        haggle,
        priceVersion: runtime.state.priceVersion + 1,
        updatedAt: this.now().toISOString()
      }

      return {
        status: 'haggled',
        haggle: clone(haggle),
        merchant: clone(runtime.state)
      }
    } catch (error: unknown) {
      return rejected(error)
    }
  }

  /**
   * Commits exactly one quote. The same `offerId` with the same direction,
   * cart and total returns the original transaction forever; no second
   * wallet/stock/ledger mutation happens. A reused id with a different payload
   * is a `conflict`, never a silent duplicate.
   */
  commit(request: TradeCommitRequest): TradeCommitOutcome {
    try {
      assertUuidV4(request.offerId, 'offerId')
      if (!isTradeDirection(request.direction)) {
        throw new TradeError('invalid-args', 'Trade direction must be "buy" or "sell".')
      }
      if (!Number.isSafeInteger(request.expectedTotalCp) || request.expectedTotalCp < 0) {
        throw new TradeError('invalid-args', 'expectedTotalCp must be a non-negative integer.')
      }

      const lines = normalizeTradeLines(request.lines)
      const duplicate = this.transactionsByOfferId.get(request.offerId)
      if (duplicate !== undefined) {
        if (
          duplicate.direction !== request.direction ||
          duplicate.totalCp !== request.expectedTotalCp ||
          !sameLines(duplicate.lines, lines)
        ) {
          throw new TradeError(
            'conflict',
            'offerId already belongs to a committed transaction with a different payload.'
          )
        }
        return {
          status: 'duplicate',
          code: 'duplicate',
          transaction: clone(duplicate),
          wallet: clone(this.wallet),
          inventory: clone(this.inventory),
          merchant: this.cloneMerchantFor(duplicate.merchantId)
        }
      }

      const entry = this.quotes.get(request.offerId)
      if (entry === undefined) {
        throw new TradeError('stale-quote', 'The quote is no longer available; request a new one.')
      }

      if (entry.direction !== request.direction || !sameLines(entry.lines, lines)) {
        throw new TradeError('stale-quote', 'The commit cart does not match its quote.')
      }

      const runtime = this.requireMerchant(entry.quote.merchantId)
      const now = this.now()

      if (request.expectedTotalCp !== entry.quote.totalCp) {
        return this.staleQuote(runtime, inputFor(entry, now))
      }
      if (runtime.state.priceVersion !== entry.quote.priceVersion) {
        return this.staleQuote(runtime, inputFor(entry, now))
      }
      if (Date.parse(entry.quote.expiresAt) < now.getTime()) {
        return this.staleQuote(runtime, inputFor(entry, now))
      }

      // Recompute from current state. Stock can shrink between quote and
      // commit; stale price and stock are separate stable codes.
      let freshQuote: TradeQuote
      try {
        freshQuote = buildTradeQuote({
          merchant: runtime.state,
          pricing: runtime.pricing,
          direction: entry.direction,
          lines: entry.lines,
          inventory: this.inventory,
          offerId: request.offerId,
          now
        })
      } catch (error: unknown) {
        const failure = rejected(error)
        return failure
      }

      if (
        freshQuote.totalCp !== request.expectedTotalCp ||
        freshQuote.priceVersion !== entry.quote.priceVersion
      ) {
        return this.staleQuote(runtime, {
          direction: entry.direction,
          lines: entry.lines,
          now
        })
      }

      let applied
      try {
        applied = applyTradeQuote({
          merchant: runtime.state,
          pricing: runtime.pricing,
          direction: entry.direction,
          quote: freshQuote,
          wallet: this.wallet,
          inventory: this.inventory,
          transactionId: this.newId(),
          createdAt: now
        })
      } catch (error: unknown) {
        return rejected(error)
      }

      // Atomic swap: nothing above mutated service state.
      this.merchants.set(runtime.state.merchantId, {
        state: applied.merchant,
        pricing: runtime.pricing
      })
      this.wallet = applied.wallet
      this.inventory = applied.inventory

      const stored = deepFreeze(clone(applied.transaction))
      this.transactions.push(stored)
      this.transactionsByOfferId.set(stored.offerId, stored)

      return {
        status: 'committed',
        transaction: clone(stored),
        quote: clone(freshQuote),
        wallet: clone(this.wallet),
        inventory: clone(this.inventory),
        merchant: clone(applied.merchant)
      }
    } catch (error: unknown) {
      return rejected(error)
    }
  }

  private requireMerchant(merchantId: string): MerchantRuntime {
    const runtime = this.merchants.get(merchantId)
    if (runtime === undefined) {
      throw new TradeError('unknown-merchant', `Unknown merchant: ${merchantId}.`)
    }
    return runtime
  }

  private cloneMerchantFor(merchantId: string): MerchantState {
    const runtime = this.merchants.get(merchantId)
    if (runtime === undefined) {
      throw new TradeError('unknown-merchant', `Unknown merchant: ${merchantId}.`)
    }
    return clone(runtime.state)
  }

  private staleQuote(
    runtime: MerchantRuntime,
    input: { direction: 'buy' | 'sell'; lines: readonly RequestedTradeLine[]; now: Date }
  ): TradeCommitOutcome {
    let quote: TradeQuote | undefined
    try {
      quote = buildTradeQuote({
        merchant: runtime.state,
        pricing: runtime.pricing,
        direction: input.direction,
        lines: input.lines,
        inventory: this.inventory,
        offerId: this.newId(),
        now: input.now
      })
      this.quotes.set(quote.offerId, {
        quote: deepFreeze(clone(quote)),
        direction: input.direction,
        lines: normalizeTradeLines(input.lines)
      })
    } catch {
      quote = undefined
    }

    return {
      status: 'rejected',
      code: 'stale-quote',
      message: 'Prices or stock changed; the cart was re-quoted.',
      ...(quote === undefined ? {} : { quote })
    }
  }
}

function inputFor(
  entry: QuoteEntry,
  now: Date
): { direction: 'buy' | 'sell'; lines: readonly RequestedTradeLine[]; now: Date } {
  return { direction: entry.direction, lines: entry.lines, now }
}
