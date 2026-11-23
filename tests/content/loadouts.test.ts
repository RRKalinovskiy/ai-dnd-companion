import { describe, expect, it } from 'vitest'
import type { LoadoutTier } from '@shared/loadouts'
import {
  LOADOUT_TIERS,
  LOADOUTS,
  FULL_CLASS_KITS,
  PAUPER_ESSENTIALS,
  SIMPLE_CLASS_KITS,
  SRD_CLASS_IDS,
  isRecommendedClass
} from '@content/loadouts'
import { findEquipment } from '@content/equipment'
import { itemStatsFor } from '@content/adventuringGear'
import {
  loadoutIssuesForClass,
  mergeLoadoutItems,
  resolveStartingLoadout
} from '@core/startingLoadout'
import { isBodyArmor, isShield } from '@core/inventory'

const EXACT_GOLD: Record<LoadoutTier, number> = {
  pauper: 1,
  commoner: 5,
  adventurer: 15,
  veteran: 50,
  lord: 100
}

const KIT_VALUE_BANDS: Record<LoadoutTier, number> = {
  pauper: 500,
  commoner: 8000,
  adventurer: 13500,
  veteran: 14500,
  lord: 18000
}

const FORBIDDEN_IDS = new Set([
  'plate',
  'half-plate',
  'breastplate',
  'splint',
  'ring-mail'
])

function allKitItems(): Array<{ tier: LoadoutTier; classId: string; itemId: string }> {
  const result: Array<{ tier: LoadoutTier; classId: string; itemId: string }> = []
  for (const tier of LOADOUT_TIERS) {
    const definition = LOADOUTS[tier]
    for (const classId of SRD_CLASS_IDS) {
      const kit = definition.classKits[classId]
      expect(kit, `${tier}/${classId}`).toBeDefined()
      for (const entry of [...(kit ?? []), ...definition.commonItems]) {
        result.push({ tier, classId, itemId: entry.itemId })
      }
    }
  }
  return result
}

describe('starting loadout content', () => {
  it('defines exactly five tiers in canonical order', () => {
    expect(LOADOUT_TIERS).toEqual([
      'pauper',
      'commoner',
      'adventurer',
      'veteran',
      'lord'
    ])
    expect(Object.keys(LOADOUTS).sort()).toEqual([...LOADOUT_TIERS].sort())
  })

  it('uses exact gold 1/5/15/50/100 gp and homebrew provenance', () => {
    for (const tier of LOADOUT_TIERS) {
      const definition = LOADOUTS[tier]
      expect(definition.tier, tier).toBe(tier)
      expect(definition.currencyCp, tier).toBe(EXACT_GOLD[tier] * 100)
      expect(definition.source, tier).toBe('homebrew')
      expect(definition.ruleset, tier).toBe('5e-2014')
      expect(definition.version, tier).toBe(1)
      expect(definition.id, tier).toBe(`srd-2014/${tier}`)
    }
  })

  it('covers all twelve SRD classes in every kit map', () => {
    const expected = [...SRD_CLASS_IDS].sort()
    expect(Object.keys(SIMPLE_CLASS_KITS).sort()).toEqual(expected)
    expect(Object.keys(FULL_CLASS_KITS).sort()).toEqual(expected)
    expect(Object.keys(PAUPER_ESSENTIALS).sort()).toEqual(expected)

    for (const tier of LOADOUT_TIERS) {
      expect(Object.keys(LOADOUTS[tier].classKits).sort(), tier).toEqual(expected)
    }
  })

  it('references only catalog ids with positive quantities', () => {
    for (const { tier, classId, itemId } of allKitItems()) {
      expect(findEquipment(itemId), `${tier}/${classId}: ${itemId}`).toBeDefined()
    }

    for (const tier of LOADOUT_TIERS) {
      for (const classId of SRD_CLASS_IDS) {
        const resolved = resolveStartingLoadout({ classId, tier })
        for (const row of resolved.rows) {
          expect(Number.isInteger(row.quantity), row.itemId).toBe(true)
          expect(row.quantity, row.itemId).toBeGreaterThanOrEqual(1)
          expect(row.quantity, row.itemId).toBeLessThanOrEqual(99)
        }
        expect(new Set(resolved.rows.map((row) => row.itemId)).size).toBe(
          resolved.rows.length
        )
        expect(resolved.rows.length).toBeLessThanOrEqual(12)
        expect(resolved.items.length).toBeLessThanOrEqual(30)
      }
    }
  })

  it('never contains magic, potions, scrolls or best-in-slot armor', () => {
    for (const { tier, classId, itemId } of allKitItems()) {
      expect(FORBIDDEN_IDS.has(itemId), `${tier}/${classId}: ${itemId}`).toBe(false)

      const item = findEquipment(itemId)
      expect(item, itemId).toBeDefined()
      if (item === undefined) continue

      expect(item.properties.magic, itemId).not.toBe(true)
      expect(item.properties.rarity, itemId).not.toBe('uncommon')
      expect(item.properties.rarity, itemId).not.toBe('rare')
      expect(item.properties.rarity, itemId).not.toBe('very-rare')
      expect(item.properties.rarity, itemId).not.toBe('legendary')
      expect(item.type, itemId).not.toBe('potion')
      if (item.type === 'scroll') {
        expect(itemId, itemId).toBe('scroll-of-pedigree')
      }

      const stats = itemStatsFor(itemId, item)
      expect(stats, itemId).toBeDefined()
      expect(stats?.costCp ?? 0, itemId).toBeLessThanOrEqual(10000)
    }
  })

  it('stays inside the documented value corridors', () => {
    for (const tier of LOADOUT_TIERS) {
      for (const classId of SRD_CLASS_IDS) {
        const resolved = resolveStartingLoadout({ classId, tier })
        expect(resolved.audit.kitValueCp, `${tier}/${classId}`).toBeLessThanOrEqual(
          KIT_VALUE_BANDS[tier]
        )
        expect(resolved.audit.cashCp, `${tier}/${classId}`).toBe(EXACT_GOLD[tier] * 100)
        expect(
          resolved.audit.totalValueCp,
          `${tier}/${classId}`
        ).toBeLessThanOrEqual(28000)
        expect(
          resolved.audit.maxItemCostCp,
          `${tier}/${classId}`
        ).toBeLessThanOrEqual(10000)
      }
    }
  })

  it('produces a legal loadout for all 60 class × tier combinations', () => {
    for (const tier of LOADOUT_TIERS) {
      for (const classId of SRD_CLASS_IDS) {
        const resolved = resolveStartingLoadout({ classId, tier })
        expect(loadoutIssuesForClass(classId, resolved.items), `${tier}/${classId}`).toEqual(
          []
        )

        const equipped = resolved.items.filter((item) => item.equipped)
        const bodyArmor = equipped.filter(isBodyArmor)
        const shields = equipped.filter(isShield)
        const weapons = equipped.filter((item) => item.type === 'weapon')

        expect(bodyArmor.length, `${tier}/${classId}`).toBeLessThanOrEqual(1)
        expect(shields.length, `${tier}/${classId}`).toBeLessThanOrEqual(1)
        expect(weapons.length, `${tier}/${classId}`).toBeLessThanOrEqual(2)
        if (weapons.some((item) => item.properties.twoHanded === true)) {
          expect(weapons.length, `${tier}/${classId}`).toBe(1)
          expect(shields.length, `${tier}/${classId}`).toBe(0)
        }
      }
    }
  })

  it('keeps class restrictions: monk/wizard/sorcerer armor, druid metal', () => {
    for (const tier of LOADOUT_TIERS) {
      for (const classId of ['monk', 'wizard', 'sorcerer'] as const) {
        const resolved = resolveStartingLoadout({ classId, tier })
        expect(
          resolved.items.some((item) => isBodyArmor(item) || isShield(item)),
          `${tier}/${classId}`
        ).toBe(false)
      }

      const druid = resolveStartingLoadout({ classId: 'druid', tier })
      const metal = druid.items.filter(
        (item) =>
          isBodyArmor(item) &&
          [
            'chain-mail',
            'chain-shirt',
            'scale-mail',
            'breastplate',
            'half-plate',
            'ring-mail',
            'splint',
            'plate',
            'studded-leather'
          ].includes(item.id)
      )
      expect(metal, tier).toEqual([])
    }

    const wizard = resolveStartingLoadout({ classId: 'wizard', tier: 'adventurer' })
    expect(wizard.items.map((item) => item.id)).toContain('spellbook')
    expect(wizard.items.map((item) => item.id)).toContain('component-pouch')

    const ranger = resolveStartingLoadout({ classId: 'ranger', tier: 'adventurer' })
    expect(ranger.items.find((item) => item.id === 'longbow')?.equipped).toBe(true)
    expect(ranger.items.find((item) => item.id === 'shortsword')?.equipped).toBe(false)
    expect(ranger.items.map((item) => item.id)).toContain('component-pouch')

    const cleric = resolveStartingLoadout({ classId: 'cleric', tier: 'veteran' })
    expect(cleric.items.map((item) => item.id)).toContain('holy-symbol')

    const paladin = resolveStartingLoadout({ classId: 'paladin', tier: 'lord' })
    expect(paladin.items.map((item) => item.id)).toContain('holy-symbol')
  })

  it('keeps pauper to dagger + clothes + 1 gp, plus 0-gp essentials', () => {
    for (const classId of SRD_CLASS_IDS) {
      const resolved = resolveStartingLoadout({ classId, tier: 'pauper' })
      const ids = resolved.rows.map((row) => row.itemId)

      expect(ids, classId).toContain('dagger')
      expect(ids, classId).toContain('clothes-common')
      expect(resolved.currency.gp, classId).toBe(1)
      expect(resolved.items.some(isBodyArmor), classId).toBe(false)
      expect(resolved.items.some(isShield), classId).toBe(false)

      for (const essential of resolved.rows.filter((row) => row.essential)) {
        expect(essential.costCp, `${classId}: ${essential.itemId}`).toBe(0)
        const item = findEquipment(essential.itemId)
        expect(item?.properties.startingEssential, essential.itemId).toBe(true)
        expect(item?.properties.sellPriceCp, essential.itemId).toBe(0)
        expect(item?.type, essential.itemId).not.toBe('weapon')
        expect(item?.type, essential.itemId).not.toBe('armor')
      }
    }

    const wizard = resolveStartingLoadout({ classId: 'wizard', tier: 'pauper' })
    expect(wizard.rows.filter((row) => row.essential).map((row) => row.itemId)).toEqual([
      'spellbook-worn',
      'arcane-focus-improvised'
    ])
  })

  it('gives the lord a full mundane kit and exactly 100 gp', () => {
    const fighter = resolveStartingLoadout({ classId: 'fighter', tier: 'lord' })
    const ids = fighter.rows.map((row) => row.itemId)

    expect(fighter.currency).toEqual({ cp: 0, sp: 0, ep: 0, gp: 100, pp: 0 })
    expect(ids).toEqual(expect.arrayContaining(['chain-mail', 'shield', 'longsword']))
    expect(ids).toEqual(
      expect.arrayContaining(['clothes-fine', 'signet-ring', 'scroll-of-pedigree'])
    )
    expect(ids).not.toContain('plate')
    expect(ids).not.toContain('half-plate')
    expect(ids).not.toContain('breastplate')
    expect(ids).not.toContain('splint')
    expect(fighter.audit.totalValueCp).toBeLessThanOrEqual(28000)
  })

  it('is deterministic and does not mutate shared content', () => {
    const wizardKitBefore = (
      LOADOUTS.adventurer.classKits.wizard ?? []
    ).map((entry) => ({
      ...entry
    }))
    const first = resolveStartingLoadout({ classId: 'wizard', tier: 'adventurer' })
    const second = resolveStartingLoadout({ classId: 'wizard', tier: 'adventurer' })

    expect(JSON.stringify(second)).toBe(JSON.stringify(first))
    expect(first).not.toBe(second)
    expect(first.items).not.toBe(second.items)
    expect(LOADOUTS.adventurer.classKits.wizard).toEqual(wizardKitBefore)
  })

  it('exports recommendations as badges, not automatic selection', () => {
    expect(isRecommendedClass('pauper', 'wizard')).toBe(true)
    expect(isRecommendedClass('pauper', 'fighter')).toBe(false)
    expect(isRecommendedClass('lord', 'paladin')).toBe(true)
    expect(LOADOUTS.adventurer.recommendedClasses).toEqual([...SRD_CLASS_IDS])
  })

  it('merges duplicate ids by summing quantity', () => {
    expect(
      mergeLoadoutItems(
        [{ itemId: 'dagger', quantity: 1 }],
        [{ itemId: 'dagger', quantity: 2 }],
        [{ itemId: 'torch', quantity: 2 }]
      )
    ).toEqual([
      { itemId: 'dagger', quantity: 3 },
      { itemId: 'torch', quantity: 2 }
    ])

    expect(() =>
      mergeLoadoutItems(
        [{ itemId: 'arrows', quantity: 60 }],
        [{ itemId: 'arrows', quantity: 40 }]
      )
    ).toThrow(/99/)
  })
})
