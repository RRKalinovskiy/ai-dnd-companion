import { describe, expect, it } from 'vitest'
import type { CharacterBuildInput, CharacterSheet } from '@shared/contracts'
import { CharacterBuildInputSchema } from '@shared/contracts'
import type { LoadoutTier } from '@shared/loadouts'
import { LoadoutTierSchema } from '@shared/phase6'
import { buildCharacter } from '@core/characterBuilder'
import { computeArmorClass } from '@core/equipment'
import { createInventory, defaultEquipmentForClass, findEquipment } from '@content/equipment'
import { srd2014Pack } from '@content/srd'
import { LOADOUT_TIERS, SRD_CLASS_IDS } from '@content/loadouts'
import {
  applyStartingLoadout,
  armorClassForInventory,
  currencyFromCp,
  currencyToCp,
  customLoadoutWarnings,
  loadoutIssuesForClass,
  mergeLoadoutItems,
  resolveStartingLoadout,
  validateLoadoutForClass
} from '@core/startingLoadout'
import { previewStartingLoadout } from '../../src/renderer/components/characterBuilderPreview'

const ABILITIES = { str: 14, dex: 14, con: 14, int: 14, wis: 14, cha: 14 } as const

const EXACT_GOLD: Record<LoadoutTier, number> = {
  pauper: 100,
  commoner: 500,
  adventurer: 1500,
  veteran: 5000,
  lord: 10000
}

function classInput(
  classId: string,
  options: { tier?: LoadoutTier; equipmentIds?: string[] } = {}
): CharacterBuildInput {
  const classDef = srd2014Pack.classes.find((candidate) => candidate.id === classId)
  if (classDef === undefined) {
    throw new Error(`Missing SRD class ${classId}`)
  }

  const firstSubclassLevel =
    classDef.subclasses.length === 0
      ? null
      : Math.min(
          ...classDef.subclasses.map((candidate) =>
            Math.min(...candidate.features.map((feature) => feature.level))
          )
        )
  const subclassId =
    firstSubclassLevel !== null && 1 >= firstSubclassLevel
      ? classDef.subclasses[0]?.id
      : undefined

  return {
    name: `Test ${classId}`,
    species: 'Human',
    background: 'Folk Hero',
    gender: 'female',
    classes: [
      {
        classId,
        level: 1,
        ...(subclassId !== undefined ? { subclassId } : {})
      }
    ],
    abilities: { ...ABILITIES },
    skillChoices: classDef.skillChoices.options.slice(0, classDef.skillChoices.count),
    ...(options.tier !== undefined ? { loadoutTier: options.tier } : {}),
    ...(options.equipmentIds !== undefined
      ? { equipmentIds: options.equipmentIds }
      : {})
  }
}

function previewBase(
  sheet: CharacterSheet
): Omit<CharacterSheet, 'ac' | 'inventory'> {
  const { ac: _ac, inventory: _inventory, ...rest } = sheet
  return rest
}

describe('resolveStartingLoadout', () => {
  it('shares the frozen tier enum with the build contract', () => {
    expect(LoadoutTierSchema.options).toEqual([...LOADOUT_TIERS])

    const parsed = CharacterBuildInputSchema.parse({
      ...classInput('wizard'),
      loadoutTier: 'lord'
    })
    expect(parsed.loadoutTier).toBe('lord')
  })

  it('resolves all 60 class × tier combinations with exact gold', () => {
    for (const tier of LOADOUT_TIERS) {
      for (const classId of SRD_CLASS_IDS) {
        const resolved = resolveStartingLoadout({ classId, tier })
        expect(resolved.tier, `${tier}/${classId}`).toBe(tier)
        expect(resolved.currencyCp, `${tier}/${classId}`).toBe(EXACT_GOLD[tier])
        expect(resolved.audit.cashCp, `${tier}/${classId}`).toBe(EXACT_GOLD[tier])
        expect(resolved.rows.length, `${tier}/${classId}`).toBe(
          resolved.audit.itemRows
        )
        expect(loadoutIssuesForClass(classId, resolved.items)).toEqual([])
      }
    }
  })

  it('uses the exact canonical currency shape', () => {
    const lord = resolveStartingLoadout({ classId: 'fighter', tier: 'lord' })
    expect(lord.currency).toEqual({ cp: 0, sp: 0, ep: 0, gp: 100, pp: 0 })

    const pauper = resolveStartingLoadout({ classId: 'rogue', tier: 'pauper' })
    expect(pauper.currency).toEqual({ cp: 0, sp: 0, ep: 0, gp: 1, pp: 0 })
  })

  it('roundtrips toCp/fromCp and rejects invalid amounts', () => {
    for (const cp of [0, 1, 9, 10, 99, 100, 500, 1500, 5000, 10000, 12345]) {
      expect(currencyToCp(currencyFromCp(cp))).toBe(cp)
    }
    expect(currencyFromCp(1500)).toEqual({ cp: 0, sp: 0, ep: 0, gp: 15, pp: 0 })
    expect(currencyFromCp(2500)).toEqual({ cp: 0, sp: 0, ep: 0, gp: 25, pp: 0 })

    expect(() => currencyFromCp(-1)).toThrow()
    expect(() => currencyFromCp(1.5)).toThrow()
    expect(() => currencyFromCp(Number.NaN)).toThrow()
    expect(() =>
      currencyToCp({ cp: 0, sp: 0, ep: 0, gp: -1, pp: 0 })
    ).toThrow()
  })

  it('is pure and deterministic', () => {
    const options = { classId: 'ranger', tier: 'adventurer' as const }
    const before = JSON.stringify(options)
    const first = resolveStartingLoadout(options)
    const second = resolveStartingLoadout(options)

    expect(JSON.stringify(options)).toBe(before)
    expect(JSON.stringify(second)).toBe(JSON.stringify(first))
    expect(first.items).not.toBe(second.items)
  })

  it('equips a legal kit and leaves backup weapons in the backpack', () => {
    const ranger = resolveStartingLoadout({ classId: 'ranger', tier: 'adventurer' })
    expect(ranger.items.find((item) => item.id === 'longbow')?.equipped).toBe(true)
    expect(ranger.items.find((item) => item.id === 'shortsword')?.equipped).toBe(false)

    const fighter = resolveStartingLoadout({ classId: 'fighter', tier: 'adventurer' })
    expect(fighter.items.find((item) => item.id === 'longsword')?.equipped).toBe(true)
    expect(fighter.items.find((item) => item.id === 'shield')?.equipped).toBe(true)
    expect(fighter.audit.weightLb).toBe(134.5)

    const barbarian = resolveStartingLoadout({
      classId: 'barbarian',
      tier: 'adventurer'
    })
    expect(barbarian.items.find((item) => item.id === 'greataxe')?.equipped).toBe(true)

    const monk = resolveStartingLoadout({ classId: 'monk', tier: 'adventurer' })
    expect(monk.items.find((item) => item.id === 'quarterstaff')?.equipped).toBe(true)
    expect(monk.items.some((item) => item.type === 'armor')).toBe(false)

    const wizard = resolveStartingLoadout({ classId: 'wizard', tier: 'adventurer' })
    expect(wizard.items.find((item) => item.id === 'dagger')?.equipped).toBe(true)

    const sorcerer = resolveStartingLoadout({
      classId: 'sorcerer',
      tier: 'adventurer'
    })
    const dagger = sorcerer.items.find((item) => item.id === 'dagger')
    expect(dagger?.quantity).toBe(2)
    expect(sorcerer.items.filter((item) => item.equipped && item.type === 'weapon')).toHaveLength(
      1
    )
  })

  it('rejects unknown tiers and classes with clear errors', () => {
    expect(() =>
      resolveStartingLoadout({
        classId: 'wizard',
        tier: 'emperor' as LoadoutTier
      })
    ).toThrow(/тир/i)

    expect(() =>
      resolveStartingLoadout({ classId: 'mystic', tier: 'adventurer' })
    ).toThrow(/Класс/i)
  })

  it('rejects a non-proficient custom kit but only warns in manual mode', () => {
    const wizardChain = createInventory(['chain-mail'])
    expect(loadoutIssuesForClass('wizard', wizardChain).length).toBeGreaterThan(0)
    expect(() => validateLoadoutForClass('wizard', wizardChain)).toThrow(/Нелегальный/)
    expect(customLoadoutWarnings('wizard', wizardChain).length).toBeGreaterThan(0)

    const monkShield = createInventory(['shield'])
    expect(loadoutIssuesForClass('monk', monkShield).length).toBeGreaterThan(0)

    const druidScale = createInventory(['scale-mail'])
    expect(loadoutIssuesForClass('druid', druidScale).length).toBeGreaterThan(0)
  })
})

describe('buildCharacter with a starting tier', () => {
  it('matches preview AC and inventory for all 60 combinations', () => {
    for (const tier of LOADOUT_TIERS) {
      for (const classId of SRD_CLASS_IDS) {
        const input = classInput(classId, { tier })
        const sheet = buildCharacter(input)
        const preview = previewStartingLoadout(previewBase(sheet), {
          classId,
          tier,
          background: input.background
        })

        expect(preview.ac, `${tier}/${classId}`).toBe(sheet.ac)
        expect(preview.items.map((item) => item.id), `${tier}/${classId}`).toEqual(
          sheet.inventory.map((item) => item.id)
        )
        expect(preview.items.map((item) => item.equipped), `${tier}/${classId}`).toEqual(
          sheet.inventory.map((item) => item.equipped)
        )
        expect(preview.currency, `${tier}/${classId}`).toEqual(sheet.currency)
        expect(sheet.ac).toBe(computeArmorClass(sheet))
        expect(sheet.currency.gp * 100 + sheet.currency.sp * 10 + sheet.currency.cp).toBe(
          EXACT_GOLD[tier]
        )
      }
    }
  })

  it('matches preview AC for DEX/WIS/CON variants of unarmored classes', () => {
    const variants = [
      { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 },
      { str: 10, dex: 14, con: 14, int: 10, wis: 14, cha: 10 },
      { str: 20, dex: 20, con: 20, int: 20, wis: 20, cha: 20 }
    ] as const

    for (const classId of ['barbarian', 'monk', 'sorcerer'] as const) {
      for (const tier of LOADOUT_TIERS) {
        for (const abilities of variants) {
          const base = classInput(classId, { tier })
          const sheet = buildCharacter({ ...base, abilities: { ...abilities } })
          const preview = previewStartingLoadout(previewBase(sheet), {
            classId,
            tier,
            background: base.background
          })
          expect(preview.ac, `${classId}/${tier}/${abilities.dex}`).toBe(sheet.ac)
        }
      }
    }
  })

  it('keeps the legacy path unchanged: class kit and 0 gp', () => {
    for (const classId of SRD_CLASS_IDS) {
      const sheet = buildCharacter(classInput(classId))
      const expected = defaultEquipmentForClass(classId)

      expect(sheet.inventory.map((item) => item.id), classId).toEqual(expected)
      expect(sheet.currency, classId).toEqual({
        cp: 0,
        sp: 0,
        ep: 0,
        gp: 0,
        pp: 0
      })
      expect(sheet.ac, classId).toBe(computeArmorClass(sheet))
      expect(loadoutIssuesForClass(classId, sheet.inventory), classId).toEqual([])
    }
  })

  it('keeps a manual kit at 0 gp and rejects mixing it with a tier', () => {
    const custom = buildCharacter(
      classInput('wizard', { equipmentIds: ['leather', 'quarterstaff'] })
    )
    expect(custom.inventory.map((item) => item.id)).toEqual(['leather', 'quarterstaff'])
    expect(custom.currency).toEqual({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 })

    expect(() =>
      buildCharacter(classInput('wizard', { tier: 'adventurer', equipmentIds: [] }))
    ).toThrow(/одновременно/i)
  })

  it('rejects an unknown loadout tier at the contract boundary', () => {
    expect(() =>
      buildCharacter({
        ...classInput('wizard'),
        loadoutTier: 'emperor' as LoadoutTier
      })
    ).toThrow()
  })

  it('applies a tier to an existing sheet without touching other fields', () => {
    const sheet = buildCharacter(classInput('fighter'))
    const next = applyStartingLoadout(sheet, { tier: 'lord' })

    expect(next.id).toBe(sheet.id)
    expect(next.name).toBe(sheet.name)
    expect(next.features).toEqual(sheet.features)
    expect(next.currency.gp).toBe(100)
    expect(next.inventory.map((item) => item.id)).toContain('chain-mail')
    expect(next.ac).toBe(computeArmorClass(next))
  })
})

describe('starting loadout helpers', () => {
  it('merges duplicate ids and keeps deterministic order', () => {
    expect(
      mergeLoadoutItems(
        [
          { itemId: 'leather', quantity: 1 },
          { itemId: 'dagger', quantity: 1 }
        ],
        [{ itemId: 'dagger', quantity: 2 }]
      )
    ).toEqual([
      { itemId: 'leather', quantity: 1 },
      { itemId: 'dagger', quantity: 3 }
    ])
  })

  it('computes AC through the shared inventory helper', () => {
    const sheet = buildCharacter(classInput('wizard'))
    const { ac: _ac, inventory: _inventory, ...base } = sheet
    const inventory = createInventory(['leather'])
    expect(armorClassForInventory(base, inventory)).toBe(
      computeArmorClass({ ...base, ac: 0, inventory }, inventory)
    )
  })

  it('keeps the constructed inventory free of catalog mutation', () => {
    const source = findEquipment('chain-mail')
    const resolved = resolveStartingLoadout({ classId: 'fighter', tier: 'lord' })
    const copy = resolved.items.find((item) => item.id === 'chain-mail')

    expect(source).toBeDefined()
    expect(copy).not.toBe(source)
    expect(source?.properties.weightLb).toBeUndefined()
    expect(copy?.properties.weightLb).toBe(55)
  })
})
