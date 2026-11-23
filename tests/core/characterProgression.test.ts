import { describe, expect, it } from 'vitest'
import type { ClassDefinition, ClassFeature } from '@shared/contracts'
import {
  cantripsKnownFor,
  classSkillOptions,
  featuresForLevel,
  hitPointsForLevel,
  proficiencyBonusForLevel,
  spellLimitsFor,
  spellSlotsFor
} from '@core/characterProgression'
import type { SpellSlotTable } from '@core/characterProgression'

function expectedSlots(...counts: number[]): SpellSlotTable {
  const slots: SpellSlotTable = {}
  counts.forEach((max, index) => {
    slots[String(index + 1)] = { max, used: 0, recharge: 'long' }
  })
  return slots
}

function feature(id: string, level: number, subclassId?: string): ClassFeature {
  return {
    id,
    name: id,
    description: '',
    source: 'SRD 5.1',
    level,
    classId: 'wizard',
    action: 'passive',
    automation: 'reference',
    ...(subclassId === undefined ? {} : { subclassId })
  }
}

function wizardClass(): ClassDefinition {
  return {
    id: 'wizard',
    name: 'Wizard',
    ruleset: '5e-2014',
    source: 'SRD 5.1',
    license: 'CC-BY-4.0',
    hitDie: 6,
    savingThrows: ['int', 'wis'],
    armorProficiencies: [],
    weaponProficiencies: [],
    toolProficiencies: [],
    skillChoices: {
      count: 2,
      options: ['arcana', 'history', 'insight', 'investigation', 'medicine', 'religion']
    },
    spellcasting: { ability: 'int', progression: 'full' },
    features: [
      feature('arcane-recovery', 1),
      feature('spellcasting', 1),
      feature('ability-score-improvement', 4),
      feature('illusion-savant', 2, 'illusion'),
      feature('spell-mastery', 18),
      feature('signature-spells', 20)
    ],
    subclasses: [
      {
        id: 'evocation',
        name: 'School of Evocation',
        classId: 'wizard',
        source: 'SRD 5.1',
        license: 'CC-BY-4.0',
        features: [
          feature('evocation-savant', 2, 'evocation'),
          feature('sculpt-spells', 2, 'evocation'),
          feature('potent-cantrip', 6, 'evocation'),
          feature('empowered-evocation', 10, 'evocation'),
          feature('overchannel', 14, 'evocation')
        ]
      },
      {
        id: 'illusion',
        name: 'School of Illusion',
        classId: 'wizard',
        source: 'SRD 5.1',
        license: 'CC-BY-4.0',
        features: [feature('improved-minor-illusion', 2, 'illusion')]
      }
    ]
  }
}

function featureIds(classDef: ClassDefinition, level: number, subclassId?: string): string[] {
  return featuresForLevel(classDef, level, subclassId).map((entry) => entry.id)
}

describe('proficiencyBonusForLevel', () => {
  it.each([
    [1, 2],
    [4, 2],
    [5, 3],
    [8, 3],
    [9, 4],
    [12, 4],
    [13, 5],
    [16, 5],
    [17, 6],
    [20, 6]
  ])('maps level %i to +%i', (level, expected) => {
    expect(proficiencyBonusForLevel(level)).toBe(expected)
  })
})

describe('hitPointsForLevel', () => {
  it('uses the full die at level 1 and the fixed average afterwards', () => {
    // d8, CON +2: 10 at level 1, then 7 per level.
    expect(hitPointsForLevel(8, 2, 1)).toBe(10)
    expect(hitPointsForLevel(8, 2, 2)).toBe(17)
    expect(hitPointsForLevel(8, 2, 5)).toBe(38)
    expect(hitPointsForLevel(8, 2, 20)).toBe(143)
  })

  it('adds CON to the level-1 die and to every later level', () => {
    // d12, CON +3: 15 at level 1, then 10 per level.
    expect(hitPointsForLevel(12, 3, 1)).toBe(15)
    expect(hitPointsForLevel(12, 3, 2)).toBe(25)
    expect(hitPointsForLevel(12, 3, 5)).toBe(55)
  })

  it('grants at least 1 HP per level when CON is very low', () => {
    // d6, CON -5: level 1 is 1 (6 - 5), later levels would be -1 -> 1.
    expect(hitPointsForLevel(6, -5, 1)).toBe(1)
    expect(hitPointsForLevel(6, -5, 5)).toBe(5)
    expect(hitPointsForLevel(6, -5, 20)).toBe(20)

    // d4, CON -3: level 1 is 1, each later level is 1.
    expect(hitPointsForLevel(4, -3, 1)).toBe(1)
    expect(hitPointsForLevel(4, -3, 2)).toBe(2)
  })

  it('returns 0 when there are no levels', () => {
    expect(hitPointsForLevel(8, 2, 0)).toBe(0)
  })
})

describe('spellSlotsFor', () => {
  it('returns the full-caster table at levels 1, 5, 9, 17 and 20', () => {
    expect(spellSlotsFor('full', 1)).toEqual(expectedSlots(2))
    expect(spellSlotsFor('full', 5)).toEqual(expectedSlots(4, 3, 2))
    expect(spellSlotsFor('full', 9)).toEqual(expectedSlots(4, 3, 3, 3, 1))
    expect(spellSlotsFor('full', 17)).toEqual(expectedSlots(4, 3, 3, 3, 2, 1, 1, 1, 1))
    expect(spellSlotsFor('full', 20)).toEqual(expectedSlots(4, 3, 3, 3, 3, 2, 2, 1, 1))
  })

  it('starts half-caster slots at level 2', () => {
    expect(spellSlotsFor('half', 1)).toEqual({})
    expect(spellSlotsFor('half', 2)).toEqual(expectedSlots(2))
    expect(spellSlotsFor('half', 5)).toEqual(expectedSlots(4, 2))
    expect(spellSlotsFor('half', 9)).toEqual(expectedSlots(4, 3, 2))
    expect(spellSlotsFor('half', 17)).toEqual(expectedSlots(4, 3, 3, 3, 1))
    expect(spellSlotsFor('half', 20)).toEqual(expectedSlots(4, 3, 3, 3, 2))
  })

  it('returns one pact slot level with a shared count', () => {
    expect(spellSlotsFor('pact', 1)).toEqual({
      '1': { max: 1, used: 0, recharge: 'short' }
    })
    expect(spellSlotsFor('pact', 5)).toEqual({ '3': { max: 2, used: 0, recharge: 'short' } })
    expect(spellSlotsFor('pact', 9)).toEqual({ '5': { max: 2, used: 0, recharge: 'short' } })
    expect(spellSlotsFor('pact', 11)).toEqual({ '5': { max: 3, used: 0, recharge: 'short' } })
    expect(spellSlotsFor('pact', 17)).toEqual({ '5': { max: 4, used: 0, recharge: 'short' } })
    expect(spellSlotsFor('pact', 20)).toEqual({ '5': { max: 4, used: 0, recharge: 'short' } })
  })

  it('returns no slots for non-casters and empty levels', () => {
    expect(spellSlotsFor('none', 20)).toEqual({})
    expect(spellSlotsFor('full', 0)).toEqual({})
  })

  it('uses the level-20 row above the cap', () => {
    expect(spellSlotsFor('full', 25)).toEqual(spellSlotsFor('full', 20))
    expect(spellSlotsFor('pact', 25)).toEqual(spellSlotsFor('pact', 20))
  })
})

describe('cantripsKnownFor', () => {
  it('follows the full-caster curve', () => {
    expect(cantripsKnownFor('full', 1)).toBe(3)
    expect(cantripsKnownFor('full', 4)).toBe(4)
    expect(cantripsKnownFor('full', 10)).toBe(5)
    expect(cantripsKnownFor('full', 20)).toBe(5)
  })

  it('follows the warlock curve for pact magic', () => {
    expect(cantripsKnownFor('pact', 1)).toBe(2)
    expect(cantripsKnownFor('pact', 4)).toBe(3)
    expect(cantripsKnownFor('pact', 10)).toBe(4)
    expect(cantripsKnownFor('pact', 20)).toBe(4)
  })

  it('returns zero for half-casters and non-casters', () => {
    expect(cantripsKnownFor('half', 1)).toBe(0)
    expect(cantripsKnownFor('half', 20)).toBe(0)
    expect(cantripsKnownFor('none', 10)).toBe(0)
    expect(cantripsKnownFor('full', 0)).toBe(0)
  })
})

describe('spellLimitsFor', () => {
  const cantripLimits: Array<
    [classId: string, level1: number, level5: number, level20: number]
  > = [
    ['barbarian', 0, 0, 0],
    ['bard', 2, 3, 4],
    ['cleric', 3, 4, 5],
    ['druid', 2, 3, 4],
    ['fighter', 0, 0, 0],
    ['monk', 0, 0, 0],
    ['paladin', 0, 0, 0],
    ['ranger', 0, 0, 0],
    ['rogue', 0, 0, 0],
    ['sorcerer', 4, 5, 6],
    ['warlock', 2, 3, 4],
    ['wizard', 3, 4, 5]
  ]

  it.each(cantripLimits)(
    'gives %s %i / %i / %i cantrips at levels 1 / 5 / 20',
    (classId, level1, level5, level20) => {
      expect(spellLimitsFor(classId, 1, 3).cantrips).toBe(level1)
      expect(spellLimitsFor(classId, 5, 3).cantrips).toBe(level5)
      expect(spellLimitsFor(classId, 20, 3).cantrips).toBe(level20)
    }
  )

  const preparedLimits: Array<
    [classId: string, level1: number, level5: number, level20: number]
  > = [
    ['barbarian', 0, 0, 0],
    ['bard', 5, 9, 20],
    ['cleric', 4, 8, 23],
    ['druid', 4, 8, 23],
    ['fighter', 0, 0, 0],
    ['monk', 0, 0, 0],
    ['paladin', 0, 5, 13],
    ['ranger', 0, 7, 11],
    ['rogue', 0, 0, 0],
    ['sorcerer', 3, 7, 15],
    ['warlock', 2, 5, 15],
    ['wizard', 4, 8, 23]
  ]

  it.each(preparedLimits)(
    'gives %s %i / %i / %i prepared or known spells at levels 1 / 5 / 20 (modifier +3)',
    (classId, level1, level5, level20) => {
      expect(spellLimitsFor(classId, 1, 3).prepared).toBe(level1)
      expect(spellLimitsFor(classId, 5, 3).prepared).toBe(level5)
      expect(spellLimitsFor(classId, 20, 3).prepared).toBe(level20)
    }
  )

  it('switches cantrip counts at levels 4 and 10', () => {
    expect(spellLimitsFor('bard', 3, 0).cantrips).toBe(2)
    expect(spellLimitsFor('bard', 4, 0).cantrips).toBe(3)
    expect(spellLimitsFor('bard', 9, 0).cantrips).toBe(3)
    expect(spellLimitsFor('bard', 10, 0).cantrips).toBe(4)

    expect(spellLimitsFor('wizard', 3, 0).cantrips).toBe(3)
    expect(spellLimitsFor('wizard', 4, 0).cantrips).toBe(4)
    expect(spellLimitsFor('wizard', 9, 0).cantrips).toBe(4)
    expect(spellLimitsFor('wizard', 10, 0).cantrips).toBe(5)
  })

  it('starts paladin and ranger prepared/known spells at level 2', () => {
    expect(spellLimitsFor('paladin', 1, 5)).toEqual({ cantrips: 0, prepared: 0 })
    expect(spellLimitsFor('paladin', 2, 5).prepared).toBe(6)
    expect(spellLimitsFor('ranger', 1, 5)).toEqual({ cantrips: 0, prepared: 0 })
    expect(spellLimitsFor('ranger', 2, 5).prepared).toBe(4)
  })

  it('keeps at least one prepared spell with a negative ability modifier', () => {
    expect(spellLimitsFor('cleric', 1, -3)).toEqual({ cantrips: 3, prepared: 1 })
    expect(spellLimitsFor('druid', 3, -5)).toEqual({ cantrips: 2, prepared: 1 })
    expect(spellLimitsFor('wizard', 5, -2)).toEqual({ cantrips: 4, prepared: 3 })
    expect(spellLimitsFor('paladin', 2, -3)).toEqual({ cantrips: 0, prepared: 1 })
    expect(spellLimitsFor('paladin', 20, -3).prepared).toBe(7)
  })

  it('ignores the ability modifier for known casters and non-casters', () => {
    expect(spellLimitsFor('bard', 1, -5).prepared).toBe(5)
    expect(spellLimitsFor('sorcerer', 1, -5).prepared).toBe(3)
    expect(spellLimitsFor('warlock', 1, -5).prepared).toBe(2)
    expect(spellLimitsFor('ranger', 5, -5).prepared).toBe(7)

    expect(spellLimitsFor('barbarian', 20, 10)).toEqual({ cantrips: 0, prepared: 0 })
    expect(spellLimitsFor('fighter', 20, 10)).toEqual({ cantrips: 0, prepared: 0 })
    expect(spellLimitsFor('monk', 20, 10)).toEqual({ cantrips: 0, prepared: 0 })
    expect(spellLimitsFor('rogue', 20, 10)).toEqual({ cantrips: 0, prepared: 0 })
  })

  it('clamps levels to the 1..20 range', () => {
    expect(spellLimitsFor('wizard', 25, 3)).toEqual(spellLimitsFor('wizard', 20, 3))
    expect(spellLimitsFor('warlock', 100, 3)).toEqual(spellLimitsFor('warlock', 20, 3))
    expect(spellLimitsFor('bard', 21, 0)).toEqual({ cantrips: 4, prepared: 20 })
    expect(spellLimitsFor('wizard', 5.9, 3)).toEqual({ cantrips: 4, prepared: 8 })

    expect(spellLimitsFor('wizard', 0, 3)).toEqual({ cantrips: 0, prepared: 0 })
    expect(spellLimitsFor('cleric', -4, 3)).toEqual({ cantrips: 0, prepared: 0 })
    expect(spellLimitsFor('druid', Number.NaN, 3)).toEqual({ cantrips: 0, prepared: 0 })
  })

  it('returns zero limits for an unknown class and a non-finite modifier', () => {
    expect(spellLimitsFor('unknown-class', 20, 5)).toEqual({ cantrips: 0, prepared: 0 })
    expect(spellLimitsFor('wizard', 5, Number.NaN)).toEqual({ cantrips: 4, prepared: 5 })
    expect(spellLimitsFor('cleric', 5, Number.POSITIVE_INFINITY)).toEqual({
      cantrips: 4,
      prepared: 5
    })
  })
})

describe('featuresForLevel', () => {
  it('includes class features up to the requested level', () => {
    expect(featureIds(wizardClass(), 1)).toEqual(['arcane-recovery', 'spellcasting'])
    expect(featureIds(wizardClass(), 4)).toEqual([
      'arcane-recovery',
      'spellcasting',
      'ability-score-improvement'
    ])
    expect(featureIds(wizardClass(), 20)).toEqual([
      'arcane-recovery',
      'spellcasting',
      'ability-score-improvement',
      'spell-mastery',
      'signature-spells'
    ])
  })

  it('adds only the selected subclass features up to the level', () => {
    expect(featureIds(wizardClass(), 3, 'evocation')).toEqual([
      'arcane-recovery',
      'spellcasting',
      'evocation-savant',
      'sculpt-spells'
    ])
    expect(featureIds(wizardClass(), 5, 'evocation')).toEqual([
      'arcane-recovery',
      'spellcasting',
      'evocation-savant',
      'sculpt-spells',
      'ability-score-improvement'
    ])
    expect(featureIds(wizardClass(), 6, 'evocation')).toEqual([
      'arcane-recovery',
      'spellcasting',
      'evocation-savant',
      'sculpt-spells',
      'ability-score-improvement',
      'potent-cantrip'
    ])
    expect(featureIds(wizardClass(), 20, 'evocation')).toEqual([
      'arcane-recovery',
      'spellcasting',
      'evocation-savant',
      'sculpt-spells',
      'ability-score-improvement',
      'potent-cantrip',
      'empowered-evocation',
      'overchannel',
      'spell-mastery',
      'signature-spells'
    ])
  })

  it('ignores subclass entries and unknown subclass ids', () => {
    expect(featureIds(wizardClass(), 20)).not.toContain('evocation-savant')
    expect(featureIds(wizardClass(), 20)).not.toContain('illusion-savant')
    expect(featureIds(wizardClass(), 20, 'missing')).toEqual(featureIds(wizardClass(), 20))
  })

  it('does not return duplicate feature ids', () => {
    const classDef = wizardClass()
    classDef.features.push(feature('sculpt-spells', 2, 'evocation'))

    const ids = featureIds(classDef, 6, 'evocation')
    expect(ids.filter((id) => id === 'sculpt-spells')).toHaveLength(1)
  })

  it('returns an empty list for level 0', () => {
    expect(featuresForLevel(wizardClass(), 0)).toEqual([])
  })
})

describe('classSkillOptions', () => {
  it('returns the class skill choices as a copy', () => {
    const classDef = wizardClass()
    const options = classSkillOptions(classDef)

    expect(options).toEqual([
      'arcana',
      'history',
      'insight',
      'investigation',
      'medicine',
      'religion'
    ])
    expect(options).not.toBe(classDef.skillChoices.options)
  })
})
