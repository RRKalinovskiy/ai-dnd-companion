import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { Item } from '@shared/contracts'
import { ItemSchema } from '@shared/contracts'

/**
 * Group 1A: the Open5e SRD 5.1 armor and weapon dumps are normalized into bare
 * arrays of `Item`-compatible objects. These tests pin counts, ids and the
 * properties the equipment catalog / AC calculation depend on.
 */

const ARMOR_PATH = fileURLToPath(
  new URL('../../src/content/srd/armor.normalized.json', import.meta.url)
)
const WEAPONS_PATH = fileURLToPath(
  new URL('../../src/content/srd/weapons.normalized.json', import.meta.url)
)
const ARMOR_RAW_PATH = fileURLToPath(
  new URL('../../src/content/srd/armor.raw.json', import.meta.url)
)
const WEAPONS_RAW_PATH = fileURLToPath(
  new URL('../../src/content/srd/weapons.raw.json', import.meta.url)
)

const ARMOR_CATEGORIES = ['light', 'medium', 'heavy', 'shield'] as const
const WEAPON_CATEGORIES = [
  'simple-melee',
  'martial-melee',
  'simple-ranged',
  'martial-ranged'
] as const
const ATTACK_ABILITIES = ['str', 'dex', 'finesse'] as const

type ArmorProperties = {
  category: (typeof ARMOR_CATEGORIES)[number]
  armorType: string
  baseAc: number
  maxDex?: number
  strength?: number
  stealthDisadvantage: boolean
  equippable: boolean
}

type WeaponProperties = {
  category: (typeof WEAPON_CATEGORIES)[number]
  damage: string
  damageType: string
  attackAbility: (typeof ATTACK_ABILITIES)[number]
  finesse: boolean
  light: boolean
  twoHanded: boolean
  ranged: boolean
  range?: string
  properties?: string[]
}

function readJson(relativePath: string): unknown {
  const text = readFileSync(relativePath, 'utf8').replace(/^\uFEFF/, '')
  return JSON.parse(text) as unknown
}

function readRaw(relativePath: string): Array<Record<string, unknown>> {
  const raw = readJson(relativePath)
  if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as { results?: unknown }).results)) {
    throw new Error(`Unexpected raw SRD shape in ${relativePath}`)
  }
  return (raw as { results: Array<Record<string, unknown>> }).results
}

const armorRaw = readJson(ARMOR_PATH)
const weaponsRaw = readJson(WEAPONS_PATH)
const armor = ItemSchema.array().parse(armorRaw) as Item[]
const weapons = ItemSchema.array().parse(weaponsRaw) as Item[]

function byId(items: Item[], id: string): Item {
  const found = items.find((item) => item.id === id)
  if (found === undefined) {
    throw new Error(`Missing normalized equipment id: ${id}`)
  }
  return found
}

function armorProperties(item: Item): ArmorProperties {
  return item.properties as ArmorProperties
}

function weaponProperties(item: Item): WeaponProperties {
  return item.properties as WeaponProperties
}

describe('SRD equipment normalization', () => {
  it('writes bare arrays, not wrapped API responses', () => {
    expect(Array.isArray(armorRaw)).toBe(true)
    expect(Array.isArray(weaponsRaw)).toBe(true)
    expect(armorRaw).not.toHaveProperty('results')
    expect(weaponsRaw).not.toHaveProperty('results')
  })

  it('contains all 18 armor and 37 weapon records', () => {
    expect(armor).toHaveLength(18)
    expect(weapons).toHaveLength(37)
  })

  it('covers every raw SRD slug exactly once', () => {
    const rawArmorSlugs = readRaw(ARMOR_RAW_PATH).map((record) => record.slug)
    const rawWeaponSlugs = readRaw(WEAPONS_RAW_PATH).map((record) => record.slug)

    expect(armor.map((item) => item.id).sort()).toEqual([...rawArmorSlugs].sort())
    expect(weapons.map((item) => item.id).sort()).toEqual([...rawWeaponSlugs].sort())
  })

  it('uses unique slug ids across the whole catalog', () => {
    const ids = [...armor, ...weapons].map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) {
      expect(id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    }
  })

  it('gives every armor the Item shape and required AC properties', () => {
    for (const item of armor) {
      const properties = armorProperties(item)

      expect(item.type).toBe('armor')
      expect(item.quantity).toBe(1)
      expect(item.equipped).toBe(false)
      expect(item.description.length).toBeGreaterThan(0)
      expect(ARMOR_CATEGORIES).toContain(properties.category)
      expect(properties.armorType).toBe(properties.category)
      expect(typeof properties.baseAc).toBe('number')
      expect(Number.isInteger(properties.baseAc)).toBe(true)
      expect(properties.baseAc).toBeGreaterThanOrEqual(2)
      expect(typeof properties.stealthDisadvantage).toBe('boolean')
      expect(typeof properties.equippable).toBe('boolean')

      if (properties.category === 'medium') {
        expect(properties.maxDex).toBe(2)
      } else if (properties.category === 'heavy') {
        expect(properties.maxDex).toBe(0)
      } else {
        expect(properties.maxDex).toBeUndefined()
      }

      if (properties.strength !== undefined) {
        expect(typeof properties.strength).toBe('number')
        expect(Number.isInteger(properties.strength)).toBe(true)
      }
    }
  })

  it('pins the SRD armor values used by AC calculation', () => {
    expect(byId(armor, 'padded').properties).toMatchObject({
      category: 'light',
      baseAc: 11,
      stealthDisadvantage: true
    })
    expect(byId(armor, 'leather').properties).toMatchObject({
      category: 'light',
      baseAc: 11,
      stealthDisadvantage: false
    })
    expect(byId(armor, 'studded-leather').properties).toMatchObject({
      category: 'light',
      baseAc: 12
    })
    expect(byId(armor, 'breastplate').properties).toMatchObject({
      category: 'medium',
      baseAc: 14,
      maxDex: 2
    })
    expect(byId(armor, 'half-plate').properties).toMatchObject({
      category: 'medium',
      baseAc: 15,
      maxDex: 2,
      stealthDisadvantage: true
    })
    expect(byId(armor, 'chain-mail').properties).toMatchObject({
      category: 'heavy',
      baseAc: 16,
      maxDex: 0,
      strength: 13,
      stealthDisadvantage: true
    })
    expect(byId(armor, 'plate').properties).toMatchObject({
      category: 'heavy',
      baseAc: 18,
      maxDex: 0,
      strength: 15
    })
    expect(byId(armor, 'shield').properties).toMatchObject({
      category: 'shield',
      baseAc: 2
    })
  })

  it('marks non-wearable Open5e AC records as not equippable', () => {
    for (const id of [
      'draconic-resilience',
      'mage-armor',
      'unarmored',
      'unarmored-defense-barbarian',
      'unarmored-defense-monk'
    ]) {
      expect(byId(armor, id).properties.equippable).toBe(false)
    }

    const equippable = armor.filter((item) => armorProperties(item).equippable)
    expect(equippable).toHaveLength(13)
  })

  it('gives every weapon the Item shape and required combat properties', () => {
    for (const item of weapons) {
      const properties = weaponProperties(item)

      expect(item.type).toBe('weapon')
      expect(item.quantity).toBe(1)
      expect(item.equipped).toBe(false)
      expect(item.description.length).toBeGreaterThan(0)
      expect(WEAPON_CATEGORIES).toContain(properties.category)
      expect(properties.damage).toMatch(/^\d+(?:d\d+)?$/)
      expect(typeof properties.damageType).toBe('string')
      expect(properties.damageType.length).toBeGreaterThan(0)
      expect(ATTACK_ABILITIES).toContain(properties.attackAbility)
      expect(typeof properties.finesse).toBe('boolean')
      expect(typeof properties.light).toBe('boolean')
      expect(typeof properties.twoHanded).toBe('boolean')
      expect(typeof properties.ranged).toBe('boolean')

      if (properties.ranged) {
        expect(properties.range).toMatch(/^\d+\/\d+$/)
        expect(properties.attackAbility).toBe('dex')
      } else if (properties.finesse) {
        expect(properties.attackAbility).toBe('finesse')
      } else {
        expect(properties.attackAbility).toBe('str')
      }

      if (properties.range !== undefined) {
        expect(properties.range).toMatch(/^\d+\/\d+$/)
      }
      if (properties.properties !== undefined) {
        expect(Array.isArray(properties.properties)).toBe(true)
        for (const rawProperty of properties.properties) {
          expect(typeof rawProperty).toBe('string')
          expect(rawProperty.length).toBeGreaterThan(0)
        }
      }
    }
  })

  it('pins representative SRD weapon values', () => {
    expect(byId(weapons, 'longsword').properties).toMatchObject({
      category: 'martial-melee',
      damage: '1d8',
      damageType: 'slashing',
      attackAbility: 'str',
      twoHanded: false,
      properties: ['versatile (1d10)']
    })
    expect(byId(weapons, 'rapier').properties).toMatchObject({
      category: 'martial-melee',
      damage: '1d8',
      damageType: 'piercing',
      attackAbility: 'finesse',
      finesse: true
    })
    expect(byId(weapons, 'dagger').properties).toMatchObject({
      category: 'simple-melee',
      damage: '1d4',
      damageType: 'piercing',
      attackAbility: 'finesse',
      finesse: true,
      light: true,
      ranged: false,
      range: '20/60'
    })
    expect(byId(weapons, 'longbow').properties).toMatchObject({
      category: 'martial-ranged',
      damage: '1d8',
      damageType: 'piercing',
      attackAbility: 'dex',
      ranged: true,
      twoHanded: true,
      range: '150/600'
    })
    expect(byId(weapons, 'greatsword').properties).toMatchObject({
      damage: '2d6',
      damageType: 'slashing',
      twoHanded: true
    })
    expect(byId(weapons, 'net').properties).toMatchObject({
      category: 'martial-ranged',
      damage: '0',
      damageType: 'none',
      ranged: true,
      range: '5/15'
    })
  })

  it('preserves raw weapon damage and property strings', () => {
    const rawWeapons = readRaw(WEAPONS_RAW_PATH)
    for (const raw of rawWeapons) {
      const item = byId(weapons, String(raw.slug))
      const properties = weaponProperties(item)

      expect(properties.damage).toBe(String(raw.damage_dice))
      if (typeof raw.damage_type === 'string' && raw.damage_type !== '') {
        expect(properties.damageType).toBe(raw.damage_type)
      }
      if (Array.isArray(raw.properties)) {
        expect(properties.properties ?? []).toEqual(raw.properties)
      }
    }
  })
})
