/**
 * Seed catalogue for the "Лавка странника" trade window from the UI reference.
 *
 * Prices are stored in copper pieces because the engine owns currency and all
 * trade arithmetic. The AI may describe the shop and suggest goods, but it never
 * sets a final price: it can only reference these ids (and, in the P1 haggling
 * flow, request a constrained merchant-wide price multiplier) and let the host
 * compute totals.
 */

export type TradeGoodCategory = 'consumable' | 'equipment'

export type TradeGoodIconId =
  | 'potion-of-healing'
  | 'scroll-of-protection'
  | 'antitoxin'
  | 'torch'
  | 'hempen-rope'
  | 'explorers-pack'

/** Where the base price comes from. Never label a homebrew price as SRD/PHB. */
export type TradePriceSource = 'SRD 5.1' | 'PHB' | 'DMG' | 'homebrew'

export type TradeGoodRarity = 'common' | 'uncommon' | 'rare' | 'very-rare' | 'legendary'

export type MerchantQualityTier = TradeGoodRarity

/** One bundled item inside a pack. */
export interface TradePackEntry {
  /** Display name of the bundled item. */
  name: string
  /** Count; omitted or 1 is a single item. */
  qty?: number
  /** Unit for measured contents, for example `футов` for rope. */
  unit?: string
}

export interface TradeGood {
  id: string
  name: string
  /** Flavour and physical description shown in the item details dialog. */
  description: string
  /** What the item does, in plain language. */
  effect?: string
  /** Action or procedure needed to use the item. */
  usage?: string
  /** PHB weight in pounds; omitted when the source gives no weight. */
  weightLb?: number
  /** Contents of a bundled pack, sold as one unit. */
  contents?: readonly TradePackEntry[]
  /** Unit base price in copper pieces. 1 gp = 100 cp. */
  priceCp: number
  /** Official source for the base price, or `homebrew` with an explanation. */
  priceSource: TradePriceSource
  /** Table/line reference or the reason the price is homebrew. */
  priceNote: string
  edition: '5e-2014'
  category: TradeGoodCategory
  /** Used by the quality-tier stock generator. */
  rarity: TradeGoodRarity
  iconId: TradeGoodIconId
  stock: number
}

export interface MerchantDefinition {
  id: string
  /** Merchant's personal name shown under the shop title. */
  name: string
  shopName: string
  greeting: string
  attitude: number
  goldCp: number
  theftDC: number
  qualityTier: MerchantQualityTier
  /** 0 = generous, 10 = maximally greedy; feeds haggleDC and tier tuning. */
  greed: number
  /** Innate stubbornness modifier, not a DC. haggleDC is derived. */
  haggleResistance: number
  maxDiscount: number
  critDiscount: number
  failurePenalty: number
  markupPct: number
  goods: TradeGood[]
}

export const travelingMerchant: MerchantDefinition = {
  id: 'merchant-mirta',
  name: 'Мирта',
  shopName: 'Лавка странника',
  greeting:
    'Мирта вытирает руки о фартук и кивает на полки. «Для дороги всё найдётся. Спрашивай, не стесняйся — цены честные, пока честен ты».',
  attitude: 1,
  goldCp: 15000,
  theftDC: 15,
  qualityTier: 'rare',
  greed: 5,
  haggleResistance: 2,
  maxDiscount: 20,
  critDiscount: 50,
  failurePenalty: 10,
  markupPct: 0,
  goods: [
    {
      id: 'potion-of-healing',
      name: 'Зелье лечения',
      description:
        'Стеклянный флакон с алой жидкостью, которая слабо светится, если его встряхнуть.',
      effect: 'Восстанавливает 2к4+2 хита.',
      usage: 'Выпить — одно действие. Зелье расходуется полностью.',
      weightLb: 0.5,
      priceCp: 5000,
      priceSource: 'PHB',
      priceNote: 'PHB, Adventuring Gear: Potion of Healing — 50 gp.',
      edition: '5e-2014',
      category: 'consumable',
      rarity: 'common',
      iconId: 'potion-of-healing',
      stock: 5
    },
    {
      id: 'scroll-of-protection',
      name: 'Свиток защиты',
      description:
        'Лист пергамента с оберегающими знаками, нанесёнными серебряными чернилами.',
      effect: 'Окутывает цель защитой на 1 час.',
      usage: 'Прочитать — одно действие. Свиток расходуется при использовании.',
      priceCp: 250000,
      priceSource: 'homebrew',
      priceNote:
        'DMG: rare magic item, rarity band 501–5,000 gp; exact printed price absent. 2,500 gp is a homebrew table convention, not SRD/PHB.',
      edition: '5e-2014',
      category: 'consumable',
      rarity: 'rare',
      iconId: 'scroll-of-protection',
      stock: 2
    },
    {
      id: 'antitoxin',
      name: 'Противоядие',
      description: 'Склянка с горькой настойкой из трав и минералов.',
      effect: 'Даёт сопротивление яду на 1 час.',
      usage: 'Выпить — одно действие. Склянка расходуется полностью.',
      priceCp: 5000,
      priceSource: 'PHB',
      priceNote: 'PHB, Adventuring Gear: Antitoxin — 50 gp.',
      edition: '5e-2014',
      category: 'consumable',
      rarity: 'common',
      iconId: 'antitoxin',
      stock: 3
    },
    {
      id: 'torch',
      name: 'Факел',
      description:
        'Смоляная головка на деревянной рукояти, обёрнутая промасленной тканью.',
      effect: 'Горит 1 час, освещает 20 футов ярко и ещё 20 тускло.',
      usage: 'Зажечь от огня — одно действие. Зажжённый факел занимает руку.',
      weightLb: 1,
      priceCp: 1,
      priceSource: 'PHB',
      priceNote: 'PHB, Adventuring Gear: Torch — 1 cp.',
      edition: '5e-2014',
      category: 'equipment',
      rarity: 'common',
      iconId: 'torch',
      stock: 12
    },
    {
      id: 'hempen-rope',
      name: 'Пеньковая верёвка',
      description: 'Прочная пеньковая верёвка, смотанная в бухту.',
      effect: 'Длина 50 футов, выдерживает до 500 фунтов.',
      usage: 'Вязать узлы, крепить груз или спускаться.',
      weightLb: 10,
      priceCp: 100,
      priceSource: 'PHB',
      priceNote: 'PHB, Adventuring Gear: Hempen Rope (50 ft) — 1 gp.',
      edition: '5e-2014',
      category: 'equipment',
      rarity: 'common',
      iconId: 'hempen-rope',
      stock: 4
    },
    {
      id: 'explorers-pack',
      name: 'Набор путешественника',
      description:
        'Собранный дорожный набор: всё уложено в рюкзак и готово к переходу.',
      effect: 'Закрывает базовые дорожные потребности: ночлег, свет, еду и воду.',
      usage: 'Вещи достаются из рюкзака по одной. Набор продаётся целиком.',
      weightLb: 59,
      contents: [
        { name: 'Рюкзак' },
        { name: 'Спальник' },
        { name: 'Набор посуды' },
        { name: 'Трутница' },
        { name: 'Факелы', qty: 10 },
        { name: 'Пайки', qty: 10 },
        { name: 'Бурдюк' },
        { name: 'Пеньковая верёвка', qty: 50, unit: 'футов' }
      ],
      priceCp: 1000,
      priceSource: 'PHB',
      priceNote: "PHB, Adventuring Gear: Explorer's Pack — 10 gp.",
      edition: '5e-2014',
      category: 'equipment',
      rarity: 'common',
      iconId: 'explorers-pack',
      stock: 2
    }
  ]
}

export function findTradeGood(id: string): TradeGood | undefined {
  return travelingMerchant.goods.find((good) => good.id === id)
}
