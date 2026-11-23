import { describe, expect, it } from 'vitest'
import type { Combatant, CombatState } from '@shared/contracts'
import { EMPTY_COMBAT_ECONOMY } from '@shared/contracts'
import {
  applyCondition,
  conditionRounds,
  removeCondition,
  removeConditionsBySource,
  tickRoundConditions
} from '@core/conditions'

function makeCombatant(
  overrides: Partial<Combatant> & Pick<Combatant, 'id' | 'name'>
): Combatant {
  return {
    kind: 'enemy',
    hp: { current: 20, max: 20, temp: 0 },
    ac: 15,
    initiative: 0,
    conditions: [],
    isActive: false,
    economy: { ...EMPTY_COMBAT_ECONOMY },
    ...overrides
  }
}

function makeCombat(combatants: Combatant[]): CombatState {
  return {
    id: 'combat-conditions',
    encounterId: 'test',
    round: 1,
    turnIndex: 0,
    status: 'active',
    combatants,
    log: ['Бой начался.']
  }
}

function combatantAt(combat: CombatState, id: string): Combatant {
  const combatant = combat.combatants.find((candidate) => candidate.id === id)
  if (combatant === undefined) {
    throw new Error(`Combatant ${id} not found in test state`)
  }
  return combatant
}

describe('applyCondition', () => {
  it('adds a condition without mutating the input', () => {
    const combatant = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const before = structuredClone(combatant)

    const updated = applyCondition(combatant, 'prone')

    expect(updated.conditions).toEqual(['prone'])
    expect(updated.conditionTimers).toBeUndefined()
    expect(updated.conditionSources).toBeUndefined()
    expect(updated).not.toBe(combatant)
    expect(combatant).toEqual(before)
  })

  it('never appends a duplicate condition', () => {
    const combatant = makeCombatant({ id: 'goblin', name: 'Гоблин' })

    const first = applyCondition(combatant, 'charmed')
    const second = applyCondition(first, 'charmed')

    expect(second.conditions).toEqual(['charmed'])
    expect(second.conditionTimers).toBeUndefined()
    expect(second.conditionSources).toBeUndefined()
  })

  it('records the timer and the source spell', () => {
    const combatant = makeCombatant({ id: 'goblin', name: 'Гоблин' })

    const updated = applyCondition(combatant, 'frightened', {
      rounds: 3,
      sourceSpellId: 'fear'
    })

    expect(updated.conditions).toEqual(['frightened'])
    expect(updated.conditionTimers).toEqual({ frightened: 3 })
    expect(updated.conditionSources).toEqual({ frightened: 'fear' })
    expect(conditionRounds(updated, 'frightened')).toBe(3)
  })

  it('refreshes the timer and source for an existing condition', () => {
    const combatant = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const first = applyCondition(combatant, 'frightened', {
      rounds: 1,
      sourceSpellId: 'fear'
    })

    const refreshed = applyCondition(first, 'frightened', {
      rounds: 4,
      sourceSpellId: 'fear'
    })

    expect(refreshed.conditions).toEqual(['frightened'])
    expect(refreshed.conditionTimers).toEqual({ frightened: 4 })
    expect(refreshed.conditionSources).toEqual({ frightened: 'fear' })
  })

  it('keeps existing options when the duplicate is applied without them', () => {
    const combatant = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const first = applyCondition(combatant, 'frightened', {
      rounds: 2,
      sourceSpellId: 'fear'
    })

    const duplicate = applyCondition(first, 'frightened')

    expect(duplicate.conditions).toEqual(['frightened'])
    expect(duplicate.conditionTimers).toEqual({ frightened: 2 })
    expect(duplicate.conditionSources).toEqual({ frightened: 'fear' })
  })

  it('rejects an empty condition and an invalid round count', () => {
    const combatant = makeCombatant({ id: 'goblin', name: 'Гоблин' })

    expect(() => applyCondition(combatant, '   ')).toThrow('непустое')
    expect(() => applyCondition(combatant, 'prone', { rounds: -1 })).toThrow(
      'целым числом'
    )
    expect(() => applyCondition(combatant, 'prone', { rounds: 1.5 })).toThrow(
      'целым числом'
    )
  })
})

describe('removeCondition', () => {
  it('removes the condition with its timer and source, keeping the rest', () => {
    const combatant = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const conditioned = applyCondition(
      applyCondition(combatant, 'frightened', {
        rounds: 3,
        sourceSpellId: 'fear'
      }),
      'prone',
      { rounds: 2 }
    )
    const before = structuredClone(conditioned)

    const updated = removeCondition(conditioned, 'frightened')

    expect(updated.conditions).toEqual(['prone'])
    expect(updated.conditionTimers).toEqual({ prone: 2 })
    expect(updated.conditionSources).toBeUndefined()
    expect(conditionRounds(updated, 'frightened')).toBeUndefined()
    expect(conditioned).toEqual(before)
  })

  it('leaves the combatant unchanged when the condition is absent', () => {
    const combatant = applyCondition(
      makeCombatant({ id: 'goblin', name: 'Гоблин' }),
      'prone',
      { rounds: 2 }
    )

    const updated = removeCondition(combatant, 'frightened')

    expect(updated.conditions).toEqual(['prone'])
    expect(updated.conditionTimers).toEqual({ prone: 2 })
  })

  it('cleans a stray timer and source even when the condition is not listed', () => {
    const combatant = makeCombatant({
      id: 'goblin',
      name: 'Гоблин',
      conditionTimers: { prone: 2 },
      conditionSources: { prone: 'earth-tremor' }
    })

    const updated = removeCondition(combatant, 'prone')

    expect(updated.conditions).toEqual([])
    expect(updated.conditionTimers).toBeUndefined()
    expect(updated.conditionSources).toBeUndefined()
  })

  it('rejects an empty condition id', () => {
    const combatant = makeCombatant({ id: 'goblin', name: 'Гоблин' })

    expect(() => removeCondition(combatant, '')).toThrow('непустое')
  })
})

describe('conditionRounds', () => {
  it('returns the remaining rounds or undefined', () => {
    const combatant = applyCondition(
      applyCondition(
        makeCombatant({ id: 'goblin', name: 'Гоблин' }),
        'frightened',
        { rounds: 2, sourceSpellId: 'fear' }
      ),
      'charmed'
    )

    expect(conditionRounds(combatant, 'frightened')).toBe(2)
    expect(conditionRounds(combatant, 'charmed')).toBeUndefined()
    expect(conditionRounds(combatant, 'unknown')).toBeUndefined()
  })
})

describe('tickRoundConditions', () => {
  it('decrements every timer by one round and keeps the conditions', () => {
    const goblin = applyCondition(
      applyCondition(makeCombatant({ id: 'goblin', name: 'Гоблин' }), 'frightened', {
        rounds: 3,
        sourceSpellId: 'fear'
      }),
      'poisoned',
      { rounds: 2 }
    )
    const combat = makeCombat([goblin])

    const next = tickRoundConditions(combat)
    const updated = combatantAt(next, 'goblin')

    expect(updated.conditions).toEqual(['frightened', 'poisoned'])
    expect(updated.conditionTimers).toEqual({ frightened: 2, poisoned: 1 })
    expect(updated.conditionSources).toEqual({ frightened: 'fear' })
  })

  it('expires a condition when its timer reaches zero and clears its source', () => {
    const goblin = applyCondition(
      applyCondition(makeCombatant({ id: 'goblin', name: 'Гоблин' }), 'frightened', {
        rounds: 1,
        sourceSpellId: 'fear'
      }),
      'poisoned',
      { rounds: 2 }
    )
    const combat = makeCombat([goblin])

    const next = tickRoundConditions(combat)
    const updated = combatantAt(next, 'goblin')

    expect(updated.conditions).toEqual(['poisoned'])
    expect(updated.conditionTimers).toEqual({ poisoned: 1 })
    expect(updated.conditionSources).toBeUndefined()

    const last = tickRoundConditions(next)
    const expired = combatantAt(last, 'goblin')

    expect(expired.conditions).toEqual([])
    expect(expired.conditionTimers).toBeUndefined()
    expect(expired.conditionSources).toBeUndefined()
  })

  it('removes a condition applied with zero rounds on the first tick', () => {
    const goblin = applyCondition(makeCombatant({ id: 'goblin', name: 'Гоблин' }), 'prone', {
      rounds: 0
    })
    const combat = makeCombat([goblin])

    expect(conditionRounds(goblin, 'prone')).toBe(0)

    const updated = combatantAt(tickRoundConditions(combat), 'goblin')

    expect(updated.conditions).toEqual([])
    expect(updated.conditionTimers).toBeUndefined()
  })

  it('leaves conditions without timers untouched', () => {
    const goblin = applyCondition(
      applyCondition(makeCombatant({ id: 'goblin', name: 'Гоблин' }), 'charmed'),
      'frightened',
      { rounds: 1, sourceSpellId: 'fear' }
    )
    const combat = makeCombat([goblin])

    const next = tickRoundConditions(combat)
    const updated = combatantAt(next, 'goblin')

    expect(updated.conditions).toEqual(['charmed'])
    expect(updated.conditionTimers).toBeUndefined()
    expect(updated.conditionSources).toBeUndefined()

    const later = combatantAt(tickRoundConditions(next), 'goblin')
    expect(later.conditions).toEqual(['charmed'])
  })

  it('ticks every combatant, not only the active one', () => {
    const active = applyCondition(
      makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player', isActive: true }),
      'blessed',
      { rounds: 2 }
    )
    const idle = applyCondition(makeCombatant({ id: 'goblin', name: 'Гоблин' }), 'prone', {
      rounds: 2
    })
    const combat = makeCombat([active, idle])

    const next = tickRoundConditions(combat)

    expect(conditionRounds(combatantAt(next, 'pc-liyel'), 'blessed')).toBe(1)
    expect(conditionRounds(combatantAt(next, 'goblin'), 'prone')).toBe(1)
  })

  it('returns a new state without mutating the input', () => {
    const goblin = applyCondition(makeCombatant({ id: 'goblin', name: 'Гоблин' }), 'prone', {
      rounds: 2,
      sourceSpellId: 'earth-tremor'
    })
    const ally = applyCondition(
      makeCombatant({ id: 'comp-kai', name: 'Кай', kind: 'companion' }),
      'blessed'
    )
    const combat = makeCombat([goblin, ally])
    const before = structuredClone(combat)

    const next = tickRoundConditions(combat)

    expect(combat).toEqual(before)
    expect(next).not.toBe(combat)
    expect(next.combatants).not.toBe(combat.combatants)
    expect(combatantAt(combat, 'goblin').conditionTimers).toEqual({ prone: 2 })
    expect(combatantAt(next, 'goblin').conditionTimers).toEqual({ prone: 1 })
  })
})

describe('removeConditionsBySource', () => {
  it('removes every condition applied by one spell across combatants', () => {
    const first = applyCondition(
      applyCondition(makeCombatant({ id: 'goblin-1', name: 'Гоблин-1' }), 'frightened', {
        rounds: 3,
        sourceSpellId: 'fear'
      }),
      'charmed',
      { rounds: 2, sourceSpellId: 'charm-person' }
    )
    const second = applyCondition(
      makeCombatant({ id: 'goblin-2', name: 'Гоблин-2' }),
      'frightened',
      { rounds: 3, sourceSpellId: 'fear' }
    )
    const ally = applyCondition(
      makeCombatant({ id: 'comp-kai', name: 'Кай', kind: 'companion' }),
      'prone'
    )
    const combat = makeCombat([first, second, ally])
    const before = structuredClone(combat)

    const next = removeConditionsBySource(combat, 'fear')

    expect(combatantAt(next, 'goblin-1').conditions).toEqual(['charmed'])
    expect(combatantAt(next, 'goblin-1').conditionTimers).toEqual({ charmed: 2 })
    expect(combatantAt(next, 'goblin-1').conditionSources).toEqual({
      charmed: 'charm-person'
    })
    expect(combatantAt(next, 'goblin-2').conditions).toEqual([])
    expect(combatantAt(next, 'goblin-2').conditionTimers).toBeUndefined()
    expect(combatantAt(next, 'goblin-2').conditionSources).toBeUndefined()
    expect(combatantAt(next, 'comp-kai').conditions).toEqual(['prone'])
    expect(combat).toEqual(before)
  })

  it('keeps the state intact when no condition comes from that spell', () => {
    const combat = makeCombat([
      applyCondition(makeCombatant({ id: 'goblin', name: 'Гоблин' }), 'prone', {
        rounds: 2,
        sourceSpellId: 'earth-tremor'
      })
    ])
    const before = structuredClone(combat)

    const next = removeConditionsBySource(combat, 'fear')

    expect(next).toEqual(combat)
    expect(combat).toEqual(before)
  })
})
