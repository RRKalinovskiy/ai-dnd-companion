import type { CharacterSheet, Item } from '../shared/contracts'
import { abilityModifier } from './abilities'
import { hasFeatureId } from './character'

type ArmorKind = 'light' | 'medium' | 'heavy' | 'shield'
type BodyArmorKind = Exclude<ArmorKind, 'shield'>

const UNARMORED_BASE_AC = 10
const DRACONIC_BASE_AC = 13
const MEDIUM_ARMOR_DEX_CAP = 2
const DEFAULT_SHIELD_BONUS = 2
const LEGACY_UNARMORED_DEFENSE = 'unarmored-defense'
const DRACONIC_RESILIENCE = 'draconic-resilience'

interface BodyArmor {
  kind: BodyArmorKind
  baseAc: number
  maxDex?: number
}

function readNumber(properties: Item['properties'], key: string): number | undefined {
  const value = properties[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function readArmorKind(item: Item): ArmorKind | undefined {
  const kind = item.properties.armorType
  if (kind === 'light' || kind === 'medium' || kind === 'heavy' || kind === 'shield') {
    return kind
  }
  return item.type === 'shield' ? 'shield' : undefined
}

function toBodyArmor(item: Item): BodyArmor | undefined {
  const kind = readArmorKind(item)
  if (kind === undefined || kind === 'shield') {
    return undefined
  }

  const baseAc = readNumber(item.properties, 'baseAc')
  if (baseAc === undefined || baseAc <= 0) {
    return undefined
  }

  const maxDex = readNumber(item.properties, 'maxDex')
  const armor: BodyArmor = { kind, baseAc: Math.floor(baseAc) }
  if (maxDex !== undefined) {
    armor.maxDex = Math.max(0, Math.floor(maxDex))
  }
  return armor
}

/** DEX contribution for a body armor: full for light, capped for medium, none for heavy. */
function armorDexModifier(armor: BodyArmor, dexModifier: number): number {
  switch (armor.kind) {
    case 'heavy':
      return 0
    case 'medium': {
      const cap = Math.min(armor.maxDex ?? MEDIUM_ARMOR_DEX_CAP, MEDIUM_ARMOR_DEX_CAP)
      return Math.min(dexModifier, cap)
    }
    case 'light':
      return armor.maxDex === undefined ? dexModifier : Math.min(dexModifier, armor.maxDex)
  }
}

function bodyArmorClass(armor: BodyArmor, dexModifier: number): number {
  return armor.baseAc + armorDexModifier(armor, dexModifier)
}

/**
 * A character can only benefit from one suit of armor. If several are equipped
 * (for example a stale inventory), use the best result instead of stacking.
 */
function selectBodyArmor(items: readonly Item[], dexModifier: number): BodyArmor | undefined {
  let best: BodyArmor | undefined
  let bestAc = Number.NEGATIVE_INFINITY

  for (const item of items) {
    const armor = toBodyArmor(item)
    if (armor === undefined) {
      continue
    }

    const ac = bodyArmorClass(armor, dexModifier)
    if (ac > bestAc) {
      best = armor
      bestAc = ac
    }
  }

  return best
}

function isWearingBodyArmor(items: readonly Item[]): boolean {
  return items.some((item) => {
    const kind = readArmorKind(item)
    return kind !== undefined && kind !== 'shield'
  })
}

function shieldBonusFor(item: Item): number {
  if (readArmorKind(item) !== 'shield') {
    return 0
  }

  const bonus = readNumber(item.properties, 'acBonus')
  return bonus === undefined ? DEFAULT_SHIELD_BONUS : Math.max(0, Math.floor(bonus))
}

/** Only one shield can be wielded at a time, so duplicate shields do not stack. */
function equippedShieldBonus(items: readonly Item[]): number {
  let best = 0
  for (const item of items) {
    best = Math.max(best, shieldBonusFor(item))
  }
  return best
}

/**
 * Legacy sheets stored the bare feature id `unarmored-defense` for both the
 * barbarian and the monk. Use the feature's class id (or the sheet's classes as
 * a fallback) so a legacy monk does not accidentally get the barbarian formula.
 */
function hasLegacyUnarmoredDefense(
  sheet: CharacterSheet,
  classId: 'barbarian' | 'monk'
): boolean {
  const feature = sheet.features.find((candidate) => candidate.id === LEGACY_UNARMORED_DEFENSE)
  if (feature === undefined) {
    return false
  }

  if (feature.classId !== undefined) {
    return feature.classId === classId
  }

  return sheet.classes.some((entry) => entry.classId === classId)
}

function hasUnarmoredDefense(sheet: CharacterSheet, classId: 'barbarian' | 'monk'): boolean {
  const namespaced = `${classId}-unarmored-defense`
  return hasFeatureId(sheet, namespaced) || hasLegacyUnarmoredDefense(sheet, classId)
}

/**
 * Armor Class from the character's equipped items (defaults to
 * `sheet.inventory`).
 *
 * - No armor: 10 + DEX.
 * - Light: base AC + DEX.
 * - Medium: base AC + min(DEX, 2).
 * - Heavy: base AC.
 * - Shield: +2 (or the shield's `acBonus`).
 * - Barbarian Unarmored Defense: 10 + DEX + CON without armor or a shield.
 * - Monk Unarmored Defense: 10 + DEX + WIS without armor or a shield.
 * - Draconic Resilience: 13 + DEX without armor (a shield still adds its bonus).
 *
 * The function is pure and does not mutate the sheet or the item list.
 */
export function computeArmorClass(
  sheet: CharacterSheet,
  items: Item[] = sheet.inventory
): number {
  const equipped = items.filter((item) => item.equipped)
  const dexModifier = abilityModifier(sheet.abilities.dex)
  const shieldBonus = equippedShieldBonus(equipped)
  const armor = selectBodyArmor(equipped, dexModifier)

  if (armor !== undefined) {
    const defenseBonus = hasFeatureId(sheet, 'fighting-style-defense') ? 1 : 0
    return bodyArmorClass(armor, dexModifier) + shieldBonus + defenseBonus
  }

  let best = UNARMORED_BASE_AC + dexModifier
  const wearingArmor = isWearingBodyArmor(equipped)
  const wieldingShield = equipped.some((item) => readArmorKind(item) === 'shield')

  if (!wearingArmor && !wieldingShield) {
    if (hasUnarmoredDefense(sheet, 'barbarian')) {
      best = Math.max(
        best,
        UNARMORED_BASE_AC + dexModifier + abilityModifier(sheet.abilities.con)
      )
    }
    if (hasUnarmoredDefense(sheet, 'monk')) {
      best = Math.max(
        best,
        UNARMORED_BASE_AC + dexModifier + abilityModifier(sheet.abilities.wis)
      )
    }
  }

  // `hasFeatureId` also matches namespaced ids such as
  // `sorcerer-draconic-bloodline-draconic-resilience`.
  if (!wearingArmor && hasFeatureId(sheet, DRACONIC_RESILIENCE)) {
    best = Math.max(best, DRACONIC_BASE_AC + dexModifier)
  }

  return best + shieldBonus
}
