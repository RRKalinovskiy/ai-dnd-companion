import type { Currency, Item } from '../../shared/contracts'
import type { TradeDirection, TradeQuote, TradeTransaction } from '../../shared/phase6'
import { findTradeGood } from '../../content/tradeGoods'
import { currencyFromCp, currencyToCp } from '../startingLoadout'
import { buyUnitPrice, sellUnitPrice } from './pricing'
import type {
  MerchantPricingProfile,
  MerchantState,
  RequestedTradeLine
} from './types'
import { TradeError, isTradeDirection } from './types'

/**
 * Ephemeral quote and committed transaction math (freeze §6.3, §6.6).
 *
 * `TradeQuote` is never persisted and never locks a price: `offerId` is an
 * idempotency key, not a promise. `TradeTransaction` is built from the quote
 * only after every stock/wallet/inventory check passes and is immutable.
 */

export const MAX_QUOTE_LINES = 8
export const MAX_LINE_QTY = 99
export const DEFAULT_QUOTE_TTL_MS = 10 * 60 * 1000

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function assertUuidV4(value: string, name: string): void {
  if (!UUID_V4_PATTERN.test(value)) {
    throw new TradeError('invalid-args', `${name} must be a UUID v4.`)
  }
}

function assertDate(value: Date, name: string): void {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new TradeError('invalid-args', `${name} must be a valid Date.`)
  }
}

/**
 * Validates, merges duplicate item ids and caps the cart at eight lines.
 * The first occurrence keeps its position; quantities are summed.
 */
export function normalizeTradeLines(
  lines: readonly RequestedTradeLine[]
): RequestedTradeLine[] {
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new TradeError('invalid-quantity', 'A trade cart needs at least one line.')
  }

  const merged = new Map<string, number>()
  for (const line of lines) {
    if (typeof line !== 'object' || line === null) {
      throw new TradeError('unknown-item', 'Every trade line must be an object.')
    }
    if (
      typeof line.itemId !== 'string' ||
      line.itemId.length < 1 ||
      line.itemId.length > 100
    ) {
      throw new TradeError('unknown-item', 'Trade line item id must be 1..100 characters.')
    }
    if (!Number.isInteger(line.qty) || line.qty < 1 || line.qty > MAX_LINE_QTY) {
      throw new TradeError(
        'invalid-quantity',
        `Trade line quantity must be an integer in 1..${MAX_LINE_QTY}.`
      )
    }
    const previous = merged.get(line.itemId) ?? 0
    const next = previous + line.qty
    if (next > MAX_LINE_QTY) {
      throw new TradeError(
        'invalid-quantity',
        `Total quantity for "${line.itemId}" exceeds ${MAX_LINE_QTY}.`
      )
    }
    merged.set(line.itemId, next)
  }

  if (merged.size > MAX_QUOTE_LINES) {
    throw new TradeError(
      'too-many-lines',
      `A trade quote supports at most ${MAX_QUOTE_LINES} distinct lines.`
    )
  }

  return [...merged.entries()].map(([itemId, qty]) => ({ itemId, qty }))
}

/** Quantities owned across every inventory row with the same item id. */
export function inventoryQuantity(inventory: readonly Item[], itemId: string): number {
  let total = 0
  for (const item of inventory) {
    if (item.id !== itemId) continue
    total += item.quantity
  }
  return total
}

function stockQuantity(merchant: MerchantState, itemId: string): number {
  return merchant.stock.find((line) => line.itemId === itemId)?.qty ?? 0
}

function assertLineTotals(lines: TradeQuote['lines'], subtotalCp: number, totalCp: number): void {
  if (lines.length === 0 || lines.length > MAX_QUOTE_LINES) {
    throw new TradeError('invalid-args', 'Quote must contain 1..8 lines.')
  }
  let sum = 0
  for (const line of lines) {
    if (
      !Number.isInteger(line.qty) ||
      line.qty < 1 ||
      line.qty > MAX_LINE_QTY ||
      !Number.isSafeInteger(line.unitPriceCp) ||
      line.unitPriceCp < 1
    ) {
      throw new TradeError('invalid-args', 'Quote line quantity/unit price is invalid.')
    }
    if (line.lineTotalCp !== line.unitPriceCp * line.qty) {
      throw new TradeError('invalid-args', 'Quote line total does not match unit price × qty.')
    }
    sum += line.lineTotalCp
  }
  if (sum !== subtotalCp || subtotalCp !== totalCp || totalCp < 1) {
    throw new TradeError('invalid-args', 'Quote totals do not match their lines.')
  }
}

export interface BuildTradeQuoteInput {
  merchant: MerchantState
  pricing: MerchantPricingProfile
  direction: TradeDirection
  lines: readonly RequestedTradeLine[]
  /** Required for a sell quote; ignored for buy. */
  inventory?: readonly Item[]
  offerId: string
  now: Date
  expiresInMs?: number
}

/**
 * Builds one ephemeral quote from authoritative merchant state. It validates
 * stock/ownership but not wallet balance: the commit owns the money check and
 * returns `insufficient-funds` without mutating anything.
 */
export function buildTradeQuote(input: BuildTradeQuoteInput): TradeQuote {
  if (!isTradeDirection(input.direction)) {
    throw new TradeError('invalid-args', 'Trade direction must be "buy" or "sell".')
  }
  assertUuidV4(input.offerId, 'offerId')
  assertDate(input.now, 'now')

  const expiresInMs = input.expiresInMs ?? DEFAULT_QUOTE_TTL_MS
  if (!Number.isSafeInteger(expiresInMs) || expiresInMs < 1) {
    throw new TradeError('invalid-args', 'Quote TTL must be a positive integer.')
  }

  const lines = normalizeTradeLines(input.lines)
  const quoteLines: TradeQuote['lines'] = []

  for (const requested of lines) {
    const good = findTradeGood(requested.itemId)
    if (good === undefined) {
      throw new TradeError('unknown-item', `Unknown trade good: ${requested.itemId}.`)
    }

    if (input.direction === 'buy') {
      if (stockQuantity(input.merchant, requested.itemId) < requested.qty) {
        throw new TradeError(
          'out-of-stock',
          `Not enough stock for ${requested.itemId}.`,
          { itemId: requested.itemId }
        )
      }
    } else {
      const inventory = input.inventory
      if (inventory === undefined) {
        throw new TradeError('invalid-args', 'Sell quote requires the player inventory.')
      }
      if (inventory.some((item) => item.id === requested.itemId && item.equipped)) {
        throw new TradeError(
          'item-equipped',
          `Unequip ${requested.itemId} before selling it.`,
          { itemId: requested.itemId }
        )
      }
      if (inventoryQuantity(inventory, requested.itemId) < requested.qty) {
        throw new TradeError(
          'insufficient-quantity',
          `The player does not own ${requested.qty} × ${requested.itemId}.`,
          { itemId: requested.itemId }
        )
      }
    }

    const unitPriceCp =
      input.direction === 'buy'
        ? buyUnitPrice(good, input.merchant, input.pricing)
        : sellUnitPrice(good, input.merchant, input.pricing)

    if (unitPriceCp <= 0) {
      throw new TradeError(
        'not-sellable',
        `The merchant will not buy ${requested.itemId} for zero copper.`,
        { itemId: requested.itemId }
      )
    }

    const lineTotalCp = unitPriceCp * requested.qty
    if (!Number.isSafeInteger(lineTotalCp)) {
      throw new TradeError('invalid-args', 'Line total is outside the safe integer range.')
    }
    quoteLines.push({
      itemId: requested.itemId,
      qty: requested.qty,
      unitPriceCp,
      lineTotalCp
    })
  }

  const subtotalCp = quoteLines.reduce((sum, line) => sum + line.lineTotalCp, 0)
  if (!Number.isSafeInteger(subtotalCp) || subtotalCp < 1) {
    throw new TradeError('invalid-args', 'Quote total must be a positive safe integer.')
  }

  return {
    offerId: input.offerId,
    merchantId: input.merchant.merchantId,
    direction: input.direction,
    lines: quoteLines,
    subtotalCp,
    totalCp: subtotalCp,
    priceVersion: input.merchant.priceVersion,
    expiresAt: new Date(input.now.getTime() + expiresInMs).toISOString()
  }
}

export interface ApplyTradeQuoteInput {
  merchant: MerchantState
  pricing: MerchantPricingProfile
  direction: TradeDirection
  quote: TradeQuote
  wallet: Currency
  inventory: readonly Item[]
  transactionId: string
  createdAt: Date
}

export interface AppliedTrade {
  merchant: MerchantState
  wallet: Currency
  inventory: Item[]
  transaction: TradeTransaction
}

function assertSafeMoney(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TradeError('invalid-args', `${name} must be a non-negative safe integer.`)
  }
}

function addPurchasedItems(
  inventory: readonly Item[],
  lines: TradeQuote['lines']
): Item[] {
  const next = inventory.map((item) => ({ ...item }))

  for (const line of lines) {
    const good = findTradeGood(line.itemId)
    if (good === undefined) {
      throw new TradeError('unknown-item', `Unknown trade good: ${line.itemId}.`)
    }

    const existing = next.find((item) => item.id === line.itemId)
    if (existing !== undefined) {
      const quantity = existing.quantity + line.qty
      if (!Number.isSafeInteger(quantity)) {
        throw new TradeError('invalid-args', 'Inventory quantity is outside the safe range.')
      }
      existing.quantity = quantity
      continue
    }

    next.push({
      id: good.id,
      name: good.name,
      type: good.category === 'consumable' ? 'consumable' : 'gear',
      quantity: line.qty,
      equipped: false,
      description: good.description,
      properties: {
        rarity: good.rarity,
        category: good.category,
        priceSource: good.priceSource,
        priceNote: good.priceNote,
        edition: good.edition
      }
    })
  }

  return next
}

function removeSoldItems(
  inventory: readonly Item[],
  lines: TradeQuote['lines']
): Item[] {
  let next = inventory.map((item) => ({ ...item }))

  for (const line of lines) {
    const matching = next.filter((item) => item.id === line.itemId)
    if (matching.some((item) => item.equipped)) {
      throw new TradeError('item-equipped', `Unequip ${line.itemId} before selling it.`)
    }

    const owned = matching.reduce((sum, item) => sum + item.quantity, 0)
    if (owned < line.qty) {
      throw new TradeError(
        'insufficient-quantity',
        `The player does not own ${line.qty} × ${line.itemId}.`
      )
    }

    let remaining = line.qty
    for (const item of matching) {
      if (remaining === 0) break
      const taken = Math.min(item.quantity, remaining)
      item.quantity -= taken
      remaining -= taken
    }

    next = next.filter((item) => item.quantity > 0)
  }

  return next
}

function addStock(merchant: MerchantState, lines: TradeQuote['lines']): void {
  for (const line of lines) {
    const row = merchant.stock.find((entry) => entry.itemId === line.itemId)
    if (row === undefined) {
      merchant.stock.push({ itemId: line.itemId, qty: line.qty })
      continue
    }
    const quantity = row.qty + line.qty
    if (!Number.isSafeInteger(quantity)) {
      throw new TradeError('invalid-args', 'Merchant stock is outside the safe range.')
    }
    row.qty = quantity
  }
}

/**
 * Applies a valid quote to cloned wallet/inventory/merchant state and returns
 * an immutable transaction. Any thrown `TradeError` means the caller must not
 * assign the returned state; this function never mutates its inputs.
 */
export function applyTradeQuote(input: ApplyTradeQuoteInput): AppliedTrade {
  if (!isTradeDirection(input.direction)) {
    throw new TradeError('invalid-args', 'Trade direction must be "buy" or "sell".')
  }
  assertUuidV4(input.transactionId, 'transactionId')
  assertDate(input.createdAt, 'createdAt')
  if (input.quote.merchantId !== input.merchant.merchantId) {
    throw new TradeError('conflict', 'Quote belongs to a different merchant.')
  }
  if (input.quote.direction !== input.direction) {
    throw new TradeError('conflict', 'Quote direction does not match the commit.')
  }
  if (input.quote.priceVersion !== input.merchant.priceVersion) {
    throw new TradeError('stale-quote', 'The quote price version is stale.')
  }
  assertLineTotals(input.quote.lines, input.quote.subtotalCp, input.quote.totalCp)

  const walletBefore: Currency = { ...input.wallet }
  const walletCp = currencyToCp(walletBefore)
  const merchantGoldBefore = input.merchant.goldCp
  const totalCp = input.quote.totalCp
  assertSafeMoney(totalCp, 'Quote total')

  const nextMerchant: MerchantState = {
    ...input.merchant,
    stock: input.merchant.stock.map((line) => ({ ...line })),
    haggle: input.merchant.haggle === null ? null : { ...input.merchant.haggle }
  }

  let nextWallet: Currency
  let nextInventory: Item[]
  let merchantGoldAfter: number

  if (input.direction === 'buy') {
    if (walletCp < totalCp) {
      throw new TradeError('insufficient-funds', 'The player cannot afford this purchase.')
    }
    nextWallet = currencyFromCp(walletCp - totalCp)

    for (const line of input.quote.lines) {
      const row = nextMerchant.stock.find((entry) => entry.itemId === line.itemId)
      if (row === undefined || row.qty < line.qty) {
        throw new TradeError('out-of-stock', `Not enough stock for ${line.itemId}.`)
      }
      row.qty -= line.qty
    }

    nextInventory = addPurchasedItems(input.inventory, input.quote.lines)
    merchantGoldAfter = merchantGoldBefore + totalCp
    assertSafeMoney(merchantGoldAfter, 'Merchant gold')
  } else {
    if (merchantGoldBefore < totalCp) {
      throw new TradeError(
        'merchant-cannot-afford',
        'The merchant cannot afford this purchase.'
      )
    }
    nextWallet = currencyFromCp(walletCp + totalCp)
    merchantGoldAfter = merchantGoldBefore - totalCp

    for (const line of input.quote.lines) {
      const good = findTradeGood(line.itemId)
      if (good === undefined) {
        throw new TradeError('unknown-item', `Unknown trade good: ${line.itemId}.`)
      }
      if (sellUnitPrice(good, input.merchant, input.pricing) <= 0) {
        throw new TradeError('not-sellable', `The merchant will not buy ${line.itemId}.`)
      }
    }

    nextInventory = removeSoldItems(input.inventory, input.quote.lines)
    addStock(nextMerchant, input.quote.lines)
  }

  nextMerchant.goldCp = merchantGoldAfter
  nextMerchant.updatedAt = input.createdAt.toISOString()

  const transaction: TradeTransaction = {
    id: input.transactionId,
    offerId: input.quote.offerId,
    merchantId: input.quote.merchantId,
    direction: input.direction,
    lines: input.quote.lines.map((line) => ({ ...line })),
    totalCp,
    walletBefore,
    walletAfter: nextWallet,
    merchantGoldBefore,
    merchantGoldAfter,
    haggle: nextMerchant.haggle === null ? null : { ...nextMerchant.haggle },
    priceVersion: input.quote.priceVersion,
    createdAt: input.createdAt.toISOString()
  }

  return {
    merchant: nextMerchant,
    wallet: nextWallet,
    inventory: nextInventory,
    transaction
  }
}
