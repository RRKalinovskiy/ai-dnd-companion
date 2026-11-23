import { describe, expect, it } from 'vitest'
import type { CharacterSheet, ClassLevel, CombatEconomy, Feature } from '@shared/contracts'
import { bardSwordsFighter } from '@content/bardSwordsFighter'
import {
  emptyEconomy,
  maxAttacksPerAction,
  resetEconomy,
  spendAction,
  spendAttack,
  spendBonusAction,
  spendReaction
} from '@core/economy'

function character(classes: ClassLevel[], features: Feature[] = []): CharacterSheet {
  const sheet = structuredClone(bardSwordsFighter)
  sheet.classes = classes
  sheet.features = features
  return sheet
}

function extraAttackFeature(): Feature {
  return {
    id: 'extra-attack',
    name: 'Extra Attack',
    description: 'When you take the Attack action, you attack twice instead of once.',
    source: 'PHB',
    level: 5,
    action: 'passive',
    automation: 'full'
  }
}

it('matches namespaced SRD feature ids for Extra Attack', () => {
  const sheet = character(
    [{ classId: 'barbarian', level: 5 }],
    [
      {
        ...extraAttackFeature(),
        id: 'barbarian-extra-attack',
        classId: 'barbarian'
      }
    ]
  )

  expect(maxAttacksPerAction(sheet)).toBe(2)
})

const freshEconomy: CombatEconomy = {
  actionUsed: false,
  bonusActionUsed: false,
  reactionUsed: false,
  attacksRemaining: 0,
  movementUsed: 0,
  bonusActionSpellCast: false,
  leveledSpellCast: false
}

describe('fresh economy', () => {
  it('starts every resource unused and grants no queued attacks', () => {
    expect(emptyEconomy()).toEqual(freshEconomy)
    expect(resetEconomy()).toEqual(freshEconomy)
  })

  it('clears spell-timing flags at the start of a turn', () => {
    const spent: CombatEconomy = {
      ...freshEconomy,
      actionUsed: true,
      bonusActionUsed: true,
      bonusActionSpellCast: true,
      leveledSpellCast: true
    }

    const reset = resetEconomy()

    expect(reset.bonusActionSpellCast).toBe(false)
    expect(reset.leveledSpellCast).toBe(false)
    expect(reset).toEqual(freshEconomy)
    expect(spent.bonusActionSpellCast).toBe(true)
    expect(spent.leveledSpellCast).toBe(true)
  })

  it('returns a new object on every call', () => {
    const first = emptyEconomy()
    const second = emptyEconomy()
    const reset = resetEconomy()

    expect(first).not.toBe(second)
    expect(reset).not.toBe(first)
    expect(reset).not.toBe(second)
  })
})

describe('maxAttacksPerAction', () => {
  it('defaults to one attack without a sheet or without Extra Attack', () => {
    expect(maxAttacksPerAction()).toBe(1)
    expect(maxAttacksPerAction(character([{ classId: 'rogue', level: 9 }]))).toBe(1)
    expect(maxAttacksPerAction(character([{ classId: 'fighter', level: 4 }]))).toBe(1)
  })

  it('grants two attacks when the sheet has the extra-attack feature', () => {
    const sheet = character([{ classId: 'wizard', level: 3 }], [extraAttackFeature()])

    expect(maxAttacksPerAction(sheet)).toBe(2)
  })

  it('grants two attacks to a Fighter of 5th level or higher', () => {
    expect(
      maxAttacksPerAction(
        character([{ classId: 'fighter', subclassId: 'battle-master', level: 5 }])
      )
    ).toBe(2)
  })

  it('grants two attacks to a College of Swords Bard of 6th level or higher', () => {
    expect(
      maxAttacksPerAction(
        character([{ classId: 'bard', subclassId: 'college-of-swords', level: 6 }])
      )
    ).toBe(2)
  })

  it('does not grant Extra Attack to a low-level or non-Swords Bard', () => {
    expect(
      maxAttacksPerAction(
        character([{ classId: 'bard', subclassId: 'college-of-swords', level: 5 }])
      )
    ).toBe(1)
    expect(
      maxAttacksPerAction(
        character([{ classId: 'bard', subclassId: 'college-of-lore', level: 6 }])
      )
    ).toBe(1)
  })

  it('does not stack Extra Attack from features and classes', () => {
    const sheet = character(
      [
        { classId: 'bard', subclassId: 'college-of-swords', level: 6 },
        { classId: 'fighter', subclassId: 'battle-master', level: 5 }
      ],
      [extraAttackFeature()]
    )

    expect(maxAttacksPerAction(sheet)).toBe(2)
  })

  it('sees both the feature and the class rules on the Phase 0 character', () => {
    expect(maxAttacksPerAction(structuredClone(bardSwordsFighter))).toBe(2)
  })
})

describe('spendAttack', () => {
  it('spends the action and leaves no attacks for a single-attack character', () => {
    const economy = emptyEconomy()

    const after = spendAttack(economy, 1)

    expect(after).toEqual({
      actionUsed: true,
      bonusActionUsed: false,
      reactionUsed: false,
      attacksRemaining: 0,
      movementUsed: 0,
      bonusActionSpellCast: false,
      leveledSpellCast: false
    })
    // The input is immutable.
    expect(economy).toEqual(freshEconomy)
    expect(after).not.toBe(economy)
  })

  it('allows two attacks per action and rejects the third', () => {
    const first = spendAttack(emptyEconomy(), 2)
    expect(first.actionUsed).toBe(true)
    expect(first.attacksRemaining).toBe(1)

    const second = spendAttack(first, 2)
    expect(second.actionUsed).toBe(true)
    expect(second.attacksRemaining).toBe(0)

    expect(() => spendAttack(second, 2)).toThrow('Действие уже использовано.')
    // Earlier values are untouched.
    expect(first.attacksRemaining).toBe(1)
  })

  it('refuses an attack after the action was spent on something else', () => {
    const afterAction = spendAction(emptyEconomy())

    expect(() => spendAttack(afterAction, 2)).toThrow('Действие уже использовано.')
  })

  it('rejects a non-positive or non-integer attack allowance', () => {
    const economy = emptyEconomy()

    expect(() => spendAttack(economy, 0)).toThrow()
    expect(() => spendAttack(economy, -1)).toThrow()
    expect(() => spendAttack(economy, 1.5)).toThrow()
    expect(economy).toEqual(freshEconomy)
  })
})

describe('action, bonus action, and reaction', () => {
  it('spends the action and cancels queued attacks', () => {
    const queued: CombatEconomy = { ...freshEconomy, attacksRemaining: 1 }

    const afterAction = spendAction(queued)

    expect(afterAction.actionUsed).toBe(true)
    expect(afterAction.attacksRemaining).toBe(0)
    // The input is immutable.
    expect(queued.attacksRemaining).toBe(1)
    expect(() => spendAction(afterAction)).toThrow('Действие уже использовано.')
  })

  it('spends the bonus action once', () => {
    const after = spendBonusAction(emptyEconomy())

    expect(after.bonusActionUsed).toBe(true)
    expect(after.actionUsed).toBe(false)
    expect(after.reactionUsed).toBe(false)
    expect(() => spendBonusAction(after)).toThrow('Бонусное действие уже использовано.')
  })

  it('spends the reaction once', () => {
    const after = spendReaction(emptyEconomy())

    expect(after.reactionUsed).toBe(true)
    expect(after.actionUsed).toBe(false)
    expect(after.bonusActionUsed).toBe(false)
    expect(() => spendReaction(after)).toThrow('Реакция уже использована.')
  })

  it('keeps action, bonus action, and reaction independent', () => {
    const after = spendReaction(spendBonusAction(spendAttack(emptyEconomy(), 2)))

    expect(after.actionUsed).toBe(true)
    expect(after.bonusActionUsed).toBe(true)
    expect(after.reactionUsed).toBe(true)
    expect(after.attacksRemaining).toBe(1)
  })
})

describe('immutability', () => {
  it('never mutates a frozen economy', () => {
    const economy: CombatEconomy = Object.freeze({
      actionUsed: false,
      bonusActionUsed: false,
      reactionUsed: false,
      attacksRemaining: 0,
      movementUsed: 15,
      bonusActionSpellCast: false,
      leveledSpellCast: false
    })

    const attacked = spendAttack(economy, 2)
    const acted = spendAction(economy)
    const bonused = spendBonusAction(economy)
    const reacted = spendReaction(economy)

    expect(economy).toEqual({
      actionUsed: false,
      bonusActionUsed: false,
      reactionUsed: false,
      attacksRemaining: 0,
      movementUsed: 15,
      bonusActionSpellCast: false,
      leveledSpellCast: false
    })
    for (const next of [attacked, acted, bonused, reacted]) {
      expect(next).not.toBe(economy)
      expect(next.movementUsed).toBe(15)
    }
  })
})
