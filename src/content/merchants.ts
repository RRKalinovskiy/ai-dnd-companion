import {
  findTradeGood,
  travelingMerchant,
  type MerchantDefinition,
  type TradeGood
} from './tradeGoods'
import {
  merchantTemplates,
  findMerchantTemplate,
  type MerchantTemplate
} from './merchantTemplates'

/**
 * Authored merchant registry. Mirta is the only V0 merchant; she stays defined
 * once in `tradeGoods.ts` (prices/sources are pinned there), so this module is
 * a lookup layer rather than a second copy.
 */

export const authoredMerchants: readonly MerchantDefinition[] = [travelingMerchant]

export const authoredMerchantIds: readonly string[] = authoredMerchants.map(
  (merchant) => merchant.id
)

export function findMerchant(id: string): MerchantDefinition | undefined {
  return authoredMerchants.find((merchant) => merchant.id === id)
}

/** Defensive copy: UI/AI allowlists must not mutate authored goods. */
export function merchantGoods(id: string): TradeGood[] {
  const merchant = findMerchant(id)
  if (merchant === undefined) {
    return []
  }
  return merchant.goods.map((good) => ({ ...good }))
}

export { findMerchantTemplate, merchantTemplates }
export type { MerchantTemplate }
export { findTradeGood }
