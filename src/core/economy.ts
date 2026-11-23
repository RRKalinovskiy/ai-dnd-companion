import type { CharacterSheet, CombatEconomy } from '../shared/contracts'
import { hasFeatureId } from './character'

/**
 * Action economy for the D&D 5e 2014 vertical slice.
 *
 * Every function is pure: the incoming economy is never mutated and the
 * returned value is always a fresh object. Invalid uses throw a
 * human-readable `Error`; the caller decides how to surface it.
 */

const EXTRA_ATTACK_FEATURE_ID = 'extra-attack'
const FIGHTER_EXTRA_ATTACK_LEVEL = 5
const SWORDS_BARD_EXTRA_ATTACK_LEVEL = 6
const COLLEGE_OF_SWORDS_SUBCLASS_ID = 'college-of-swords'

/** A fresh economy for a combatant whose turn has not started yet. */
export function emptyEconomy(): CombatEconomy {
  return {
    actionUsed: false,
    bonusActionUsed: false,
    reactionUsed: false,
    attacksRemaining: 0,
    movementUsed: 0,
    bonusActionSpellCast: false,
    leveledSpellCast: false
  }
}

/**
 * Economy at the start of a turn. Identical to `emptyEconomy` by design.
 *
 * The spell-timing flags (`bonusActionSpellCast`, `leveledSpellCast`) reset
 * here, at the start of a turn, and never mid-turn.
 */
export function resetEconomy(): CombatEconomy {
  return emptyEconomy()
}

/**
 * Number of weapon attacks granted by one Attack action.
 *
 * 1 by default. 2 for a sheet with the `extra-attack` feature, a Fighter of
 * 5th level or higher, or a Bard of 6th level or higher with the College of
 * Swords subclass. Sources do not stack: Extra Attack from two classes still
 * grants exactly two attacks.
 */
export function maxAttacksPerAction(sheet?: CharacterSheet): number {
  if (sheet === undefined) {
    return 1
  }

  if (hasFeatureId(sheet, EXTRA_ATTACK_FEATURE_ID)) {
    return 2
  }

  for (const entry of sheet.classes) {
    if (entry.classId === 'fighter' && entry.level >= FIGHTER_EXTRA_ATTACK_LEVEL) {
      return 2
    }
    if (
      entry.classId === 'bard' &&
      entry.subclassId === COLLEGE_OF_SWORDS_SUBCLASS_ID &&
      entry.level >= SWORDS_BARD_EXTRA_ATTACK_LEVEL
    ) {
      return 2
    }
  }

  return 1
}

/**
 * Spends one attack.
 *
 * The first attack of a turn also spends the Attack action and grants
 * `maxAttacks - 1` further attacks. Later attacks only consume the remaining
 * pool. Calling this after the action was spent on something else fails.
 */
export function spendAttack(economy: CombatEconomy, maxAttacks: number): CombatEconomy {
  if (!Number.isInteger(maxAttacks) || maxAttacks < 1) {
    throw new Error('Количество атак за действие должно быть целым числом не меньше 1.')
  }

  if (economy.attacksRemaining > 0) {
    return {
      ...economy,
      attacksRemaining: economy.attacksRemaining - 1
    }
  }

  if (economy.actionUsed) {
    throw new Error('Действие уже использовано.')
  }

  return {
    ...economy,
    actionUsed: true,
    attacksRemaining: Math.max(0, maxAttacks - 1)
  }
}

/** Spends the action and cancels any attacks it had granted. */
export function spendAction(economy: CombatEconomy): CombatEconomy {
  if (economy.actionUsed) {
    throw new Error('Действие уже использовано.')
  }

  return {
    ...economy,
    actionUsed: true,
    attacksRemaining: 0
  }
}

/** Spends the bonus action. */
export function spendBonusAction(economy: CombatEconomy): CombatEconomy {
  if (economy.bonusActionUsed) {
    throw new Error('Бонусное действие уже использовано.')
  }

  return {
    ...economy,
    bonusActionUsed: true
  }
}

/** Spends the reaction. */
export function spendReaction(economy: CombatEconomy): CombatEconomy {
  if (economy.reactionUsed) {
    throw new Error('Реакция уже использована.')
  }

  return {
    ...economy,
    reactionUsed: true
  }
}
