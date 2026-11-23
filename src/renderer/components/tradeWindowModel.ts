import {
  findTradeGood,
  type TradeGoodCategory,
  type TradeGoodIconId,
  type TradePackEntry
} from '@content/tradeGoods'
import type { Currency, Item } from '@shared/contracts'
import type {
  ItemRarity,
  QualityTier,
  TradeCartLine,
  TradeDirection,
  TradeSlice
} from '@shared/phase6'

import { pluralRu, createTranslator } from '../../i18n/translator'
import { ru } from '../../i18n/ru'
import type { Locale, TranslationParams } from '../../i18n/types'

/**
 * Pure presentation model for `TradeWindow`.
 *
 * The host owns merchant state, quotes and prices. This module only projects
 * the snapshot slice into rows, validates that the visible quote still matches
 * the local cart, and formats labels/errors. No arithmetic here changes a
 * price or mutates the host snapshot.
 */

/** Minimal translator shape; components pass the active `useI18n().t`. */
export type Translate = (key: string, params?: TranslationParams) => string

const defaultTranslate = createTranslator(ru).t

/**
 * Rarity translation keys. `RARITY_LABELS` keeps its historical name for
 * importers; values are keys resolved through `rarityLabel`.
 */
export const RARITY_LABELS: Readonly<Record<ItemRarity, string>> = {
  common: 'trade.rarity.common',
  uncommon: 'trade.rarity.uncommon',
  rare: 'trade.rarity.rare',
  'very-rare': 'trade.rarity.veryRare',
  legendary: 'trade.rarity.legendary'
}

export const QUALITY_TIER_LABELS: Readonly<Record<QualityTier, string>> = {
  common: 'trade.quality.common',
  uncommon: 'trade.quality.uncommon',
  rare: 'trade.quality.rare',
  'very-rare': 'trade.quality.veryRare',
  legendary: 'trade.quality.legendary'
}

export const TRADE_DIRECTION_LABELS: Readonly<Record<TradeDirection, string>> = {
  buy: 'trade.direction.buy',
  sell: 'trade.direction.sell'
}

export const TRADE_CATEGORY_LABELS: Readonly<
  Record<TradeGoodCategory | 'all', string>
> = {
  all: 'trade.category.all',
  consumable: 'trade.category.consumable',
  equipment: 'trade.category.equipment'
}

export function rarityLabel(
  rarity: ItemRarity,
  t: Translate = defaultTranslate
): string {
  return t(RARITY_LABELS[rarity])
}

export function qualityTierLabel(
  tier: QualityTier,
  t: Translate = defaultTranslate
): string {
  return t(QUALITY_TIER_LABELS[tier])
}

export function tradeDirectionLabel(
  direction: TradeDirection,
  t: Translate = defaultTranslate
): string {
  return t(TRADE_DIRECTION_LABELS[direction])
}

export function tradeCategoryLabel(
  category: TradeGoodCategory | 'all',
  t: Translate = defaultTranslate
): string {
  return t(TRADE_CATEGORY_LABELS[category])
}

export type TradeCategoryFilter = TradeGoodCategory | 'all'

export interface TradeRow {
  itemId: string
  name: string
  description: string
  rarity: ItemRarity
  category: TradeGoodCategory
  iconId: TradeGoodIconId | null
  /** Quantity the player can add from this row. */
  available: number
  unitPriceCp: number
  /** False renders the row disabled with `reason`. */
  selectable: boolean
  reason?: string
}

/** Display row for one bundled pack item. */
export interface TradePackEntryView {
  name: string
  /** `10 шт.` or `50 футов`; null when the entry is a single item. */
  amount: string | null
}

/** Content-backed body of the item description dialog. */
export interface TradeItemDetails {
  itemId: string
  description: string
  effect: string | null
  usage: string | null
  /** Formatted weight, or null when the catalogue does not record one. */
  weightLabel: string | null
  contents: TradePackEntryView[]
}

/** Buyable rows come straight from the host stock read model. */
export function buildBuyRows(
  slice: TradeSlice,
  t: Translate = defaultTranslate
): TradeRow[] {
  return slice.merchant.stock.map((line) => {
    const good = findTradeGood(line.itemId)
    return {
      itemId: line.itemId,
      name: good?.name ?? line.itemId,
      description: good?.description ?? t('trade.noDescription'),
      rarity: good?.rarity ?? 'common',
      category: good?.category ?? 'equipment',
      iconId: good?.iconId ?? null,
      available: line.qty,
      unitPriceCp: line.buyUnitCp,
      selectable: line.qty > 0,
      ...(line.qty > 0 ? {} : { reason: t('trade.soldOut') })
    }
  })
}

/**
 * Sellable rows aggregate every inventory stack by item id. Unknown catalogue
 * items and items without a host sell price are omitted: the merchant would
 * reject them anyway (`unknown-item` / `not-sellable`).
 */
export function buildSellRows(
  slice: TradeSlice,
  inventory: readonly Item[],
  t: Translate = defaultTranslate
): TradeRow[] {
  const owned = new Map<string, { qty: number; equipped: boolean }>()
  for (const item of inventory) {
    if (item.quantity <= 0) continue
    const current = owned.get(item.id) ?? { qty: 0, equipped: false }
    owned.set(item.id, {
      qty: current.qty + item.quantity,
      equipped: current.equipped || item.equipped
    })
  }

  const rows: TradeRow[] = []
  for (const [itemId, entry] of owned) {
    const good = findTradeGood(itemId)
    const price = slice.merchant.stock.find((line) => line.itemId === itemId)
    if (good === undefined || price === undefined) {
      continue
    }

    const sellable = !entry.equipped && price.sellUnitCp > 0
    rows.push({
      itemId,
      name: good.name,
      description: good.description,
      rarity: good.rarity,
      category: good.category,
      iconId: good.iconId,
      available: entry.qty,
      unitPriceCp: price.sellUnitCp,
      selectable: sellable,
      ...(entry.equipped
        ? { reason: t('trade.unequipFirst') }
        : price.sellUnitCp > 0
          ? {}
          : { reason: t('trade.notSellable') })
    })
  }

  return rows
}

/** Card/modal stock label; sold-out rows keep the host-provided reason. */
export function describeTradeAvailability(
  row: TradeRow,
  direction: TradeDirection,
  t: Translate = defaultTranslate
): string {
  if (!row.selectable) {
    return (
      row.reason ??
      (direction === 'buy' ? t('trade.soldOut') : t('trade.unavailableSell'))
    )
  }
  return direction === 'buy'
    ? t('trade.availableCount', { count: row.available })
    : t('trade.ownedCount', { count: row.available })
}

/**
 * Pound label. Fractional weights always take the RU partitive form; English
 * uses the neutral `lb` unit and a dot decimal separator.
 */
export function formatWeightLb(
  weightLb: number | null | undefined,
  t: Translate = defaultTranslate,
  locale: Locale = 'ru'
): string | null {
  if (
    weightLb === null ||
    weightLb === undefined ||
    !Number.isFinite(weightLb) ||
    weightLb < 0
  ) {
    return null
  }
  const rounded = Math.round(weightLb * 10) / 10
  const label = Number.isInteger(rounded)
    ? String(rounded)
    : locale === 'ru'
      ? rounded.toFixed(1).replace('.', ',')
      : rounded.toFixed(1)
  if (!Number.isInteger(rounded)) {
    return `${label} ${t('trade.weight.few')}`
  }
  if (locale !== 'ru') {
    return `${label} ${t('trade.weight.other')}`
  }
  const word = pluralRu(
    rounded,
    t('trade.weight.one'),
    t('trade.weight.few'),
    t('trade.weight.many')
  )
  return `${label} ${word}`
}

function formatPackEntry(
  entry: TradePackEntry,
  t: Translate = defaultTranslate
): TradePackEntryView {
  const qty = entry.qty
  if (qty === undefined || qty <= 1) {
    return { name: entry.name, amount: null }
  }
  return {
    name: entry.name,
    amount:
      entry.unit === undefined
        ? t('trade.pieces', { count: qty })
        : `${qty} ${entry.unit}`
  }
}

/** Pack composition for the details dialog; non-pack and unknown ids are empty. */
export function packContents(
  itemId: string,
  t: Translate = defaultTranslate
): TradePackEntryView[] {
  const good = findTradeGood(itemId)
  if (good?.contents === undefined) {
    return []
  }
  return good.contents.map((entry) => formatPackEntry(entry, t))
}

/**
 * Projects the content catalogue into the dialog body. The row supplies the
 * fallback name/description so an unrecognised host stock id still opens.
 */
export function tradeItemDetails(
  row: TradeRow,
  t: Translate = defaultTranslate,
  locale: Locale = 'ru'
): TradeItemDetails {
  const good = findTradeGood(row.itemId)
  return {
    itemId: row.itemId,
    description: row.description,
    effect: good?.effect ?? null,
    usage: good?.usage ?? null,
    weightLabel: formatWeightLb(good?.weightLb, t, locale),
    contents: packContents(row.itemId, t)
  }
}

export function filterTradeRows(
  rows: readonly TradeRow[],
  query: string,
  category: TradeCategoryFilter
): TradeRow[] {
  const needle = query.trim().toLocaleLowerCase('ru')
  return rows.filter((row) => {
    if (category !== 'all' && row.category !== category) {
      return false
    }
    if (needle.length === 0) {
      return true
    }
    return (
      row.name.toLocaleLowerCase('ru').includes(needle) ||
      row.description.toLocaleLowerCase('ru').includes(needle) ||
      row.itemId.toLocaleLowerCase('ru').includes(needle)
    )
  })
}

export function cartQty(cart: readonly TradeCartLine[], itemId: string): number {
  return cart.find((line) => line.itemId === itemId)?.qty ?? 0
}

export function addCartLine(
  cart: readonly TradeCartLine[],
  itemId: string,
  available: number
): TradeCartLine[] {
  if (!Number.isInteger(available) || available < 1) {
    return [...cart]
  }
  const current = cartQty(cart, itemId)
  if (current >= Math.min(99, available)) {
    return [...cart]
  }
  if (current === 0) {
    return [...cart, { itemId, qty: 1 }]
  }
  return cart.map((line) =>
    line.itemId === itemId ? { ...line, qty: line.qty + 1 } : line
  )
}

export function changeCartQty(
  cart: readonly TradeCartLine[],
  itemId: string,
  delta: number,
  available: number
): TradeCartLine[] {
  const current = cartQty(cart, itemId)
  if (current === 0) {
    return [...cart]
  }
  const max = Math.max(0, Math.min(99, available))
  const next = Math.max(0, Math.min(max, current + delta))
  if (next === 0) {
    return cart.filter((line) => line.itemId !== itemId)
  }
  if (next === current) {
    return [...cart]
  }
  return cart.map((line) => (line.itemId === itemId ? { ...line, qty: next } : line))
}

export function removeCartLine(
  cart: readonly TradeCartLine[],
  itemId: string
): TradeCartLine[] {
  return cart.filter((line) => line.itemId !== itemId)
}

export function cartTotalCp(
  slice: TradeSlice,
  direction: TradeDirection,
  cart: readonly TradeCartLine[]
): number {
  let total = 0
  for (const line of cart) {
    const stock = slice.merchant.stock.find((row) => row.itemId === line.itemId)
    if (stock === undefined) continue
    total += (direction === 'buy' ? stock.buyUnitCp : stock.sellUnitCp) * line.qty
  }
  return total
}

/**
 * True when the host quote matches the current cart, direction, merchant and
 * price version and has not expired. This gates the commit button.
 */
export function quoteMatchesCart(
  slice: TradeSlice,
  direction: TradeDirection,
  cart: readonly TradeCartLine[],
  now: number = Date.now()
): boolean {
  const quote = slice.quote
  if (quote === null || cart.length === 0) {
    return false
  }
  if (
    quote.direction !== direction ||
    quote.merchantId !== slice.merchant.merchantId ||
    quote.priceVersion !== slice.merchant.priceVersion
  ) {
    return false
  }
  if (Date.parse(quote.expiresAt) <= now) {
    return false
  }
  if (quote.lines.length !== cart.length) {
    return false
  }
  const qtyByItem = new Map(cart.map((line) => [line.itemId, line.qty]))
  return quote.lines.every((line) => qtyByItem.get(line.itemId) === line.qty)
}

/** D&D copper display. Prices are integers, so no float formatting is needed. */
export function formatCp(
  value: number,
  t: Translate = defaultTranslate
): string {
  const cp = Math.max(0, Math.trunc(value))
  if (cp === 0) {
    return t('trade.money.cp', { value: 0 })
  }
  const gold = Math.floor(cp / 100)
  const copper = cp % 100
  if (gold === 0) {
    return t('trade.money.cp', { value: copper })
  }
  if (copper === 0) {
    return t('trade.money.gp', { value: gold })
  }
  return t('trade.money.gpCp', { gold, copper })
}

export function walletToCp(wallet: Currency): number {
  return (
    wallet.cp + wallet.sp * 10 + wallet.ep * 50 + wallet.gp * 100 + wallet.pp * 1000
  )
}

export function formatWallet(
  wallet: Currency,
  t: Translate = defaultTranslate
): string {
  return formatCp(walletToCp(wallet), t)
}

export type TradeErrorKind = 'stale' | 'error'

export interface TradeErrorNotice {
  kind: TradeErrorKind
  text: string
}

const TRADE_ERROR_KEYS: Readonly<Record<string, string>> = {
  'stale-quote': 'trade.error.staleQuote',
  'offer-expired': 'trade.error.offerExpired',
  'out-of-stock': 'trade.error.outOfStock',
  'insufficient-quantity': 'trade.error.insufficientQuantity',
  'insufficient-funds': 'trade.error.insufficientFunds',
  'merchant-cannot-afford': 'trade.error.merchantCannotAfford',
  'item-equipped': 'trade.error.itemEquipped',
  'not-sellable': 'trade.error.notSellable',
  'unknown-item': 'trade.error.unknownItem',
  conflict: 'trade.error.conflict',
  'invalid-args': 'trade.error.invalidArgs',
  'invalid-quantity': 'trade.error.invalidQuantity',
  'too-many-lines': 'trade.error.tooManyLines',
  'unknown-merchant': 'trade.error.unknownMerchant',
  'haggle-used': 'trade.error.haggleUsed',
  'haggle-unavailable': 'trade.error.haggleUnavailable'
}

/**
 * Main prefixes a rejected trade intent with `trade.<op>: <code>: <message>`.
 * The window maps the stable code to Russian copy instead of showing host
 * English text verbatim.
 */
export function describeTradeError(
  message: string | null,
  t: Translate = defaultTranslate
): TradeErrorNotice | null {
  if (message === null || message.trim().length === 0) {
    return null
  }
  const match = /trade\.(?:open|quote|commit|close):\s*([a-z-]+):\s*(.*)$/i.exec(
    message.trim()
  )
  if (match === null) {
    return { kind: 'error', text: message.trim() }
  }
  const code = match[1] ?? ''
  const key = TRADE_ERROR_KEYS[code]
  const text = key === undefined ? (match[2]?.trim() || message.trim()) : t(key)
  return { kind: code === 'stale-quote' || code === 'offer-expired' ? 'stale' : 'error', text }
}

export function createOfferId(): string {
  const cryptoApi = (
    globalThis as unknown as { crypto?: { randomUUID?: () => string } }
  ).crypto
  if (cryptoApi !== undefined && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID()
  }

  // RFC 4122 v4 fallback for browser test harnesses without Web Crypto.
  const hex = '0123456789abcdef'
  let value = ''
  for (let index = 0; index < 36; index += 1) {
    if (index === 8 || index === 13 || index === 18 || index === 23) {
      value += '-'
    } else if (index === 14) {
      value += '4'
    } else if (index === 19) {
      value += hex[(Math.floor(Math.random() * 4) + 8) & 0xf]
    } else {
      value += hex[Math.floor(Math.random() * 16)]
    }
  }
  return value
}
