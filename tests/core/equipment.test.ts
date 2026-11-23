import { describe, expect, it } from 'vitest'
import { CharacterSheetSchema, ItemSchema } from '@shared/contracts'
import type { CharacterSheet, Feature, Item } from '@shared/contracts'
import { computeArmorClass } from '@core/equipment'

function abilities(
  overrides: Partial<CharacterSheet['abilities']> = {}
): CharacterSheet['abilities'] {
  return { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...overrides }
}

function feature(id: string, classId?: string): Feature {
  return {
    id,
    name: id,
    description: '',
    source: 'SRD 5.1',
    ...(classId === undefined ? {} : { classId }),
    action: 'passive',
    automation: 'reference'
  }
}

function makeItem(overrides: Partial<Item> & { id: string }): Item {
  return ItemSchema.parse({
    name: overrides.id,
    type: 'armor',
    equipped: true,
    ...overrides
  })
}

function armor(
  id: string,
  properties: Record<string, unknown>,
  equipped = true
): Item {
  return makeItem({ id, name: id, type: 'armor', equipped, properties })
}

function shield(equipped = true, acBonus = 2): Item {
  return armor('shield', { armorType: 'shield', acBonus }, equipped)
}

function makeSheet(overrides: Partial<CharacterSheet> = {}): CharacterSheet {
  return CharacterSheetSchema.parse({
    id: 'pc-test',
    name: 'Test Hero',
    ruleset: '5e-2014',
    species: 'human',
    background: 'soldier',
    classes: [{ classId: 'fighter', level: 1 }],
    abilities: abilities({ dex: 14 }),
    proficiencyBonus: 2,
    hp: { current: 10, max: 10, temp: 0 },
    ac: 12,
    speed: 30,
    initiativeBonus: 2,
    savingThrowProficiencies: [],
    skillProficiencies: {},
    features: [],
    spells: [],
    spellSlots: {},
    resources: {},
    inventory: [],
    currency: {},
    conditions: [],
    notes: '',
    ...overrides
  })
}

describe('computeArmorClass', () => {
  it('uses 10 + DEX when no armor is equipped', () => {
    expect(computeArmorClass(makeSheet())).toBe(12)
    expect(computeArmorClass(makeSheet({ abilities: abilities({ dex: 8 }) }))).toBe(9)
  })

  it('adds the full DEX modifier to light armor', () => {
    const sheet = makeSheet({
      abilities: abilities({ dex: 16 }),
      inventory: [armor('leather', { armorType: 'light', baseAc: 11 })]
    })

    // 11 + DEX 3.
    expect(computeArmorClass(sheet)).toBe(14)
  })

  it('caps the DEX modifier at +2 for medium armor', () => {
    const medium = makeSheet({
      abilities: abilities({ dex: 20 }),
      inventory: [armor('scale-mail', { armorType: 'medium', baseAc: 14 })]
    })
    const explicitCap = makeSheet({
      abilities: abilities({ dex: 16 }),
      inventory: [armor('hide', { armorType: 'medium', baseAc: 14, maxDex: 1 })]
    })

    // 14 + min(DEX 5, 2) and 14 + min(DEX 3, maxDex 1).
    expect(computeArmorClass(medium)).toBe(16)
    expect(computeArmorClass(explicitCap)).toBe(15)
  })

  it('ignores the DEX modifier for heavy armor', () => {
    const sheet = makeSheet({
      abilities: abilities({ dex: 20 }),
      inventory: [armor('chain-mail', { armorType: 'heavy', baseAc: 16 })]
    })

    expect(computeArmorClass(sheet)).toBe(16)
  })

  it('adds a shield bonus to armor and to unarmored AC', () => {
    const withArmor = makeSheet({
      abilities: abilities({ dex: 16 }),
      inventory: [armor('leather', { armorType: 'light', baseAc: 12 }), shield()]
    })
    const unarmored = makeSheet({
      abilities: abilities({ dex: 14 }),
      inventory: [shield()]
    })

    // 12 + DEX 3 + shield 2; 10 + DEX 2 + shield 2.
    expect(computeArmorClass(withArmor)).toBe(17)
    expect(computeArmorClass(unarmored)).toBe(14)
  })

  it('ignores unequipped armor and shields', () => {
    const sheet = makeSheet({
      inventory: [
        armor('chain-mail', { armorType: 'heavy', baseAc: 16 }, false),
        shield(false)
      ]
    })

    // 10 + DEX 2.
    expect(computeArmorClass(sheet)).toBe(12)
  })

  it('uses an explicit item list instead of the inventory', () => {
    const sheet = makeSheet({
      abilities: abilities({ dex: 16 }),
      inventory: [armor('leather', { armorType: 'light', baseAc: 12 })]
    })

    expect(computeArmorClass(sheet)).toBe(15)
    expect(computeArmorClass(sheet, [])).toBe(13)
    expect(computeArmorClass(sheet, [armor('plate', { armorType: 'heavy', baseAc: 18 })])).toBe(18)
    expect(
      computeArmorClass(sheet, [armor('leather', { armorType: 'light', baseAc: 12 }, false)])
    ).toBe(13)
  })

  it('ignores equipped items that are not armor', () => {
    const sheet = makeSheet({
      inventory: [
        makeItem({ id: 'longsword', type: 'weapon', properties: { damage: '1d8' } }),
        makeItem({ id: 'backpack', type: 'gear', properties: {} })
      ]
    })

    expect(computeArmorClass(sheet)).toBe(12)
  })

  it('applies the barbarian Unarmored Defense formula', () => {
    const sheet = makeSheet({
      classes: [{ classId: 'barbarian', level: 1 }],
      abilities: abilities({ dex: 16, con: 14 }),
      features: [feature('barbarian-unarmored-defense', 'barbarian')]
    })

    // 10 + DEX 3 + CON 2.
    expect(computeArmorClass(sheet)).toBe(15)
  })

  it('supports the legacy unarmored-defense feature id for barbarians', () => {
    const sheet = makeSheet({
      classes: [{ classId: 'barbarian', level: 1 }],
      abilities: abilities({ dex: 16, con: 14 }),
      features: [feature('unarmored-defense', 'barbarian')]
    })

    expect(computeArmorClass(sheet)).toBe(15)
  })

  it('applies the monk Unarmored Defense formula using WIS, not CON', () => {
    const sheet = makeSheet({
      classes: [{ classId: 'monk', level: 1 }],
      abilities: abilities({ dex: 16, con: 20, wis: 16 }),
      features: [feature('monk-unarmored-defense', 'monk')]
    })

    // 10 + DEX 3 + WIS 3 (CON 5 must not be used).
    expect(computeArmorClass(sheet)).toBe(16)
  })

  it('does not apply Unarmored Defense while wearing armor or wielding a shield', () => {
    const armored = makeSheet({
      classes: [{ classId: 'barbarian', level: 1 }],
      abilities: abilities({ dex: 18, con: 18 }),
      features: [feature('barbarian-unarmored-defense', 'barbarian')],
      inventory: [armor('scale-mail', { armorType: 'medium', baseAc: 14 })]
    })
    const shielded = makeSheet({
      classes: [{ classId: 'barbarian', level: 1 }],
      abilities: abilities({ dex: 16, con: 16 }),
      features: [feature('barbarian-unarmored-defense', 'barbarian')],
      inventory: [shield()]
    })

    // Armor: 14 + min(DEX 4, 2) = 16 (not 10 + 4 + 4).
    expect(computeArmorClass(armored)).toBe(16)
    // Shield: 10 + DEX 3 + shield 2 = 15 (not 10 + 3 + 3 + 2).
    expect(computeArmorClass(shielded)).toBe(15)
  })

  it('applies Draconic Resilience without armor and still allows a shield', () => {
    const base = makeSheet({
      classes: [{ classId: 'sorcerer', level: 1 }],
      abilities: abilities({ dex: 16 }),
      features: [
        feature('sorcerer-draconic-bloodline-draconic-resilience', 'sorcerer')
      ]
    })

    // 13 + DEX 3.
    expect(computeArmorClass(base)).toBe(16)
    expect(computeArmorClass({ ...base, inventory: [shield()] })).toBe(18)
  })

  it('does not apply Draconic Resilience while wearing armor', () => {
    const sheet = makeSheet({
      classes: [{ classId: 'sorcerer', level: 1 }],
      abilities: abilities({ dex: 16 }),
      features: [
        feature('sorcerer-draconic-bloodline-draconic-resilience', 'sorcerer')
      ],
      inventory: [armor('leather', { armorType: 'light', baseAc: 11 })]
    })

    // 11 + DEX 3, not 13 + DEX 3.
    expect(computeArmorClass(sheet)).toBe(14)
  })

  it('does not mutate the sheet or the supplied items', () => {
    const sheet = makeSheet({
      inventory: [armor('leather', { armorType: 'light', baseAc: 12 }), shield()]
    })
    const items = [armor('plate', { armorType: 'heavy', baseAc: 18 }, false)]
    const sheetBefore = structuredClone(sheet)
    const itemsBefore = structuredClone(items)

    computeArmorClass(sheet, items)

    expect(sheet).toEqual(sheetBefore)
    expect(items).toEqual(itemsBefore)
  })
})
