import type { Spell } from '../shared/contracts'

/**
 * Small Phase 0 spell pack for the bard and the Life cleric.
 * Every entry carries enough rules text for `guided` play; `full` entries are
 * limited to effects the Phase 0 engine can resolve without extra state.
 */
export const viciousMockery: Spell = {
  id: 'vicious-mockery',
  classes: ['bard'],
  name: 'Vicious Mockery',
  level: 0,
  school: 'Enchantment',
  castingTime: '1 action',
  range: '60 feet',
  components: ['V'],
  duration: 'Instantaneous',
  concentration: false,
  description:
    'Цель совершает спасбросок Мудрости против вашей СЛ заклинаний. При провале она получает 2d4 урона психической энергией (кантрип 5-го уровня) и помеху на следующий бросок атаки до конца своего следующего хода.',
  automation: 'guided',
  effect: {
    kind: 'save',
    target: 'one',
    saveAbility: 'wis',
    damage: '2d4',
    damageType: 'psychic',
    halfOnSave: false,
    automation: 'full'
  }
}

export const healingWord: Spell = {
  id: 'healing-word',
  classes: ['bard', 'cleric'],
  name: 'Healing Word',
  level: 1,
  school: 'Evocation',
  castingTime: '1 bonus action',
  range: '60 feet',
  components: ['V'],
  duration: 'Instantaneous',
  concentration: false,
  description:
    'Существо, которое вы видите, восстанавливает 1d4 + модификатор вашей базовой характеристики заклинаний хитов. На каждом уровне ячейки выше 1-го лечение увеличивается на 1d4.',
  automation: 'guided',
  effect: {
    kind: 'heal',
    target: 'one',
    heal: '1d4+3',
    upcastDice: '1d4',
    halfOnSave: false,
    automation: 'full'
  }
}

export const faerieFire: Spell = {
  id: 'faerie-fire',
  classes: ['bard', 'druid'],
  name: 'Faerie Fire',
  level: 1,
  school: 'Evocation',
  castingTime: '1 action',
  range: '60 feet',
  components: ['V'],
  duration: 'Concentration, up to 1 minute',
  concentration: true,
  description:
    'Каждое существо в кубе 20 футов совершает спасбросок Ловкости. При провале оно подсвечивается: атаки по нему совершаются с преимуществом, и оно не получает пользы от невидимости. Повторного спасброска в конце хода нет.',
  automation: 'guided',
  effect: {
    kind: 'save',
    target: 'all-enemies',
    saveAbility: 'dex',
    condition: 'faerie-fired',
    conditionDuration: 'minute',
    halfOnSave: false,
    automation: 'full'
  }
}

export const heatMetal: Spell = {
  id: 'heat-metal',
  classes: ['bard', 'druid'],
  name: 'Heat Metal',
  level: 2,
  school: 'Transmutation',
  castingTime: '1 action',
  range: '60 feet',
  components: ['V', 'S', 'M'],
  duration: 'Concentration, up to 1 minute',
  concentration: true,
  description:
    'Выберите изготовленный металлический предмет. Существо, касающееся его, получает 2d8 урона огнём. Бонусным действием в последующие ходы вы повторяете урон. Существо, получившее урон, имеет помеху на броски атаки и проверки характеристик до начала вашего следующего хода.',
  automation: 'guided'
}

export const hypnoticPattern: Spell = {
  id: 'hypnotic-pattern',
  classes: ['bard', 'sorcerer', 'warlock', 'wizard'],
  name: 'Hypnotic Pattern',
  level: 3,
  school: 'Illusion',
  castingTime: '1 action',
  range: '120 feet',
  components: ['S', 'M'],
  duration: 'Concentration, up to 1 minute',
  concentration: true,
  description:
    'Куб 30 футов наполняется переливающимся узором. Каждое существо в нём совершает спасбросок Мудрости. При провале оно очаровано, недееспособно и имеет скорость 0, пока действует заклинание. Эффект заканчивается, если существо получает урон или его трясут.',
  automation: 'guided',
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

export const mistyStep: Spell = {
  id: 'misty-step',
  classes: ['sorcerer', 'warlock', 'wizard'],
  name: 'Misty Step',
  level: 2,
  school: 'Conjuration',
  castingTime: '1 bonus action',
  range: 'Self',
  components: ['V'],
  duration: 'Instantaneous',
  concentration: false,
  description:
    'Вы телепортируетесь на расстояние до 30 футов в свободное пространство, которое видите.',
  automation: 'guided'
}

export const cureWounds: Spell = {
  id: 'cure-wounds',
  classes: ['bard', 'cleric', 'druid', 'paladin', 'ranger'],
  name: 'Cure Wounds',
  level: 1,
  school: 'Evocation',
  castingTime: '1 action',
  range: 'Touch',
  components: ['V', 'S'],
  duration: 'Instantaneous',
  concentration: false,
  description:
    'Существо, которого вы касаетесь, восстанавливает 1d8 + модификатор вашей базовой характеристики заклинаний хитов. На каждом уровне ячейки выше 1-го лечение увеличивается на 1d8.',
  automation: 'guided',
  effect: {
    kind: 'heal',
    target: 'one',
    heal: '1d8+3',
    upcastDice: '1d8',
    halfOnSave: false,
    automation: 'full'
  }
}

export const bless: Spell = {
  id: 'bless',
  classes: ['cleric', 'paladin'],
  name: 'Bless',
  level: 1,
  school: 'Enchantment',
  castingTime: '1 action',
  range: '30 feet',
  components: ['V', 'S', 'M'],
  duration: 'Concentration, up to 1 minute',
  concentration: true,
  description:
    'До трёх существ по вашему выбору добавляют 1d4 к броскам атаки и спасброскам, пока заклинание действует.',
  automation: 'guided'
}

export const shieldOfFaith: Spell = {
  id: 'shield-of-faith',
  classes: ['cleric', 'paladin'],
  name: 'Shield of Faith',
  level: 1,
  school: 'Abjuration',
  castingTime: '1 bonus action',
  range: '60 feet',
  components: ['V', 'S', 'M'],
  duration: 'Concentration, up to 10 minutes',
  concentration: true,
  description:
    'Мерцающее поле окружает выбранное существо и даёт ему +2 к КД на время действия заклинания.',
  automation: 'guided'
}

export const guidingBolt: Spell = {
  id: 'guiding-bolt',
  classes: ['cleric'],
  name: 'Guiding Bolt',
  level: 1,
  school: 'Evocation',
  castingTime: '1 action',
  range: '120 feet',
  components: ['V', 'S'],
  duration: '1 round',
  concentration: false,
  description:
    'Совершите дальнобойную атаку заклинанием. При попадании цель получает 4d6 урона излучением, и следующий бросок атаки по ней до конца вашего следующего хода совершается с преимуществом. На каждом уровне ячейки выше 1-го урон увеличивается на 1d6.',
  automation: 'guided',
  effect: {
    kind: 'attack',
    target: 'one',
    damage: '4d6',
    damageType: 'radiant',
    upcastDice: '1d6',
    halfOnSave: false,
    automation: 'full'
  }
}

export const spiritualWeapon: Spell = {
  id: 'spiritual-weapon',
  classes: ['cleric'],
  name: 'Spiritual Weapon',
  level: 2,
  school: 'Evocation',
  castingTime: '1 bonus action',
  range: '60 feet',
  components: ['V', 'S'],
  duration: '1 minute',
  concentration: false,
  description:
    'Вы создаёте призрачное оружие, которое атакует выбранное существо: 1d8 + модификатор вашей базовой характеристики заклинаний урона силовым полем. Бонусным действием вы перемещаете оружие до 20 футов и повторяете атаку.',
  automation: 'guided'
}

export const revivify: Spell = {
  id: 'revivify',
  classes: ['cleric', 'paladin'],
  name: 'Revivify',
  level: 3,
  school: 'Necromancy',
  castingTime: '1 action',
  range: 'Touch',
  components: ['V', 'S', 'M'],
  duration: 'Instantaneous',
  concentration: false,
  description:
    'Вы возвращаете к жизни существо, умершее не более минуты назад, с 1 хитом. Заклинание не восстанавливает отсутствующие части тела и не снимает смертельные эффекты.',
  automation: 'guided'
}

export const shatter: Spell = {
  id: 'shatter',
  classes: ['bard', 'sorcerer', 'warlock', 'wizard'],
  name: 'Shatter',
  level: 2,
  school: 'Evocation',
  castingTime: '1 action',
  range: '60 feet',
  components: ['V', 'S', 'M'],
  duration: 'Instantaneous',
  concentration: false,
  description:
    'Каждое существо в сфере радиусом 10 футов совершает спасбросок Телосложения. При провале оно получает 3d8 урона звуком; предметы из неорганического материала получают максимум урона. На каждом уровне ячейки выше 2-го урон увеличивается на 1d8.',
  automation: 'guided',
  effect: {
    kind: 'save',
    target: 'all-enemies',
    saveAbility: 'con',
    damage: '3d8',
    damageType: 'thunder',
    upcastDice: '1d8',
    halfOnSave: true,
    automation: 'full'
  }
}

/** The complete Phase 0 spell pack. */
export const spells: Spell[] = [
  viciousMockery,
  healingWord,
  faerieFire,
  heatMetal,
  hypnoticPattern,
  mistyStep,
  shatter,
  cureWounds,
  bless,
  shieldOfFaith,
  guidingBolt,
  spiritualWeapon,
  revivify
]
