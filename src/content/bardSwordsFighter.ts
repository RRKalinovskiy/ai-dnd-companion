import type { CharacterSheet } from '../shared/contracts'
import { faerieFire, healingWord, heatMetal, hypnoticPattern, shatter, viciousMockery } from './spells'

/**
 * Player character for Phase 0: Wood Elf Bard 6 (College of Swords) /
 * Fighter 3 (Battle Master), total level 9.
 *
 * Numbers are final (racial bonuses and the Bard 4 ASI already included):
 * DEX 16, CHA 16, CON 14, WIS 12, INT 8, STR 8.
 * HP 73 = 10 (Bard 1) + 5x7 (Bard 2-6) + 12 (Fighter 1) + 2x8 (Fighter 2-3).
 * AC 16 = 12 (studded leather) + 3 (DEX) + 1 (Defense).
 */
export const bardSwordsFighter: CharacterSheet = {
  id: 'pc-liyel',
  name: 'Лиэль Ветрокрылая',
  ruleset: '5e-2014',
  species: 'Wood Elf',
  background: 'Entertainer',
  gender: 'female',
  classes: [
    { classId: 'bard', subclassId: 'college-of-swords', level: 6 },
    { classId: 'fighter', subclassId: 'battle-master', level: 3 }
  ],
  // Minimum XP for level 9, so the demo hero's XP bar matches its level.
  experience: 48_000,
  abilities: {
    str: 8,
    dex: 16,
    con: 14,
    int: 8,
    wis: 12,
    cha: 16
  },
  proficiencyBonus: 4,
  hp: { current: 73, max: 73, temp: 0 },
  ac: 16,
  speed: 35,
  initiativeBonus: 5,
  savingThrowProficiencies: ['dex', 'cha'],
  skillProficiencies: {
    acrobatics: 'expertise',
    'animal-handling': 'none',
    arcana: 'none',
    athletics: 'none',
    deception: 'none',
    history: 'none',
    insight: 'none',
    intimidation: 'none',
    investigation: 'none',
    medicine: 'none',
    nature: 'none',
    perception: 'proficient',
    performance: 'expertise',
    persuasion: 'proficient',
    religion: 'none',
    'sleight-of-hand': 'none',
    stealth: 'none',
    survival: 'none'
  },
  features: [
    {
      id: 'bardic-inspiration',
      name: 'Bardic Inspiration (d8)',
      description:
        'Бонусным действием вы даёте существу в пределах 60 футов кость вдохновения d8. Оно может добавить её к одному броску атаки, проверке характеристики или спасброску. Начиная с 5-го уровня барда запас восстанавливается на коротком отдыхе.',
      source: 'PHB',
      level: 1,
      action: 'bonus',
      resourceId: 'bardic-inspiration',
      automation: 'guided'
    },
    {
      id: 'font-of-inspiration',
      name: 'Font of Inspiration',
      description:
        'На коротком отдыхе вы восстанавливаете все использования Bardic Inspiration.',
      source: 'PHB',
      level: 5,
      action: 'passive',
      automation: 'full'
    },
    {
      id: 'blade-flourish',
      name: 'Blade Flourish',
      description:
        'Когда вы совершаете действие Атака, можете использовать один из флоришей: Defensive Flourish (+d8 к КД до начала следующего хода), Slashing Flourish (d8 урона второй цели) или Mobile Flourish (оттолкнуть цель и переместиться).',
      source: 'XGtE',
      level: 3,
      action: 'free',
      automation: 'guided'
    },
    {
      id: 'extra-attack',
      name: 'Extra Attack',
      description:
        'Когда вы совершаете действие Атака, вы атакуете дважды вместо одного раза. Это дает до трёх атак за ход вместе с бонусной атакой второй рукой. В Phase 0 количество атак не ограничено action economy — ведите их вручную.',
      source: 'PHB',
      level: 6,
      action: 'passive',
      automation: 'guided'
    },
    {
      id: 'two-weapon-fighting',
      name: 'Two-Weapon Fighting',
      description:
        'Вы добавляете модификатор характеристики к урону бонусной атаки второй рукой. В Phase 0 вторая атака проводится вручную.',
      source: 'PHB',
      level: 3,
      action: 'passive',
      automation: 'guided'
    },
    {
      id: 'fighting-style-defense',
      name: 'Fighting Style: Defense',
      description:
        'Пока вы носите броню, вы получаете +1 к КД. Уже включено в КД 16.',
      source: 'PHB',
      level: 1,
      action: 'passive',
      automation: 'full'
    },
    {
      id: 'action-surge',
      name: 'Action Surge',
      description:
        'Один раз за короткий или длинный отдых вы можете совершить дополнительное действие в свой ход (кроме действия Отдых). В Phase 0 ресурс отслеживается, дополнительное действие проводится вручную.',
      source: 'PHB',
      level: 2,
      action: 'free',
      resourceId: 'action-surge',
      automation: 'guided'
    },
    {
      id: 'second-wind',
      name: 'Second Wind',
      description:
        'Бонусным действием вы восстанавливаете 1d10 + 3 хита. Использование восстанавливается на коротком или длинном отдыхе. В Phase 0 лечение проводится вручную.',
      source: 'PHB',
      level: 1,
      action: 'bonus',
      resourceId: 'second-wind',
      automation: 'guided'
    },
    {
      id: 'combat-superiority',
      name: 'Combat Superiority (d8 x3)',
      description:
        'У вас три кости превосходства d8. Они тратятся на приёмы Battle Master и восстанавливаются на коротком отдыхе. СЛ спасброска от приёмов — 15 (8 + бонус мастерства 4 + модификатор DEX 3).',
      source: 'PHB',
      level: 3,
      action: 'passive',
      resourceId: 'superiority-dice',
      automation: 'guided'
    },
    {
      id: 'maneuver-riposte',
      name: 'Maneuver: Riposte',
      description:
        'Реакцией, когда существо промахивается по вам ближней атакой, вы тратите кость превосходства и совершаете одну атаку по нему. При попадании добавляете кость к урону.',
      source: 'PHB',
      level: 3,
      action: 'reaction',
      resourceId: 'superiority-dice',
      automation: 'guided'
    },
    {
      id: 'maneuver-precision-attack',
      name: 'Maneuver: Precision Attack',
      description:
        'Когда вы совершаете бросок атаки, вы тратите кость превосходства и добавляете её к броску. Можно использовать после броска, но до объявления результата.',
      source: 'PHB',
      level: 3,
      action: 'free',
      resourceId: 'superiority-dice',
      automation: 'guided'
    },
    {
      id: 'maneuver-trip-attack',
      name: 'Maneuver: Trip Attack',
      description:
        'При попадании оружием вы тратите кость превосходства, добавляете её к урону, и цель совершает спасбросок Силы. При провале она сбита с ног.',
      source: 'PHB',
      level: 3,
      action: 'free',
      resourceId: 'superiority-dice',
      automation: 'guided'
    },
    {
      id: 'jack-of-all-trades',
      name: 'Jack of All Trades',
      description:
        'Вы добавляете половину бонуса мастерства (округление вниз) к проверкам характеристик, в которых не владеете навыком. Уже учтено в skillBonusFromSheet.',
      source: 'PHB',
      level: 2,
      action: 'passive',
      automation: 'full'
    },
    {
      id: 'expertise',
      name: 'Expertise',
      description:
        'Вы удваиваете бонус мастерства для проверок Акробатики и Выступления.',
      source: 'PHB',
      level: 3,
      action: 'passive',
      automation: 'full'
    },
    {
      id: 'countercharm',
      name: 'Countercharm',
      description:
        'Действием вы начинаете выступление, которое длится до конца вашего следующего хода. Союзники в пределах 30 футов, которые вас слышат, получают преимущество на спасброски от очарования и испуга.',
      source: 'PHB',
      level: 6,
      action: 'action',
      automation: 'guided'
    },
    {
      id: 'song-of-rest',
      name: 'Song of Rest (d6)',
      description:
        'Если вы играете на инструменте во время короткого отдыха, союзники, потратившие кости хитов, восстанавливают дополнительно 1d6 хитов.',
      source: 'PHB',
      level: 2,
      action: 'passive',
      automation: 'guided'
    }
  ],
  spells: [viciousMockery, healingWord, faerieFire, heatMetal, hypnoticPattern, shatter],
  spellSlots: {
    '1': { max: 4, used: 0, recharge: 'long' },
    '2': { max: 3, used: 0, recharge: 'long' },
    '3': { max: 3, used: 0, recharge: 'long' }
  },
  resources: {
    'bardic-inspiration': { max: 3, used: 0, recharge: 'short' },
    'action-surge': { max: 1, used: 0, recharge: 'short' },
    'second-wind': { max: 1, used: 0, recharge: 'short' },
    'superiority-dice': { max: 3, used: 0, recharge: 'short' },
    'hit-dice': { max: 9, used: 0, recharge: 'long' }
  },
  inventory: [
    {
      id: 'scimitar-main',
      name: 'Скимитар (основная рука)',
      type: 'weapon',
      quantity: 1,
      equipped: true,
      description: 'Изогнутый клинок лесных эльфов, лёгкий и быстрый.',
      properties: {
        category: 'martial-melee',
        damage: '1d6',
        damageType: 'slashing',
        attackAbility: 'dex',
        finesse: true,
        light: true,
        slot: 'main-hand'
      }
    },
    {
      id: 'scimitar-off',
      name: 'Скимитар (вторая рука)',
      type: 'weapon',
      quantity: 1,
      equipped: true,
      description: 'Парный клинок с насечкой на рукояти.',
      properties: {
        category: 'martial-melee',
        damage: '1d6',
        damageType: 'slashing',
        attackAbility: 'dex',
        finesse: true,
        light: true,
        slot: 'off-hand'
      }
    },
    {
      id: 'studded-leather',
      name: 'Клёпаная кожа',
      type: 'armor',
      quantity: 1,
      equipped: true,
      description: 'Лёгкая броня, усиленная металлическими заклёпками.',
      properties: {
        armorType: 'light',
        baseAc: 12,
        stealthDisadvantage: false
      }
    },
    {
      id: 'explorers-pack',
      name: "Explorer's Pack",
      type: 'gear',
      quantity: 1,
      equipped: false,
      description: 'Рюкзак, спальник, набор для разведения огня, факелы, рационы и фляга.',
      properties: {
        contents: ['backpack', 'bedroll', 'mess kit', 'tinderbox', '10 torches', '10 days of rations', 'waterskin', '50 feet of hempen rope']
      }
    },
    {
      id: 'lute',
      name: 'Лютня',
      type: 'tool',
      quantity: 1,
      equipped: false,
      description: 'Музыкальный инструмент, спутник всех историй.',
      properties: {
        toolType: 'musical-instrument'
      }
    },
    {
      id: 'dagger',
      name: 'Кинжал',
      type: 'weapon',
      quantity: 1,
      equipped: false,
      description: 'Запасной клинок на случай, если скимитары выбьют из рук.',
      properties: {
        category: 'simple-melee',
        damage: '1d4',
        damageType: 'piercing',
        attackAbility: 'dex',
        finesse: true,
        light: true,
        thrown: true,
        range: '20/60'
      }
    }
  ],
  currency: { cp: 0, sp: 0, ep: 0, gp: 25, pp: 0 },
  conditions: [],
  notes:
    'Лесная эльфийка, променявшая тишину леса на сцену и клинок. Ищет пропавшую сестру и следы старой песни, которую слышала в детстве. В бою держится в центре схватки, прикрывая союзников.'
}
