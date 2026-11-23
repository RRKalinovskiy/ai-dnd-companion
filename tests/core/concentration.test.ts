import { describe, expect, it } from 'vitest'
import type { Combatant } from '@shared/contracts'
import { checkConcentration } from '@core/concentration'
import type { Rng } from '@core/rng'

/** Deterministic RNG: returns the supplied values in order and fails on overuse. */
function sequenceRng(...values: number[]): Rng {
  let index = 0
  return () => {
    const value = values[index]
    index += 1
    if (value === undefined) {
      throw new Error('RNG sequence exhausted')
    }
    return value
  }
}

/** Maps a desired d20 face to a value the rng can return. */
function d20Face(face: number): number {
  return (face - 1) / 20
}

/** An RNG that proves no roll was made when it is called. */
const forbiddenRoll: Rng = () => {
  throw new Error('RNG must not be used')
}

function makeCombatant(overrides: Partial<Combatant> = {}): Combatant {
  return {
    id: 'caster',
    name: 'Волшебник',
    kind: 'player',
    hp: { current: 30, max: 30, temp: 0 },
    ac: 12,
    initiative: 10,
    conditions: ['faerie-fired'],
    isActive: true,
    economy: {
      actionUsed: false,
      bonusActionUsed: false,
      reactionUsed: false,
      attacksRemaining: 0,
      movementUsed: 0,
      bonusActionSpellCast: false,
      leveledSpellCast: false
    },
    concentrationSpellId: 'faerie-fire',
    conditionSources: { 'faerie-fired': 'faerie-fire' },
    conditionTimers: { 'faerie-fired': 5 },
    ...overrides
  }
}

describe('checkConcentration', () => {
  it('breaks concentration without a roll when the caster drops to 0 HP', () => {
    const caster = makeCombatant({
      hp: { current: 0, max: 30, temp: 0 },
      conditions: ['unconscious']
    })

    const result = checkConcentration({
      combatant: caster,
      damage: 5,
      saveBonus: 0,
      rng: forbiddenRoll
    })

    expect(result.broken).toBe(true)
    expect(result.dc).toBe(0)
    expect(result.total).toBe(0)
    expect(result.previousSpellId).toBe('faerie-fire')
    expect(result.combatant.concentrationSpellId).toBeUndefined()
  })

  it.each([
    [1, 10],
    [9, 10],
    [19, 10],
    [20, 10],
    [21, 10],
    [22, 11],
    [31, 15],
    [40, 20]
  ])('uses DC max(10, floor(damage / 2)): damage %i gives DC %i', (damage, dc) => {
    const caster = makeCombatant()

    const result = checkConcentration({
      combatant: caster,
      damage,
      saveBonus: 0,
      // A natural 20 always reaches the highest DC in the table.
      rng: sequenceRng(d20Face(20))
    })

    expect(result.dc).toBe(dc)
    expect(result.total).toBe(20)
    expect(result.broken).toBe(false)
  })

  it('breaks concentration when the save total is below the DC', () => {
    const caster = makeCombatant()
    const before = structuredClone(caster)

    const result = checkConcentration({
      combatant: caster,
      damage: 22,
      saveBonus: 2,
      // 8 + 2 = 10 < 11.
      rng: sequenceRng(d20Face(8))
    })

    expect(result.broken).toBe(true)
    expect(result.dc).toBe(11)
    expect(result.total).toBe(10)
    expect(result.previousSpellId).toBe('faerie-fire')
    expect(result.combatant.concentrationSpellId).toBeUndefined()
    expect(Object.prototype.hasOwnProperty.call(result.combatant, 'concentrationSpellId')).toBe(
      false
    )
    // Condition cleanup belongs to the caller: the check only ends the spell.
    expect(result.combatant.conditions).toEqual(['faerie-fired'])
    expect(result.combatant.conditionSources).toEqual({ 'faerie-fired': 'faerie-fire' })
    expect(result.combatant.conditionTimers).toEqual({ 'faerie-fired': 5 })

    // The input is never mutated, including nested dictionaries.
    expect(result.combatant).not.toBe(caster)
    expect(caster).toEqual(before)
  })

  it('keeps concentration when the save total equals the DC', () => {
    const caster = makeCombatant()
    const before = structuredClone(caster)

    const result = checkConcentration({
      combatant: caster,
      damage: 20,
      saveBonus: 0,
      rng: sequenceRng(d20Face(10))
    })

    expect(result.broken).toBe(false)
    expect(result.dc).toBe(10)
    expect(result.total).toBe(10)
    expect(result.previousSpellId).toBeUndefined()
    expect(result.combatant.concentrationSpellId).toBe('faerie-fire')
    expect(result.combatant.conditions).toEqual(['faerie-fired'])
    expect(caster).toEqual(before)
  })

  it('adds the save bonus to the d20 and does not auto-fail on a natural 1', () => {
    const caster = makeCombatant()

    const result = checkConcentration({
      combatant: caster,
      damage: 8,
      saveBonus: 10,
      // 1 + 10 = 11 >= DC 10.
      rng: sequenceRng(d20Face(1))
    })

    expect(result.broken).toBe(false)
    expect(result.total).toBe(11)
    expect(result.dc).toBe(10)
  })

  it('returns the combatant unchanged when it is not concentrating, without rolling', () => {
    const plain = makeCombatant({
      concentrationSpellId: undefined,
      conditions: [],
      conditionSources: undefined,
      conditionTimers: undefined
    })

    const result = checkConcentration({
      combatant: plain,
      damage: 30,
      saveBonus: 5,
      rng: forbiddenRoll
    })

    expect(result.combatant).toBe(plain)
    expect(result.broken).toBe(false)
    expect(result.dc).toBe(0)
    expect(result.total).toBe(0)
    expect(result.previousSpellId).toBeUndefined()
  })

  it.each([0, -5])('makes no check for non-positive damage (%i), without rolling', (damage) => {
    const caster = makeCombatant()
    const before = structuredClone(caster)

    const result = checkConcentration({
      combatant: caster,
      damage,
      saveBonus: 0,
      rng: forbiddenRoll
    })

    expect(result.combatant).toBe(caster)
    expect(result.broken).toBe(false)
    expect(result.dc).toBe(0)
    expect(result.total).toBe(0)
    expect(result.previousSpellId).toBeUndefined()
    expect(caster).toEqual(before)
  })

  it('rejects a non-integer save bonus and non-finite damage', () => {
    expect(() =>
      checkConcentration({
        combatant: makeCombatant(),
        damage: 10,
        saveBonus: 1.5,
        rng: sequenceRng(d20Face(10))
      })
    ).toThrow(/целым числом/)

    expect(() =>
      checkConcentration({
        combatant: makeCombatant(),
        damage: Number.NaN,
        saveBonus: 0,
        rng: forbiddenRoll
      })
    ).toThrow(/конечным числом/)

    expect(() =>
      checkConcentration({
        combatant: makeCombatant(),
        damage: Number.POSITIVE_INFINITY,
        saveBonus: 0,
        rng: forbiddenRoll
      })
    ).toThrow(/конечным числом/)
  })
})
