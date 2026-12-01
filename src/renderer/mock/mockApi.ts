import {
  AiSettingsSchema,
  CharacterSheetSchema,
  CombatStateSchema,
  CompanionSchema,
  EMPTY_COMBAT_ECONOMY,
  GameSnapshotSchema
} from '@shared/contracts'
import type {
  Ability,
  AiConnectionTest,
  AiSettings,
  CharacterSheet,
  Combatant,
  DirectorTurnRequest,
  CombatState,
  Companion,
  DiceRollRequest,
  DiceRollResult,
  GameIntent,
  GameSnapshot,
  JournalEntry,
  NpcCard,
  ProficiencyLevel,
  Skill,
  Spell,
  SpellEffect
} from '@shared/contracts'
import type { DndApi } from '@shared/ipc'
import type { AiModelListResult } from '@shared/models'
import type { TestSessionState } from '@shared/testHarness'
import {
  DEFAULT_POLYGON_SCENARIO_ID,
  type PolygonScenarioId,
  type PolygonStartRequest
} from '@shared/polygon'
import type {
  DirectorConfirmRequest,
  DirectorConfirmResponse,
  DirectorTurnResponse
} from '@shared/ai'
import {
  ChatMessageSchema,
  createLegacyCampaignState,
  createLegacyWorldConfig,
  type ChatMessage
} from '@shared/world'
import {
  WorldCreateRequestSchema,
  WorldCreateResultSchema,
  WorldSummarySchema,
  type WorldCreateRequest,
  type WorldCreateResult,
  type WorldPreview,
  type WorldPreviewRequest,
  type WorldSummaryView
} from '@shared/worldIpc'
import {
  LoadHeroSessionRequestSchema,
  NEW_GAME_SESSION_NOT_FOUND_MESSAGE,
  StartHeroRequestSchema,
  StartHeroResultSchema,
  type LoadHeroSessionRequest,
  type LoadHeroSessionResult,
  type StartHeroRequest,
  type StartHeroResult
} from '@shared/newGame'
import type { WorldOverviewView } from '@shared/worldManagement'
import { compileWorldDraftPreview } from '../../main/ai/worldPreview'
import {
  controlSpellOverride,
  controlSpellSaveDc,
  resolveControlSpell
} from '../../core/combatControl'
import { buildCharacter } from '../../core/characterBuilder'
import { parseDiceTerms } from '../../core/dice'
import { reduceGameIntent } from '../../core/engine'
import { computeArmorClass } from '../../core/equipment'
import { toggleEquippedItem } from '../../core/inventory'

/**
 * Browser-only stand-in for the Electron host.
 *
 * It is used when `window.dnd` is absent (plain Vite dev). The mock mirrors the
 * Phase 0 seed and the deterministic shape of the core reducer closely enough
 * to exercise every screen, but it is not a rules engine and never touches a
 * network or a real API key.
 */

const SKILL_NAMES: readonly Skill[] = [
  'acrobatics',
  'animal-handling',
  'arcana',
  'athletics',
  'deception',
  'history',
  'insight',
  'intimidation',
  'investigation',
  'medicine',
  'nature',
  'perception',
  'performance',
  'persuasion',
  'religion',
  'sleight-of-hand',
  'stealth',
  'survival'
]

function skills(
  overrides: Partial<Record<Skill, ProficiencyLevel>>
): Record<Skill, ProficiencyLevel> {
  const base: Record<Skill, ProficiencyLevel> = {
    acrobatics: 'none',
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
    perception: 'none',
    performance: 'none',
    persuasion: 'none',
    religion: 'none',
    'sleight-of-hand': 'none',
    stealth: 'none',
    survival: 'none'
  }
  for (const skill of SKILL_NAMES) {
    const value = overrides[skill]
    if (value !== undefined) base[skill] = value
  }
  return base
}

function createPlayerCharacter(): CharacterSheet {
  return CharacterSheetSchema.parse({
    id: 'pc-liyel',
    name: 'Лиэль Ветрокрылая',
    ruleset: '5e-2014',
    species: 'Wood Elf',
    background: 'Entertainer',
    classes: [
      { classId: 'bard', subclassId: 'college-of-swords', level: 6 },
      { classId: 'fighter', subclassId: 'battle-master', level: 3 }
    ],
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
    initiativeBonus: 3,
    savingThrowProficiencies: ['dex', 'cha'],
    skillProficiencies: skills({
      acrobatics: 'expertise',
      perception: 'proficient',
      performance: 'expertise',
      persuasion: 'proficient'
    }),
    features: [
      {
        id: 'bardic-inspiration',
        name: 'Bardic Inspiration (d8)',
        description:
          'Бонусным действием вы даёте существу в пределах 60 футов кость вдохновения d8. Оно может добавить её к одному броску атаки, проверке характеристики или спасброску.',
        source: 'PHB',
        level: 1,
        action: 'bonus',
        resourceId: 'bardic-inspiration',
        automation: 'guided'
      },
      {
        id: 'blade-flourish',
        name: 'Blade Flourish',
        description:
          'Когда вы совершаете действие Атака, можете использовать один из флоришей: Defensive, Slashing или Mobile. Каждый расходует кость вдохновения.',
        source: 'XGtE',
        level: 3,
        action: 'free',
        automation: 'guided'
      },
      {
        id: 'extra-attack',
        name: 'Extra Attack',
        description:
          'Когда вы совершаете действие Атака, вы атакуете дважды вместо одного раза. Вместе с бонусной атакой второй рукой это даёт до трёх атак за ход.',
        source: 'PHB',
        level: 6,
        action: 'passive',
        automation: 'full'
      },
      {
        id: 'action-surge',
        name: 'Action Surge',
        description:
          'Один раз за короткий или длинный отдых вы можете совершить дополнительное действие в свой ход.',
        source: 'PHB',
        level: 2,
        action: 'free',
        resourceId: 'action-surge',
        automation: 'full'
      },
      {
        id: 'second-wind',
        name: 'Second Wind',
        description:
          'Бонусным действием вы восстанавливаете 1d10 + 3 хита. Использование восстанавливается на коротком или длинном отдыхе.',
        source: 'PHB',
        level: 1,
        action: 'bonus',
        resourceId: 'second-wind',
        automation: 'full'
      },
      {
        id: 'combat-superiority',
        name: 'Combat Superiority (d8 ×3)',
        description:
          'Три кости превосходства d8 для приёмов Battle Master: Riposte, Precision Attack и Trip Attack. Восстанавливаются на коротком отдыхе.',
        source: 'PHB',
        level: 3,
        action: 'passive',
        resourceId: 'superiority-dice',
        automation: 'guided'
      }
    ],
    spells: [
      {
        id: 'vicious-mockery',
        name: 'Vicious Mockery',
        level: 0,
        school: 'Очарование',
        castingTime: '1 действие',
        range: '60 футов',
        components: ['V'],
        duration: 'Мгновенно',
        description:
          'Вы осыпаете существо оскорблениями. При провале спасброска Мудрости оно получает 1d4 психического урона и помеху на следующую атаку.',
        automation: 'full',
        effect: {
          kind: 'save',
          target: 'one',
          saveAbility: 'wis',
          damage: '2d4',
          damageType: 'psychic',
          halfOnSave: false,
          automation: 'full'
        }
      },
      {
        id: 'healing-word',
        name: 'Healing Word',
        level: 1,
        school: 'Воплощение',
        castingTime: '1 бонусное действие',
        range: '60 футов',
        components: ['V'],
        duration: 'Мгновенно',
        description: 'Существо восстанавливает 1d4 + модификатор Харизмы хитов.',
        automation: 'full',
        effect: {
          kind: 'heal',
          target: 'one',
          heal: '1d4+3',
          halfOnSave: false,
          automation: 'full'
        }
      },
      {
        id: 'faerie-fire',
        name: 'Faerie Fire',
        level: 1,
        school: 'Воплощение',
        castingTime: '1 действие',
        range: '60 футов',
        components: ['V'],
        duration: 'Концентрация, до 1 минуты',
        concentration: true,
        description:
          'Существа в кубе 20 футов подсвечиваются. Провалившие спасбросок Ловкости не могут скрываться и дают преимущество на атаки по ним.',
        automation: 'full',
        effect: {
          kind: 'save',
          target: 'all-enemies',
          saveAbility: 'dex',
          condition: 'faerie-fired',
          conditionDuration: 'minute',
          halfOnSave: false,
          automation: 'full'
        }
      },
      {
        id: 'heat-metal',
        name: 'Heat Metal',
        level: 2,
        school: 'Преобразование',
        castingTime: '1 действие',
        range: '60 футов',
        components: ['V', 'S', 'M'],
        duration: 'Концентрация, до 1 минуты',
        concentration: true,
        description:
          'Металлический предмет раскаляется. Существо, держащее его, получает 2d8 огненного урона и может выронить предмет.',
        automation: 'full',
        effect: {
          kind: 'save',
          target: 'one',
          saveAbility: 'con',
          damage: '2d8',
          damageType: 'fire',
          halfOnSave: false,
          automation: 'full'
        }
      },
      {
        id: 'hypnotic-pattern',
        name: 'Hypnotic Pattern',
        level: 3,
        school: 'Иллюзия',
        castingTime: '1 действие',
        range: '120 футов',
        components: ['S', 'M'],
        duration: 'Концентрация, до 1 минуты',
        concentration: true,
        description:
          'В кубе 30 футов появляется завораживающий узор. Провалившие спасбросок Мудрости очарованы и недееспособны, пока видят узор.',
        automation: 'full',
        effect: {
          kind: 'save',
          target: 'all-enemies',
          saveAbility: 'wis',
          condition: 'incapacitated',
          conditionDuration: 'minute',
          halfOnSave: false,
          automation: 'full'
        }
      }
    ],
    spellSlots: {
      '1': { max: 4, used: 0, recharge: 'long' },
      '2': { max: 3, used: 0, recharge: 'long' },
      '3': { max: 2, used: 0, recharge: 'long' }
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
        properties: { damage: '1d6', damageType: 'slashing', finesse: true, light: true }
      },
      {
        id: 'scimitar-off',
        name: 'Скимитар (вторая рука)',
        type: 'weapon',
        quantity: 1,
        equipped: true,
        description: 'Парный клинок с насечкой на рукояти.',
        properties: { damage: '1d6', damageType: 'slashing', finesse: true, light: true }
      },
      {
        id: 'studded-leather',
        name: 'Клёпаная кожа',
        type: 'armor',
        quantity: 1,
        equipped: true,
        description: 'Лёгкая броня, усиленная металлическими заклёпками.',
        properties: { baseAc: 12, armorType: 'light' }
      },
      {
        id: 'lute',
        name: 'Лютня',
        type: 'tool',
        quantity: 1,
        equipped: false,
        description: 'Музыкальный инструмент, спутник всех историй.',
        properties: {}
      },
      {
        id: 'dagger',
        name: 'Кинжал',
        type: 'weapon',
        quantity: 1,
        equipped: false,
        description: 'Запасной клинок на случай, если скимитары выбьют из рук.',
        properties: { damage: '1d4', damageType: 'piercing', finesse: true }
      },
      {
        id: 'explorers-pack',
        name: "Explorer's Pack",
        type: 'gear',
        quantity: 1,
        equipped: false,
        description: 'Рюкзак, спальник, факелы, рационы и фляга.',
        properties: {}
      }
    ],
    currency: { cp: 0, sp: 0, ep: 0, gp: 25, pp: 0 },
    conditions: [],
    notes:
      'Лесная эльфийка, променявшая тишину леса на сцену и клинок. Ищет пропавшую сестру и следы старой песни, которую слышала в детстве.'
  })
}

function createCompanions(): { cleric: Companion; rogue: Companion } {
  const cleric = CompanionSchema.parse({
    sheet: {
      id: 'comp-dorna',
      name: 'Дорна Камневер',
      ruleset: '5e-2014',
      species: 'Hill Dwarf',
      background: 'Acolyte',
      classes: [{ classId: 'cleric', subclassId: 'life-domain', level: 9 }],
      abilities: { str: 13, dex: 10, con: 14, int: 8, wis: 16, cha: 12 },
      proficiencyBonus: 4,
      hp: { current: 75, max: 75, temp: 0 },
      ac: 18,
      speed: 25,
      initiativeBonus: 0,
      savingThrowProficiencies: ['wis', 'cha'],
      skillProficiencies: skills({
        insight: 'proficient',
        medicine: 'proficient',
        persuasion: 'proficient',
        religion: 'proficient'
      }),
      features: [
        {
          id: 'spellcasting-cleric',
          name: 'Spellcasting (Cleric)',
          description:
            'Базовая характеристика — Мудрость. СЛ спасброска 15, бонус атаки заклинанием +7.',
          source: 'PHB',
          level: 1,
          action: 'passive',
          automation: 'full'
        },
        {
          id: 'disciple-of-life',
          name: 'Disciple of Life',
          description:
            'Когда ваше заклинание 1-го уровня или выше восстанавливает хиты, цель получает дополнительно 2 + уровень ячейки хитов.',
          source: 'PHB',
          level: 1,
          action: 'passive',
          automation: 'full'
        },
        {
          id: 'channel-divinity',
          name: 'Channel Divinity: Preserve Life',
          description:
            'Дважды за отдых вы распределяете 45 хитов лечения между существами в пределах 30 футов.',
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
          description: 'Раз в ход при попадании оружием вы наносите дополнительно 1d8 урона излучением.',
          source: 'PHB',
          level: 8,
          action: 'passive',
          automation: 'full'
        }
      ],
      spells: [
        {
          id: 'sacred-flame',
          name: 'Sacred Flame',
          level: 0,
          school: 'Воплощение',
          castingTime: '1 действие',
          range: '60 футов',
          components: ['V', 'S'],
          duration: 'Мгновенно',
          description:
            'Цель совершает спасбросок Ловкости. При провале получает 2d8 урона излучением; укрытие не помогает.'
        },
        {
          id: 'bless',
          name: 'Bless',
          level: 1,
          school: 'Воплощение',
          castingTime: '1 действие',
          range: '30 футов',
          components: ['V', 'S', 'M'],
          duration: 'Концентрация, до 1 минуты',
          concentration: true,
          description:
            'До трёх существ добавляют 1d4 к броскам атаки и спасброскам.'
        },
        {
          id: 'cure-wounds',
          name: 'Cure Wounds',
          level: 1,
          school: 'Воплощение',
          castingTime: '1 действие',
          range: 'Касание',
          components: ['V', 'S'],
          duration: 'Мгновенно',
          description: 'Существо восстанавливает 1d8 + модификатор Мудрости хитов.',
          automation: 'full'
        },
        {
          id: 'spiritual-weapon',
          name: 'Spiritual Weapon',
          level: 2,
          school: 'Воплощение',
          castingTime: '1 бонусное действие',
          range: '60 футов',
          components: ['V', 'S'],
          duration: '1 минута',
          description:
            'Призрачное оружие атакует существо по вашему выбору: 1d8 + Мудрость силового урона.'
        },
        {
          id: 'revivify',
          name: 'Revivify',
          level: 3,
          school: 'Некромантия',
          castingTime: '1 действие',
          range: 'Касание',
          components: ['V', 'S', 'M'],
          duration: 'Мгновенно',
          description:
            'Возвращает к жизни существо, умершее не более минуты назад, с 1 хитом. Не действует на старость.'
        }
      ],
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
          properties: { baseAc: 16, armorType: 'heavy' }
        },
        {
          id: 'shield',
          name: 'Щит',
          type: 'armor',
          quantity: 1,
          equipped: true,
          description: 'Округлый щит с символом восходящего солнца.',
          properties: { acBonus: 2 }
        },
        {
          id: 'mace',
          name: 'Булава',
          type: 'weapon',
          quantity: 1,
          equipped: true,
          description: 'Простое оружие, освящённое утренней молитвой.',
          properties: { damage: '1d6', damageType: 'bludgeoning' }
        },
        {
          id: 'holy-symbol',
          name: 'Священный символ',
          type: 'focus',
          quantity: 1,
          equipped: false,
          description: 'Солнечный диск на цепочке — фокусировка для заклинаний.',
          properties: {}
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
        'Терпеливая, прямая и немного ворчливая. Не выносит пустых обещаний, но всегда встаёт между союзником и ударом.',
      goals: [
        'Вернуть Солнечный диск храму Утренней Зари.',
        'Не дать Селвину Кроу превратить Ольховый Брод в свой рынок.',
        'Найти ученицу, которая продолжит дело храма.'
      ],
      loyalty: 2,
      controlMode: 'ai',
      tactics: 'support'
    }
  })

  const rogue = CompanionSchema.parse({
    sheet: {
      id: 'comp-kai',
      name: 'Кай Воробей',
      ruleset: '5e-2014',
      species: 'Human',
      background: 'Urchin',
      classes: [{ classId: 'rogue', subclassId: 'thief', level: 9 }],
      abilities: { str: 8, dex: 18, con: 14, int: 12, wis: 12, cha: 10 },
      proficiencyBonus: 4,
      hp: { current: 66, max: 66, temp: 0 },
      ac: 16,
      speed: 30,
      initiativeBonus: 4,
      savingThrowProficiencies: ['dex', 'int'],
      skillProficiencies: skills({
        acrobatics: 'proficient',
        deception: 'proficient',
        investigation: 'expertise',
        perception: 'expertise',
        'sleight-of-hand': 'expertise',
        stealth: 'expertise'
      }),
      features: [
        {
          id: 'sneak-attack',
          name: 'Sneak Attack (5d6)',
          description:
            'Раз в ход вы наносите дополнительно 5d6 урона, если атакуете с преимуществом или рядом с целью находится союзник.',
          source: 'PHB',
          level: 1,
          action: 'passive',
          automation: 'full'
        },
        {
          id: 'cunning-action',
          name: 'Cunning Action',
          description: 'Бонусным действием вы можете Рывок, Отход или Засаду.',
          source: 'PHB',
          level: 2,
          action: 'bonus',
          automation: 'full'
        },
        {
          id: 'fast-hands',
          name: 'Fast Hands',
          description:
            'Бонусным действием вы можете использовать Ловкость рук, обезвредить ловушку, открыть замок или воспользоваться предметом.',
          source: 'PHB',
          level: 3,
          action: 'bonus',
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
            'При спасброске Ловкости против эффекта с половиной урона вы получаете 0 урона при успехе и половину при провале.',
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
          properties: { damage: '1d6', damageType: 'piercing', range: '80/320' }
        },
        {
          id: 'shortsword',
          name: 'Короткий меч',
          type: 'weapon',
          quantity: 1,
          equipped: true,
          description: 'Стандартный клинок городских улиц.',
          properties: { damage: '1d6', damageType: 'piercing', finesse: true }
        },
        {
          id: 'daggers',
          name: 'Кинжалы',
          type: 'weapon',
          quantity: 2,
          equipped: false,
          description: 'Пара метательных кинжалов.',
          properties: { damage: '1d4', damageType: 'piercing', finesse: true, thrown: true }
        },
        {
          id: 'studded-leather-rogue',
          name: 'Клёпаная кожа',
          type: 'armor',
          quantity: 1,
          equipped: true,
          description: 'Тёмная броня без блеска, удобная для ночной работы.',
          properties: { baseAc: 12, armorType: 'light' }
        },
        {
          id: 'thieves-tools',
          name: "Thieves' Tools",
          type: 'tool',
          quantity: 1,
          equipped: false,
          description: 'Отмычки, щупы и маленькое зеркальце в кожаном чехле.',
          properties: {}
        }
      ],
      currency: { cp: 0, sp: 0, ep: 0, gp: 40, pp: 0 },
      conditions: [],
      notes:
        'Вырос на улицах столицы и привык, что доверие нужно заслужить. Идёт с партией за долю и за шанс украсть что-то по-настоящему легендарное.'
    },
    profile: {
      characterId: 'comp-kai',
      personality:
        'Дерзкий, любопытный и неисправимо болтливый. Шутит, когда страшно, и лезет первым туда, куда разумные люди не суются.',
      goals: [
        'Найти человека, который десять лет назад подставил его семью.',
        'Собрать достаточно золота, чтобы выкупить старый дом в столице.',
        'Доказать Дорне, что не все воры заслуживают презрения.'
      ],
      loyalty: 2,
      controlMode: 'ai',
      tactics: 'aggressive'
    }
  })

  return { cleric, rogue }
}

function createNpcs(): NpcCard[] {
  return [
    {
      id: 'npc-mira-tallen',
      name: 'Мира Таллен',
      role: 'Жрица Рассвета',
      faction: 'Орден Утренней Зари',
      location: 'Ольховый Брод, храм Утренней Зари',
      attitude: 3,
      goals: [
        'Защитить Ольховый Брод от набегов и не дать страху расколоть общину.',
        'Вернуть украденный Солнечный диск — реликвию, освящающую храм.',
        'Достучаться до Селвина Кроу, пока он не перешёл черту окончательно.'
      ],
      fears: [
        'Снова потерять храм, как в детстве потеряла родной дом.',
        'Узнать, что реликвия уже продана и освящение деревни необратимо.'
      ],
      lastSeen: 'Храм Утренней Зари, у алтаря',
      notes:
        'Союзник партии. Даёт ночлег, лечение и сведения о речных контрабандистах. Просит вернуть реликвию без кровопролития.'
    },
    {
      id: 'npc-selvin-crow',
      name: 'Селвин Кроу',
      role: 'Глава речных контрабандистов',
      faction: 'Серая Печать',
      location: 'Ольховый Брод, склад у реки',
      attitude: -2,
      goals: [
        'Продать Солнечный диск заказчику из столицы и уйти на покой.',
        'Скомпрометировать Миру и поставить на её место своего человека.',
        'Сохранить монополию на речной путь, не доводя до открытой войны.'
      ],
      fears: [
        'Разоблачение перед Орденом Утренней Зари.',
        'Что дочь, которую он прячет в столице, узнает, чем он живёт.'
      ],
      lastSeen: 'Таверна «Мокрый Фонарь», отдельный кабинет',
      notes:
        'Потенциальный противник. Пока не нападает открыто: торгуется, проверяет партию и ищет рычаг давления.'
    }
  ]
}

function createJournal(): JournalEntry[] {
  return [
    {
      id: 'journal-prologue',
      title: 'Пролог: письмо из Ольхового Брода',
      body:
        'Партия прибыла в Ольховый Брод по письму жрицы Миры Таллен. Храм Утренней Зари потерял Солнечный диск — реликвию, которая освящает деревню. Мира просит вернуть её до конца недели, пока страх не расколол общину. След ведёт к речному складу и человеку по имени Селвин Кроу.',
      important: true,
      tags: ['пролог', 'основная-линия', 'ольховый-брод'],
      sessionId: 'session-phase-0',
      createdAt: '2026-11-20T18:00:00.000Z'
    },
    {
      id: 'journal-party',
      title: 'Кто идёт с вами',
      body:
        'Лиэль Ветрокрылая — бард-фехтовальщица, душа отряда и его клинок. Дорна Камневер — дварфийская жрица Жизни, лечит и держит слово. Кай Воробей — вор с золотыми руками и слишком длинным языком.',
      important: false,
      tags: ['группа', 'знакомство'],
      sessionId: 'session-phase-0',
      createdAt: '2026-11-20T18:01:00.000Z'
    }
  ]
}

export function createMockSnapshot(): GameSnapshot {
  const player = createPlayerCharacter()
  const { cleric, rogue } = createCompanions()

  return GameSnapshotSchema.parse({
    schemaVersion: 2,
    sessionId: 'session-phase-0',
    revision: 0,
    world: createLegacyWorldConfig(),
    campaign: createLegacyCampaignState('session-phase-0'),
    character: player,
    companions: [cleric, rogue],
    combat: null,
    journal: createJournal(),
    npcs: createNpcs(),
    diceHistory: []
  })
}

/* Rolling --------------------------------------------------------------- */

interface EnemyTemplate {
  id: string
  name: string
  ac: number
  maxHp: number
  initiativeBonus: number
  dexterity: number
}

const GOBLIN_AMBUSH_ENCOUNTER_ID = 'goblin-ambush'

const ENEMIES: Record<string, readonly EnemyTemplate[]> = {
  [GOBLIN_AMBUSH_ENCOUNTER_ID]: [
    { id: 'goblin-1', name: 'Гоблин-1', ac: 15, maxHp: 7, initiativeBonus: 2, dexterity: 14 },
    { id: 'goblin-2', name: 'Гоблин-2', ac: 15, maxHp: 7, initiativeBonus: 2, dexterity: 14 },
    { id: 'hobgoblin-1', name: 'Хобгоблин', ac: 17, maxHp: 11, initiativeBonus: 1, dexterity: 12 }
  ]
}

const DEFAULT_ATTACK_BONUS = 5
const DEFAULT_DAMAGE_EXPRESSION = '1d8+3'

let idCounter = 0

interface CryptoLike {
  randomUUID?: () => string
}

function createId(prefix: string): string {
  const cryptoApi = (globalThis as unknown as { crypto?: CryptoLike }).crypto
  if (cryptoApi !== undefined && typeof cryptoApi.randomUUID === 'function') {
    return `${prefix}-${cryptoApi.randomUUID()}`
  }
  idCounter += 1
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`
}

function randomInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1))
}

function rollD20(): number {
  return randomInt(1, 20)
}

function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2)
}

function formatModifier(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`
}

function performRoll(request: DiceRollRequest): DiceRollResult {
  const parsed = parseDiceTerms(request.expression)
  const mode = request.mode ?? 'normal'
  const rolls: DiceRollResult['rolls'] = []
  let kept: number[] = []

  const usesAdvantage =
    mode !== 'normal' &&
    parsed.terms.length === 1 &&
    parsed.terms[0]?.count === 1 &&
    parsed.terms[0]?.sides === 20

  if (usesAdvantage) {
    const first = rollD20()
    const second = rollD20()
    rolls.push({ sides: 20, value: first }, { sides: 20, value: second })
    kept = [mode === 'advantage' ? Math.max(first, second) : Math.min(first, second)]
  } else {
    for (const term of parsed.terms) {
      for (let index = 0; index < term.count; index += 1) {
        const value = randomInt(1, term.sides)
        rolls.push({ sides: term.sides, value })
        kept.push(value)
      }
    }
  }

  const modifier = parsed.modifier
  const total = kept.reduce((sum, value) => sum + value, 0) + modifier

  const result: DiceRollResult = {
    id: createId('roll'),
    expression: request.expression,
    mode,
    rolls,
    kept,
    modifier,
    total,
    timestamp: new Date().toISOString()
  }
  if (request.actorId !== undefined) result.actorId = request.actorId
  if (request.reason !== undefined) result.reason = request.reason
  return result
}

function rollDamage(expression: string): number {
  const match = /^\s*(\d{1,3})d(\d{1,3})\s*([+-]\s*\d{1,4})?\s*$/i.exec(expression)
  if (match === null) {
    throw new Error(`Не удалось разобрать урон «${expression}».`)
  }
  const count = Number(match[1] ?? '1')
  const sides = Number(match[2] ?? '6')
  const rawModifier = match[3] ?? ''
  const modifier = rawModifier.length > 0 ? Number(rawModifier.replace(/\s+/g, '')) : 0
  let total = modifier
  for (let index = 0; index < count; index += 1) {
    total += randomInt(1, sides)
  }
  return Math.max(0, total)
}

/* Combat ---------------------------------------------------------------- */

function copyHitPoints(hp: { current: number; max: number; temp: number }): {
  current: number
  max: number
  temp: number
} {
  return { current: hp.current, max: hp.max, temp: hp.temp }
}

function isAlive(combatant: Combatant): boolean {
  return combatant.hp.current > 0
}

function cloneSnapshot(snapshot: GameSnapshot): GameSnapshot {
  return structuredClone(snapshot)
}

/* Conditions ------------------------------------------------------------ */

interface MockConditionOptions {
  rounds?: number
  sourceSpellId?: string
}

function conditionRoundsForDuration(
  duration: SpellEffect['conditionDuration']
): number | undefined {
  if (duration === undefined || duration === 'until-save') {
    return undefined
  }
  return duration === 'minute' ? 10 : 1
}

function applyMockCondition(
  combatant: Combatant,
  condition: string,
  options?: MockConditionOptions
): Combatant {
  const conditions = combatant.conditions.includes(condition)
    ? [...combatant.conditions]
    : [...combatant.conditions, condition]
  const conditionTimers = { ...(combatant.conditionTimers ?? {}) }
  const conditionSources = { ...(combatant.conditionSources ?? {}) }

  if (options?.rounds !== undefined) {
    if (!Number.isInteger(options.rounds) || options.rounds < 0) {
      throw new Error('Длительность состояния должна быть целым числом не меньше 0.')
    }
    conditionTimers[condition] = options.rounds
  }

  if (options?.sourceSpellId !== undefined && options.sourceSpellId !== '') {
    conditionSources[condition] = options.sourceSpellId
  }

  const updated: Combatant = { ...combatant, conditions }
  if (Object.keys(conditionTimers).length > 0) {
    updated.conditionTimers = conditionTimers
  } else {
    delete updated.conditionTimers
  }
  if (Object.keys(conditionSources).length > 0) {
    updated.conditionSources = conditionSources
  } else {
    delete updated.conditionSources
  }
  return updated
}

function removeMockCondition(combatant: Combatant, condition: string): Combatant {
  const conditionTimers = { ...(combatant.conditionTimers ?? {}) }
  const conditionSources = { ...(combatant.conditionSources ?? {}) }
  const conditionCasterIds = { ...(combatant.conditionCasterIds ?? {}) }
  delete conditionTimers[condition]
  delete conditionSources[condition]
  delete conditionCasterIds[condition]

  const updated: Combatant = {
    ...combatant,
    conditions: combatant.conditions.filter((entry) => entry !== condition)
  }
  if (Object.keys(conditionTimers).length > 0) {
    updated.conditionTimers = conditionTimers
  } else {
    delete updated.conditionTimers
  }
  if (Object.keys(conditionSources).length > 0) {
    updated.conditionSources = conditionSources
  } else {
    delete updated.conditionSources
  }
  if (Object.keys(conditionCasterIds).length > 0) {
    updated.conditionCasterIds = conditionCasterIds
  } else {
    delete updated.conditionCasterIds
  }
  return updated
}

function removeMockConditionsBySource(
  combatants: readonly Combatant[],
  sourceSpellId: string
): Combatant[] {
  return combatants.map((combatant) => {
    const sources = combatant.conditionSources
    if (sources === undefined) return combatant
    const affected = combatant.conditions.filter(
      (condition) => sources[condition] === sourceSpellId
    )
    return affected.reduce(
      (updated, condition) => removeMockCondition(updated, condition),
      combatant
    )
  })
}

interface ConditionTickResult {
  combatants: Combatant[]
  expired: Array<{ combatantName: string; condition: string }>
}

function tickMockRoundConditions(combatants: readonly Combatant[]): ConditionTickResult {
  const expired: Array<{ combatantName: string; condition: string }> = []
  const ticked = combatants.map((combatant) => {
    const timers = combatant.conditionTimers
    if (timers === undefined || Object.keys(timers).length === 0) return combatant

    const nextTimers: Record<string, number> = {}
    const expiredConditions = new Set<string>()
    for (const [condition, rounds] of Object.entries(timers)) {
      const remaining = rounds - 1
      if (remaining > 0) {
        nextTimers[condition] = remaining
      } else {
        expiredConditions.add(condition)
        if (combatant.conditions.includes(condition)) {
          expired.push({ combatantName: combatant.name, condition })
        }
      }
    }

    if (expiredConditions.size === 0) {
      return { ...combatant, conditionTimers: nextTimers }
    }

    const updated: Combatant = {
      ...combatant,
      conditions: combatant.conditions.filter(
        (condition) => !expiredConditions.has(condition)
      )
    }
    if (Object.keys(nextTimers).length > 0) {
      updated.conditionTimers = nextTimers
    } else {
      delete updated.conditionTimers
    }

    const conditionSources = { ...(combatant.conditionSources ?? {}) }
    const conditionCasterIds = { ...(combatant.conditionCasterIds ?? {}) }
    for (const condition of expiredConditions) {
      delete conditionSources[condition]
      delete conditionCasterIds[condition]
    }
    if (Object.keys(conditionSources).length > 0) {
      updated.conditionSources = conditionSources
    } else {
      delete updated.conditionSources
    }
    if (Object.keys(conditionCasterIds).length > 0) {
      updated.conditionCasterIds = conditionCasterIds
    } else {
      delete updated.conditionCasterIds
    }
    return updated
  })

  return { combatants: ticked, expired }
}

function startMockCombat(snapshot: GameSnapshot, encounterId: string): GameSnapshot {
  const normalizedId = encounterId.trim()
  const enemies = ENEMIES[normalizedId]
  if (enemies === undefined) {
    throw new Error(
      `Неизвестное столкновение: «${encounterId}». Доступно: ${GOBLIN_AMBUSH_ENCOUNTER_ID}.`
    )
  }

  const party = [
    {
      sheet: snapshot.character,
      kind: 'player' as const,
      initiativeBonus: snapshot.character.initiativeBonus
    },
    ...snapshot.companions.map((companion) => ({
      sheet: companion.sheet,
      kind: 'companion' as const,
      initiativeBonus: companion.sheet.initiativeBonus
    }))
  ]

  const rolled: Array<{ combatant: Combatant; dexterity: number }> = party.map((entry) => ({
    dexterity: entry.sheet.abilities.dex,
    combatant: {
      id: entry.sheet.id,
      name: entry.sheet.name,
      kind: entry.kind,
      characterId: entry.sheet.id,
      hp: copyHitPoints(entry.sheet.hp),
      ac: entry.sheet.ac,
      initiative: rollD20() + entry.initiativeBonus,
      conditions: [...entry.sheet.conditions],
      isActive: false,
      economy: { ...EMPTY_COMBAT_ECONOMY }
    }
  }))

  for (const enemy of enemies) {
    rolled.push({
      dexterity: enemy.dexterity,
      combatant: {
        id: enemy.id,
        name: enemy.name,
        kind: 'enemy',
        hp: { current: enemy.maxHp, max: enemy.maxHp, temp: 0 },
        ac: enemy.ac,
        initiative: rollD20() + enemy.initiativeBonus,
        conditions: [],
        isActive: false,
        economy: { ...EMPTY_COMBAT_ECONOMY }
      }
    })
  }

  const ordered = [...rolled].sort((left, right) => {
    if (right.combatant.initiative !== left.combatant.initiative) {
      return right.combatant.initiative - left.combatant.initiative
    }
    if (right.dexterity !== left.dexterity) {
      return right.dexterity - left.dexterity
    }
    return left.combatant.name.localeCompare(right.combatant.name, 'ru')
  })

  const firstLiving = ordered.findIndex((entry) => isAlive(entry.combatant))
  const combatants = ordered.map((entry, index) => ({
    ...entry.combatant,
    isActive: index === firstLiving
  }))
  const first = combatants[firstLiving]

  const log = [
    `Бой «Засада гоблинов» начался.`,
    ...combatants.map(
      (combatant) => `Инициатива: ${combatant.name} — ${combatant.initiative}.`
    )
  ]
  if (first !== undefined) {
    log.push(`Ход: ${first.name}.`)
  }

  const combat = CombatStateSchema.parse({
    id: `combat-${normalizedId}`,
    encounterId: normalizedId,
    round: 1,
    turnIndex: Math.max(0, firstLiving),
    status: 'active',
    combatants,
    log
  })

  return { ...snapshot, combat }
}

function applyDamage(
  hp: { current: number; max: number; temp: number },
  damage: number
): { current: number; max: number; temp: number } {
  const absorbed = Math.min(hp.temp, damage)
  const remaining = damage - absorbed
  return {
    current: Math.max(0, hp.current - remaining),
    max: hp.max,
    temp: hp.temp - absorbed
  }
}

function resolveMockAttack(snapshot: GameSnapshot, actorId: string, targetId: string): GameSnapshot {
  const combat = snapshot.combat
  if (combat === null) {
    throw new Error('Бой не начат.')
  }
  if (combat.status === 'ended') {
    throw new Error('Бой уже завершён.')
  }
  if (combat.status !== 'active') {
    throw new Error('Бой ещё не начался.')
  }

  const actor = combat.combatants.find((combatant) => combatant.id === actorId)
  const target = combat.combatants.find((combatant) => combatant.id === targetId)
  if (actor === undefined) throw new Error(`Участник боя не найден: ${actorId}.`)
  if (target === undefined) throw new Error(`Участник боя не найден: ${targetId}.`)
  if (actor.id === target.id) throw new Error('Нельзя атаковать самого себя.')
  if (!isAlive(actor)) throw new Error(`${actor.name} не может действовать: 0 HP.`)
  if (!isAlive(target)) throw new Error(`${target.name} уже повержен.`)
  if (!actor.isActive) throw new Error(`Сейчас не ход ${actor.name}.`)
  if (actor.kind !== 'player') throw new Error('В mock вручную атакует только игрок.')

  const actorSheet = findSheet(snapshot, actor.characterId ?? actor.id)
  const maxAttacks = mockMaxAttacksPerAction(actorSheet)
  let economy = { ...EMPTY_COMBAT_ECONOMY, ...actor.economy }
  if (economy.attacksRemaining > 0) {
    economy = { ...economy, attacksRemaining: economy.attacksRemaining - 1 }
  } else if (economy.actionUsed) {
    throw new Error('Действие уже использовано.')
  } else {
    economy = {
      ...economy,
      actionUsed: true,
      attacksRemaining: Math.max(0, maxAttacks - 1)
    }
  }

  const updatedActor: Combatant = { ...actor, economy }

  const natural = rollD20()
  const total = natural + DEFAULT_ATTACK_BONUS
  const critical = natural === 20
  const automaticMiss = natural === 1
  const hit = critical || (!automaticMiss && total >= target.ac)

  let damage = 0
  if (hit) {
    damage = critical
      ? rollDamage(`2d8+3`)
      : rollDamage(DEFAULT_DAMAGE_EXPRESSION)
  }

  const damageResult = hit ? damageCombatant(snapshot, target, damage) : null
  const hp = damageResult?.combatant.hp ?? copyHitPoints(target.hp)
  const updatedTarget: Combatant = damageResult?.combatant ?? target
  let updatedCombatants = combat.combatants.map((combatant) => {
    if (combatant.id === updatedTarget.id) return updatedTarget
    if (combatant.id === updatedActor.id) return updatedActor
    return combatant
  })
  if (damageResult?.brokenConcentrationSpellId !== undefined) {
    updatedCombatants = removeMockConditionsBySource(
      updatedCombatants,
      damageResult.brokenConcentrationSpellId
    )
  }

  const attackText =
    `Атака ${actor.name} по ${target.name}: ` +
    `${natural} ${formatModifier(DEFAULT_ATTACK_BONUS)} = ${total} против AC ${target.ac}`
  const log = [...combat.log]
  if (critical) {
    log.push(`${attackText} — критическое попадание!`)
  } else if (hit) {
    log.push(`${attackText} — попадание.`)
  } else if (automaticMiss) {
    log.push(`${attackText} — промах (натуральная 1).`)
  } else {
    log.push(`${attackText} — промах.`)
  }
  if (hit) {
    log.push(`Урон: ${damage} (${DEFAULT_DAMAGE_EXPRESSION}). ${target.name}: ${hp.current}/${hp.max} HP.`)
    if (damageResult !== null) log.push(...damageResult.logs)
    if (hp.current === 0) log.push(`${target.name} повержен.`)
  }

  return {
    ...snapshot,
    combat: {
      ...combat,
      combatants: updatedCombatants,
      log
    }
  }
}

/* Spellcasting ---------------------------------------------------------- */

const SPELLCASTING_ABILITY: Record<string, Ability> = {
  artificer: 'int',
  bard: 'cha',
  cleric: 'wis',
  druid: 'wis',
  paladin: 'cha',
  ranger: 'wis',
  sorcerer: 'cha',
  warlock: 'cha',
  wizard: 'int'
}

const ABILITY_LABELS_RU: Record<Ability, string> = {
  str: 'Сила',
  dex: 'Ловкость',
  con: 'Телосложение',
  int: 'Интеллект',
  wis: 'Мудрость',
  cha: 'Харизма'
}

function primaryClassId(sheet: CharacterSheet): string | undefined {
  return [...sheet.classes].sort((left, right) => right.level - left.level)[0]?.classId
}

function spellcastingAbility(sheet: CharacterSheet): Ability {
  const classId = primaryClassId(sheet)
  if (classId === undefined) return 'cha'
  return SPELLCASTING_ABILITY[classId] ?? 'cha'
}

function spellAttackBonus(sheet: CharacterSheet): number {
  return sheet.proficiencyBonus + abilityModifier(sheet.abilities[spellcastingAbility(sheet)])
}

function spellSaveDc(sheet: CharacterSheet): number {
  return 8 + spellAttackBonus(sheet)
}

function findSheet(snapshot: GameSnapshot, characterId: string): CharacterSheet | undefined {
  if (snapshot.character.id === characterId) return snapshot.character
  return snapshot.companions.find((companion) => companion.sheet.id === characterId)?.sheet
}

function mockMaxAttacksPerAction(sheet: CharacterSheet | undefined): number {
  if (sheet === undefined) return 1
  const extraAttack =
    sheet.features.some((feature) => feature.id === 'extra-attack') ||
    sheet.classes.some(
      (entry) =>
        (entry.classId === 'fighter' && entry.level >= 5) ||
        (entry.classId === 'bard' &&
          entry.subclassId === 'college-of-swords' &&
          entry.level >= 6)
    )
  return extraAttack ? 2 : 1
}

function withUpdatedSheet(
  snapshot: GameSnapshot,
  sheetId: string,
  sheet: CharacterSheet
): GameSnapshot {
  if (snapshot.character.id === sheetId) {
    return { ...snapshot, character: sheet }
  }
  return {
    ...snapshot,
    companions: snapshot.companions.map((companion) =>
      companion.sheet.id === sheetId ? { ...companion, sheet } : companion
    )
  }
}

function syncCombatSheet(sheet: CharacterSheet, combat: CombatState): CharacterSheet {
  const combatant = combat.combatants.find(
    (candidate) => candidate.id === sheet.id || candidate.characterId === sheet.id
  )
  if (combatant === undefined) return sheet
  return {
    ...sheet,
    hp: { ...combatant.hp },
    conditions: [...combatant.conditions]
  }
}

function syncCombatSheets(snapshot: GameSnapshot): GameSnapshot {
  const combat = snapshot.combat
  if (combat === null) return snapshot
  return {
    ...snapshot,
    character: syncCombatSheet(snapshot.character, combat),
    companions: snapshot.companions.map((companion) => ({
      ...companion,
      sheet: syncCombatSheet(companion.sheet, combat)
    }))
  }
}

function spendSpellSlot(sheet: CharacterSheet, slotLevel: number): CharacterSheet {
  const key = String(slotLevel)
  const slot = sheet.spellSlots[key]
  if (slot === undefined) {
    throw new Error(`У ${sheet.name} нет ячеек ${slotLevel} уровня.`)
  }
  if (slot.used >= slot.max) {
    throw new Error(`У ${sheet.name} не осталось ячеек ${slotLevel} уровня.`)
  }
  return {
    ...sheet,
    spellSlots: {
      ...sheet.spellSlots,
      [key]: { ...slot, used: slot.used + 1 }
    }
  }
}

function isBonusActionSpell(spell: Spell): boolean {
  return /бонус|bonus/i.test(spell.castingTime)
}

function spendCastingEconomy(combatant: Combatant, spell: Spell): Combatant {
  const economy = { ...EMPTY_COMBAT_ECONOMY, ...combatant.economy }
  const normalized = spell.castingTime.toLocaleLowerCase('ru')
  if (/реакц|reaction/.test(normalized)) {
    if (economy.reactionUsed) {
      throw new Error(`${combatant.name} уже потратил реакцию в этом ходу.`)
    }
    return {
      ...combatant,
      economy: { ...economy, reactionUsed: true }
    }
  }

  if (isBonusActionSpell(spell)) {
    if (economy.bonusActionUsed) {
      throw new Error(`${combatant.name} уже потратил бонусное действие в этом ходу.`)
    }
    if (economy.leveledSpellCast) {
      throw new Error(
        `${combatant.name} уже сотворил заклинание с ячейкой в этом ходу — ` +
          'бонусное заклинание больше недоступно.'
      )
    }
    return {
      ...combatant,
      economy: {
        ...economy,
        bonusActionUsed: true,
        bonusActionSpellCast: true,
        leveledSpellCast: economy.leveledSpellCast || spell.level > 0
      }
    }
  }

  if (economy.actionUsed) {
    throw new Error(`${combatant.name} уже потратил действие в этом ходу.`)
  }
  if (economy.bonusActionSpellCast && spell.level > 0) {
    throw new Error(
      'После бонусного заклинания в этот ход можно сотворить только заговор ' +
        'с временем сотворения «1 действие».'
    )
  }
  return {
    ...combatant,
    economy: {
      ...economy,
      actionUsed: true,
      leveledSpellCast: economy.leveledSpellCast || spell.level > 0
    }
  }
}

function savingThrowBonus(
  snapshot: GameSnapshot,
  target: Combatant,
  ability: Ability
): number {
  const sheet = findSheet(snapshot, target.characterId ?? target.id)
  if (sheet === undefined) return 0
  const proficient = sheet.savingThrowProficiencies.includes(ability)
  return abilityModifier(sheet.abilities[ability]) + (proficient ? sheet.proficiencyBonus : 0)
}

function replaceCombatant(
  combatants: readonly Combatant[],
  updated: Combatant
): Combatant[] {
  return combatants.map((combatant) => (combatant.id === updated.id ? updated : combatant))
}

function spellNameForCombatant(
  snapshot: GameSnapshot,
  combatant: Combatant,
  spellId: string
): string {
  const sheet = findSheet(snapshot, combatant.characterId ?? combatant.id)
  return sheet?.spells.find((spell) => spell.id === spellId)?.name ?? spellId
}

interface MockConcentrationResult {
  combatant: Combatant
  broken: boolean
  sourceSpellId?: string
  logs: string[]
}

/**
 * Phase-2 concentration parity: damage forces a CON save with
 * DC max(10, floor(damage / 2)). A failure drops concentration; the caller
 * removes conditions linked to the broken spell via `conditionSources`.
 */
function checkMockConcentration(
  snapshot: GameSnapshot,
  target: Combatant,
  damage: number
): MockConcentrationResult {
  const spellId = target.concentrationSpellId
  if (spellId === undefined || damage <= 0) {
    return { combatant: target, broken: false, logs: [] }
  }

  const dc = Math.max(10, Math.floor(damage / 2))
  const natural = rollD20()
  const bonus = savingThrowBonus(snapshot, target, 'con')
  const total = natural + bonus
  const saved = total >= dc
  const rollLine =
    `Концентрация ${target.name} (ТЕЛ): ${natural} ${formatModifier(bonus)} = ${total} ` +
    `против СЛ ${dc} — ${saved ? 'успех' : 'провал'}`

  if (saved) {
    return { combatant: target, broken: false, logs: [`${rollLine}.`] }
  }

  const { concentrationSpellId: previousSpellId, ...rest } = target

  return {
    combatant: rest,
    broken: true,
    sourceSpellId: spellId,
    logs: [
      `${rollLine}. Концентрация на «${spellNameForCombatant(snapshot, target, spellId)}» прервана.`
    ]
  }
}

interface MockDamageResult {
  combatant: Combatant
  hp: number
  logs: string[]
  /** Set when damage broke concentration; conditions from this spell must be cleared. */
  brokenConcentrationSpellId?: string
}

function damageCombatant(
  snapshot: GameSnapshot,
  target: Combatant,
  damage: number
): MockDamageResult {
  const hp = applyDamage(target.hp, damage)
  const conditions = [...target.conditions]
  if (hp.current === 0) {
    const defeated = target.kind === 'enemy' ? 'dead' : 'unconscious'
    if (!conditions.includes(defeated)) conditions.push(defeated)
  }

  let combatant: Combatant = {
    ...target,
    hp,
    conditions,
    isActive: hp.current > 0 ? target.isActive : false
  }

  const logs: string[] = []
  let brokenConcentrationSpellId: string | undefined
  if (damage > 0) {
    const concentration = checkMockConcentration(snapshot, combatant, damage)
    combatant = concentration.combatant
    logs.push(...concentration.logs)
    if (concentration.broken) {
      brokenConcentrationSpellId = concentration.sourceSpellId
    }
  }

  return { combatant, hp: hp.current, logs, brokenConcentrationSpellId }
}

function healCombatant(target: Combatant, healing: number): { combatant: Combatant; hp: number } {
  const hp = {
    current: Math.min(target.hp.max, target.hp.current + healing),
    max: target.hp.max,
    temp: target.hp.temp
  }
  const conditions =
    target.kind === 'enemy'
      ? [...target.conditions]
      : target.conditions.filter((condition) => condition !== 'unconscious' && condition !== 'dead')
  return {
    hp: hp.current,
    combatant: { ...target, hp, conditions }
  }
}

function selectSpellTargets(
  combatants: readonly Combatant[],
  caster: Combatant,
  effect: SpellEffect,
  targetIds: readonly string[]
): Combatant[] {
  if (effect.target === 'self') {
    return [caster]
  }
  if (effect.target === 'all-enemies') {
    return combatants.filter(
      (combatant) => combatant.kind === 'enemy' && isAlive(combatant)
    )
  }

  if (targetIds.length !== 1) {
    throw new Error('Заклинание требует ровно одну цель.')
  }
  const targetId = targetIds[0]
  if (targetId === undefined) {
    throw new Error('Выберите цель заклинания.')
  }
  const target = combatants.find((combatant) => combatant.id === targetId)
  if (target === undefined) throw new Error(`Участник боя не найден: ${targetId}.`)
  return [target]
}

function resolveMockSpellCast(
  snapshot: GameSnapshot,
  intent: Extract<GameIntent, { type: 'spell.cast' }>
): GameSnapshot {
  const combat = snapshot.combat
  if (combat === null) {
    throw new Error('Заклинания доступны только в бою.')
  }
  if (combat.status === 'ended') {
    throw new Error('Бой уже завершён.')
  }
  if (combat.status !== 'active') {
    throw new Error('Бой ещё не начался.')
  }

  const actor = combat.combatants.find((combatant) => combatant.id === intent.actorId)
  if (actor === undefined) throw new Error(`Участник боя не найден: ${intent.actorId}.`)
  if (!isAlive(actor)) throw new Error(`${actor.name} не может действовать: 0 HP.`)
  if (actor.conditions.includes('incapacitated')) {
    throw new Error(`${actor.name} недееспособен и не может кастовать.`)
  }
  if (!actor.isActive) throw new Error(`Сейчас не ход ${actor.name}.`)

  const sheet = findSheet(snapshot, actor.characterId ?? actor.id)
  if (sheet === undefined) {
    throw new Error(`Лист персонажа не найден: ${intent.actorId}.`)
  }

  const spell = sheet.spells.find((entry) => entry.id === intent.spellId)
  if (spell === undefined) {
    throw new Error(`Заклинание «${intent.spellId}» не найдено у ${sheet.name}.`)
  }

  const slotLevel = intent.slotLevel ?? spell.level
  if (spell.level > 0 && slotLevel < spell.level) {
    throw new Error(
      `Для ${spell.name} нужна ячейка ${spell.level} уровня или выше (указана ${slotLevel}).`
    )
  }

  const updatedSheet = spell.level > 0 ? spendSpellSlot(sheet, slotLevel) : sheet
  const previousConcentrationSpellId = actor.concentrationSpellId
  let caster = spendCastingEconomy(actor, spell)
  let combatants = combat.combatants
  const logs = [...combat.log]

  if (spell.concentration) {
    if (previousConcentrationSpellId !== undefined && previousConcentrationSpellId !== spell.id) {
      const previousName =
        sheet.spells.find(
          (candidate) => candidate.id === previousConcentrationSpellId
        )?.name ?? previousConcentrationSpellId
      logs.push(`${caster.name} прерывает концентрацию на «${previousName}».`)
    }
    caster = { ...caster, concentrationSpellId: spell.id }
  }

  combatants = replaceCombatant(combatants, caster)
  if (spell.concentration && previousConcentrationSpellId !== undefined) {
    combatants = removeMockConditionsBySource(combatants, previousConcentrationSpellId)
  }
  logs.push(
    `${caster.name} применяет ${spell.name}` +
      (spell.level > 0 ? ` (ячейка ${slotLevel} ур.).` : '.')
  )

  const control = controlSpellOverride(spell.id)
  const effect = spell.effect
  if (control !== undefined) {
    const targetIds = [...new Set(intent.targetIds)]
    if (targetIds.length !== 1) {
      throw new Error(`Заклинание «${spell.name}» требует ровно одну цель.`)
    }
    const targetId = targetIds[0]
    if (targetId === undefined) {
      throw new Error(`Заклинание «${spell.name}» требует ровно одну цель.`)
    }
    const targetSheets: Record<string, CharacterSheet | undefined> = {}
    for (const combatant of combatants) {
      targetSheets[combatant.id] =
        combatant.kind === 'enemy'
          ? undefined
          : findSheet(snapshot, combatant.characterId ?? combatant.id)
    }
    const resolution = resolveControlSpell({
      combat: { ...combat, combatants },
      caster,
      override: control,
      targetId,
      dc: controlSpellSaveDc(sheet),
      targetSheets
    })
    combatants = resolution.combat.combatants
    logs.push(...resolution.logs)
    if (!resolution.applied && control.concentration) {
      combatants = combatants.map((combatant) => {
        if (combatant.id !== caster.id || combatant.concentrationSpellId !== control.spellId) {
          return combatant
        }
        const rest: Combatant = { ...combatant }
        delete rest.concentrationSpellId
        return rest
      })
      logs.push(
        `Концентрация на «${spell.name}» не требуется: цель успешно сопротивлялась.`
      )
    }
  } else if (effect === undefined) {
    logs.push(`${spell.name}: эффект разрешается по описанию (guided).`)
  } else {
    const targets = selectSpellTargets(combatants, caster, effect, intent.targetIds)
    if (targets.length === 0) {
      logs.push(`${spell.name}: подходящих целей нет.`)
    }

    for (const target of targets) {
      const current =
        combatants.find((combatant) => combatant.id === target.id) ?? target

      if (effect.kind === 'heal') {
        if (current.kind === 'enemy') {
          logs.push(`${spell.name}: врага лечить нельзя.`)
          continue
        }
        if (!isAlive(current)) {
          logs.push(`${spell.name}: ${current.name} уже повержен — лечение не сработает.`)
          continue
        }
        const healing = rollDamage(effect.heal ?? '1d4')
        const result = healCombatant(current, healing)
        combatants = replaceCombatant(combatants, result.combatant)
        logs.push(
          `${current.name} восстанавливает ${result.hp - current.hp.current} хитов ` +
            `(${result.hp}/${current.hp.max} HP).`
        )
        continue
      }

      if (effect.kind === 'condition') {
        if (effect.condition === undefined) {
          logs.push(`${spell.name}: условие не задано.`)
          continue
        }
        if (current.kind !== 'enemy') {
          logs.push(`${spell.name}: целью условия должен быть враг.`)
          continue
        }
        if (!isAlive(current)) {
          logs.push(`${current.name} уже повержен — цель пропущена.`)
          continue
        }
        const updated = applyMockCondition(current, effect.condition, {
          rounds: conditionRoundsForDuration(effect.conditionDuration),
          sourceSpellId: spell.id
        })
        combatants = replaceCombatant(combatants, updated)
        logs.push(`${current.name} получает состояние «${effect.condition}».`)
        continue
      }

      if (effect.kind === 'utility') {
        logs.push(`${spell.name}: эффект разрешается по описанию (utility).`)
        continue
      }

      if (current.kind !== 'enemy') {
        logs.push(`${spell.name}: целью урона должен быть враг.`)
        continue
      }
      if (!isAlive(current)) {
        logs.push(`${current.name} уже повержен — цель пропущена.`)
        continue
      }

      if (effect.kind === 'attack') {
        if (effect.damage === undefined) {
          logs.push(`${spell.name}: урон не задан.`)
          continue
        }
        const natural = rollD20()
        const bonus = spellAttackBonus(sheet)
        const total = natural + bonus
        const critical = natural === 20
        const hit = critical || (natural !== 1 && total >= current.ac)
        const damage = hit ? rollDamage(effect.damage) : 0
        const result = hit ? damageCombatant(snapshot, current, damage) : null
        if (result !== null) {
          combatants = replaceCombatant(combatants, result.combatant)
          if (result.brokenConcentrationSpellId !== undefined) {
            combatants = removeMockConditionsBySource(
              combatants,
              result.brokenConcentrationSpellId
            )
          }
        }
        logs.push(
          `Атака заклинанием по ${current.name}: ${natural} ${formatModifier(bonus)} = ${total} ` +
            `против AC ${current.ac} — ${hit ? 'попадание' : 'промах'}.`
        )
        if (hit && result !== null) {
          logs.push(
            `Урон: ${damage}${effect.damageType !== undefined ? ` (${effect.damageType})` : ''}. ` +
              `${current.name}: ${result.hp}/${current.hp.max} HP.`
          )
          logs.push(...result.logs)
        }
        continue
      }

      // save
      const ability = effect.saveAbility ?? 'dex'
      const natural = rollD20()
      const bonus = savingThrowBonus(snapshot, current, ability)
      const total = natural + bonus
      const saved = total >= spellSaveDc(sheet)
      logs.push(
        `Спасбросок ${current.name} (${ABILITY_LABELS_RU[ability]}): ` +
          `${natural} ${formatModifier(bonus)} = ${total} против СЛ ${spellSaveDc(sheet)} — ` +
          `${saved ? 'успех' : 'провал'}.`
      )

      if (!saved && effect.condition !== undefined) {
        const conditioned = applyMockCondition(current, effect.condition, {
          rounds: conditionRoundsForDuration(effect.conditionDuration),
          sourceSpellId: spell.id
        })
        combatants = replaceCombatant(combatants, conditioned)
        logs.push(`${current.name} получает состояние «${effect.condition}».`)
      }

      if (effect.damage !== undefined) {
        const raw = rollDamage(effect.damage)
        const damage = saved ? (effect.halfOnSave ? Math.floor(raw / 2) : 0) : raw
        if (damage > 0) {
          const damageTarget =
            combatants.find((combatant) => combatant.id === current.id) ?? current
          const result = damageCombatant(snapshot, damageTarget, damage)
          combatants = replaceCombatant(combatants, result.combatant)
          if (result.brokenConcentrationSpellId !== undefined) {
            combatants = removeMockConditionsBySource(
              combatants,
              result.brokenConcentrationSpellId
            )
          }
          logs.push(
            `Урон: ${damage}${effect.damageType !== undefined ? ` (${effect.damageType})` : ''}. ` +
              `${current.name}: ${result.hp}/${current.hp.max} HP.`
          )
          logs.push(...result.logs)
          if (result.hp === 0) logs.push(`${current.name} повержен.`)
        }
      }
    }
  }

  if (spell.concentration) {
    logs.push(`${caster.name} концентрируется на ${spell.name}.`)
  }

  const nextCombat: CombatState = {
    ...combat,
    combatants,
    log: logs
  }

  return syncCombatSheets(
    withUpdatedSheet({ ...snapshot, combat: nextCombat }, sheet.id, updatedSheet)
  )
}

function finishMockCombat(combat: CombatState, survivor: Combatant | undefined): CombatState {
  const message =
    survivor === undefined
      ? 'Бой завершён: все участники повержены.'
      : `Бой завершён: ${survivor.name} остался единственным живым.`
  return {
    ...combat,
    status: 'ended',
    combatants: combat.combatants.map((combatant) => ({ ...combatant, isActive: false })),
    log: [...combat.log, message]
  }
}

function advanceMockTurn(combat: CombatState): CombatState {
  if (combat.status === 'ended') throw new Error('Бой уже завершён.')
  if (combat.status !== 'active') throw new Error('Бой ещё не начался.')

  const living = combat.combatants.filter(isAlive)
  if (living.length <= 1) {
    return finishMockCombat(combat, living[0])
  }

  const total = combat.combatants.length
  let index = combat.turnIndex
  let round = combat.round
  let nextIndex = -1

  for (let step = 0; step < total; step += 1) {
    index = (index + 1) % total
    if (index === 0) round += 1
    const candidate = combat.combatants[index]
    if (candidate !== undefined && isAlive(candidate)) {
      nextIndex = index
      break
    }
  }

  if (nextIndex === -1) {
    return finishMockCombat(combat, undefined)
  }

  const next = combat.combatants[nextIndex]
  if (next === undefined) {
    return finishMockCombat(combat, undefined)
  }

  let combatants = combat.combatants.map((combatant, combatantIndex) => ({
    ...combatant,
    isActive: combatantIndex === nextIndex,
    ...(combatantIndex === nextIndex
      ? { economy: { ...EMPTY_COMBAT_ECONOMY } }
      : {})
  }))

  const log = [...combat.log]
  if (round !== combat.round) {
    const ticked = tickMockRoundConditions(combatants)
    combatants = ticked.combatants
    for (const entry of ticked.expired) {
      log.push(`Состояние «${entry.condition}» у ${entry.combatantName} истекло.`)
    }
  }
  log.push(round === combat.round ? `Ход: ${next.name}.` : `Раунд ${round}. Ход: ${next.name}.`)

  return {
    ...combat,
    round,
    turnIndex: nextIndex,
    combatants,
    log
  }
}

/* Intent reducer -------------------------------------------------------- */

function reduceMockIntent(snapshot: GameSnapshot, intent: GameIntent): GameSnapshot {
  switch (intent.type) {
    case 'dice.roll': {
      const result = performRoll(intent.request)
      return { ...snapshot, diceHistory: [...snapshot.diceHistory, result] }
    }

    case 'journal.add': {
      const entry: JournalEntry = {
        id: createId('journal'),
        title: intent.entry.title,
        body: intent.entry.body,
        important: intent.entry.important,
        tags: [...intent.entry.tags],
        createdAt: new Date().toISOString()
      }
      if (intent.entry.sessionId !== undefined) entry.sessionId = intent.entry.sessionId
      return { ...snapshot, journal: [...snapshot.journal, entry] }
    }

    case 'journal.toggle-important': {
      const found = snapshot.journal.some((entry) => entry.id === intent.id)
      if (!found) throw new Error(`Запись журнала не найдена: ${intent.id}.`)
      return {
        ...snapshot,
        journal: snapshot.journal.map((entry) =>
          entry.id === intent.id ? { ...entry, important: !entry.important } : entry
        )
      }
    }

    case 'journal.delete': {
      const found = snapshot.journal.some((entry) => entry.id === intent.id)
      if (!found) throw new Error(`Запись журнала не найдена: ${intent.id}.`)
      return {
        ...snapshot,
        journal: snapshot.journal.filter((entry) => entry.id !== intent.id)
      }
    }

    case 'npc.upsert': {
      const name = intent.npc.name.trim()
      if (name === '') throw new Error('Имя NPC не может быть пустым.')
      const normalized = name.toLocaleLowerCase('ru')
      const existing = snapshot.npcs.find(
        (npc) => npc.name.trim().toLocaleLowerCase('ru') === normalized
      )

      const card: NpcCard = {
        id: existing?.id ?? createId('npc'),
        name,
        role: intent.npc.role,
        faction: intent.npc.faction,
        location: intent.npc.location,
        attitude: existing?.attitude ?? 0,
        goals: [...intent.npc.goals],
        fears: [...intent.npc.fears],
        notes: intent.npc.notes
      }
      const lastSeen = intent.npc.lastSeen ?? existing?.lastSeen
      if (lastSeen !== undefined) card.lastSeen = lastSeen

      return {
        ...snapshot,
        npcs:
          existing === undefined
            ? [...snapshot.npcs, card]
            : snapshot.npcs.map((npc) => (npc.id === existing.id ? card : npc))
      }
    }

    // The browser demo delegates combat to the same pure core reducer as the
    // Electron host, including setup/begin/move and the scripted turn loop.
    // This keeps the demo and production combat state identical. There is no
    // public combat-start intent: the demo has no AI director to propose one.
    case 'combat.begin':
    case 'combat.move':
    case 'combat.attack':
    case 'combat.next-turn':
    case 'combat.end':
      return reduceGameIntent(snapshot, intent)

    case 'spell.cast':
      return resolveMockSpellCast(snapshot, intent)

    case 'character.create':
      if (snapshot.combat !== null && snapshot.combat.status === 'active') {
        throw new Error('Завершите текущий бой перед созданием нового персонажа.')
      }
      // The browser demo plays the host: use the same pure builder as the
      // Electron main process so the resulting sheet matches production rules.
      return { ...snapshot, character: buildCharacter(intent.build) }

    case 'inventory.toggle-equip': {
      // Keep the browser demo in step with the core reducer, including hand
      // limits, shield conflicts and two-handed weapons.
      const inventory = toggleEquippedItem(snapshot.character.inventory, intent.itemId)
      const character: CharacterSheet = { ...snapshot.character, inventory }
      return {
        ...snapshot,
        character: { ...character, ac: computeArmorClass(character, inventory) }
      }
    }

    // The browser demo has no main-process trade service or ledger. Trade is
    // still exercised by the Electron host and the W4 test harness.
    case 'trade.open':
    case 'trade.quote':
    case 'trade.commit':
    case 'trade.close':
      throw new Error('Торговля доступна только в настольном хосте.')

    default:
      return assertNever(intent)
  }
}

function assertNever(value: never): never {
  throw new Error(`Демо-режим не поддерживает интент: ${JSON.stringify(value)}.`)
}

/* AI stubs -------------------------------------------------------------- */

function cloneSettings(settings: AiSettings): AiSettings {
  return { ...settings, headers: { ...settings.headers } }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/**
 * Browser demo stand-in for the main-owned director context. The renderer
 * sends only `playerIntent`; scene and party come from the mock snapshot just
 * as they do from the authoritative snapshot in Electron.
 */
function createMockNarration(
  snapshot: GameSnapshot,
  request: DirectorTurnRequest
): DirectorTurnResponse {
  const intent = request.playerIntent.trim()
  const focus = intent.length > 0 ? `«${intent}»` : 'осмотреться'
  const scene =
    snapshot.combat?.status === 'active'
      ? `Бой, раунд ${snapshot.combat.round}.`
      : `${snapshot.world.name}. ${snapshot.world.setting.region}.`
  const party = [
    snapshot.character.name,
    ...snapshot.companions.map((companion) => companion.sheet.name)
  ]

  return {
    narration:
      `(Демо-режим без сети) ${scene} ` +
      `Вы выбираете ${focus}. Ветер несёт запах мокрой хвои, где-то впереди хрустит ветка, ` +
      `а тени под мостом становятся чуть гуще. Мастер ждёт вашего следующего шага.`,
    addressed: party.slice(0, 1),
    suggestions: ['Осмотреть следы у моста', 'Спросить Крика о засаде', 'Подготовить укрытие'],
    proposal: null,
    usage: { inputTokens: 320, outputTokens: 96, costUsd: 0.0009 }
  }
}

function createMockApiInternal(): DndApi {
  let snapshot = createMockSnapshot()
  let settings = AiSettingsSchema.parse({})
  let hasApiKey = false
  const chatMessages: ChatMessage[] = []
  let chatSeq = 0

  // Browser-only Polygon sandbox. It mirrors the Electron route: a clone with
  // no save, storage or death port, and a single replaceable session.
  let polygonSnapshot: GameSnapshot | null = null
  let polygonScenarioId: PolygonScenarioId = DEFAULT_POLYGON_SCENARIO_ID

  const polygonState = (): TestSessionState => {
    if (polygonSnapshot === null) {
      throw new Error('Полигон не открыт.')
    }
    return {
      enabled: false,
      status: 'ready',
      sessionId: polygonSnapshot.sessionId,
      kind: 'combat',
      scenarioId: polygonScenarioId,
      merchantId: null,
      dirty: true,
      snapshot: cloneSnapshot(polygonSnapshot),
      combat:
        polygonSnapshot.combat === null
          ? null
          : structuredClone(polygonSnapshot.combat),
      tradePreview: null
    }
  }

  // Switcher/hero demo state. The browser host has no hero rows, so every
  // roster is empty and hero actions fail with the same typed outcome the
  // renderer handles in Electron. It never touches storage or IPC.
  let mockWorlds: WorldSummaryView[] = [
    WorldSummarySchema.parse({
      id: snapshot.world.id,
      name: snapshot.world.name,
      ...(snapshot.world.customGenre === undefined
        ? {}
        : { customGenre: snapshot.world.customGenre }),
      genreId: snapshot.world.genreId,
      toneId: snapshot.world.toneId,
      sessionLength: snapshot.world.sessionLength,
      difficulty: snapshot.world.difficulty,
      hardcore: snapshot.world.hardcore,
      status: 'active',
      isActive: true,
      activeHeroId: null,
      archivedAt: null,
      createdAt: snapshot.world.createdAt,
      updatedAt: snapshot.campaign.startedAt,
      lastPlayedAt: snapshot.campaign.startedAt,
      heroCount: 0
    })
  ]

  const cloneWorld = (world: WorldSummaryView): WorldSummaryView => structuredClone(world)

  const mockOverview = (worldId: string): WorldOverviewView => {
    const world = mockWorlds.find((candidate) => candidate.id === worldId)
    if (world === undefined) {
      throw new Error('Мир не найден.')
    }
    return {
      world: cloneWorld(world),
      activeHeroId: null,
      activeHero: null,
      heroes: []
    }
  }

  return {
    game: {
      getSnapshot: async () => cloneSnapshot(snapshot),
      dispatch: async (intent) => {
        const reduced = reduceMockIntent(snapshot, intent)
        // Mirror the host: revision grows only after a successful dispatch.
        snapshot = { ...reduced, revision: snapshot.revision + 1 }
        return cloneSnapshot(snapshot)
      },
      startHero: async (request: StartHeroRequest): Promise<StartHeroResult> => {
        const parsed = StartHeroRequestSchema.parse(request)
        const world = mockWorlds.find((candidate) => candidate.id === parsed.worldId)
        if (world === undefined) {
          throw new Error('Мир не найден.')
        }
        if (
          world.status === 'archived' ||
          world.status === 'ending' ||
          world.status === 'ended' ||
          world.status === 'deleted'
        ) {
          throw new Error('Мир недоступен для новой сессии.')
        }

        const sheet = buildCharacter(parsed.build)
        const heroId = crypto.randomUUID()
        const sessionId = `session-${world.id}-${heroId}`
        const config = {
          ...createLegacyWorldConfig(),
          id: world.id,
          name: world.name,
          genreId: world.genreId,
          ...(world.customGenre === undefined
            ? {}
            : { customGenre: world.customGenre }),
          toneId: world.toneId,
          sessionLength: world.sessionLength,
          difficulty: world.difficulty,
          hardcore: world.hardcore,
          createdAt: world.createdAt
        }
        const startedAt = new Date().toISOString()

        snapshot = GameSnapshotSchema.parse({
          schemaVersion: 3,
          sessionId,
          revision: 0,
          world: config,
          worldId: world.id,
          heroId,
          heroProfile: {
            name: sheet.name,
            species: sheet.species,
            background: sheet.background,
            level: sheet.classes.reduce((total, entry) => total + entry.level, 0),
            classes: sheet.classes,
            bio: ''
          },
          companyId: `company-${heroId}`,
          campaign: {
            ...createLegacyCampaignState(sessionId),
            status: 'active',
            stage: 'prologue',
            arcNumber: 1,
            milestones: [],
            deadline: { kind: 'milestones', remaining: 0 },
            ending: null,
            startedAt,
            lastSessionId: sessionId
          },
          character: { ...sheet, id: heroId },
          companions: [],
          combat: null,
          trade: null,
          journal: [],
          npcs: [],
          diceHistory: []
        })

        mockWorlds = mockWorlds.map((candidate) =>
          candidate.id === world.id
            ? {
                ...candidate,
                activeHeroId: heroId,
                heroCount: candidate.heroCount + 1,
                updatedAt: startedAt,
                lastPlayedAt: startedAt
              }
            : candidate
        )
        chatMessages.length = 0
        chatSeq = 0

        return StartHeroResultSchema.parse({ snapshot: cloneSnapshot(snapshot) })
      },
      loadHeroSession: async (
        request: LoadHeroSessionRequest
      ): Promise<LoadHeroSessionResult> => {
        // The browser host has no persisted hero rows; mirror the host's typed
        // "no saved session" outcome so the menu disables the card.
        LoadHeroSessionRequestSchema.parse(request)
        throw new Error(NEW_GAME_SESSION_NOT_FOUND_MESSAGE)
      },
      successorState: async () => ({
        canCreate: false,
        heroId: null,
        heroName: null,
        hardcore: false,
        reason: 'no-dead-hero' as const
      }),
      sessionStatus: async () => {
        const active = mockWorlds.find((world) => world.isActive) ?? null
        const readOnly =
          active !== null &&
          (active.status === 'ended' || active.status === 'archived')
        return {
          worldId: active?.id ?? null,
          worldStatus: active?.status ?? null,
          heroId: null,
          heroStatus: null,
          readOnly,
          archived: active?.status === 'archived',
          hardcore: active?.hardcore ?? false,
          canFinalize: false
        }
      },
      finalizeHardcore: async () => ({
        worldId: null,
        worldStatus: null,
        heroId: null,
        heroStatus: null,
        readOnly: false,
        archived: false,
        hardcore: false,
        canFinalize: false
      })
    },
    polygon: {
      start: async (request: PolygonStartRequest = {}) => {
        if (snapshot.combat !== null && snapshot.combat.status !== 'ended') {
          throw new Error(
            'Сначала завершите текущий бой: полигон не запускается поверх реального боя.'
          )
        }
        const scenarioId = request.scenarioId ?? DEFAULT_POLYGON_SCENARIO_ID
        const base = cloneSnapshot(snapshot)
        const sandbox: GameSnapshot = {
          ...base,
          sessionId: `test-${crypto.randomUUID()}`,
          combat: null,
          trade: null,
          journal: [],
          npcs: [],
          diceHistory: []
        }
        const started = reduceGameIntent(sandbox, {
          type: 'combat.start',
          encounterId: scenarioId,
          sourceDirectiveId: `turn-polygon-${scenarioId}:0`
        })
        polygonScenarioId = scenarioId
        polygonSnapshot = { ...started, revision: sandbox.revision + 1 }
        return polygonState()
      },
      dispatch: async (request) => {
        if (polygonSnapshot === null) {
          throw new Error('Полигон не открыт.')
        }
        const reduced = reduceMockIntent(polygonSnapshot, request.intent)
        polygonSnapshot = {
          ...reduced,
          revision: polygonSnapshot.revision + 1
        }
        return polygonState()
      },
      close: async () => {
        polygonSnapshot = null
        return { closed: true }
      }
    },
    map: {
      list: async () => [],
      view: async () => {
        throw new Error('Карта доступна в приложении Electron.')
      },
      travel: async () => {
        throw new Error('Путешествие доступно в приложении Electron.')
      },
      packs: async () => [
        {
          id: 'valcaia-region',
          nameRu: 'Восточное побережье',
          nameEn: 'Eastern Coast',
          descriptionRu: '',
          descriptionEn: '',
          regionTemplateId: 'valcaia-region',
          startNodeId: 'n-burg-1'
        },
        {
          id: 'valcaia-west',
          nameRu: 'Западные пределы',
          nameEn: 'Western Marches',
          descriptionRu: '',
          descriptionEn: '',
          regionTemplateId: 'valcaia-west',
          startNodeId: 'n-burg-59'
        },
        {
          id: 'emerald-archipelago',
          nameRu: 'Изумрудный архипелаг',
          nameEn: 'Emerald Archipelago',
          descriptionRu: '',
          descriptionEn: '',
          regionTemplateId: 'emerald-archipelago',
          startNodeId: 'n-burg-1'
        },
        {
          id: 'frostfang-reach',
          nameRu: 'Морозный Предел',
          nameEn: 'Frostfang Reach',
          descriptionRu: '',
          descriptionEn: '',
          regionTemplateId: 'frostfang-reach',
          startNodeId: 'n-burg-1'
        },
        {
          id: 'faerun-1560',
          nameRu: 'Фаэрун, 1560 DR',
          nameEn: 'Faerûn, 1560 DR',
          descriptionRu: '',
          descriptionEn: '',
          regionTemplateId: 'faerun-1560',
          startNodeId: 'n-faerun-glubokovode'
        }
      ]
    },
    ai: {
      getSettings: async () => cloneSettings(settings),
      saveSettings: async (next) => {
        settings = AiSettingsSchema.parse(next)
        return cloneSettings(settings)
      },
      hasApiKey: async () => hasApiKey,
      setApiKey: async (key) => {
        if (key.trim().length === 0) {
          throw new Error('API-ключ не может быть пустым.')
        }
        // Never store the secret in the browser demo, even in memory.
        hasApiKey = true
      },
      importOpenCodeKey: async () => {
        // The browser demo has no access to the host filesystem.
        throw new Error(
          'Демо-режим: импорт из OpenCode доступен только в приложении Electron.'
        )
      },
      testConnection: async (): Promise<AiConnectionTest> => {
        await delay(320)
        if (!hasApiKey) {
          return {
            ok: false,
            message: 'Демо-режим: ключ не задан. Введите любой тестовый ключ, чтобы проверить интерфейс.',
            model: settings.model
          }
        }
        return {
          ok: true,
          message: 'Демо-режим: запрос к провайдеру не отправлялся.',
          model: settings.model,
          latencyMs: 42
        }
      },
      directorTurn: async (request) => {
        await delay(420)
        return createMockNarration(snapshot, request)
      },
      directorConfirm: async (
        request: DirectorConfirmRequest
      ): Promise<DirectorConfirmResponse> => {
        await delay(160)
        return {
          ok: false,
          decision: request.decision,
          applied: 0,
          status: 'unknown',
          message: 'В демо-режиме предложения мастера недоступны.'
        }
      }
    },
    settings: {
      // The browser demo has no provider connection, so it reports the
      // endpoint as unsupported instead of inventing a model catalogue.
      listModels: async (): Promise<AiModelListResult> => ({
        models: [],
        source: 'unavailable',
        code: 'not-supported'
      })
    },
    chat: {
      load: async (request = {}) => {
        const limit = request.limit ?? 200
        return chatMessages.slice(-limit).map((message) => structuredClone(message))
      },
      append: async (request) => {
        const existing = chatMessages.find((message) => message.id === request.id)
        if (existing !== undefined) {
          return structuredClone(existing)
        }

        chatSeq += 1
        const message = ChatMessageSchema.parse({
          id: request.id,
          worldId: snapshot.world.id,
          sessionId: request.sessionId ?? snapshot.world.id,
          role: request.role,
          text: request.text,
          addressed: request.addressed ?? [],
          suggestions: request.suggestions ?? [],
          seq: chatSeq,
          createdAt: new Date().toISOString()
        })
        chatMessages.push(message)
        return structuredClone(message)
      },
      page: async (request = {}) => {
        const beforeSeq = request.beforeSeq ?? chatSeq + 1
        const limit = request.limit ?? 50
        return chatMessages
          .filter((message) => message.seq < beforeSeq)
          .slice(-limit)
          .map((message) => structuredClone(message))
      },
      recap: async () => null
    },
    worlds: {
      preview: async (request: WorldPreviewRequest): Promise<WorldPreview> =>
        compileWorldDraftPreview(request.draft),
      create: async (request: WorldCreateRequest): Promise<WorldCreateResult> => {
        const parsed = WorldCreateRequestSchema.parse(request)
        if (parsed.hardcore && !parsed.hardcoreAcknowledged) {
          throw new Error('Hardcore acknowledgement is required.')
        }
        const now = new Date().toISOString()
        const world = WorldSummarySchema.parse({
          id: crypto.randomUUID(),
          name: parsed.draft.name,
          ...(parsed.draft.customGenre === undefined
            ? {}
            : { customGenre: parsed.draft.customGenre }),
          genreId: parsed.draft.genreId,
          toneId: parsed.draft.toneId,
          sessionLength: parsed.draft.sessionLength,
          difficulty: parsed.draft.difficulty,
          hardcore: parsed.hardcore,
          status: 'active',
          isActive: true,
          activeHeroId: null,
          archivedAt: null,
          createdAt: now,
          updatedAt: now,
          lastPlayedAt: now,
          heroCount: 0
        })
        mockWorlds = mockWorlds.map((candidate) => ({
          ...candidate,
          isActive: false
        }))
        mockWorlds.push(world)
        return WorldCreateResultSchema.parse({ world: cloneWorld(world) })
      },
      list: async (): Promise<WorldSummaryView[]> =>
        mockWorlds.map((world) => cloneWorld(world)),
      switch: async ({ worldId }): Promise<WorldOverviewView> => {
        const target = mockWorlds.find((world) => world.id === worldId)
        if (target === undefined) {
          throw new Error('Мир не найден.')
        }
        if (target.status === 'archived' || target.status === 'ended') {
          throw new Error('Мир недоступен для переключения.')
        }
        mockWorlds = mockWorlds.map((world) => ({
          ...world,
          isActive: world.id === worldId
        }))
        return mockOverview(worldId)
      },
      overview: async ({ worldId }): Promise<WorldOverviewView> =>
        mockOverview(worldId),
      archive: async ({ worldId }): Promise<WorldSummaryView> => {
        const target = mockWorlds.find((world) => world.id === worldId)
        if (target === undefined) {
          throw new Error('Мир не найден.')
        }
        if (target.isActive) {
          throw new Error('Активный мир нельзя архивировать.')
        }
        const archived = WorldSummarySchema.parse({
          ...target,
          status: 'archived',
          archivedAt: new Date().toISOString(),
          isActive: false
        })
        mockWorlds = mockWorlds.map((world) =>
          world.id === worldId ? archived : world
        )
        return cloneWorld(archived)
      },
      unarchive: async ({ worldId }): Promise<WorldSummaryView> => {
        const target = mockWorlds.find((world) => world.id === worldId)
        if (target === undefined) {
          throw new Error('Мир не найден.')
        }
        const restored = WorldSummarySchema.parse({
          ...target,
          status: 'active',
          archivedAt: null,
          isActive: false
        })
        mockWorlds = mockWorlds.map((world) =>
          world.id === worldId ? restored : world
        )
        return cloneWorld(restored)
      },
      delete: async ({ worldId }) => {
        const target = mockWorlds.find((world) => world.id === worldId)
        if (target === undefined) {
          return { deleted: false }
        }
        mockWorlds = mockWorlds.filter((world) => world.id !== worldId)
        if (target.isActive) {
          const fallback = mockWorlds.find(
            (world) => world.status !== 'archived' && world.status !== 'deleted'
          )
          mockWorlds = mockWorlds.map((world) => ({
            ...world,
            isActive: fallback !== undefined && world.id === fallback.id
          }))
        }
        return { deleted: true }
      }
    },
    heroes: {
      list: async (): Promise<[]> => [],
      create: async (): Promise<never> => {
        throw new Error('Создание героя недоступно в mock-хосте.')
      },
      createSuccessor: async (): Promise<never> => {
        throw new Error('Наследник недоступен в mock-хосте.')
      },
      switch: async (): Promise<never> => {
        throw new Error('Герой не найден.')
      },
      archive: async (): Promise<never> => {
        throw new Error('Герой не найден.')
      },
      delete: async () => ({ deleted: false }),
      active: async (): Promise<null> => null
    },
    app: {
      getVersion: async () => '0.1.0-demo'
    }
  }
}

/** Independent browser host instance (the store owns one instance). */
export function createMockApi(): DndApi {
  return createMockApiInternal()
}

let fallbackApi: DndApi | null = null

/** Preload bridge in Electron; shared mock host in a plain browser. */
export function resolveDndApi(): DndApi {
  if (typeof window !== 'undefined' && window.dnd) {
    return window.dnd
  }
  if (fallbackApi === null) {
    fallbackApi = createMockApiInternal()
  }
  return fallbackApi
}
