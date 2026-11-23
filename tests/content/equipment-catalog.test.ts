import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Item } from '@shared/contracts'
import { ItemSchema } from '@shared/contracts'
import {
  DEFAULT_EQUIPMENT_BY_CLASS,
  createInventory,
  defaultEquipmentForClass,
  equipmentCatalog,
  findEquipment
} from '@content/equipment'

/**
 * Group 1B: the 55 SRD equipment entries (18 armor + 37 weapons) normalized
 * by Group 1A. These tests pin the catalog boundary, the stable default kits
 * and the copy semantics the builder relies on.
 */

const ARMOR_COUNT = 18
const WEAPON_COUNT = 37
const TOTAL_COUNT = ARMOR_COUNT + WEAPON_COUNT

const CLASS_IDS = [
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
]

/**
 * Expected kits use the actual normalized ids. Open5e's slug for light armor
 * is `leather`, so the requested `leather-armor` id does not exist.
 */
const EXPECTED_KITS: Record<string, string[]> = {
  barbarian: ['greataxe'],
  bard: ['leather', 'rapier', 'dagger'],
  cleric: ['scale-mail', 'shield', 'mace'],
  druid: ['leather', 'scimitar'],
  fighter: ['chain-mail', 'shield', 'longsword'],
  monk: [],
  paladin: ['chain-mail', 'shield', 'longsword'],
  ranger: ['leather', 'shortsword', 'longbow'],
  rogue: ['leather', 'rapier', 'dagger'],
  sorcerer: ['dagger'],
  warlock: ['leather', 'dagger'],
  wizard: ['dagger']
}

const NON_EQUIPPABLE_IDS = [
  'draconic-resilience',
  'mage-armor',
  'unarmored',
  'unarmored-defense-barbarian',
  'unarmored-defense-monk'
]

function readJson(relativePath: string): unknown {
  const url = new URL(relativePath, import.meta.url)
  const text = readFileSync(url, 'utf8').replace(/^\uFEFF/, '')
  return JSON.parse(text) as unknown
}

const armorJson = readJson('../../src/content/srd/armor.normalized.json')
const weaponsJson = readJson('../../src/content/srd/weapons.normalized.json')

const sourceArmor: Item[] = ItemSchema.array().parse(armorJson)
const sourceWeapons: Item[] = ItemSchema.array().parse(weaponsJson)

describe('equipment catalog', () => {
  it('merges 18 armor and 37 weapons into 55 items', () => {
    expect(sourceArmor).toHaveLength(ARMOR_COUNT)
    expect(sourceWeapons).toHaveLength(WEAPON_COUNT)
    expect(equipmentCatalog).toHaveLength(TOTAL_COUNT)
    expect(equipmentCatalog).toEqual([...sourceArmor, ...sourceWeapons])

    expect(equipmentCatalog.filter((item) => item.type === 'armor')).toHaveLength(ARMOR_COUNT)
    expect(equipmentCatalog.filter((item) => item.type === 'weapon')).toHaveLength(WEAPON_COUNT)
  })

  it('uses unique slug ids and non-empty display data', () => {
    const ids = equipmentCatalog.map((item) => item.id)

    expect(new Set(ids).size).toBe(TOTAL_COUNT)

    for (const item of equipmentCatalog) {
      expect(item.id, item.name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      expect(item.name.length, item.id).toBeGreaterThan(0)
      expect(item.description.length, item.id).toBeGreaterThan(0)
      expect(item.quantity, item.id).toBe(1)
      expect(item.equipped, item.id).toBe(false)
    }
  })

  it('validates catalog and raw entries with ItemSchema', () => {
    expect(ItemSchema.array().safeParse(equipmentCatalog).success).toBe(true)
    expect(ItemSchema.array().safeParse([...sourceArmor, ...sourceWeapons]).success).toBe(true)

    for (const item of equipmentCatalog) {
      expect(ItemSchema.safeParse(item).success, item.id).toBe(true)
    }

    const withDefaults = ItemSchema.parse({ id: 'test-gear', name: 'Test Gear', type: 'gear' })
    expect(withDefaults).toEqual({
      id: 'test-gear',
      name: 'Test Gear',
      type: 'gear',
      quantity: 1,
      equipped: false,
      description: '',
      properties: {}
    })

    expect(
      ItemSchema.safeParse({
        id: 'broken',
        name: 'Broken',
        type: 'weapon',
        quantity: -1
      }).success
    ).toBe(false)
  })

  it('normalizes armor properties and keeps rules helpers non-equippable', () => {
    const armorTypes = new Set(['light', 'medium', 'heavy', 'shield'])

    for (const item of sourceArmor) {
      expect(typeof item.properties.armorType, item.id).toBe('string')
      expect(armorTypes.has(item.properties.armorType as string), item.id).toBe(true)
      expect(typeof item.properties.baseAc, item.id).toBe('number')
      expect(typeof item.properties.stealthDisadvantage, item.id).toBe('boolean')
    }

    expect(findEquipment('leather')?.properties).toMatchObject({
      armorType: 'light',
      baseAc: 11,
      stealthDisadvantage: false
    })
    expect(findEquipment('chain-mail')?.properties).toMatchObject({
      armorType: 'heavy',
      baseAc: 16,
      strength: 13,
      stealthDisadvantage: true
    })
    expect(findEquipment('shield')?.properties).toMatchObject({
      armorType: 'shield',
      baseAc: 2
    })

    for (const id of NON_EQUIPPABLE_IDS) {
      expect(findEquipment(id)?.properties.equippable, id).toBe(false)
    }
  })

  it('normalizes weapon damage and weapon properties', () => {
    const categories = new Set([
      'simple-melee',
      'simple-ranged',
      'martial-melee',
      'martial-ranged'
    ])

    for (const item of sourceWeapons) {
      expect(categories.has(item.properties.category as string), item.id).toBe(true)
      expect(typeof item.properties.damage, item.id).toBe('string')
      expect(typeof item.properties.damageType, item.id).toBe('string')
      expect(typeof item.properties.attackAbility, item.id).toBe('string')

      for (const flag of ['finesse', 'light', 'twoHanded', 'ranged']) {
        expect(typeof item.properties[flag], `${item.id}.${flag}`).toBe('boolean')
      }
    }

    expect(findEquipment('greataxe')?.properties).toMatchObject({
      damage: '1d12',
      damageType: 'slashing',
      twoHanded: true
    })
    expect(findEquipment('rapier')?.properties).toMatchObject({
      damage: '1d8',
      finesse: true,
      attackAbility: 'finesse'
    })
    expect(findEquipment('longbow')?.properties).toMatchObject({
      ranged: true,
      range: '150/600'
    })
  })
})

describe('findEquipment', () => {
  it('returns the catalog entry for every id', () => {
    for (const item of equipmentCatalog) {
      expect(findEquipment(item.id), item.id).toBe(item)
    }
  })

  it('returns undefined for unknown and legacy ids', () => {
    expect(findEquipment('not-in-catalog')).toBeUndefined()
    expect(findEquipment('')).toBeUndefined()
    expect(findEquipment('Longsword')).toBeUndefined()

    // The Open5e slug is `leather`; `leather-armor` was the planning name.
    expect(findEquipment('leather')).toBeDefined()
    expect(findEquipment('leather-armor')).toBeUndefined()
  })
})

describe('defaultEquipmentForClass', () => {
  it('defines a kit for exactly the 12 SRD classes', () => {
    expect(Object.keys(DEFAULT_EQUIPMENT_BY_CLASS).sort()).toEqual([...CLASS_IDS].sort())
  })

  it('matches the expected stable ids for every class', () => {
    for (const classId of CLASS_IDS) {
      expect(DEFAULT_EQUIPMENT_BY_CLASS[classId], classId).toEqual(EXPECTED_KITS[classId])
      expect(defaultEquipmentForClass(classId), classId).toEqual(EXPECTED_KITS[classId])
    }
  })

  it('only references catalog ids without duplicates', () => {
    for (const [classId, ids] of Object.entries(DEFAULT_EQUIPMENT_BY_CLASS)) {
      expect(new Set(ids).size, classId).toBe(ids.length)

      for (const id of ids) {
        expect(findEquipment(id), `${classId}: ${id}`).toBeDefined()
      }
    }
  })

  it('returns a fresh array so callers cannot mutate the map', () => {
    const first = defaultEquipmentForClass('fighter')
    first.push('dagger')

    expect(first).toHaveLength(4)
    expect(defaultEquipmentForClass('fighter')).toEqual(EXPECTED_KITS.fighter)
    expect(DEFAULT_EQUIPMENT_BY_CLASS.fighter).toEqual(EXPECTED_KITS.fighter)
  })

  it('keeps monk unarmored and tolerates unknown classes', () => {
    expect(defaultEquipmentForClass('monk')).toEqual([])
    expect(defaultEquipmentForClass('artificer')).toEqual([])
    expect(defaultEquipmentForClass('')).toEqual([])
  })
})

describe('createInventory', () => {
  it('clones default kit items and equips a legal loadout', () => {
    const inventory = createInventory(['chain-mail', 'shield', 'longsword', 'leather'])

    expect(inventory.map((item) => item.id)).toEqual([
      'chain-mail',
      'shield',
      'longsword',
      'leather'
    ])
    expect(inventory.map((item) => item.equipped)).toEqual([true, true, true, false])

    for (const copy of inventory) {
      const source = findEquipment(copy.id)
      expect(source, copy.id).toBeDefined()
      if (source === undefined) {
        continue
      }

      expect(copy).not.toBe(source)
      expect(copy).toEqual({ ...source, equipped: copy.equipped })
    }
  })

  it('deep-clones properties so the catalog is never mutated', () => {
    const source = findEquipment('longsword')
    expect(source).toBeDefined()
    if (source === undefined) {
      return
    }

    const copy = createInventory(['longsword'])[0]
    expect(copy).toBeDefined()
    if (copy === undefined) {
      return
    }

    copy.name = 'Changed'
    copy.properties.damage = '9d9'
    const copyProperties = copy.properties.properties as string[]
    copyProperties.push('mutated')

    expect(source.name).toBe('Longsword')
    expect(source.properties.damage).toBe('1d8')
    expect(source.properties.properties).not.toContain('mutated')
    expect(copy.properties).not.toBe(source.properties)
  })

  it('keeps duplicate ids as independent copies', () => {
    const pair = createInventory(['dagger', 'dagger'])
    expect(pair).toHaveLength(2)

    const [first, second] = pair
    expect(first).toBeDefined()
    expect(second).toBeDefined()
    if (first === undefined || second === undefined) {
      return
    }

    first.name = 'First dagger'
    expect(second.name).toBe('Dagger')
    expect(first).not.toBe(second)
    expect(first.properties).not.toBe(second.properties)
  })

  it('skips unknown ids instead of failing character creation', () => {
    expect(createInventory([])).toEqual([])
    expect(createInventory(['not-in-catalog'])).toEqual([])
    expect(createInventory(['dagger', 'not-in-catalog']).map((item) => item.id)).toEqual([
      'dagger'
    ])
  })

  it('does not equip rules helpers marked as non-equippable', () => {
    const inventory = createInventory(NON_EQUIPPABLE_IDS)

    expect(inventory).toHaveLength(NON_EQUIPPABLE_IDS.length)
    expect(inventory.map((item) => item.id)).toEqual(NON_EQUIPPABLE_IDS)
    expect(inventory.every((item) => item.equipped)).toBe(false)
  })

  it('does not equip two-handed and shield together from catalog ids', () => {
    const shieldFirst = createInventory(['shield', 'greataxe'])
    expect(shieldFirst.find((item) => item.id === 'shield')?.equipped).toBe(true)
    expect(shieldFirst.find((item) => item.id === 'greataxe')?.equipped).toBe(false)

    const axeFirst = createInventory(['greataxe', 'shield'])
    expect(axeFirst.find((item) => item.id === 'greataxe')?.equipped).toBe(true)
    expect(axeFirst.find((item) => item.id === 'shield')?.equipped).toBe(false)
  })

  it('turns every default kit into a legal loadout', () => {
    for (const classId of CLASS_IDS) {
      const ids = defaultEquipmentForClass(classId)
      const inventory = createInventory(ids)

      expect(inventory, classId).toHaveLength(ids.length)
      const equipped = inventory.filter((item) => item.equipped)
      if (ids.length > 0) {
        expect(equipped.length, classId).toBeGreaterThan(0)
      }

      const bodyArmor = equipped.filter(
        (item) => item.type === 'armor' && item.properties.armorType !== 'shield'
      )
      const shields = equipped.filter(
        (item) => item.type === 'shield' || item.properties.armorType === 'shield'
      )
      const weapons = equipped.filter((item) => item.type === 'weapon')
      const twoHanded = weapons.filter((item) => item.properties.twoHanded === true)

      expect(bodyArmor.length, classId).toBeLessThanOrEqual(1)
      expect(shields.length, classId).toBeLessThanOrEqual(1)
      expect(weapons.length, classId).toBeLessThanOrEqual(2)
      if (twoHanded.length > 0) {
        expect(weapons, classId).toHaveLength(1)
        expect(shields, classId).toHaveLength(0)
      }
    }

    const ranger = createInventory(defaultEquipmentForClass('ranger'))
    expect(ranger.find((item) => item.id === 'shortsword')?.equipped).toBe(true)
    expect(ranger.find((item) => item.id === 'longbow')?.equipped).toBe(false)
  })
})
