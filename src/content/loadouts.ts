import type { LoadoutTier } from '../shared/loadouts'
import { LOADOUT_TIER_ORDER } from '../shared/loadouts'

/**
 * Phase 6 starting loadouts (V0).
 *
 * Five wealth tiers × twelve SRD classes. The tier replaces the class kit,
 * class gold and background gold completely; it never stacks with a manual
 * `equipmentIds` list. `source: 'homebrew'` applies to the tier composition;
 * item prices/weights come from SRD 5.1 / PHB (see `adventuringGear.ts`).
 *
 * Hard invariants enforced by content tests:
 * - no magic items, potions or scrolls (the 0-gp pedigree scroll is flavour);
 * - no plate, half-plate, breastplate, splint or ring mail;
 * - every item is legal for the class (proficiency, monk/no armor, druid/no
 *   metal, wizard spellbook, ranger component pouch, cleric/paladin symbol);
 * - deterministic order (class kit first, then common items), merged by id.
 */

export type LoadoutEquipHint = 'worn' | 'primary' | 'off' | 'backpack' | 'auto'

export interface LoadoutItem {
  itemId: string
  quantity: number
  /** Resolver hint only; `equipStartingKit` remains the final sanitizer. */
  equip?: LoadoutEquipHint
  /** Only 0-gp pauper focuses/books; never weapons or armor. */
  essential?: boolean
}

export type LoadoutDifficulty = 'hard' | 'normal' | 'easy'

export interface LoadoutDefinition {
  id: string
  version: 1
  tier: LoadoutTier
  label: string
  summary: string
  difficulty: LoadoutDifficulty
  ruleset: '5e-2014'
  source: 'homebrew'
  currencyCp: number
  commonItems: readonly LoadoutItem[]
  classKits: Readonly<Record<string, readonly LoadoutItem[]>>
  recommendedClasses: readonly string[]
  recommendedBackgrounds: readonly string[]
  warnings: readonly string[]
}

export const SRD_CLASS_IDS = [
  'barbarian',
  'bard',
  'cleric',
  'druid',
  'fighter',
  'monk',
  'paladin',
  'ranger',
  'rogue',
  'sorcerer',
  'warlock',
  'wizard'
] as const

export type SrdClassId = (typeof SRD_CLASS_IDS)[number]

function line(itemId: string, quantity = 1, equip?: LoadoutEquipHint): LoadoutItem {
  return {
    itemId,
    quantity,
    ...(equip !== undefined ? { equip } : {})
  }
}

function essential(itemId: string): LoadoutItem {
  return { itemId, quantity: 1, essential: true, equip: 'backpack' }
}

/** 0-gp class necessities for the pauper tier (starting-loadouts §2.5). */
export const PAUPER_ESSENTIALS: Readonly<Record<SrdClassId, readonly LoadoutItem[]>> = {
  barbarian: [],
  bard: [essential('flute-bone')],
  cleric: [essential('holy-symbol-wooden')],
  druid: [essential('druidic-focus-sprig')],
  fighter: [],
  monk: [],
  paladin: [essential('holy-symbol-wooden')],
  ranger: [essential('component-pouch-worn')],
  rogue: [],
  sorcerer: [essential('arcane-focus-improvised')],
  warlock: [essential('arcane-focus-improvised')],
  wizard: [essential('spellbook-worn'), essential('arcane-focus-improvised')]
}

/** `commoner` kits (starting-loadouts §2.3, "простой кит"). */
export const SIMPLE_CLASS_KITS: Readonly<Record<SrdClassId, readonly LoadoutItem[]>> = {
  barbarian: [line('hide', 1, 'worn'), line('shield', 1, 'off'), line('handaxe', 1, 'primary')],
  bard: [line('leather', 1, 'worn'), line('dagger', 1, 'primary'), line('lute', 1, 'backpack')],
  cleric: [
    line('leather', 1, 'worn'),
    line('shield', 1, 'off'),
    line('mace', 1, 'primary'),
    line('holy-symbol', 1, 'backpack')
  ],
  druid: [
    line('leather', 1, 'worn'),
    line('shield', 1, 'off'),
    line('quarterstaff', 1, 'primary'),
    line('druidic-focus', 1, 'backpack')
  ],
  fighter: [line('leather', 1, 'worn'), line('shield', 1, 'off'), line('mace', 1, 'primary')],
  monk: [line('quarterstaff', 1, 'primary')],
  paladin: [
    line('leather', 1, 'worn'),
    line('shield', 1, 'off'),
    line('mace', 1, 'primary'),
    line('holy-symbol', 1, 'backpack')
  ],
  ranger: [
    line('leather', 1, 'worn'),
    line('shortbow', 1, 'primary'),
    line('arrows', 20, 'backpack'),
    line('dagger', 1, 'backpack'),
    line('component-pouch', 1, 'backpack')
  ],
  rogue: [
    line('leather', 1, 'worn'),
    line('dagger', 1, 'primary'),
    line('shortsword', 1, 'off'),
    line('thieves-tools', 1, 'backpack')
  ],
  sorcerer: [line('dagger', 1, 'primary'), line('arcane-focus', 1, 'backpack')],
  warlock: [
    line('leather', 1, 'worn'),
    line('dagger', 1, 'primary'),
    line('arcane-focus', 1, 'backpack')
  ],
  wizard: [
    line('dagger', 1, 'primary'),
    line('spellbook', 1, 'backpack'),
    line('arcane-focus', 1, 'backpack')
  ]
}

/** `adventurer`+ kits (starting-loadouts §2.3, "полный кит"). */
export const FULL_CLASS_KITS: Readonly<Record<SrdClassId, readonly LoadoutItem[]>> = {
  barbarian: [
    line('greataxe', 1, 'primary'),
    line('handaxe', 2, 'backpack'),
    line('javelin', 4, 'backpack'),
    line('explorers-pack', 1, 'backpack')
  ],
  bard: [
    line('leather', 1, 'worn'),
    line('rapier', 1, 'primary'),
    line('dagger', 1, 'off'),
    line('lute', 1, 'backpack'),
    line('entertainers-pack', 1, 'backpack')
  ],
  cleric: [
    line('scale-mail', 1, 'worn'),
    line('shield', 1, 'off'),
    line('mace', 1, 'primary'),
    line('holy-symbol', 1, 'backpack'),
    line('priests-pack', 1, 'backpack')
  ],
  druid: [
    line('leather', 1, 'worn'),
    line('shield', 1, 'off'),
    line('scimitar', 1, 'primary'),
    line('druidic-focus', 1, 'backpack'),
    line('explorers-pack', 1, 'backpack')
  ],
  fighter: [
    line('chain-mail', 1, 'worn'),
    line('shield', 1, 'off'),
    line('longsword', 1, 'primary'),
    line('handaxe', 2, 'backpack'),
    line('dungeoneers-pack', 1, 'backpack')
  ],
  monk: [
    line('quarterstaff', 1, 'primary'),
    line('shortsword', 1, 'off'),
    line('explorers-pack', 1, 'backpack')
  ],
  paladin: [
    line('chain-mail', 1, 'worn'),
    line('shield', 1, 'off'),
    line('longsword', 1, 'primary'),
    line('javelin', 5, 'backpack'),
    line('holy-symbol', 1, 'backpack'),
    line('priests-pack', 1, 'backpack')
  ],
  ranger: [
    line('leather', 1, 'worn'),
    // Longbow goes before the shortsword: `equipStartingKit` equips the first
    // legal weapon, and a two-handed bow must win over the backup blade.
    line('longbow', 1, 'primary'),
    line('shortsword', 1, 'backpack'),
    line('arrows', 20, 'backpack'),
    line('component-pouch', 1, 'backpack'),
    line('explorers-pack', 1, 'backpack')
  ],
  rogue: [
    line('leather', 1, 'worn'),
    line('rapier', 1, 'primary'),
    line('dagger', 1, 'off'),
    line('thieves-tools', 1, 'backpack'),
    line('burglars-pack', 1, 'backpack')
  ],
  sorcerer: [
    line('dagger', 2, 'primary'),
    line('arcane-focus', 1, 'backpack'),
    line('dungeoneers-pack', 1, 'backpack')
  ],
  warlock: [
    line('leather', 1, 'worn'),
    line('dagger', 2, 'primary'),
    line('arcane-focus', 1, 'backpack'),
    line('dungeoneers-pack', 1, 'backpack')
  ],
  wizard: [
    line('dagger', 1, 'primary'),
    line('spellbook', 1, 'backpack'),
    line('component-pouch', 1, 'backpack'),
    line('scholars-pack', 1, 'backpack')
  ]
}

const PAUPER_COMMON: readonly LoadoutItem[] = [
  line('clothes-common', 1, 'worn'),
  line('belt-pouch', 1, 'backpack'),
  line('waterskin', 1, 'backpack'),
  line('rations', 1, 'backpack')
]

const COMMONER_COMMON: readonly LoadoutItem[] = [
  line('clothes-traveler', 1, 'worn'),
  line('backpack', 1, 'backpack'),
  line('waterskin', 1, 'backpack'),
  line('rations', 3, 'backpack'),
  line('tinderbox', 1, 'backpack'),
  line('torch', 2, 'backpack'),
  line('belt-pouch', 1, 'backpack')
]

const ADVENTURER_COMMON: readonly LoadoutItem[] = [
  line('clothes-traveler', 1, 'worn'),
  line('belt-pouch', 1, 'backpack')
]

const VETERAN_COMMON: readonly LoadoutItem[] = [
  line('clothes-traveler', 1, 'worn'),
  line('belt-pouch', 1, 'backpack'),
  line('healers-kit', 1, 'backpack'),
  line('oil-flask', 2, 'backpack')
]

const LORD_COMMON: readonly LoadoutItem[] = [
  line('clothes-fine', 1, 'worn'),
  line('signet-ring', 1, 'backpack'),
  line('scroll-of-pedigree', 1, 'backpack'),
  line('belt-pouch', 1, 'backpack'),
  line('healers-kit', 1, 'backpack')
]

function pauperKits(): Readonly<Record<SrdClassId, readonly LoadoutItem[]>> {
  const kits = {} as Record<SrdClassId, readonly LoadoutItem[]>
  for (const classId of SRD_CLASS_IDS) {
    kits[classId] = [
      line('dagger', 1, 'primary'),
      ...PAUPER_ESSENTIALS[classId]
    ]
  }
  return kits
}

const PAUPER_CLASS_KITS = pauperKits()

export const LOADOUTS: Readonly<Record<LoadoutTier, LoadoutDefinition>> = {
  pauper: {
    id: 'srd-2014/pauper',
    version: 1,
    tier: 'pauper',
    label: 'Бедняк',
    summary: '1 кинжал, простая одежда, 1 зм. Очень сложный старт.',
    difficulty: 'hard',
    ruleset: '5e-2014',
    source: 'homebrew',
    currencyCp: 100,
    commonItems: PAUPER_COMMON,
    classKits: PAUPER_CLASS_KITS,
    recommendedClasses: [
      'bard',
      'cleric',
      'druid',
      'monk',
      'rogue',
      'sorcerer',
      'warlock',
      'wizard'
    ],
    recommendedBackgrounds: ['Urchin', 'Wanderer'],
    warnings: [
      'Очень сложный старт: нет брони, щита и дальнего оружия. Классовые умения и 1 зм — ваш запас.',
      'Классовый фокус или потрёпанная книга заклинаний входят в набор бесплатно, но не продаются.'
    ]
  },
  commoner: {
    id: 'srd-2014/commoner',
    version: 1,
    tier: 'commoner',
    label: 'Простолюдин',
    summary: 'Простое оружие и броня, 5 зм. Скромный старт.',
    difficulty: 'normal',
    ruleset: '5e-2014',
    source: 'homebrew',
    currencyCp: 500,
    commonItems: COMMONER_COMMON,
    classKits: SIMPLE_CLASS_KITS,
    recommendedClasses: [...SRD_CLASS_IDS],
    recommendedBackgrounds: [
      'Acolyte',
      'Entertainer',
      'Folk Hero',
      'Outlander',
      'Urchin',
      'Wanderer'
    ],
    warnings: []
  },
  adventurer: {
    id: 'srd-2014/adventurer',
    version: 1,
    tier: 'adventurer',
    label: 'Искатель приключений',
    summary: 'Полный классовый набор и 15 зм. Сбалансированный старт.',
    difficulty: 'normal',
    ruleset: '5e-2014',
    source: 'homebrew',
    currencyCp: 1500,
    commonItems: ADVENTURER_COMMON,
    classKits: FULL_CLASS_KITS,
    recommendedClasses: [...SRD_CLASS_IDS],
    recommendedBackgrounds: [
      'Acolyte',
      'Charlatan',
      'Entertainer',
      'Folk Hero',
      'Outlander',
      'Sage',
      'Urchin',
      'Wanderer'
    ],
    warnings: []
  },
  veteran: {
    id: 'srd-2014/veteran',
    version: 1,
    tier: 'veteran',
    label: 'Ветеран',
    summary: 'Полный набор, аптечка, масло и 50 зм. Практичный старт.',
    difficulty: 'normal',
    ruleset: '5e-2014',
    source: 'homebrew',
    currencyCp: 5000,
    commonItems: VETERAN_COMMON,
    classKits: FULL_CLASS_KITS,
    recommendedClasses: ['barbarian', 'cleric', 'fighter', 'paladin', 'ranger'],
    recommendedBackgrounds: ['Noble', 'Soldier'],
    warnings: []
  },
  lord: {
    id: 'srd-2014/lord',
    version: 1,
    tier: 'lord',
    label: 'Лорд',
    summary:
      'Полный набор, дорогая одежда и 100 зм. Богатый старт, без магических предметов.',
    difficulty: 'easy',
    ruleset: '5e-2014',
    source: 'homebrew',
    currencyCp: 10000,
    commonItems: LORD_COMMON,
    classKits: FULL_CLASS_KITS,
    recommendedClasses: ['bard', 'paladin', 'rogue', 'sorcerer', 'warlock', 'wizard'],
    recommendedBackgrounds: ['Noble'],
    warnings: [
      '100 зм — это кошелёк, а не казна: латы стоят 1 500 зм. Магических предметов в наборе нет.'
    ]
  }
}

export const LOADOUT_TIERS: readonly LoadoutTier[] = [...LOADOUT_TIER_ORDER]

export function getLoadoutDefinition(tier: LoadoutTier): LoadoutDefinition {
  return LOADOUTS[tier]
}

export function isRecommendedClass(tier: LoadoutTier, classId: string): boolean {
  return LOADOUTS[tier].recommendedClasses.includes(classId)
}

export function isRecommendedBackground(
  tier: LoadoutTier,
  background: string | undefined
): boolean {
  if (background === undefined) {
    return false
  }
  return LOADOUTS[tier].recommendedBackgrounds.includes(background)
}
