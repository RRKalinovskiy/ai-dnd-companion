import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type {
  Ability,
  ClassDefinition,
  ClassFeature,
  SubclassDefinition
} from '@shared/contracts'
import { ClassDefinitionSchema } from '@shared/contracts'

const NORMALIZED_PATH = fileURLToPath(
  new URL('../../src/content/srd/classes.normalized.json', import.meta.url)
)

const raw: unknown = JSON.parse(readFileSync(NORMALIZED_PATH, 'utf8'))
const parsed = ClassDefinitionSchema.array().safeParse(raw)
const classes: ClassDefinition[] = parsed.success ? parsed.data : []

const expectedClassIds = [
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

function classById(id: string): ClassDefinition {
  const found = classes.find((classDef) => classDef.id === id)
  if (found === undefined) {
    throw new Error(`Missing normalized class: ${id}`)
  }
  return found
}

function featureNamed(
  classDef: ClassDefinition,
  name: string,
  level?: number
): ClassFeature {
  const found = classDef.features.find(
    (feature) => feature.name === name && (level === undefined || feature.level === level)
  )
  if (found === undefined) {
    throw new Error(`Missing feature "${name}" in ${classDef.id}`)
  }
  return found
}

function subclassFeatureNamed(subclass: SubclassDefinition, name: string): ClassFeature {
  const found = subclass.features.find((feature) => feature.name === name)
  if (found === undefined) {
    throw new Error(`Missing subclass feature "${name}" in ${subclass.id}`)
  }
  return found
}

describe('SRD 5.1 classes', () => {
  it('validates 12 classes against ClassDefinitionSchema', () => {
    expect(parsed.success, parsed.success ? '' : parsed.error.message).toBe(true)
    expect(classes).toHaveLength(12)
    expect(classes.map((classDef) => classDef.id)).toEqual(expectedClassIds)
  })

  it('normalizes hit dice, saving throws, source, license and ruleset', () => {
    const expected: Record<string, { hitDie: number; savingThrows: Ability[] }> = {
      barbarian: { hitDie: 12, savingThrows: ['str', 'con'] },
      bard: { hitDie: 8, savingThrows: ['dex', 'cha'] },
      cleric: { hitDie: 8, savingThrows: ['wis', 'cha'] },
      druid: { hitDie: 8, savingThrows: ['int', 'wis'] },
      fighter: { hitDie: 10, savingThrows: ['str', 'con'] },
      monk: { hitDie: 8, savingThrows: ['str', 'dex'] },
      paladin: { hitDie: 10, savingThrows: ['wis', 'cha'] },
      ranger: { hitDie: 10, savingThrows: ['str', 'dex'] },
      rogue: { hitDie: 8, savingThrows: ['dex', 'int'] },
      sorcerer: { hitDie: 6, savingThrows: ['con', 'cha'] },
      warlock: { hitDie: 8, savingThrows: ['wis', 'cha'] },
      wizard: { hitDie: 6, savingThrows: ['int', 'wis'] }
    }

    for (const [id, expectedValues] of Object.entries(expected)) {
      const classDef = classById(id)
      expect(classDef.hitDie).toBe(expectedValues.hitDie)
      expect(classDef.savingThrows).toEqual(expectedValues.savingThrows)
      expect(classDef.ruleset).toBe('5e-2014')
      expect(classDef.source).toBe('SRD 5.1')
      expect(classDef.license).toBe('CC-BY-4.0')
    }
  })

  it('turns prof_* strings into readable proficiency arrays', () => {
    const rogue = classById('rogue')
    expect(rogue.armorProficiencies).toEqual(['Light armor'])
    expect(rogue.weaponProficiencies).toContain('Rapiers')
    expect(rogue.toolProficiencies).toContain("Thieves' tools")

    expect(classById('fighter').armorProficiencies).toContain('Shields')
    expect(classById('druid').toolProficiencies).toContain('Herbalism kit')
    expect(classById('monk').armorProficiencies).toEqual([])
    expect(classById('wizard').weaponProficiencies).toContain('Daggers')
  })

  it('parses skill choices with kebab-case ids and the right counts', () => {
    const expectedCounts: Record<string, number> = {
      barbarian: 2,
      bard: 3,
      cleric: 2,
      druid: 2,
      fighter: 2,
      monk: 2,
      paladin: 2,
      ranger: 3,
      rogue: 4,
      sorcerer: 2,
      warlock: 2,
      wizard: 2
    }

    for (const classDef of classes) {
      const expectedCount = expectedCounts[classDef.id]
      if (expectedCount === undefined) {
        throw new Error(`Missing expected skill count for ${classDef.id}`)
      }
      expect(classDef.skillChoices.count).toBe(expectedCount)
      expect(classDef.skillChoices.options.length).toBeGreaterThanOrEqual(expectedCount)
      expect(new Set(classDef.skillChoices.options).size).toBe(classDef.skillChoices.options.length)
    }

    expect(classById('bard').skillChoices.options).toHaveLength(18)
    expect(classById('fighter').skillChoices.options).toContain('animal-handling')
    expect(classById('rogue').skillChoices.options).toContain('sleight-of-hand')
    expect(classById('rogue').skillChoices.options).toContain('stealth')
  })

  it('assigns spellcasting ability and progression, omitting non-casters', () => {
    const expected: Record<string, { ability: Ability; progression: 'full' | 'half' | 'pact' }> = {
      bard: { ability: 'cha', progression: 'full' },
      cleric: { ability: 'wis', progression: 'full' },
      druid: { ability: 'wis', progression: 'full' },
      paladin: { ability: 'cha', progression: 'half' },
      ranger: { ability: 'wis', progression: 'half' },
      sorcerer: { ability: 'cha', progression: 'full' },
      warlock: { ability: 'cha', progression: 'pact' },
      wizard: { ability: 'int', progression: 'full' }
    }

    for (const [id, spellcasting] of Object.entries(expected)) {
      expect(classById(id).spellcasting).toEqual(spellcasting)
    }
    for (const id of ['barbarian', 'fighter', 'monk', 'rogue']) {
      expect(classById(id).spellcasting).toBeUndefined()
    }
  })

  it('keeps class features inside levels 1..20 with unique ids', () => {
    for (const classDef of classes) {
      expect(classDef.features.length).toBeGreaterThan(0)
      const ids = new Set<string>()

      for (const feature of classDef.features) {
        expect(feature.level).toBeGreaterThanOrEqual(1)
        expect(feature.level).toBeLessThanOrEqual(20)
        expect(feature.classId).toBe(classDef.id)
        expect(feature.subclassId).toBeUndefined()
        expect(feature.description.trim().length).toBeGreaterThan(0)
        expect(feature.source).toBe('SRD 5.1')
        expect(feature.action).toBe('passive')
        expect(ids.has(feature.id)).toBe(false)
        ids.add(feature.id)
      }
    }
  })

  it('does not emit placeholder rows like "Path feature"', () => {
    for (const classDef of classes) {
      for (const feature of classDef.features) {
        expect(feature.name).not.toBe('-')
        expect(/\s(?:feature|features)$/i.test(feature.name)).toBe(false)
      }
    }
  })

  it('parses the headline class features and their descriptions', () => {
    const barbarian = classById('barbarian')
    const rage = featureNamed(barbarian, 'Rage')
    expect(rage.level).toBe(1)
    expect(rage.description).toContain('primal ferocity')
    expect(rage.automation).toBe('reference')

    // Table says "Relentless", the description heading is "Relentless Rage".
    const relentless = featureNamed(barbarian, 'Relentless')
    expect(relentless.level).toBe(11)
    expect(relentless.description).toContain('your rage can keep you fighting')

    const fighter = classById('fighter')
    const extraAttack = featureNamed(fighter, 'Extra Attack', 5)
    expect(extraAttack.automation).toBe('guided')
    expect(extraAttack.description).toContain('attack twice')

    for (const name of ['Action Surge (one use)', 'Second Wind', 'Fighting Style']) {
      expect(featureNamed(fighter, name).automation).toBe('guided')
    }

    const sneakAttack = featureNamed(classById('rogue'), 'Sneak Attack')
    expect(sneakAttack.level).toBe(1)
    expect(sneakAttack.description).toContain('1d6')

    const wizardSpellcasting = featureNamed(classById('wizard'), 'Spellcasting')
    expect(wizardSpellcasting.level).toBe(1)
    expect(wizardSpellcasting.description).toContain('spellbook')

    expect(featureNamed(classById('bard'), 'Bardic Inspiration (d6)').level).toBe(1)
  })

  it('keeps exactly one SRD subclass per class with parsed feature levels', () => {
    const expected: Record<
      string,
      { id: string; keyFeature: string; level: number }
    > = {
      barbarian: { id: 'path-of-the-berserker', keyFeature: 'Frenzy', level: 3 },
      bard: { id: 'college-of-lore', keyFeature: 'Cutting Words', level: 3 },
      cleric: {
        id: 'life-domain',
        keyFeature: 'Channel Divinity: Preserve Life',
        level: 2
      },
      druid: { id: 'circle-of-the-land', keyFeature: 'Natural Recovery', level: 2 },
      fighter: { id: 'champion', keyFeature: 'Improved Critical', level: 3 },
      monk: { id: 'way-of-the-open-hand', keyFeature: 'Quivering Palm', level: 17 },
      paladin: { id: 'oath-of-devotion', keyFeature: 'Holy Nimbus', level: 20 },
      ranger: { id: 'hunter', keyFeature: 'Multiattack', level: 11 },
      rogue: { id: 'thief', keyFeature: "Thief's Reflexes", level: 17 },
      sorcerer: { id: 'draconic-bloodline', keyFeature: 'Dragon Ancestor', level: 1 },
      warlock: { id: 'the-fiend', keyFeature: 'Hurl Through Hell', level: 14 },
      wizard: { id: 'school-of-evocation', keyFeature: 'Overchannel', level: 14 }
    }

    for (const [classId, expectedValues] of Object.entries(expected)) {
      const classDef = classById(classId)
      expect(classDef.subclasses).toHaveLength(1)

      const subclass = classDef.subclasses[0]
      if (subclass === undefined) {
        throw new Error(`Missing subclass for ${classDef.id}`)
      }
      expect(subclass.id).toBe(expectedValues.id)
      expect(subclass.classId).toBe(classDef.id)
      expect(subclass.source).toBe('SRD 5.1')
      expect(subclass.license).toBe('CC-BY-4.0')
      expect(subclass.features.length).toBeGreaterThan(0)

      const ids = new Set<string>()
      for (const feature of subclass.features) {
        expect(feature.classId).toBe(classDef.id)
        expect(feature.subclassId).toBe(subclass.id)
        expect(feature.level).toBeGreaterThanOrEqual(1)
        expect(feature.level).toBeLessThanOrEqual(20)
        expect(feature.description.trim().length).toBeGreaterThan(0)
        expect(ids.has(feature.id)).toBe(false)
        ids.add(feature.id)
      }

      expect(subclassFeatureNamed(subclass, expectedValues.keyFeature).level).toBe(
        expectedValues.level
      )
    }
  })
})
