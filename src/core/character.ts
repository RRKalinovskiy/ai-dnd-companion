import type { Ability, CharacterSheet, ProficiencyLevel, Resource, Skill } from '../shared/contracts'
import { abilityModifier, proficiencyBonus, skillAbility } from './abilities'

const ABILITIES: readonly Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha']
const JACK_OF_ALL_TRADES = 'jack-of-all-trades'

/** Sum of every class level on the sheet. */
export function totalLevel(sheet: CharacterSheet): number {
  return sheet.classes.reduce((sum, entry) => sum + entry.level, 0)
}

/** Level in one class, or 0 when the character does not have that class. */
export function getClassLevel(sheet: CharacterSheet, classId: string): number {
  return sheet.classes.reduce(
    (sum, entry) => (entry.classId === classId ? sum + entry.level : sum),
    0
  )
}

/** Spell save DC: 8 + proficiency bonus + spellcasting ability modifier. */
export function spellSaveDc(sheet: CharacterSheet, ability: Ability): number {
  return 8 + sheet.proficiencyBonus + abilityModifier(sheet.abilities[ability])
}

/** Spell attack bonus: proficiency bonus + spellcasting ability modifier. */
export function spellAttackBonus(sheet: CharacterSheet, ability: Ability): number {
  return sheet.proficiencyBonus + abilityModifier(sheet.abilities[ability])
}

/** Spellcasting ability by class (5e 2014). */
const SPELLCASTING_ABILITY_BY_CLASS: Readonly<Record<string, Ability>> = {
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

/**
 * The ability a sheet uses for spell attacks and save DCs. The highest-level
 * spellcasting class wins for multiclass characters; a sheet without a known
 * caster class falls back to the stronger of Charisma and Wisdom.
 */
export function spellcastingAbilityForSheet(sheet: CharacterSheet): Ability {
  let best: { ability: Ability; level: number } | undefined

  for (const entry of sheet.classes) {
    const ability = SPELLCASTING_ABILITY_BY_CLASS[entry.classId]
    if (ability === undefined) {
      continue
    }
    if (best === undefined || entry.level > best.level) {
      best = { ability, level: entry.level }
    }
  }

  if (best !== undefined) {
    return best.ability
  }
  return abilityModifier(sheet.abilities.cha) >= abilityModifier(sheet.abilities.wis) ? 'cha' : 'wis'
}

/** Weapon or spell attack bonus; set `proficient` to false for improvised weapons. */
export function attackBonus(sheet: CharacterSheet, ability: Ability, proficient = true): number {
  const proficiency = proficient ? sheet.proficiencyBonus : 0
  return abilityModifier(sheet.abilities[ability]) + proficiency
}

/**
 * Matches both legacy bare ids (`extra-attack`) and namespaced SRD ids
 * (`barbarian-extra-attack`, `cleric-life-domain-disciple-of-life`).
 */
export function hasFeatureId(sheet: CharacterSheet, featureId: string): boolean {
  return sheet.features.some(
    (feature) => feature.id === featureId || feature.id.endsWith(`-${featureId}`)
  )
}

function hasFeature(sheet: CharacterSheet, featureId: string): boolean {
  return hasFeatureId(sheet, featureId)
}

/**
 * Skill check bonus from the sheet. Expertise doubles the proficiency bonus.
 * Bards with Jack of All Trades add half their proficiency bonus to skills
 * they are not proficient in.
 */
export function skillBonusFromSheet(sheet: CharacterSheet, skill: Skill): number {
  const ability = skillAbility[skill]
  const base = abilityModifier(sheet.abilities[ability])
  const proficiency: ProficiencyLevel = sheet.skillProficiencies[skill] ?? 'none'

  if (proficiency === 'expertise') {
    return base + sheet.proficiencyBonus * 2
  }
  if (proficiency === 'proficient') {
    return base + sheet.proficiencyBonus
  }
  if (hasFeature(sheet, JACK_OF_ALL_TRADES)) {
    return base + Math.floor(sheet.proficiencyBonus / 2)
  }
  return base
}

/** Saving throw bonus from the sheet, including save proficiency. */
export function savingThrowBonusFromSheet(sheet: CharacterSheet, ability: Ability): number {
  const proficiency = sheet.savingThrowProficiencies.includes(ability)
    ? sheet.proficiencyBonus
    : 0
  return abilityModifier(sheet.abilities[ability]) + proficiency
}

function normalizeAmount(amount: number): number {
  if (!Number.isFinite(amount)) {
    return 0
  }
  return Math.max(0, Math.floor(amount))
}

/**
 * Applies damage to temporary hit points first, then to current hit points.
 * Current HP never drops below 0 and the input sheet is not mutated.
 */
export function applyDamage(sheet: CharacterSheet, amount: number): CharacterSheet {
  const damage = normalizeAmount(amount)
  if (damage === 0) {
    return sheet
  }

  const absorbed = Math.min(sheet.hp.temp, damage)
  const remaining = damage - absorbed

  return {
    ...sheet,
    hp: {
      ...sheet.hp,
      current: Math.max(0, sheet.hp.current - remaining),
      temp: sheet.hp.temp - absorbed
    }
  }
}

/** Restores hit points up to the maximum. Temporary HP is left untouched. */
export function heal(sheet: CharacterSheet, amount: number): CharacterSheet {
  const healing = normalizeAmount(amount)
  if (healing === 0) {
    return sheet
  }

  return {
    ...sheet,
    hp: {
      ...sheet.hp,
      current: Math.min(sheet.hp.max, sheet.hp.current + healing)
    }
  }
}

function spendFromMap(
  map: Record<string, Resource>,
  resourceId: string,
  amount: number
): Record<string, Resource> | null {
  const resource = map[resourceId]
  if (resource === undefined || resource.used + amount > resource.max) {
    return null
  }

  return {
    ...map,
    [resourceId]: { ...resource, used: resource.used + amount }
  }
}

/**
 * Spends uses of a resource from `resources`, or a spell slot from
 * `spellSlots` when the id matches a slot key (for example `"2"`).
 * Returns the sheet unchanged when the resource is unknown or exhausted.
 */
export function spendResource(
  sheet: CharacterSheet,
  resourceId: string,
  amount = 1
): CharacterSheet {
  const cost = normalizeAmount(amount)
  if (cost === 0) {
    return sheet
  }

  if (sheet.resources[resourceId] !== undefined) {
    const resources = spendFromMap(sheet.resources, resourceId, cost)
    return resources === null ? sheet : { ...sheet, resources }
  }

  if (sheet.spellSlots[resourceId] !== undefined) {
    const spellSlots = spendFromMap(sheet.spellSlots, resourceId, cost)
    return spellSlots === null ? sheet : { ...sheet, spellSlots }
  }

  return sheet
}

function restoreResourcesForRest(
  resources: Record<string, Resource>,
  rest: 'short' | 'long'
): Record<string, Resource> {
  const next: Record<string, Resource> = {}

  for (const [id, resource] of Object.entries(resources)) {
    const restores = resource.recharge === 'short' || (rest === 'long' && resource.recharge === 'long')
    next[id] = restores ? { ...resource, used: 0 } : resource
  }

  return next
}

function restoreAllSpellSlots(slots: Record<string, Resource>): Record<string, Resource> {
  const next: Record<string, Resource> = {}

  for (const [level, slot] of Object.entries(slots)) {
    next[level] = { ...slot, used: 0 }
  }

  return next
}

/**
 * Short rest: recharges `short` resources only, leaves HP and spell slots alone.
 * Long rest: restores HP to maximum, clears temporary HP, recharges spell slots,
 * and resets both short- and long-rest resources. `none` resources never reset.
 */
export function restoreResources(sheet: CharacterSheet, rest: 'short' | 'long'): CharacterSheet {
  if (rest === 'short') {
    const spellSlots: CharacterSheet['spellSlots'] = {}
    for (const [level, slot] of Object.entries(sheet.spellSlots)) {
      spellSlots[level] = slot.recharge === 'short' ? { ...slot, used: 0 } : slot
    }

    return {
      ...sheet,
      spellSlots,
      resources: restoreResourcesForRest(sheet.resources, 'short')
    }
  }

  const resources = restoreResourcesForRest(sheet.resources, 'long')
  const hitDice = sheet.resources['hit-dice']
  if (hitDice !== undefined) {
    // 5e 2014: a long rest restores half of the total Hit Dice, minimum 1,
    // not every spent die. `used` is clamped so a fresh sheet stays at 0.
    const regained = Math.max(1, Math.floor(hitDice.max / 2))
    resources['hit-dice'] = {
      ...hitDice,
      used: Math.max(0, hitDice.used - regained)
    }
  }

  return {
    ...sheet,
    hp: {
      ...sheet.hp,
      current: sheet.hp.max,
      temp: 0
    },
    spellSlots: restoreAllSpellSlots(sheet.spellSlots),
    resources
  }
}

/**
 * Returns human-readable problems with the sheet. Never throws and never
 * mutates the input. An empty array means the sheet passed every check.
 */
export function validateCharacter(sheet: CharacterSheet): string[] {
  const issues: string[] = []

  if (sheet.id.trim().length === 0) {
    issues.push('id персонажа не может быть пустым.')
  }
  if (sheet.name.trim().length === 0) {
    issues.push('Имя персонажа не может быть пустым.')
  }

  if (sheet.classes.length === 0) {
    issues.push('У персонажа должен быть хотя бы один класс.')
  }

  const seenClasses = new Set<string>()
  for (const entry of sheet.classes) {
    if (entry.classId.trim().length === 0) {
      issues.push('classId не может быть пустым.')
    }
    if (seenClasses.has(entry.classId)) {
      issues.push(`Класс "${entry.classId}" указан несколько раз.`)
    }
    seenClasses.add(entry.classId)

    if (!Number.isInteger(entry.level) || entry.level < 1 || entry.level > 30) {
      issues.push(`Недопустимый уровень класса "${entry.classId}": ${entry.level}.`)
    }
  }

  const level = totalLevel(sheet)
  if (level < 1) {
    issues.push('Суммарный уровень персонажа должен быть не меньше 1.')
  }

  const maxLevel = sheet.ruleset === '5e-2014' ? 20 : 30
  if (level > maxLevel) {
    issues.push(`Суммарный уровень ${level} превышает допустимый максимум ${maxLevel}.`)
  }

  if (level >= 1 && level <= 20) {
    const expected = proficiencyBonus(level)
    if (sheet.proficiencyBonus !== expected) {
      issues.push(
        `Бонус мастерства ${sheet.proficiencyBonus} не соответствует уровню ${level} (ожидается ${expected}).`
      )
    }
  }

  for (const ability of ABILITIES) {
    const score = sheet.abilities[ability]
    if (!Number.isInteger(score) || score < 1 || score > 30) {
      issues.push(`Значение ${ability.toUpperCase()} должно быть целым числом от 1 до 30.`)
    }
  }

  if (!Number.isInteger(sheet.hp.max) || sheet.hp.max < 1) {
    issues.push('Максимальное количество хитов должно быть не меньше 1.')
  }
  if (!Number.isInteger(sheet.hp.current) || sheet.hp.current < 0) {
    issues.push('Текущие хиты должны быть целым числом не меньше 0.')
  } else if (sheet.hp.current > sheet.hp.max) {
    issues.push('Текущие хиты не могут превышать максимум.')
  }
  if (!Number.isInteger(sheet.hp.temp) || sheet.hp.temp < 0) {
    issues.push('Временные хиты должны быть целым числом не меньше 0.')
  }

  if (!Number.isInteger(sheet.ac) || sheet.ac < 1) {
    issues.push('КД должен быть целым числом не меньше 1.')
  }
  if (!Number.isInteger(sheet.speed) || sheet.speed < 0) {
    issues.push('Скорость должна быть целым числом не меньше 0.')
  }
  if (!Number.isInteger(sheet.initiativeBonus)) {
    issues.push('Бонус инициативы должен быть целым числом.')
  }

  const seenSaves = new Set<Ability>()
  for (const ability of sheet.savingThrowProficiencies) {
    if (seenSaves.has(ability)) {
      issues.push(`Спасбросок ${ability.toUpperCase()} указан несколько раз.`)
    }
    seenSaves.add(ability)
  }

  for (const [resourceId, resource] of Object.entries(sheet.resources)) {
    if (!Number.isInteger(resource.max) || resource.max < 0) {
      issues.push(`Ресурс "${resourceId}": максимум должен быть целым числом не меньше 0.`)
    }
    if (!Number.isInteger(resource.used) || resource.used < 0) {
      issues.push(`Ресурс "${resourceId}": использовано должно быть целым числом не меньше 0.`)
    } else if (resource.used > resource.max) {
      issues.push(`Ресурс "${resourceId}": использовано больше максимума.`)
    }
  }

  for (const [slotLevel, slot] of Object.entries(sheet.spellSlots)) {
    const numericLevel = Number(slotLevel)
    if (!Number.isInteger(numericLevel) || numericLevel < 1 || numericLevel > 9) {
      issues.push(`Ячейка заклинаний "${slotLevel}": уровень должен быть от 1 до 9.`)
    }
    if (!Number.isInteger(slot.max) || slot.max < 0) {
      issues.push(`Ячейка заклинаний "${slotLevel}": максимум должен быть не меньше 0.`)
    }
    if (!Number.isInteger(slot.used) || slot.used < 0) {
      issues.push(`Ячейка заклинаний "${slotLevel}": использовано должно быть не меньше 0.`)
    } else if (slot.used > slot.max) {
      issues.push(`Ячейка заклинаний "${slotLevel}": использовано больше максимума.`)
    }
  }

  const featureIds = new Set<string>()
  for (const feature of sheet.features) {
    if (featureIds.has(feature.id)) {
      issues.push(`Умение "${feature.id}" указано несколько раз.`)
    }
    featureIds.add(feature.id)
  }

  const spellIds = new Set<string>()
  for (const spell of sheet.spells) {
    if (spellIds.has(spell.id)) {
      issues.push(`Заклинание "${spell.id}" указано несколько раз.`)
    }
    spellIds.add(spell.id)
  }

  const itemIds = new Set<string>()
  for (const item of sheet.inventory) {
    if (item.id.trim().length === 0) {
      issues.push('id предмета не может быть пустым.')
    }
    if (itemIds.has(item.id)) {
      issues.push(`Предмет "${item.id}" указан несколько раз.`)
    }
    itemIds.add(item.id)
  }

  return issues
}
