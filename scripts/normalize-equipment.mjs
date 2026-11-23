import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Normalizes the Open5e SRD 5.1 armor and weapon dumps into the shared `Item`
 * shape used by the equipment catalog.
 *
 * The raw files are kept untouched. This script is deterministic: running it
 * twice produces byte-identical output.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const ARMOR_RAW_PATH = join(ROOT, 'src', 'content', 'srd', 'armor.raw.json')
const WEAPONS_RAW_PATH = join(ROOT, 'src', 'content', 'srd', 'weapons.raw.json')
const ARMOR_OUT_PATH = join(ROOT, 'src', 'content', 'srd', 'armor.normalized.json')
const WEAPONS_OUT_PATH = join(ROOT, 'src', 'content', 'srd', 'weapons.normalized.json')

const ARMOR_CATEGORIES = new Map([
  ['Light Armor', 'light'],
  ['Medium Armor', 'medium'],
  ['Heavy Armor', 'heavy'],
  ['Shield', 'shield']
])

/**
 * Open5e's armor endpoint also returns AC-granting class features and spells.
 * They are part of the 18 raw records but are not wearable equipment and are
 * marked `equippable: false` below.
 */
const NON_EQUIPPABLE_ARMOR_CATEGORIES = new Set(['Class Feature', 'No Armor', 'Spell'])

const WEAPON_CATEGORIES = new Map([
  ['Simple Melee Weapons', 'simple-melee'],
  ['Martial Melee Weapons', 'martial-melee'],
  ['Simple Ranged Weapons', 'simple-ranged'],
  ['Martial Ranged Weapons', 'martial-ranged']
])

/** SRD fallbacks for records where Open5e omits `base_ac`. */
const BASE_AC_BY_SLUG = new Map([
  ['padded', 11],
  ['leather', 11],
  ['studded-leather', 12],
  ['hide', 12],
  ['chain-shirt', 13],
  ['scale-mail', 14],
  ['breastplate', 14],
  ['half-plate', 15],
  ['ring-mail', 14],
  ['chain-mail', 16],
  ['splint', 17],
  ['plate', 18],
  ['shield', 2]
])

function readRaw(path, expectedCount) {
  const raw = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  if (!Array.isArray(raw.results) || raw.results.length !== expectedCount) {
    throw new Error(
      `Expected ${expectedCount} raw SRD records in ${path}, got ${raw.results?.length ?? 'none'}`
    )
  }
  return raw.results
}

function slugify(value) {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function rawProperties(record) {
  if (!Array.isArray(record.properties)) {
    return []
  }
  return record.properties.filter((property) => typeof property === 'string' && property.trim() !== '')
}

function hasProperty(properties, name) {
  return properties.some((property) => {
    const normalized = property.trim().toLowerCase()
    return normalized === name || normalized.startsWith(`${name} `) || normalized.startsWith(`${name}(`)
  })
}

function rangeFromProperties(properties) {
  for (const property of properties) {
    const match = /\(range\s+(\d+)\s*\/\s*(\d+)\)/i.exec(property)
    if (match !== null) {
      return `${match[1]}/${match[2]}`
    }
  }
  return undefined
}

function buildArmor(record) {
  const id = typeof record.slug === 'string' && record.slug !== '' ? record.slug : slugify(record.name)
  const category = ARMOR_CATEGORIES.get(record.category)
  if (category === undefined) {
    if (!NON_EQUIPPABLE_ARMOR_CATEGORIES.has(record.category)) {
      throw new Error(`Unknown armor category "${record.category}" for ${record.name}`)
    }
  }

  const equippable = category !== undefined
  // Non-equippable records (spells/class features) still need one of the four
  // armor categories for the normalized contract. They behave closest to light
  // armor (base AC + full Dex modifier) and are explicitly marked as not wearable.
  const normalizedCategory = category ?? 'light'
  const baseAc = equippable
    ? record.slug === 'shield'
      ? 2
      : typeof record.base_ac === 'number'
        ? record.base_ac
        : BASE_AC_BY_SLUG.get(id)
    : record.base_ac

  if (typeof baseAc !== 'number' || !Number.isFinite(baseAc)) {
    throw new Error(`Missing base AC for armor ${record.name}`)
  }

  const properties = {
    category: normalizedCategory,
    // Phase 4 interfaces refer to this field as `armorType`; keep both names in
    // sync so content and core consumers can use either without a mapping layer.
    armorType: normalizedCategory,
    baseAc,
    stealthDisadvantage: record.stealth_disadvantage === true,
    equippable
  }

  if (normalizedCategory === 'medium') {
    properties.maxDex = typeof record.plus_max === 'number' ? record.plus_max : 2
  } else if (normalizedCategory === 'heavy') {
    properties.maxDex = 0
  }

  if (typeof record.strength_requirement === 'number') {
    properties.strength = record.strength_requirement
  }

  const descriptor = equippable ? record.category : `${record.category} (not wearable)`
  const acText = typeof record.ac_string === 'string' && record.ac_string !== '' ? record.ac_string : `${baseAc}`
  const description =
    record.slug === 'shield' ? `${descriptor}. +2 AC.` : `${descriptor}. AC ${acText}.`

  return {
    id,
    name: record.name,
    type: 'armor',
    quantity: 1,
    equipped: false,
    description,
    properties
  }
}

function buildWeapon(record) {
  const id = typeof record.slug === 'string' && record.slug !== '' ? record.slug : slugify(record.name)
  const category = WEAPON_CATEGORIES.get(record.category)
  if (category === undefined) {
    throw new Error(`Unknown weapon category "${record.category}" for ${record.name}`)
  }

  const properties = rawProperties(record)
  const finesse = hasProperty(properties, 'finesse')
  const light = hasProperty(properties, 'light')
  const twoHanded = hasProperty(properties, 'two-handed')
  const ranged = category.endsWith('-ranged')
  const range = rangeFromProperties(properties)
  const damage = typeof record.damage_dice === 'string' && record.damage_dice.trim() !== ''
    ? record.damage_dice.trim()
    : '0'
  const damageType = typeof record.damage_type === 'string' && record.damage_type.trim() !== ''
    ? record.damage_type.trim()
    : 'none'

  const weaponProperties = {
    category,
    damage,
    damageType,
    attackAbility: ranged ? 'dex' : finesse ? 'finesse' : 'str',
    finesse,
    light,
    twoHanded,
    ranged
  }

  if (range !== undefined) {
    weaponProperties.range = range
  }
  if (properties.length > 0) {
    weaponProperties.properties = properties
  }

  const categoryLabel = record.category.replace(/ Weapons$/i, ' weapon')
  const damageLabel = damage === '0' ? 'No damage' : `${damage} ${damageType}`
  const propertyLabel = properties.length > 0 ? ` Properties: ${properties.join(', ')}.` : ''

  return {
    id,
    name: record.name,
    type: 'weapon',
    quantity: 1,
    equipped: false,
    description: `${categoryLabel}. ${damageLabel}.${propertyLabel}`,
    properties: weaponProperties
  }
}

function assertUniqueIds(items, label) {
  const seen = new Set()
  for (const item of items) {
    if (seen.has(item.id)) {
      throw new Error(`Duplicate ${label} id: ${item.id}`)
    }
    seen.add(item.id)
  }
}

const armor = readRaw(ARMOR_RAW_PATH, 18).map(buildArmor)
const weapons = readRaw(WEAPONS_RAW_PATH, 37).map(buildWeapon)

assertUniqueIds(armor, 'armor')
assertUniqueIds(weapons, 'weapon')
assertUniqueIds([...armor, ...weapons], 'equipment')

for (const item of armor) {
  if (typeof item.properties.baseAc !== 'number') {
    throw new Error(`Armor ${item.id} has no baseAc`)
  }
  if (!['light', 'medium', 'heavy', 'shield'].includes(item.properties.category)) {
    throw new Error(`Armor ${item.id} has an invalid category`)
  }
}

for (const item of weapons) {
  if (typeof item.properties.damage !== 'string' || item.properties.damage === '') {
    throw new Error(`Weapon ${item.id} has no damage`)
  }
  if (typeof item.properties.damageType !== 'string' || item.properties.damageType === '') {
    throw new Error(`Weapon ${item.id} has no damageType`)
  }
}

writeFileSync(ARMOR_OUT_PATH, `${JSON.stringify(armor, null, 2)}\n`, 'utf8')
writeFileSync(WEAPONS_OUT_PATH, `${JSON.stringify(weapons, null, 2)}\n`, 'utf8')

console.log(`Wrote ${armor.length} armor items to ${ARMOR_OUT_PATH}`)
console.log(`Wrote ${weapons.length} weapons to ${WEAPONS_OUT_PATH}`)
console.log(`  equippable armor: ${armor.filter((item) => item.properties.equippable).length}`)
console.log(`  non-equippable armor entries: ${armor.filter((item) => !item.properties.equippable).length}`)
