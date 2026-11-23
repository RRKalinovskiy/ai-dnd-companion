import { describe, expect, it } from 'vitest'
import type { ContentPack } from '@shared/contracts'
import { ContentPackSchema } from '@shared/contracts'
import { loadContentPack, validateContentPack } from '@content/packs'
import { srd2014Pack, srdClassById, srdSpellById } from '@content/srd'

const EXPECTED_CLASS_IDS = [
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

const EXPECTED_SUBCLASS_IDS: Record<string, string> = {
  barbarian: 'path-of-the-berserker',
  bard: 'college-of-lore',
  cleric: 'life-domain',
  druid: 'circle-of-the-land',
  fighter: 'champion',
  monk: 'way-of-the-open-hand',
  paladin: 'oath-of-devotion',
  ranger: 'hunter',
  rogue: 'thief',
  sorcerer: 'draconic-bloodline',
  warlock: 'the-fiend',
  wizard: 'school-of-evocation'
}

const SPELLCASTING_CLASS_IDS = [
  'bard',
  'cleric',
  'druid',
  'paladin',
  'ranger',
  'sorcerer',
  'warlock',
  'wizard'
]

describe('SRD 5.1 content pack', () => {
  it('parses against ContentPackSchema', () => {
    expect(ContentPackSchema.safeParse(srd2014Pack).success).toBe(true)
    expect(() => ContentPackSchema.parse(srd2014Pack)).not.toThrow()
  })

  it('carries the required SRD attribution and license', () => {
    expect(srd2014Pack.id).toBe('srd-2014')
    expect(srd2014Pack.name).toBe('SRD 5.1 (2014)')
    expect(srd2014Pack.ruleset).toBe('5e-2014')
    expect(srd2014Pack.source).toContain('SRD 5.1')
    expect(srd2014Pack.license).toBe('CC-BY-4.0')
    expect(srd2014Pack.attribution).toContain('Wizards of the Coast')
    expect(srd2014Pack.attribution).toContain('CC-BY-4.0')

    for (const classDef of srd2014Pack.classes) {
      expect(classDef.source.length).toBeGreaterThan(0)
      expect(classDef.license).toBe('CC-BY-4.0')
    }
  })

  it('contains the 12 SRD classes', () => {
    expect(srd2014Pack.classes).toHaveLength(12)
    expect(srd2014Pack.classes.map((classDef) => classDef.id).sort()).toEqual(
      [...EXPECTED_CLASS_IDS].sort()
    )
    expect(srdClassById.size).toBe(12)
  })

  it('contains the 319 SRD spells', () => {
    expect(srd2014Pack.spells).toHaveLength(319)
    expect(srdSpellById.size).toBe(319)
  })

  it('gives every class exactly one SRD subclass', () => {
    for (const classDef of srd2014Pack.classes) {
      expect(classDef.subclasses).toHaveLength(1)

      const subclass = classDef.subclasses[0]
      expect(subclass).toBeDefined()
      expect(subclass?.classId).toBe(classDef.id)
      expect(subclass?.id).toBe(EXPECTED_SUBCLASS_IDS[classDef.id])
      expect(subclass?.features.length ?? 0).toBeGreaterThan(0)
    }
  })

  it('has unique class ids', () => {
    const ids = srd2014Pack.classes.map((classDef) => classDef.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('has unique spell ids', () => {
    const ids = srd2014Pack.spells.map((spell) => spell.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('has unique subclass and feature ids across the pack', () => {
    const subclassIds = srd2014Pack.classes.flatMap((classDef) =>
      classDef.subclasses.map((subclass) => subclass.id)
    )
    expect(new Set(subclassIds).size).toBe(subclassIds.length)

    const featureIds = srd2014Pack.classes.flatMap((classDef) => [
      ...classDef.features.map((feature) => feature.id),
      ...classDef.subclasses.flatMap((subclass) =>
        subclass.features.map((feature) => feature.id)
      )
    ])
    expect(new Set(featureIds).size).toBe(featureIds.length)
  })

  it('links every spell only to known classes', () => {
    const classIds = new Set(srd2014Pack.classes.map((classDef) => classDef.id))
    for (const spell of srd2014Pack.spells) {
      for (const classId of spell.classes) {
        expect(classIds.has(classId)).toBe(true)
      }
    }
  })

  it('covers all eight spellcasting class lists', () => {
    const linkedClassIds = new Set(srd2014Pack.spells.flatMap((spell) => spell.classes))
    expect([...linkedClassIds].sort()).toEqual([...SPELLCASTING_CLASS_IDS].sort())
  })

  it('passes cross-entry validation', () => {
    expect(validateContentPack(srd2014Pack)).toEqual([])
  })
})

describe('loadContentPack', () => {
  it('returns a parsed pack with defaults applied', () => {
    const loaded = loadContentPack(srd2014Pack)

    expect(loaded.classes).toHaveLength(12)
    expect(loaded.spells).toHaveLength(319)
    expect(loaded.classes[0]?.features[0]?.automation).toBeDefined()
  })

  it('rejects malformed data', () => {
    expect(() => loadContentPack({ id: 'broken' })).toThrow(/Invalid content pack/)
  })
})

describe('validateContentPack', () => {
  it('detects duplicate class ids', () => {
    const first = srd2014Pack.classes[0]
    if (first === undefined) {
      throw new Error('SRD pack has no classes')
    }
    const broken: ContentPack = {
      ...srd2014Pack,
      classes: [...srd2014Pack.classes, first]
    }

    expect(
      validateContentPack(broken).some((issue) => issue.includes('Duplicate class id "barbarian"'))
    ).toBe(true)
  })

  it('detects duplicate spell ids', () => {
    const first = srd2014Pack.spells[0]
    if (first === undefined) {
      throw new Error('SRD pack has no spells')
    }
    const broken: ContentPack = {
      ...srd2014Pack,
      spells: [...srd2014Pack.spells, first]
    }

    expect(
      validateContentPack(broken).some((issue) => issue.includes('Duplicate spell id'))
    ).toBe(true)
  })

  it('detects spells that reference an unknown class', () => {
    const first = srd2014Pack.spells[0]
    if (first === undefined) {
      throw new Error('SRD pack has no spells')
    }
    const broken: ContentPack = {
      ...srd2014Pack,
      spells: [{ ...first, classes: ['bogus-class'] }, ...srd2014Pack.spells.slice(1)]
    }

    expect(
      validateContentPack(broken).some((issue) =>
        issue.includes('references unknown class "bogus-class"')
      )
    ).toBe(true)
  })

  it('detects a subclass listed under the wrong class', () => {
    const classDef = srd2014Pack.classes[0]
    const subclass = classDef?.subclasses[0]
    if (classDef === undefined || subclass === undefined) {
      throw new Error('SRD pack has no subclass to mutate')
    }
    const broken: ContentPack = {
      ...srd2014Pack,
      classes: [
        { ...classDef, subclasses: [{ ...subclass, classId: 'wizard' }] },
        ...srd2014Pack.classes.slice(1)
      ]
    }

    expect(
      validateContentPack(broken).some((issue) =>
        issue.includes('references class "wizard"')
      )
    ).toBe(true)
  })

  it('detects a class feature listed under the wrong class', () => {
    const classDef = srd2014Pack.classes[0]
    const feature = classDef?.features[0]
    if (classDef === undefined || feature === undefined) {
      throw new Error('SRD pack has no class feature to mutate')
    }
    const broken: ContentPack = {
      ...srd2014Pack,
      classes: [
        { ...classDef, features: [{ ...feature, classId: 'wizard' }] },
        ...srd2014Pack.classes.slice(1)
      ]
    }

    expect(
      validateContentPack(broken).some((issue) =>
        issue.includes('references class "wizard"')
      )
    ).toBe(true)
  })
})
