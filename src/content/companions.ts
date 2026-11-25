import type { Companion } from '../shared/contracts'
import {
  bless,
  cureWounds,
  guidingBolt,
  healingWord,
  revivify,
  shieldOfFaith,
  spiritualWeapon
} from './spells'

/**
 * Life Cleric 9. Hill Dwarf explains the 75 HP:
 * 8 (cleric 1) + 8x5 (levels 2-9) + 9x2 (CON) + 9 (Dwarven Toughness) = 75.
 * AC 18 = 16 (chain mail) + 2 (shield).
 */
export const lifeCleric: Companion = {
  sheet: {
    id: 'comp-dorna',
    name: 'Дорна Камневер',
    ruleset: '5e-2014',
    species: 'Hill Dwarf',
    background: 'Acolyte',
    gender: 'female',
    classes: [{ classId: 'cleric', subclassId: 'life-domain', level: 9 }],
    experience: 48_000,
    abilities: {
      str: 13,
      dex: 10,
      con: 14,
      int: 8,
      wis: 16,
      cha: 12
    },
    proficiencyBonus: 4,
    hp: { current: 75, max: 75, temp: 0 },
    ac: 18,
    speed: 25,
    initiativeBonus: 0,
    savingThrowProficiencies: ['wis', 'cha'],
    skillProficiencies: {
      acrobatics: 'none',
      'animal-handling': 'none',
      arcana: 'none',
      athletics: 'none',
      deception: 'none',
      history: 'none',
      insight: 'proficient',
      intimidation: 'none',
      investigation: 'none',
      medicine: 'proficient',
      nature: 'none',
      perception: 'none',
      performance: 'none',
      persuasion: 'proficient',
      religion: 'proficient',
      'sleight-of-hand': 'none',
      stealth: 'none',
      survival: 'none'
    },
    features: [
      {
        id: 'spellcasting-cleric',
        name: 'Spellcasting (Cleric)',
        description:
          'Базовая характеристика заклинаний — Мудрость. СЛ спасброска 15, бонус атаки заклинанием +7. Подготовленные заклинания можно менять после длинного отдыха.',
        source: 'PHB',
        level: 1,
        action: 'passive',
        automation: 'full'
      },
      {
        id: 'divine-domain-life',
        name: 'Divine Domain: Life',
        description:
          'Домен Жизни даёт доступ к Bless, Cure Wounds и другим заклинаниям домена, а также тяжёлой броне.',
        source: 'PHB',
        level: 1,
        action: 'passive',
        automation: 'full'
      },
      {
        id: 'disciple-of-life',
        name: 'Disciple of Life',
        description:
          'Когда ваше заклинание 1-го уровня или выше восстанавливает хиты существу, оно восстанавливает дополнительно 2 + уровень ячейки хитов.',
        source: 'PHB',
        level: 1,
        action: 'passive',
        automation: 'full'
      },
      {
        id: 'channel-divinity',
        name: 'Channel Divinity: Preserve Life / Turn Undead',
        description:
          'Дважды за короткий или длинный отдых вы можете направить божественную энергию. Preserve Life распределяет 45 хитов лечения между существами в пределах 30 футов (не выше половины максимума каждого). Turn Undead изгоняет нежить.',
        source: 'PHB',
        level: 2,
        action: 'action',
        resourceId: 'channel-divinity',
        automation: 'guided'
      },
      {
        id: 'blessed-healer',
        name: 'Blessed Healer',
        description:
          'Когда вы лечите другое существо заклинанием 1-го уровня или выше, вы восстанавливаете 2 + уровень ячейки хитов.',
        source: 'PHB',
        level: 6,
        action: 'passive',
        automation: 'full'
      },
      {
        id: 'divine-strike',
        name: 'Divine Strike (1d8)',
        description:
          'Раз в ход при попадании оружием вы наносите дополнительно 1d8 урона излучением.',
        source: 'PHB',
        level: 8,
        action: 'passive',
        automation: 'full'
      },
      {
        id: 'destroy-undead',
        name: 'Destroy Undead (CR 1)',
        description:
          'Когда нежить с показателем опасности 1 или ниже проваливает спасбросок против Turn Undead, она уничтожается.',
        source: 'PHB',
        level: 5,
        action: 'passive',
        automation: 'guided'
      }
    ],
    spells: [healingWord, cureWounds, bless, shieldOfFaith, guidingBolt, spiritualWeapon, revivify],
    spellSlots: {
      '1': { max: 4, used: 0, recharge: 'long' },
      '2': { max: 3, used: 0, recharge: 'long' },
      '3': { max: 3, used: 0, recharge: 'long' },
      '4': { max: 3, used: 0, recharge: 'long' },
      '5': { max: 1, used: 0, recharge: 'long' }
    },
    resources: {
      'channel-divinity': { max: 2, used: 0, recharge: 'short' },
      'hit-dice': { max: 9, used: 0, recharge: 'long' }
    },
    inventory: [
      {
        id: 'chain-mail',
        name: 'Кольчуга',
        type: 'armor',
        quantity: 1,
        equipped: true,
        description: 'Тяжёлая броня из сцепленных колец.',
        properties: { armorType: 'heavy', baseAc: 16, strengthRequirement: 13, stealthDisadvantage: true }
      },
      {
        id: 'shield',
        name: 'Щит',
        type: 'armor',
        quantity: 1,
        equipped: true,
        description: 'Округлый щит с символом восходящего солнца.',
        properties: { armorType: 'shield', acBonus: 2 }
      },
      {
        id: 'mace',
        name: 'Булава',
        type: 'weapon',
        quantity: 1,
        equipped: true,
        description: 'Простое оружие, освящённое утренней молитвой.',
        properties: { category: 'simple-melee', damage: '1d6', damageType: 'bludgeoning', attackAbility: 'str' }
      },
      {
        id: 'holy-symbol',
        name: 'Священный символ',
        type: 'focus',
        quantity: 1,
        equipped: false,
        description: 'Солнечный диск на цепочке — фокусировка для заклинаний.',
        properties: { focus: 'cleric' }
      },
      {
        id: 'priests-pack',
        name: "Priest's Pack",
        type: 'gear',
        quantity: 1,
        equipped: false,
        description: 'Рюкзак, спальник, свечи, ладан, облачение и запас еды.',
        properties: { contents: ['backpack', 'blanket', '10 candles', 'tinderbox', 'incense', 'vestments', 'rations', 'waterskin'] }
      }
    ],
    currency: { cp: 0, sp: 0, ep: 0, gp: 15, pp: 0 },
    conditions: [],
    notes:
      'Немолодая дварфийская жрица, которая верит делами больше, чем словами. Ищет украденную реликвию и пытается удержать веру общины от раскола.'
  },
  profile: {
    characterId: 'comp-dorna',
    personality:
      'Терпеливая, прямая и немного ворчливая. Не выносит пустых обещаний, но всегда встаёт между союзником и ударом. Верит, что милосердие сильнее мести, и говорит об этом без пафоса.',
    goals: [
      'Вернуть Солнечный диск храму Утренней Зари.',
      'Не дать Селвину Кроу превратить Ольховый Брод в свой рынок.',
      'Найти ученицу, которая продолжит дело храма, если сама не вернётся.'
    ],
    loyalty: 2,
    controlMode: 'ai',
    tactics: 'support'
  }
}

/**
 * Thief Rogue 9. 66 HP = 10 (rogue 1) + 8x7 (levels 2-9 with CON 14).
 * AC 16 = 12 (studded leather) + 4 (DEX).
 */
export const thiefRogue: Companion = {
  sheet: {
    id: 'comp-kai',
    name: 'Кай Воробей',
    ruleset: '5e-2014',
    species: 'Human',
    background: 'Urchin',
    gender: 'male',
    classes: [{ classId: 'rogue', subclassId: 'thief', level: 9 }],
    experience: 48_000,
    abilities: {
      str: 8,
      dex: 18,
      con: 14,
      int: 12,
      wis: 12,
      cha: 10
    },
    proficiencyBonus: 4,
    hp: { current: 66, max: 66, temp: 0 },
    ac: 16,
    speed: 30,
    initiativeBonus: 4,
    savingThrowProficiencies: ['dex', 'int'],
    skillProficiencies: {
      acrobatics: 'proficient',
      'animal-handling': 'none',
      arcana: 'none',
      athletics: 'none',
      deception: 'proficient',
      history: 'none',
      insight: 'none',
      intimidation: 'none',
      investigation: 'expertise',
      medicine: 'none',
      nature: 'none',
      perception: 'expertise',
      performance: 'none',
      persuasion: 'none',
      religion: 'none',
      'sleight-of-hand': 'expertise',
      stealth: 'expertise',
      survival: 'none'
    },
    features: [
      {
        id: 'sneak-attack',
        name: 'Sneak Attack (5d6)',
        description:
          'Раз в ход вы наносите дополнительно 5d6 урона, если атакуете с преимуществом или рядом с целью находится союзник, а вы не с помехой.',
        source: 'PHB',
        level: 1,
        action: 'passive',
        automation: 'full'
      },
      {
        id: 'expertise-rogue',
        name: 'Expertise',
        description:
          'Удвоенный бонус мастерства для Скрытности, Ловкости рук, Внимательности и Расследования.',
        source: 'PHB',
        level: 1,
        action: 'passive',
        automation: 'full'
      },
      {
        id: 'thieves-cant',
        name: "Thieves' Cant",
        description:
          'Тайный язык воров и знание воровских знаков. Позволяет обмениваться короткими сообщениями и находить нужных людей в городах.',
        source: 'PHB',
        level: 1,
        action: 'passive',
        automation: 'full'
      },
      {
        id: 'cunning-action',
        name: 'Cunning Action',
        description:
          'Бонусным действием вы можете Рывок, Отход или Засаду.',
        source: 'PHB',
        level: 2,
        action: 'bonus',
        automation: 'full'
      },
      {
        id: 'fast-hands',
        name: 'Fast Hands',
        description:
          'Бонусным действием вы можете использовать Sleight of Hand, обезвредить ловушку, открыть замок или воспользоваться предметом.',
        source: 'PHB',
        level: 3,
        action: 'bonus',
        automation: 'guided'
      },
      {
        id: 'second-story-work',
        name: 'Second-Story Work',
        description:
          'Вы лазаете быстрее обычного, а разбег перед прыжком в длину не обязателен. Расчёт высоты и длины прыжка — guided.',
        source: 'PHB',
        level: 3,
        action: 'passive',
        automation: 'guided'
      },
      {
        id: 'uncanny-dodge',
        name: 'Uncanny Dodge',
        description:
          'Реакцией, когда атакующий, которого вы видите, попадает по вам, вы уменьшаете урон вдвое.',
        source: 'PHB',
        level: 5,
        action: 'reaction',
        automation: 'full'
      },
      {
        id: 'evasion',
        name: 'Evasion',
        description:
          'При спасброске Ловкости против эффекта, наносящего половину урона при успехе, вы получаете 0 урона при успехе и половину при провале.',
        source: 'PHB',
        level: 7,
        action: 'passive',
        automation: 'full'
      }
    ],
    spells: [],
    spellSlots: {},
    resources: {
      'hit-dice': { max: 9, used: 0, recharge: 'long' }
    },
    inventory: [
      {
        id: 'shortbow',
        name: 'Короткий лук',
        type: 'weapon',
        quantity: 1,
        equipped: true,
        description: 'Компактный лук, который удобно прятать под плащом.',
        properties: { category: 'simple-ranged', damage: '1d6', damageType: 'piercing', attackAbility: 'dex', range: '80/320', twoHanded: true }
      },
      {
        id: 'quiver',
        name: 'Колчан с 20 стрелами',
        type: 'ammunition',
        quantity: 1,
        equipped: true,
        description: 'Двадцать стрел, часть с тёмным оперением.',
        properties: { arrows: 20 }
      },
      {
        id: 'daggers',
        name: 'Кинжалы',
        type: 'weapon',
        quantity: 2,
        equipped: false,
        description: 'Пара метательных кинжалов.',
        properties: { category: 'simple-melee', damage: '1d4', damageType: 'piercing', attackAbility: 'dex', finesse: true, light: true, thrown: true, range: '20/60' }
      },
      {
        id: 'shortsword',
        name: 'Короткий меч',
        type: 'weapon',
        quantity: 1,
        equipped: true,
        description: 'Стандартный клинок городских улиц.',
        properties: { category: 'martial-melee', damage: '1d6', damageType: 'piercing', attackAbility: 'dex', finesse: true, light: true }
      },
      {
        id: 'studded-leather-rogue',
        name: 'Клёпаная кожа',
        type: 'armor',
        quantity: 1,
        equipped: true,
        description: 'Тёмная броня без блеска, удобная для ночной работы.',
        properties: { armorType: 'light', baseAc: 12, stealthDisadvantage: false }
      },
      {
        id: 'thieves-tools',
        name: "Thieves' Tools",
        type: 'tool',
        quantity: 1,
        equipped: false,
        description: 'Отмычки, щупы и маленькое зеркальце в кожаном чехле.',
        properties: { toolType: 'thieves-tools' }
      },
      {
        id: 'burglars-pack',
        name: "Burglar's Pack",
        type: 'gear',
        quantity: 1,
        equipped: false,
        description: 'Рюкзак с верёвкой, крюком, фонарём, маслом и запасом еды.',
        properties: { contents: ['backpack', 'bag of 1000 ball bearings', '10 feet of string', 'bell', '5 candles', 'crowbar', 'hammer', '10 pitons', 'hooded lantern', '2 flasks of oil', '5 days of rations', 'tinderbox', 'waterskin', '50 feet of hempen rope'] }
      }
    ],
    currency: { cp: 0, sp: 0, ep: 0, gp: 40, pp: 0 },
    conditions: [],
    notes:
      'Вырос на улицах столицы и привык, что доверие нужно заслужить. Идёт с партией за долю и за шанс украсть что-то по-настоящему легендарное, но всё чаще прикрывает союзников без выгоды.'
  },
  profile: {
    characterId: 'comp-kai',
    personality:
      'Дерзкий, любопытный и неисправимо болтливый. Шутит, когда страшно, и лезет первым туда, куда разумные люди не суются. Уважает тех, кто держит слово, и презирает показную знатность.',
    goals: [
      'Найти человека, который десять лет назад подставил его семью.',
      'Собрать достаточно золота, чтобы выкупить старый дом в столице.',
      'Доказать Дорне, что не все воры заслуживают презрения.'
    ],
    loyalty: 2,
    controlMode: 'ai',
    tactics: 'aggressive'
  }
}

export const companions: Companion[] = [lifeCleric, thiefRogue]
