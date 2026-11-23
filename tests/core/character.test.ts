import { describe, expect, it } from 'vitest'
import type { CharacterSheet } from '@shared/contracts'
import {
  applyDamage,
  attackBonus,
  getClassLevel,
  heal,
  restoreResources,
  savingThrowBonusFromSheet,
  skillBonusFromSheet,
  spendResource,
  spellAttackBonus,
  spellSaveDc,
  totalLevel,
  validateCharacter
} from '@core/character'
import { bardSwordsFighter } from '@content/bardSwordsFighter'

function sheet(): CharacterSheet {
  return structuredClone(bardSwordsFighter)
}

describe('character sheet math', () => {
  it('counts total and per-class levels for a multiclass character', () => {
    const character = sheet()

    expect(totalLevel(character)).toBe(9)
    expect(getClassLevel(character, 'bard')).toBe(6)
    expect(getClassLevel(character, 'fighter')).toBe(3)
    expect(getClassLevel(character, 'wizard')).toBe(0)
    expect(character.proficiencyBonus).toBe(4)
  })

  it('derives spell save DC and spell attack bonus from the chosen ability', () => {
    const character = sheet()

    // CHA 16 -> +3; 8 + proficiency 4 + 3 = 15.
    expect(spellSaveDc(character, 'cha')).toBe(15)
    expect(spellAttackBonus(character, 'cha')).toBe(7)
    // WIS 12 -> +1; 8 + 4 + 1 = 13.
    expect(spellSaveDc(character, 'wis')).toBe(13)
    expect(spellAttackBonus(character, 'wis')).toBe(5)
  })

  it('computes weapon attack bonuses with and without proficiency', () => {
    const character = sheet()

    // DEX 16 -> +3, proficiency +4.
    expect(attackBonus(character, 'dex')).toBe(7)
    expect(attackBonus(character, 'dex', false)).toBe(3)
    expect(attackBonus(character, 'cha')).toBe(7)
    expect(attackBonus(character, 'str')).toBe(3)
    expect(attackBonus(character, 'str', false)).toBe(-1)
  })

  it('computes skill bonuses including expertise and Jack of All Trades', () => {
    const character = sheet()

    // Expertise: DEX 3 + 2 x 4 = 11; CHA 3 + 2 x 4 = 11.
    expect(skillBonusFromSheet(character, 'acrobatics')).toBe(11)
    expect(skillBonusFromSheet(character, 'performance')).toBe(11)
    // Proficient: CHA 3 + 4 = 7.
    expect(skillBonusFromSheet(character, 'persuasion')).toBe(7)
    // Not proficient, Jack of All Trades: DEX 3 + 2 = 5.
    expect(skillBonusFromSheet(character, 'stealth')).toBe(5)
    // Not proficient, Jack of All Trades: STR -1 + 2 = 1.
    expect(skillBonusFromSheet(character, 'athletics')).toBe(1)
    // Not proficient, Jack of All Trades: WIS 1 + 2 = 3.
    expect(skillBonusFromSheet(character, 'insight')).toBe(3)
  })

  it('computes saving throw bonuses from save proficiencies', () => {
    const character = sheet()

    expect(savingThrowBonusFromSheet(character, 'dex')).toBe(7)
    expect(savingThrowBonusFromSheet(character, 'cha')).toBe(7)
    expect(savingThrowBonusFromSheet(character, 'wis')).toBe(1)
    expect(savingThrowBonusFromSheet(character, 'str')).toBe(-1)
  })
})

describe('hit points', () => {
  it('applies damage to temporary hit points before current hit points', () => {
    const character = sheet()
    character.hp = { current: 73, max: 73, temp: 5 }

    const after = applyDamage(character, 12)

    expect(after.hp).toEqual({ current: 66, max: 73, temp: 0 })
    // The input sheet is immutable.
    expect(character.hp).toEqual({ current: 73, max: 73, temp: 5 })
  })

  it('never drops current hit points below zero', () => {
    const character = sheet()

    const after = applyDamage(character, 10_000)

    expect(after.hp.current).toBe(0)
    expect(after.hp.temp).toBe(0)
  })

  it('ignores zero and negative damage', () => {
    const character = sheet()

    expect(applyDamage(character, 0).hp).toEqual(character.hp)
    expect(applyDamage(character, -5).hp).toEqual(character.hp)
  })

  it('heals up to the maximum without touching temporary hit points', () => {
    const character = sheet()
    character.hp = { current: 50, max: 73, temp: 3 }

    const after = heal(character, 10)
    expect(after.hp).toEqual({ current: 60, max: 73, temp: 3 })

    const capped = heal(character, 100)
    expect(capped.hp).toEqual({ current: 73, max: 73, temp: 3 })

    const atZero = sheet()
    atZero.hp = { current: 0, max: 73, temp: 0 }
    expect(heal(atZero, 1).hp.current).toBe(1)
  })
})

describe('resources and rests', () => {
  it('spends a resource and refuses to overspend', () => {
    const character = sheet()

    const spent = spendResource(character, 'bardic-inspiration')
    expect(spent.resources['bardic-inspiration']?.used).toBe(1)
    expect(character.resources['bardic-inspiration']?.used).toBe(0)

    const maxed = spendResource(spendResource(spent, 'bardic-inspiration', 2), 'bardic-inspiration')
    expect(maxed.resources['bardic-inspiration']?.used).toBe(3)

    // Exhausted: the sheet is returned unchanged.
    expect(spendResource(maxed, 'bardic-inspiration')).toBe(maxed)
    expect(spendResource(character, 'action-surge', 2)).toBe(character)
    expect(spendResource(character, 'unknown-resource')).toBe(character)
  })

  it('can spend spell slots by their key', () => {
    const character = sheet()

    const spent = spendResource(character, '2')
    expect(spent.spellSlots['2']?.used).toBe(1)
    expect(character.spellSlots['2']?.used).toBe(0)

    const usedAll = spendResource(spendResource(spendResource(spent, '2'), '2'), '2')
    expect(usedAll.spellSlots['2']?.used).toBe(3)
    expect(spendResource(usedAll, '2')).toBe(usedAll)
  })

  it('short rest restores short resources but not HP, slots, or long resources', () => {
    const character = sheet()
    character.hp = { current: 20, max: 73, temp: 4 }
    const used = spendResource(
      spendResource(spendResource(spendResource(character, 'bardic-inspiration'), 'action-surge'), '2'),
      'hit-dice'
    )

    const rested = restoreResources(used, 'short')

    expect(rested.hp).toEqual({ current: 20, max: 73, temp: 4 })
    expect(rested.resources['bardic-inspiration']?.used).toBe(0)
    expect(rested.resources['action-surge']?.used).toBe(0)
    expect(rested.resources['superiority-dice']?.used).toBe(0)
    expect(rested.resources['hit-dice']?.used).toBe(1)
    expect(rested.spellSlots['2']?.used).toBe(1)
    // The input is unchanged.
    expect(used.resources['bardic-inspiration']?.used).toBe(1)
  })

  it('long rest restores HP, slots, temporary HP, and all rest resources', () => {
    const character = sheet()
    character.hp = { current: 20, max: 73, temp: 4 }
    const used = spendResource(
      spendResource(spendResource(spendResource(character, 'bardic-inspiration'), 'action-surge'), '2'),
      'hit-dice'
    )

    const rested = restoreResources(used, 'long')

    expect(rested.hp).toEqual({ current: 73, max: 73, temp: 0 })
    expect(rested.resources['bardic-inspiration']?.used).toBe(0)
    expect(rested.resources['action-surge']?.used).toBe(0)
    expect(rested.resources['superiority-dice']?.used).toBe(0)
    expect(rested.resources['hit-dice']?.used).toBe(0)
    expect(rested.spellSlots['1']?.used).toBe(0)
    expect(rested.spellSlots['2']?.used).toBe(0)
    expect(rested.spellSlots['3']?.used).toBe(0)
  })

  it('short rest restores short-rest spell slots such as Pact Magic', () => {
    const character = sheet()
    character.spellSlots['1'] = { max: 2, used: 2, recharge: 'short' }
    character.spellSlots['2'] = { max: 1, used: 1, recharge: 'long' }

    const rested = restoreResources(character, 'short')

    expect(rested.spellSlots['1']?.used).toBe(0)
    expect(rested.spellSlots['2']?.used).toBe(1)
    expect(character.spellSlots['1']?.used).toBe(2)
  })

  it('long rest restores only half of the total hit dice, minimum one', () => {
    const character = sheet()
    character.resources['hit-dice'] = { max: 9, used: 9, recharge: 'long' }

    const rested = restoreResources(character, 'long')

    expect(rested.resources['hit-dice']?.used).toBe(5)
    expect(character.resources['hit-dice']?.used).toBe(9)
  })
})

describe('validation', () => {
  it('accepts the Phase 0 character', () => {
    expect(validateCharacter(sheet())).toEqual([])
  })

  it('reports inconsistent HP, proficiency, and resources without throwing', () => {
    const character = sheet()
    character.proficiencyBonus = 2
    character.hp = { current: 99, max: 73, temp: 0 }
    character.resources['bardic-inspiration'] = { max: 3, used: 5, recharge: 'short' }

    const issues = validateCharacter(character)

    expect(issues.length).toBeGreaterThanOrEqual(3)
    expect(issues.some((issue) => issue.includes('Бонус мастерства'))).toBe(true)
    expect(issues.some((issue) => issue.includes('Текущие хиты'))).toBe(true)
    expect(issues.some((issue) => issue.includes('bardic-inspiration'))).toBe(true)
  })
})
