import type { Item } from '../shared/contracts'

/**
 * Mundane adventuring gear used by Phase 6 starting loadouts.
 *
 * Scope is deliberately small: clothes, packs, focuses, tools, consumables
 * and the 0-gp necessities a pauper caster needs to use class features.
 * There are no magic items, potions or scrolls here; `scroll-of-pedigree` is
 * the only 0-gp flavour item and has no mechanics.
 *
 * Prices/weights are official PHB values (1 gp = 100 cp, 1 lb = 1 lb). Tier
 * composition is homebrew and lives in `loadouts.ts`; these item stats must
 * never be labelled as homebrew.
 */

export type ItemStatSource = 'SRD 5.1' | 'PHB'

export interface ItemStat {
  costCp: number
  weightLb: number
  costSource: ItemStatSource
  weightSource: ItemStatSource
}

const PHB = 'PHB' as const

interface GearSeed {
  id: string
  name: string
  type: string
  description: string
  costCp: number
  weightLb: number
  essential?: boolean
}

function gear(seed: GearSeed): Item {
  return {
    id: seed.id,
    name: seed.name,
    type: seed.type,
    quantity: 1,
    equipped: false,
    description: seed.description,
    properties: {
      costCp: seed.costCp,
      weightLb: seed.weightLb,
      costSource: PHB,
      weightSource: PHB,
      equippable: false,
      ...(seed.essential === true
        ? {
            startingEssential: true,
            sellPriceCp: 0
          }
        : {})
    }
  }
}

const gearSeeds: readonly GearSeed[] = [
  {
    id: 'clothes-common',
    name: 'Common clothes',
    type: 'clothing',
    description: 'Простая одежда горожанина или крестьянина.',
    costCp: 50,
    weightLb: 3
  },
  {
    id: 'clothes-traveler',
    name: "Traveler's clothes",
    type: 'clothing',
    description: 'Дорожная одежда: плащ, сапоги и крепкая ткань.',
    costCp: 200,
    weightLb: 4
  },
  {
    id: 'clothes-fine',
    name: 'Fine clothes',
    type: 'clothing',
    description: 'Дорогая одежда для приёмов и светских сцен.',
    costCp: 1500,
    weightLb: 6
  },
  {
    id: 'belt-pouch',
    name: 'Belt pouch',
    type: 'container',
    description: 'Поясной кошель для монет и мелочей.',
    costCp: 50,
    weightLb: 1
  },
  {
    id: 'waterskin',
    name: 'Waterskin',
    type: 'container',
    description: 'Кожаный бурдюк с водой.',
    costCp: 20,
    weightLb: 5
  },
  {
    id: 'rations',
    name: 'Rations (1 day)',
    type: 'consumable',
    description: 'Сухой паёк на один день.',
    costCp: 50,
    weightLb: 2
  },
  {
    id: 'tinderbox',
    name: 'Tinderbox',
    type: 'tool',
    description: 'Трут, кремень и огниво.',
    costCp: 50,
    weightLb: 1
  },
  {
    id: 'torch',
    name: 'Torch',
    type: 'gear',
    description: 'Горит один час, освещает 20 футов ярко и ещё 20 тускло.',
    costCp: 1,
    weightLb: 1
  },
  {
    id: 'backpack',
    name: 'Backpack',
    type: 'container',
    description: 'Кожаный рюкзак с завязками.',
    costCp: 200,
    weightLb: 5
  },
  {
    id: 'explorers-pack',
    name: "Explorer's pack",
    type: 'pack',
    description:
      'Рюкзак, спальник, набор посуды, трутница, 10 факелов, 10 пайков, бурдюк и 50 футов верёвки.',
    costCp: 1000,
    weightLb: 59
  },
  {
    id: 'dungeoneers-pack',
    name: "Dungeoneer's pack",
    type: 'pack',
    description:
      'Рюкзак, лом, молоток, 10 кольев, трутница, 10 факелов, 10 пайков, бурдюк и 50 футов верёвки.',
    costCp: 1200,
    weightLb: 61.5
  },
  {
    id: 'burglars-pack',
    name: "Burglar's pack",
    type: 'pack',
    description:
      'Рюкзак, 1 000 шариков, 10 футов лески, колокольчик, 5 свечей, лом, молоток, 10 кольев, фонарь, 2 фляги масла, 5 пайков, трутница, бурдюк и 50 футов верёвки.',
    costCp: 1600,
    weightLb: 46.5
  },
  {
    id: 'priests-pack',
    name: "Priest's pack",
    type: 'pack',
    description:
      'Рюкзак, одеяло, 10 свечей, трутница, ящик для пожертвований, 2 блока ладана, облачение, 2 дня пайков и бурдюк.',
    costCp: 1900,
    weightLb: 24
  },
  {
    id: 'scholars-pack',
    name: "Scholar's pack",
    type: 'pack',
    description:
      'Рюкзак, книга знаний, чернила и перо, 10 листов пергамента, мешочек песка, маленький нож и 2 дня пайков.',
    costCp: 4000,
    weightLb: 22
  },
  {
    id: 'entertainers-pack',
    name: "Entertainer's pack",
    type: 'pack',
    description:
      'Рюкзак, спальник, 2 костюма, 5 свечей, бурдюк и 5 дней пайков.',
    costCp: 2500,
    weightLb: 38
  },
  {
    id: 'spellbook',
    name: 'Spellbook',
    type: 'book',
    description: 'Книга заклинаний волшебника на 100 страниц.',
    costCp: 5000,
    weightLb: 3
  },
  {
    id: 'component-pouch',
    name: 'Component pouch',
    type: 'focus',
    description: 'Мешочек с материальными компонентами заклинаний.',
    costCp: 2500,
    weightLb: 2
  },
  {
    id: 'arcane-focus',
    name: 'Arcane focus',
    type: 'focus',
    description: 'Кристалл, жезл или иной предмет для арканных заклинаний.',
    costCp: 1000,
    weightLb: 2
  },
  {
    id: 'druidic-focus',
    name: 'Druidic focus',
    type: 'focus',
    description: 'Омела, деревянный посох или иной природный фокус.',
    costCp: 100,
    weightLb: 1
  },
  {
    id: 'holy-symbol',
    name: 'Holy symbol',
    type: 'focus',
    description: 'Символ веры, используемый как фокус жреца или паладина.',
    costCp: 500,
    weightLb: 1
  },
  {
    id: 'thieves-tools',
    name: "Thieves' tools",
    type: 'tool',
    description: 'Отмычки, пилочки и щуп в кожаном чехле.',
    costCp: 2500,
    weightLb: 1
  },
  {
    id: 'lute',
    name: 'Lute',
    type: 'tool',
    description: 'Струнный инструмент барда.',
    costCp: 3500,
    weightLb: 2
  },
  {
    id: 'healers-kit',
    name: "Healer's kit",
    type: 'tool',
    description: '10 зарядов для стабилизации умирающего без проверки Медицины.',
    costCp: 500,
    weightLb: 3
  },
  {
    id: 'oil-flask',
    name: 'Oil flask',
    type: 'consumable',
    description: 'Фляга масла: лампа, светильник или зажигательная смесь.',
    costCp: 10,
    weightLb: 1
  },
  {
    id: 'arrows',
    name: 'Arrows (20)',
    type: 'ammunition',
    description: 'Двадцать стрел для лука.',
    costCp: 5,
    weightLb: 0.05
  },
  {
    id: 'signet-ring',
    name: 'Signet ring',
    type: 'ring',
    description: 'Перстень-печатка с гербом рода.',
    costCp: 500,
    weightLb: 0
  },
  {
    id: 'scroll-of-pedigree',
    name: 'Scroll of pedigree',
    type: 'misc',
    description: 'Флейвор-свиток родословной без механики и цены.',
    costCp: 0,
    weightLb: 0
  },
  {
    id: 'flute-bone',
    name: 'Bone flute',
    type: 'focus',
    description: 'Потрёпанная костяная флейта — музыкальный инструмент и фокус барда.',
    costCp: 0,
    weightLb: 1,
    essential: true
  },
  {
    id: 'holy-symbol-wooden',
    name: 'Wooden holy symbol',
    type: 'focus',
    description: 'Самодельный деревянный символ веры, фокус жреца или паладина.',
    costCp: 0,
    weightLb: 1,
    essential: true
  },
  {
    id: 'druidic-focus-sprig',
    name: 'Sprig of mistletoe',
    type: 'focus',
    description: 'Прутик омелы, фокус друида.',
    costCp: 0,
    weightLb: 0,
    essential: true
  },
  {
    id: 'component-pouch-worn',
    name: 'Worn component pouch',
    type: 'focus',
    description: 'Потрёпанный мешочек компонентов, фокус следопыта.',
    costCp: 0,
    weightLb: 1,
    essential: true
  },
  {
    id: 'arcane-focus-improvised',
    name: 'Improvised arcane focus',
    type: 'focus',
    description: 'Самодельный фокус чародея или колдуна.',
    costCp: 0,
    weightLb: 1,
    essential: true
  },
  {
    id: 'spellbook-worn',
    name: 'Worn spellbook',
    type: 'book',
    description: 'Потрёпанная книга заклинаний волшебника; не продаётся.',
    costCp: 0,
    weightLb: 3,
    essential: true
  }
]

export const adventuringGearCatalog: Item[] = gearSeeds.map(gear)

const adventuringGearById = new Map<string, Item>(
  adventuringGearCatalog.map((item) => [item.id, item] as const)
)

export function findAdventuringGear(id: string): Item | undefined {
  return adventuringGearById.get(id)
}

function srd(
  costCp: number,
  weightLb: number
): ItemStat {
  return {
    costCp,
    weightLb,
    costSource: 'SRD 5.1',
    weightSource: 'SRD 5.1'
  }
}

/**
 * Official prices/weights for the normalized SRD armor and weapons.
 *
 * `armor.normalized.json` intentionally contains only combat rules and the
 * weapon file is likewise lean. Phase 6 needs cost/weight for audits and the
 * builder summary, so this table covers the whole catalog without mutating
 * the existing JSON (the equipment catalog tests pin it byte-for-byte).
 * When the S1 normalizer lands and writes `costCp`/`weightLb` into the item
 * properties, `itemStatsFor` prefers those values and this table becomes a
 * fallback only.
 */
export const srdEquipmentStats: Readonly<Record<string, ItemStat>> = {
  breastplate: srd(40000, 20),
  'chain-mail': srd(7500, 55),
  'chain-shirt': srd(5000, 20),
  'draconic-resilience': srd(0, 0),
  'half-plate': srd(75000, 40),
  hide: srd(1000, 12),
  leather: srd(1000, 10),
  'mage-armor': srd(0, 0),
  padded: srd(500, 8),
  plate: srd(150000, 65),
  'ring-mail': srd(3000, 40),
  'scale-mail': srd(5000, 45),
  shield: srd(1000, 6),
  splint: srd(20000, 60),
  'studded-leather': srd(4500, 13),
  unarmored: srd(0, 0),
  'unarmored-defense-barbarian': srd(0, 0),
  'unarmored-defense-monk': srd(0, 0),
  battleaxe: srd(1000, 4),
  blowgun: srd(1000, 1),
  club: srd(10, 2),
  'crossbow-hand': srd(7500, 3),
  'crossbow-heavy': srd(5000, 18),
  'crossbow-light': srd(2500, 5),
  dagger: srd(200, 1),
  dart: srd(5, 1),
  flail: srd(1000, 2),
  glaive: srd(2000, 6),
  greataxe: srd(3000, 7),
  greatclub: srd(20, 10),
  greatsword: srd(5000, 6),
  halberd: srd(2000, 6),
  handaxe: srd(500, 2),
  javelin: srd(50, 2),
  lance: srd(1000, 6),
  'light-hammer': srd(200, 2),
  longbow: srd(5000, 2),
  longsword: srd(1500, 3),
  mace: srd(500, 4),
  maul: srd(1000, 10),
  morningstar: srd(1500, 4),
  net: srd(100, 3),
  pike: srd(500, 18),
  quarterstaff: srd(20, 4),
  rapier: srd(2500, 2),
  scimitar: srd(2500, 3),
  shortbow: srd(2500, 2),
  shortsword: srd(1000, 2),
  sickle: srd(100, 2),
  sling: srd(10, 0),
  spear: srd(100, 3),
  trident: srd(500, 4),
  'war-pick': srd(500, 2),
  warhammer: srd(1500, 2),
  whip: srd(200, 3)
}

/**
 * Stats for any loadout item: the gear catalog first, then the SRD fallback
 * table. Item properties written by a future normalizer win, so this helper
 * never shadows fresher content.
 */
export function itemStatsFor(
  itemId: string,
  item?: Item
): ItemStat | undefined {
  const source = item ?? findAdventuringGear(itemId)
  const readNumber = (key: string): number | undefined => {
    const value = source?.properties[key]
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined
  }

  const costCp = readNumber('costCp')
  const weightLb = readNumber('weightLb')
  const fallback = srdEquipmentStats[itemId]

  if (costCp !== undefined && weightLb !== undefined) {
    return {
      costCp,
      weightLb,
      costSource:
        typeof source?.properties.costSource === 'string'
          ? (source.properties.costSource as ItemStatSource)
          : (fallback?.costSource ?? 'PHB'),
      weightSource:
        typeof source?.properties.weightSource === 'string'
          ? (source.properties.weightSource as ItemStatSource)
          : (fallback?.weightSource ?? 'PHB')
    }
  }

  if (fallback !== undefined) {
    return {
      costCp: costCp ?? fallback.costCp,
      weightLb: weightLb ?? fallback.weightLb,
      costSource: fallback.costSource,
      weightSource: fallback.weightSource
    }
  }

  if (costCp !== undefined || weightLb !== undefined) {
    return {
      costCp: costCp ?? 0,
      weightLb: weightLb ?? 0,
      costSource: 'PHB',
      weightSource: 'PHB'
    }
  }

  return undefined
}
