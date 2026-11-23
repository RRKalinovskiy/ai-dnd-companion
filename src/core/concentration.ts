import type { Combatant } from '../shared/contracts'
import { hasIncapacitatingCondition } from './conditions'
import { rollD20 } from './dice'
import type { Rng } from './rng'

/**
 * Concentration saves for the D&D 5e 2014 vertical slice.
 *
 * Taking damage while concentrating on a spell requires a Constitution saving
 * throw with DC `max(10, floor(damage / 2))`. A failed save ends the spell:
 * `concentrationSpellId` is removed from the returned combatant. The matching
 * conditions are cleaned up by the caller, which owns the whole combat state.
 *
 * Every function is pure: the incoming combatant is never mutated and no roll
 * is made when there is nothing to check.
 */

export interface ConcentrationCheckInput {
  combatant: Combatant
  damage: number
  saveBonus: number
  rng?: Rng
}

export interface ConcentrationCheckResult {
  combatant: Combatant
  broken: boolean
  /** Save DC; 0 when no check was made. */
  dc: number
  /** d20 + saveBonus; 0 when no check was made. */
  total: number
  previousSpellId?: string
}

/** DC of the Constitution save: `max(10, floor(damage / 2))`. */
function concentrationDc(damage: number): number {
  return Math.max(10, Math.floor(damage / 2))
}

/**
 * Rolls one concentration save for `input.combatant`.
 *
 * - No concentration or no damage: returns the combatant unchanged and does
 *   not consume randomness (`dc` and `total` are 0).
 * - `total >= dc`: concentration is kept; the combatant is returned as-is.
 * - `total < dc`: `concentrationSpellId` is removed from a fresh combatant and
 *   the previous spell id is reported so the caller can clean up conditions.
 */
export function checkConcentration(input: ConcentrationCheckInput): ConcentrationCheckResult {
  const { combatant, damage } = input

  if (!Number.isFinite(damage)) {
    throw new Error('Урон для проверки концентрации должен быть конечным числом.')
  }

  if (combatant.concentrationSpellId === undefined) {
    return { combatant, broken: false, dc: 0, total: 0 }
  }

  // Incapacitated/unconscious creatures cannot concentrate. The damage caller
  // has already applied the new HP, so 0 HP ends concentration without a save.
  if (combatant.hp.current <= 0 || hasIncapacitatingCondition(combatant.conditions)) {
    const { concentrationSpellId: previousSpellId, ...rest } = combatant
    return {
      combatant: rest,
      broken: true,
      dc: 0,
      total: 0,
      previousSpellId
    }
  }

  if (damage <= 0) {
    return { combatant, broken: false, dc: 0, total: 0 }
  }

  if (!Number.isInteger(input.saveBonus)) {
    throw new Error('Бонус спасения от концентрации должен быть целым числом.')
  }

  const dc = concentrationDc(damage)
  const rng = input.rng ?? Math.random
  const save = rollD20(input.saveBonus, 'normal', rng)

  if (save.total >= dc) {
    return { combatant, broken: false, dc, total: save.total }
  }

  const { concentrationSpellId: previousSpellId, ...rest } = combatant

  return {
    combatant: rest,
    broken: true,
    dc,
    total: save.total,
    previousSpellId
  }
}
