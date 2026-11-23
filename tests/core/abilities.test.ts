import { describe, expect, it } from 'vitest'
import type { Ability, Skill } from '../../src/shared/contracts'
import {
  abilityModifier,
  formatModifier,
  passiveScore,
  proficiencyBonus,
  savingThrowBonus,
  skillAbility,
  skillBonus
} from '../../src/core/abilities'

describe('abilityModifier', () => {
  it.each([
    [1, -5],
    [8, -1],
    [9, -1],
    [10, 0],
    [11, 0],
    [12, 1],
    [13, 1],
    [14, 2],
    [20, 5],
    [30, 10]
  ])('maps score %i to modifier %i', (score, expected) => {
    expect(abilityModifier(score)).toBe(expected)
  })
})

describe('proficiencyBonus', () => {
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
    [20, 6],
    [30, 9]
  ])('maps level %i to proficiency %i', (level, expected) => {
    expect(proficiencyBonus(level)).toBe(expected)
  })
})

describe('skillAbility', () => {
  const expected: Record<Skill, Ability> = {
    acrobatics: 'dex',
    'animal-handling': 'wis',
    arcana: 'int',
    athletics: 'str',
    deception: 'cha',
    history: 'int',
    insight: 'wis',
    intimidation: 'cha',
    investigation: 'int',
    medicine: 'wis',
    nature: 'int',
    perception: 'wis',
    performance: 'cha',
    persuasion: 'cha',
    religion: 'int',
    'sleight-of-hand': 'dex',
    stealth: 'dex',
    survival: 'wis'
  }

  it('maps all 18 skills to the correct abilities', () => {
    expect(skillAbility).toEqual(expected)
    expect(Object.keys(skillAbility)).toHaveLength(18)
  })
})

describe('skillBonus', () => {
  it('adds the ability modifier without proficiency', () => {
    expect(skillBonus({ abilityScore: 14, proficiency: 'none', level: 5 })).toBe(2)
    expect(skillBonus({ abilityScore: 14, proficiency: false, level: 5 })).toBe(2)
  })

  it('adds the proficiency bonus once when proficient', () => {
    expect(skillBonus({ abilityScore: 14, proficiency: 'proficient', level: 5 })).toBe(5)
    expect(skillBonus({ abilityScore: 14, proficiency: true, level: 5 })).toBe(5)
  })

  it('adds the proficiency bonus twice for expertise', () => {
    expect(skillBonus({ abilityScore: 14, proficiency: 'expertise', level: 5 })).toBe(8)
    expect(skillBonus({ abilityScore: 14, proficiency: true, level: 5, expertise: true })).toBe(8)
  })

  it('scales with level', () => {
    expect(
      skillBonus({ abilityScore: 20, proficiency: 'expertise', level: 17 })
    ).toBe(17)
  })
})

describe('savingThrowBonus', () => {
  it('adds the proficiency bonus when proficient', () => {
    expect(savingThrowBonus({ abilityScore: 14, proficient: true, level: 9 })).toBe(6)
  })

  it('uses only the ability modifier when not proficient', () => {
    expect(savingThrowBonus({ abilityScore: 14, proficient: false, level: 9 })).toBe(2)
  })

  it('handles negative modifiers', () => {
    expect(savingThrowBonus({ abilityScore: 8, proficient: true, level: 1 })).toBe(1)
  })
})

describe('passiveScore', () => {
  it('is 10 plus the bonus', () => {
    expect(passiveScore(5)).toBe(15)
    expect(passiveScore(-1)).toBe(9)
    expect(passiveScore(0)).toBe(10)
  })

  it('works with a computed skill bonus', () => {
    const perception = skillBonus({ abilityScore: 14, proficiency: true, level: 9 })
    expect(passiveScore(perception)).toBe(16)
  })
})

describe('formatModifier', () => {
  it.each([
    [3, '+3'],
    [0, '+0'],
    [-0, '+0'],
    [-1, '-1'],
    [-5, '-5'],
    [7, '+7']
  ])('formats %i as %s', (value, expected) => {
    expect(formatModifier(value)).toBe(expected)
  })
})
