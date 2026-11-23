import { describe, expect, it } from 'vitest'
import type { CharacterBuildInput } from '@shared/contracts'
import { CharacterBuildInputSchema, CharacterSheetSchema } from '@shared/contracts'
import { buildCharacter } from '@core/characterBuilder'
import { createInitialSnapshot } from '@content/seed'
import { srd2014Pack } from '@content/srd'
import { en } from '../../src/i18n/en'
import { ru } from '../../src/i18n/ru'

const ABILITIES = { str: 14, dex: 14, con: 14, int: 14, wis: 14, cha: 14 } as const

function buildInput(overrides: Partial<CharacterBuildInput> = {}): CharacterBuildInput {
  const fighter = srd2014Pack.classes.find((candidate) => candidate.id === 'fighter')
  if (fighter === undefined) {
    throw new Error('SRD fighter class is missing')
  }

  return {
    name: 'Тестовая героиня',
    species: 'Human',
    background: 'Folk Hero',
    gender: 'female',
    classes: [{ classId: fighter.id, level: 1 }],
    abilities: { ...ABILITIES },
    skillChoices: fighter.skillChoices.options.slice(0, fighter.skillChoices.count),
    ...overrides
  }
}

describe('character gender contract', () => {
  it('requires gender for a new build', () => {
    const { gender: _gender, ...withoutGender } = buildInput()

    expect(CharacterBuildInputSchema.safeParse(withoutGender).success).toBe(false)
    expect(CharacterBuildInputSchema.safeParse(buildInput({ gender: 'male' })).success).toBe(
      true
    )
    expect(CharacterBuildInputSchema.safeParse(buildInput({ gender: 'female' })).success).toBe(
      true
    )
    expect(
      CharacterBuildInputSchema.safeParse({
        ...buildInput(),
        gender: 'other'
      }).success
    ).toBe(false)
  })

  it('stamps the selected gender on a new sheet', () => {
    expect(buildCharacter(buildInput({ gender: 'male' })).gender).toBe('male')
    expect(buildCharacter(buildInput({ gender: 'female' })).gender).toBe('female')
  })

  it('keeps legacy sheets without gender readable', () => {
    const { gender: _gender, ...legacySheet } = buildCharacter(buildInput())

    const parsed = CharacterSheetSchema.parse(legacySheet)

    expect(parsed.gender).toBeUndefined()
    expect(
      CharacterSheetSchema.parse({ ...legacySheet, gender: 'female' }).gender
    ).toBe('female')
    expect(
      CharacterSheetSchema.safeParse({ ...legacySheet, gender: 'other' }).success
    ).toBe(false)
  })

  it('seeds Liyel as female and companions with their lore gender', () => {
    const snapshot = createInitialSnapshot()
    const dorna = snapshot.companions.find((companion) => companion.sheet.id === 'comp-dorna')
    const kai = snapshot.companions.find((companion) => companion.sheet.id === 'comp-kai')

    expect(snapshot.character.gender).toBe('female')
    expect(dorna?.sheet.gender).toBe('female')
    expect(kai?.sheet.gender).toBe('male')
  })

  it('has Russian and English labels for the field and values', () => {
    expect(ru['gender.label']).toBe('Пол')
    expect(ru['gender.male']).toBe('Мужской')
    expect(ru['gender.female']).toBe('Женский')
    expect(ru['gender.unspecified']).toBe('не указан')
    expect(en['gender.label']).toBe('Gender')
    expect(en['gender.male']).toBe('Male')
    expect(en['gender.female']).toBe('Female')
    expect(en['gender.unspecified']).toBe('not specified')
  })
})
