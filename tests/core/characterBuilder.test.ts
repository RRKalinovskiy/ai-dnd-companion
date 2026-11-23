import { describe, expect, it } from 'vitest'
import type {
  CharacterBuildInput,
  CharacterSheet,
  ClassDefinition,
  ClassFeature,
  ContentPack,
  Skill,
  Spell
} from '@shared/contracts'
import { CharacterSheetSchema, SkillSchema } from '@shared/contracts'
import { buildCharacter, classFeatureList } from '@core/characterBuilder'
import { computeArmorClass } from '@core/equipment'
import { spellLimitsFor, spellSlotsFor } from '@core/characterProgression'
import { defaultEquipmentForClass, findEquipment } from '@content/equipment'
import { srd2014Pack } from '@content/srd'
import { previewEquipment } from '../../src/renderer/components/characterBuilderPreview'

const ABILITIES = { str: 14, dex: 14, con: 14, int: 14, wis: 14, cha: 14 } as const

function fixtureFeature(
  id: string,
  level: number,
  classId: string,
  subclassId?: string
): ClassFeature {
  return {
    id,
    name: id,
    description: `${id} description`,
    source: 'test',
    level,
    classId,
    ...(subclassId !== undefined ? { subclassId } : {}),
    action: 'passive',
    automation: 'reference'
  }
}

function fixtureClass(): ClassDefinition {
  return {
    id: 'test-hero',
    name: 'Test Hero',
    ruleset: '5e-2014',
    source: 'test',
    license: 'CC0',
    hitDie: 10,
    savingThrows: ['str', 'con'],
    armorProficiencies: [],
    weaponProficiencies: [],
    toolProficiencies: [],
    skillChoices: { count: 2, options: ['athletics', 'perception'] },
    spellcasting: { ability: 'int', progression: 'full' },
    features: [
      fixtureFeature('base-1', 1, 'test-hero'),
      fixtureFeature('base-5', 5, 'test-hero')
    ],
    subclasses: [
      {
        id: 'test-subclass',
        name: 'Test Subclass',
        classId: 'test-hero',
        source: 'test',
        license: 'CC0',
        features: [
          fixtureFeature('sub-3', 3, 'test-hero', 'test-subclass'),
          fixtureFeature('sub-7', 7, 'test-hero', 'test-subclass')
        ]
      }
    ]
  }
}

function fixtureSpell(): Spell {
  return {
    id: 'test-bolt',
    name: 'Test Bolt',
    level: 1,
    school: 'Evocation',
    castingTime: '1 action',
    range: '60 feet',
    components: ['V', 'S'],
    duration: 'Instantaneous',
    concentration: false,
    description: 'A test spell.',
    automation: 'guided',
    effect: {
      kind: 'attack',
      target: 'one',
      damage: '1d8',
      damageType: 'force',
      halfOnSave: false,
      automation: 'full'
    },
    classes: ['test-hero']
  }
}

function fixturePack(): ContentPack {
  return {
    id: 'test-pack',
    name: 'Test Pack',
    ruleset: '5e-2014',
    source: 'test',
    license: 'CC0',
    attribution: 'Test content',
    classes: [fixtureClass()],
    spells: [fixtureSpell()]
  }
}

function fixtureInput(level: number, subclassId?: string): CharacterBuildInput {
  return {
    name: 'Тестовый герой',
    species: 'Human',
    background: 'Folk Hero',
    gender: 'female',
    classes: [
      {
        classId: 'test-hero',
        level,
        ...(subclassId !== undefined ? { subclassId } : {})
      }
    ],
    abilities: { ...ABILITIES },
    skillChoices: ['athletics', 'perception']
  }
}

function srdClass(classId: string): ClassDefinition {
  const classDef = srd2014Pack.classes.find((candidate) => candidate.id === classId)
  if (classDef === undefined) {
    throw new Error(`SRD class not found: ${classId}`)
  }
  return classDef
}

function srdInput(
  classDef: ClassDefinition,
  level: number,
  skillChoices?: readonly Skill[]
): CharacterBuildInput {
  const choices = skillChoices ?? classDef.skillChoices.options.slice(0, classDef.skillChoices.count)
  const firstSubclassLevel =
    classDef.subclasses.length === 0
      ? null
      : Math.min(
          ...classDef.subclasses.map((candidate) =>
            Math.min(...candidate.features.map((feature) => feature.level))
          )
        )
  const subclassId =
    firstSubclassLevel !== null && level >= firstSubclassLevel
      ? classDef.subclasses[0]?.id
      : undefined

  return {
    name: `Тест ${classDef.name}`,
    species: 'Human',
    background: 'Folk Hero',
    gender: 'female',
    classes: [
      {
        classId: classDef.id,
        level,
        ...(subclassId !== undefined ? { subclassId } : {})
      }
    ],
    abilities: { ...ABILITIES },
    skillChoices: [...choices]
  }
}

function sheetFor(classId: string, level: number): CharacterSheet {
  return buildCharacter(srdInput(srdClass(classId), level))
}

function slotCounts(sheet: CharacterSheet): Record<string, number> {
  return Object.fromEntries(
    Object.entries(sheet.spellSlots).map(([slotLevel, slot]) => [slotLevel, slot.max])
  )
}

function permutations(ids: readonly string[]): string[][] {
  if (ids.length <= 1) return [[...ids]]
  return ids.flatMap((id, index) =>
    permutations([...ids.slice(0, index), ...ids.slice(index + 1)]).map((rest) => [
      id,
      ...rest
    ])
  )
}

/**
 * Starting kits are no longer "everything equipped": a ranger keeps the
 * longbow in the backpack while the shortsword is drawn. These are the same
 * hand limits asserted for the catalog in equipment-catalog.test.ts.
 */
function expectLegalLoadout(sheet: CharacterSheet, label: string): void {
  const equipped = sheet.inventory.filter((item) => item.equipped)
  const bodyArmor = equipped.filter(
    (item) => item.type === 'armor' && item.properties.armorType !== 'shield'
  )
  const shields = equipped.filter(
    (item) => item.type === 'shield' || item.properties.armorType === 'shield'
  )
  const weapons = equipped.filter((item) => item.type === 'weapon')
  const twoHanded = weapons.filter((item) => item.properties.twoHanded === true)

  expect(bodyArmor.length, label).toBeLessThanOrEqual(1)
  expect(shields.length, label).toBeLessThanOrEqual(1)
  expect(weapons.length, label).toBeLessThanOrEqual(2)
  if (twoHanded.length > 0) {
    expect(weapons, label).toHaveLength(1)
    expect(shields, label).toHaveLength(0)
  }
}

describe('classFeatureList', () => {
  it('filters class and subclass features by level', () => {
    const classDef = fixtureClass()

    expect(classFeatureList(classDef, 1).map((feature) => feature.id)).toEqual(['base-1'])
    expect(classFeatureList(classDef, 2).map((feature) => feature.id)).toEqual(['base-1'])
    expect(classFeatureList(classDef, 5).map((feature) => feature.id)).toEqual([
      'base-1',
      'base-5'
    ])

    const withSubclass = classFeatureList(classDef, 5, 'test-subclass')
    expect(withSubclass.map((feature) => feature.id)).toEqual(['base-1', 'sub-3', 'base-5'])
    expect(withSubclass.find((feature) => feature.id === 'sub-3')?.subclassId).toBe(
      'test-subclass'
    )

    expect(
      classFeatureList(classDef, 7, 'test-subclass').map((feature) => feature.id)
    ).toEqual(['base-1', 'sub-3', 'base-5', 'sub-7'])
  })

  it('ignores an unknown subclass id', () => {
    expect(
      classFeatureList(fixtureClass(), 5, 'missing-subclass').map((feature) => feature.id)
    ).toEqual(['base-1', 'base-5'])
  })
})

describe('buildCharacter', () => {
  it('builds from an explicitly supplied content pack', () => {
    const sheet = buildCharacter(fixtureInput(5, 'test-subclass'), fixturePack())

    expect(sheet.classes).toEqual([
      { classId: 'test-hero', subclassId: 'test-subclass', level: 5 }
    ])
    expect(sheet.features.map((feature) => feature.id)).toEqual(['base-1', 'sub-3', 'base-5'])
    expect(sheet.spells.map((spell) => spell.id)).toEqual(['test-bolt'])
    expect(sheet.spellSlots).toEqual({
      '1': { max: 4, used: 0, recharge: 'long' },
      '2': { max: 3, used: 0, recharge: 'long' },
      '3': { max: 2, used: 0, recharge: 'long' }
    })
    // d10 with CON 14: 12 + 4 x 8 = 44.
    expect(sheet.hp).toEqual({ current: 44, max: 44, temp: 0 })
    expect(sheet.ac).toBe(12)
    expect(sheet.proficiencyBonus).toBe(3)
    expect(sheet.resources['hit-dice']).toEqual({ max: 5, used: 0, recharge: 'long' })
    expect(sheet.inventory).toEqual([])
    expect(sheet.currency).toEqual({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 })
    expect(sheet.notes).toBe('')

    expect(CharacterSheetSchema.parse(sheet)).toEqual(sheet)
  })

  it('rejects multiclass builds and empty class lists', () => {
    const base = srdInput(srdClass('bard'), 5)

    expect(() =>
      buildCharacter({
        ...base,
        classes: [
          { classId: 'bard', level: 3, subclassId: 'college-of-lore' },
          { classId: 'fighter', level: 2 }
        ]
      })
    ).toThrow(/мультикласс/i)

    expect(() => buildCharacter({ ...base, classes: [] })).toThrow(/мультикласс/i)
  })

  it('rejects unknown classes and subclasses', () => {
    const base = srdInput(srdClass('wizard'), 5)

    expect(() =>
      buildCharacter({ ...base, classes: [{ classId: 'mystic', level: 1 }] })
    ).toThrow(/не найден/i)

    expect(() =>
      buildCharacter({
        ...base,
        classes: [{ classId: 'wizard', level: 5, subclassId: 'school-of-nope' }]
      })
    ).toThrow(/подкласс/i)
  })

  it('marks exactly the chosen skills as proficient', () => {
    const classDef = srdClass('wizard')
    const chosen = classDef.skillChoices.options.slice(0, classDef.skillChoices.count)
    const sheet = buildCharacter(srdInput(classDef, 5, chosen))
    const selected = new Set(chosen)

    for (const skill of SkillSchema.options) {
      expect(sheet.skillProficiencies[skill]).toBe(
        selected.has(skill) ? 'proficient' : 'none'
      )
    }
    expect(Object.keys(sheet.skillProficiencies)).toHaveLength(SkillSchema.options.length)
  })

  it('generates a unique pc-* id for every build', () => {
    const first = buildCharacter(fixtureInput(5, 'test-subclass'), fixturePack())
    const second = buildCharacter(fixtureInput(5, 'test-subclass'), fixturePack())

    expect(first.id).toMatch(/^pc-/)
    expect(second.id).toMatch(/^pc-/)
    expect(first.id).not.toBe(second.id)
  })
})

describe('buildCharacter with the SRD 2014 pack', () => {
  it('builds every SRD class at levels 1, 5 and 20', () => {
    expect(srd2014Pack.classes).toHaveLength(12)

    for (const classDef of srd2014Pack.classes) {
      expect(classDef.subclasses.length).toBeGreaterThan(0)

      for (const level of [1, 5, 20] as const) {
        const sheet = buildCharacter(srdInput(classDef, level))
        const firstSubclassLevel = Math.min(
          ...classDef.subclasses.map((candidate) =>
            Math.min(...candidate.features.map((feature) => feature.level))
          )
        )
        const subclassId =
          level >= firstSubclassLevel ? classDef.subclasses[0]?.id : undefined
        const isCaster =
          classDef.spellcasting !== undefined && classDef.spellcasting.progression !== 'none'
        const expectedSpells = isCaster
          ? srd2014Pack.spells
              .filter((spell) => spell.classes.includes(classDef.id))
              .map((spell) => spell.id)
          : []

        expect(sheet.classes).toEqual([
          {
            classId: classDef.id,
            ...(subclassId !== undefined ? { subclassId } : {}),
            level
          }
        ])
        expect(sheet.ruleset).toBe('5e-2014')
        expect(sheet.species).toBe('Human')
        expect(sheet.background).toBe('Folk Hero')
        expect(sheet.proficiencyBonus).toBe(2 + Math.floor((level - 1) / 4))
        expect(sheet.savingThrowProficiencies).toEqual(classDef.savingThrows)
        expect(sheet.ac).toBe(computeArmorClass(sheet))
        expect(sheet.initiativeBonus).toBe(2)
        expect(sheet.speed).toBe(30)
        expect(sheet.hp.current).toBe(sheet.hp.max)
        expect(sheet.hp.max).toBeGreaterThan(0)
        expect(sheet.resources['hit-dice']).toEqual({
          max: level,
          used: 0,
          recharge: 'long'
        })

        expect(sheet.features.length).toBeGreaterThan(0)
        expect(new Set(sheet.features.map((feature) => feature.id)).size).toBe(
          sheet.features.length
        )
        expect(
          sheet.features.every(
            (feature) => feature.classId === classDef.id && (feature.level ?? 0) <= level
          )
        ).toBe(true)

        if (subclassId === undefined) {
          expect(sheet.features.every((feature) => feature.subclassId === undefined)).toBe(true)
        } else {
          expect(sheet.features.some((feature) => feature.subclassId === subclassId)).toBe(true)
        }

        expect(sheet.spells.map((spell) => spell.id)).toEqual(expectedSpells)
        if (!isCaster) {
          expect(sheet.spells).toEqual([])
        }

        for (const slot of Object.values(sheet.spellSlots)) {
          expect(slot.used).toBe(0)
          expect(slot.max).toBeGreaterThan(0)
        }

        expect(sheet.inventory.map((item) => item.id)).toEqual(
          defaultEquipmentForClass(classDef.id)
        )
        if (sheet.inventory.length > 0) {
          expect(
            sheet.inventory.some((item) => item.equipped),
            `${classDef.id} @ ${level}`
          ).toBe(true)
        }
        expectLegalLoadout(sheet, `${classDef.id} @ ${level}`)
        expect(sheet.currency).toEqual({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 })
        expect(sheet.conditions).toEqual([])
        expect(sheet.notes).toBe('')

        expect(CharacterSheetSchema.parse(sheet)).toEqual(sheet)
      }
    }
  })

  it('uses the full, half and pact spell-slot tables', () => {
    const cases: Array<[classId: string, level: number, slots: Record<string, number>]> = [
      ['wizard', 1, { '1': 2 }],
      ['wizard', 5, { '1': 4, '2': 3, '3': 2 }],
      [
        'wizard',
        20,
        { '1': 4, '2': 3, '3': 3, '4': 3, '5': 3, '6': 2, '7': 2, '8': 1, '9': 1 }
      ],
      ['paladin', 1, {}],
      ['paladin', 5, { '1': 4, '2': 2 }],
      ['paladin', 20, { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2 }],
      ['ranger', 5, { '1': 4, '2': 2 }],
      ['warlock', 1, { '1': 1 }],
      ['warlock', 5, { '3': 2 }],
      ['warlock', 20, { '5': 4 }],
      ['fighter', 5, {}]
    ]

    for (const [classId, level, expected] of cases) {
      expect(slotCounts(sheetFor(classId, level))).toEqual(expected)
    }

    const warlock = sheetFor('warlock', 5)
    expect(warlock.spellSlots).toEqual(spellSlotsFor('pact', 5))
    const wizard = sheetFor('wizard', 5)
    expect(wizard.spellSlots).toEqual(spellSlotsFor('full', 5))
  })

  it('lists only class spells and preserves their automation and effects', () => {
    const wizard = sheetFor('wizard', 5)
    const wizardSpells = srd2014Pack.spells.filter((spell) => spell.classes.includes('wizard'))

    expect(wizardSpells.length).toBeGreaterThan(0)
    expect(wizard.spells.map((spell) => spell.id)).toEqual(
      wizardSpells.map((spell) => spell.id)
    )

    for (const spell of wizard.spells) {
      const source = wizardSpells.find((candidate) => candidate.id === spell.id)
      expect(source).toBeDefined()
      expect(spell.automation).toBe(source?.automation)
      expect(spell.effect).toEqual(source?.effect)
    }

    expect(sheetFor('fighter', 5).spells).toEqual([])
    expect(sheetFor('cleric', 5).spells.length).toBeGreaterThan(0)
  })

  it('computes HP, AC, initiative, saves and proficiency from the build', () => {
    const wizard = sheetFor('wizard', 5)

    // Wizard d6 with CON 14: 8 + 4 x (4 + 2) = 32.
    expect(wizard.hp).toEqual({ current: 32, max: 32, temp: 0 })
    expect(wizard.ac).toBe(12)
    expect(wizard.initiativeBonus).toBe(2)
    expect(wizard.proficiencyBonus).toBe(3)
    expect(wizard.savingThrowProficiencies).toEqual(['int', 'wis'])

    expect(sheetFor('wizard', 1).hp.max).toBe(8)
    expect(sheetFor('wizard', 1).proficiencyBonus).toBe(2)
    expect(sheetFor('wizard', 20).hp.max).toBe(122)
    expect(sheetFor('wizard', 20).proficiencyBonus).toBe(6)
  })

  it('creates Hit Dice and the simple class resource pools', () => {
    const barbarian = sheetFor('barbarian', 5)
    expect(barbarian.resources['rage']).toEqual({ max: 3, used: 0, recharge: 'long' })

    const bard = sheetFor('bard', 5)
    expect(bard.resources['bardic-inspiration']).toEqual({
      max: 2,
      used: 0,
      recharge: 'short'
    })

    const cleric = sheetFor('cleric', 5)
    expect(cleric.resources['channel-divinity']).toEqual({
      max: 1,
      used: 0,
      recharge: 'short'
    })

    const druid = sheetFor('druid', 5)
    expect(druid.resources['wild-shape']).toEqual({ max: 2, used: 0, recharge: 'short' })

    const fighter = sheetFor('fighter', 5)
    expect(fighter.resources['action-surge']).toEqual({ max: 1, used: 0, recharge: 'short' })
    expect(fighter.resources['second-wind']).toEqual({ max: 1, used: 0, recharge: 'short' })

    const monk = sheetFor('monk', 5)
    expect(monk.resources['ki']).toEqual({ max: 5, used: 0, recharge: 'short' })

    const paladin = sheetFor('paladin', 5)
    expect(paladin.resources['channel-divinity']).toEqual({
      max: 1,
      used: 0,
      recharge: 'short'
    })

    const sorcerer = sheetFor('sorcerer', 5)
    expect(sorcerer.resources['sorcery-points']).toEqual({
      max: 5,
      used: 0,
      recharge: 'long'
    })
  })
})

describe('buildCharacter equipment', () => {
  it('uses the default kit and equips a legal loadout for every SRD class', () => {
    for (const classDef of srd2014Pack.classes) {
      const expected = defaultEquipmentForClass(classDef.id)
      const sheet = sheetFor(classDef.id, 1)

      for (const id of expected) {
        expect(findEquipment(id), `unknown default equipment: ${id}`).toBeDefined()
      }
      expect(sheet.inventory.map((item) => item.id)).toEqual(expected)
      if (expected.length > 0) {
        expect(sheet.inventory.some((item) => item.equipped), classDef.id).toBe(true)
      }
      expectLegalLoadout(sheet, classDef.id)
      expect(sheet.ac).toBe(computeArmorClass(sheet))
    }

    // The ranger carries a two-handed longbow, so only the shortsword is drawn.
    const ranger = sheetFor('ranger', 1)
    expect(ranger.inventory.find((item) => item.id === 'shortsword')?.equipped).toBe(true)
    expect(ranger.inventory.find((item) => item.id === 'longbow')?.equipped).toBe(false)

    expect(defaultEquipmentForClass('monk')).toEqual([])
  })

  it('gives a fighter in chain mail and shield more AC than a wizard', () => {
    const fighter = sheetFor('fighter', 1)
    const wizard = sheetFor('wizard', 1)

    expect(fighter.inventory.map((item) => item.id)).toEqual(
      expect.arrayContaining(['chain-mail', 'shield'])
    )
    expect(fighter.ac).toBe(18)
    expect(wizard.ac).toBe(12)
    expect(fighter.ac).toBeGreaterThan(wizard.ac)
  })

  it('accepts an explicit kit instead of the class default', () => {
    const wizardInput = srdInput(srdClass('wizard'), 1)
    const sheet = buildCharacter({
      ...wizardInput,
      equipmentIds: ['leather', 'quarterstaff']
    })

    expect(sheet.inventory.map((item) => item.id)).toEqual(['leather', 'quarterstaff'])
    expect(sheet.inventory.every((item) => item.equipped)).toBe(true)
    // Leather 11 + DEX 14 (+2).
    expect(sheet.ac).toBe(13)
  })

  it('treats an explicit empty kit as no equipment', () => {
    const fighterInput = srdInput(srdClass('fighter'), 1)
    const sheet = buildCharacter({ ...fighterInput, equipmentIds: [] })

    expect(sheet.inventory).toEqual([])
    expect(sheet.ac).toBe(12)
  })

  it('rejects unknown equipment ids', () => {
    const fighterInput = srdInput(srdClass('fighter'), 1)

    expect(() =>
      buildCharacter({
        ...fighterInput,
        equipmentIds: ['chain-mail', 'laser-rifle']
      })
    ).toThrow(/laser-rifle/)
  })
})

describe('builder equipment preview', () => {
  const orders = [
    ...permutations(['chain-mail', 'shield', 'longsword']),
    ...permutations(['chain-mail', 'shield', 'greataxe']),
    ...permutations(['leather', 'shortsword', 'longbow'])
  ]

  it('matches the created sheet for every armour/shield/weapon order', () => {
    const input = srdInput(srdClass('fighter'), 1)

    for (const equipmentIds of orders) {
      const label = equipmentIds.join(', ')
      const sheet = buildCharacter({ ...input, equipmentIds })
      const preview = previewEquipment(sheet, equipmentIds)

      expect(preview.ac, label).toBe(sheet.ac)
      expect(
        preview.inventory.map((item) => [item.id, item.equipped]),
        label
      ).toEqual(sheet.inventory.map((item) => [item.id, item.equipped]))
    }
  })

  it('reflects the order-dependent shield and two-handed outcome', () => {
    const input = srdInput(srdClass('fighter'), 1)
    const shieldFirst = buildCharacter({
      ...input,
      equipmentIds: ['chain-mail', 'shield', 'greataxe']
    })
    const axeFirst = buildCharacter({
      ...input,
      equipmentIds: ['chain-mail', 'greataxe', 'shield']
    })

    expect(shieldFirst.ac).toBe(18)
    expect(axeFirst.ac).toBe(16)
    expect(previewEquipment(shieldFirst, ['chain-mail', 'shield', 'greataxe']).ac).toBe(18)
    expect(previewEquipment(axeFirst, ['chain-mail', 'greataxe', 'shield']).ac).toBe(16)
  })
})

describe('buildCharacter prepared spells', () => {
  it('fills the default list from the class limits', () => {
    const wizard = sheetFor('wizard', 5)
    const limits = spellLimitsFor('wizard', 5, 2)
    const cantripIds = wizard.spells
      .filter((spell) => spell.level === 0)
      .map((spell) => spell.id)
    const leveledIds = wizard.spells
      .filter((spell) => spell.level > 0)
      .map((spell) => spell.id)
    const prepared = wizard.preparedSpellIds ?? []

    expect(prepared).toHaveLength(
      Math.min(limits.cantrips, cantripIds.length) +
        Math.min(limits.prepared, leveledIds.length)
    )
    expect(new Set(prepared).size).toBe(prepared.length)
    expect(prepared.filter((id) => cantripIds.includes(id))).toHaveLength(
      Math.min(limits.cantrips, cantripIds.length)
    )
    expect(prepared.filter((id) => leveledIds.includes(id))).toHaveLength(
      Math.min(limits.prepared, leveledIds.length)
    )
  })

  it('accepts an explicit prepared list and keeps the full class spell list', () => {
    const wizardInput = srdInput(srdClass('wizard'), 5)
    const base = buildCharacter(wizardInput)
    const cantrip = base.spells.find((spell) => spell.level === 0)
    const leveled = base.spells.find((spell) => spell.level > 0)
    if (cantrip === undefined || leveled === undefined) {
      throw new Error('Wizard spell list is incomplete')
    }

    const sheet = buildCharacter({
      ...wizardInput,
      preparedSpellIds: [cantrip.id, leveled.id]
    })
    expect(sheet.preparedSpellIds).toEqual([cantrip.id, leveled.id])
    expect(sheet.spells.map((spell) => spell.id)).toEqual(
      base.spells.map((spell) => spell.id)
    )

    const none = buildCharacter({ ...wizardInput, preparedSpellIds: [] })
    expect(none.preparedSpellIds).toEqual([])
  })

  it('rejects spells outside the class list', () => {
    const wizardInput = srdInput(srdClass('wizard'), 5)

    expect(() =>
      buildCharacter({ ...wizardInput, preparedSpellIds: ['eldritch-blast'] })
    ).toThrow(/недоступно/i)
  })

  it('rejects duplicate prepared ids', () => {
    const wizardInput = srdInput(srdClass('wizard'), 5)
    const cantrip = buildCharacter(wizardInput).spells.find((spell) => spell.level === 0)
    if (cantrip === undefined) {
      throw new Error('Wizard spell list has no cantrips')
    }

    expect(() =>
      buildCharacter({ ...wizardInput, preparedSpellIds: [cantrip.id, cantrip.id] })
    ).toThrow(/повторяться/i)
  })

  it('rejects more prepared spells than the class limit', () => {
    const wizardInput = srdInput(srdClass('wizard'), 1)
    const limits = spellLimitsFor('wizard', 1, 2)
    const available = buildCharacter(wizardInput).spells.map((spell) => spell.id)
    const tooMany = available.slice(0, limits.cantrips + limits.prepared + 1)

    expect(tooMany).toHaveLength(limits.cantrips + limits.prepared + 1)
    expect(() =>
      buildCharacter({ ...wizardInput, preparedSpellIds: tooMany })
    ).toThrow(/не больше/i)
  })

  it('gives non-casters empty spells and prepared lists', () => {
    const fighter = sheetFor('fighter', 5)

    expect(fighter.spells).toEqual([])
    expect(fighter.preparedSpellIds).toEqual([])
  })

  it('builds legacy fixtures without equipment or prepared fields', () => {
    const input = fixtureInput(5, 'test-subclass')
    expect(input.equipmentIds).toBeUndefined()
    expect(input.preparedSpellIds).toBeUndefined()

    const sheet = buildCharacter(input, fixturePack())

    expect(sheet.inventory).toEqual([])
    expect(sheet.preparedSpellIds).toEqual([])
    expect(sheet.ac).toBe(12)
    expect(CharacterSheetSchema.parse(sheet)).toEqual(sheet)
  })
})
