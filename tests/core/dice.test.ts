import { describe, expect, it } from 'vitest'
import type { DiceRollRequest } from '../../src/shared/contracts'
import {
  isNatural1,
  isNatural20,
  keptD20Value,
  parseDiceExpression,
  parseDiceTerms,
  rollD20,
  rollDice
} from '../../src/core/dice'
import { createSeededRng, rollDie } from '../../src/core/rng'

/** Returns the given values in order, then keeps returning 0. */
function sequenceRng(values: number[]): () => number {
  let index = 0
  return () => {
    const value = values[index] ?? 0
    index += 1
    return value
  }
}

describe('createSeededRng', () => {
  it('is deterministic for the same seed', () => {
    const first = createSeededRng(12345)
    const second = createSeededRng(12345)

    const firstSequence = Array.from({ length: 100 }, () => first())
    const secondSequence = Array.from({ length: 100 }, () => second())

    expect(firstSequence).toEqual(secondSequence)
  })

  it('produces values in [0, 1)', () => {
    const rng = createSeededRng(42)
    const sequence = Array.from({ length: 500 }, () => rng())

    for (const value of sequence) {
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThan(1)
    }
  })

  it('produces a different sequence for a different seed', () => {
    const first = createSeededRng(1)
    const second = createSeededRng(2)

    const firstSequence = Array.from({ length: 20 }, () => first())
    const secondSequence = Array.from({ length: 20 }, () => second())

    expect(firstSequence).not.toEqual(secondSequence)
  })

  it('normalizes negative and large seeds to uint32 deterministically', () => {
    const negative = createSeededRng(-1)
    const wrapped = createSeededRng(0xffffffff)

    expect(Array.from({ length: 10 }, () => negative())).toEqual(
      Array.from({ length: 10 }, () => wrapped())
    )
  })
})

describe('rollDie', () => {
  it.each([4, 6, 20, 100])('returns values inside 1..%i', (sides) => {
    expect(rollDie(sides, () => 0)).toBe(1)
    expect(rollDie(sides, () => 0.999999)).toBe(sides)
  })

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects invalid side count %s',
    (sides) => {
      expect(() => rollDie(sides, () => 0.5)).toThrow(RangeError)
    }
  )
})

describe('parseDiceExpression', () => {
  it('parses standard expressions', () => {
    expect(parseDiceExpression('1d20+5')).toEqual({ count: 1, sides: 20, modifier: 5 })
    expect(parseDiceExpression('2d6+3')).toEqual({ count: 2, sides: 6, modifier: 3 })
    expect(parseDiceExpression('4d6-1')).toEqual({ count: 4, sides: 6, modifier: -1 })
  })

  it('defaults the count to one', () => {
    expect(parseDiceExpression('d20')).toEqual({ count: 1, sides: 20, modifier: 0 })
    expect(parseDiceExpression('D100')).toEqual({ count: 1, sides: 100, modifier: 0 })
  })

  it('allows whitespace between tokens', () => {
    expect(parseDiceExpression('  2 d 8 + 2 ')).toEqual({ count: 2, sides: 8, modifier: 2 })
    expect(parseDiceExpression('1 d 20 - 3')).toEqual({ count: 1, sides: 20, modifier: -3 })
  })

  it.each([
    '',
    '20',
    'd',
    '1d',
    '0d6',
    '1d0',
    '1d20+',
    '1d20++5',
    '1d20 5',
    '1d20+2.5',
    '1d20x2'
  ])('rejects malformed expression %j', (expression) => {
    expect(() => parseDiceExpression(expression)).toThrow()
  })
})

describe('rollDice', () => {
  it('rolls a normal expression and follows the shared result contract', () => {
    const request: DiceRollRequest = {
      expression: '2d6+3',
      mode: 'normal',
      actorId: 'pc-1',
      reason: 'damage'
    }

    const result = rollDice(request, sequenceRng([0, 0.5]), () => 'roll-1')

    expect(result).toEqual({
      id: 'roll-1',
      expression: '2d6+3',
      mode: 'normal',
      rolls: [
        { sides: 6, value: 1 },
        { sides: 6, value: 4 }
      ],
      kept: [1, 4],
      modifier: 3,
      total: 8,
      timestamp: result.timestamp,
      actorId: 'pc-1',
      reason: 'damage'
    })
    expect(new Date(result.timestamp).toISOString()).toBe(result.timestamp)
  })

  it('keeps the higher d20 for advantage', () => {
    const result = rollDice(
      { expression: '1d20+5', mode: 'advantage' },
      sequenceRng([0.1, 0.9]),
      () => 'roll-2'
    )

    expect(result.rolls).toEqual([
      { sides: 20, value: 3 },
      { sides: 20, value: 19 }
    ])
    expect(result.kept).toEqual([19])
    expect(result.total).toBe(24)
    expect(result.mode).toBe('advantage')
    expect(keptD20Value(result)).toBe(19)
    expect(isNatural20(result)).toBe(false)
  })

  it('keeps the lower d20 for disadvantage', () => {
    const result = rollDice(
      { expression: '1d20+5', mode: 'disadvantage' },
      sequenceRng([0.1, 0.9]),
      () => 'roll-3'
    )

    expect(result.rolls).toEqual([
      { sides: 20, value: 3 },
      { sides: 20, value: 19 }
    ])
    expect(result.kept).toEqual([3])
    expect(result.total).toBe(8)
    expect(result.mode).toBe('disadvantage')
  })

  it('handles tied d20 rolls', () => {
    const advantage = rollDice(
      { expression: '1d20', mode: 'advantage' },
      sequenceRng([0.5, 0.5]),
      () => 'roll-4'
    )
    const disadvantage = rollDice(
      { expression: '1d20', mode: 'disadvantage' },
      sequenceRng([0.5, 0.5]),
      () => 'roll-5'
    )

    expect(advantage.kept).toEqual([11])
    expect(disadvantage.kept).toEqual([11])
  })

  it('ignores advantage and disadvantage for non-d20 expressions', () => {
    const result = rollDice(
      { expression: '2d6+3', mode: 'advantage' },
      sequenceRng([0, 0]),
      () => 'roll-6'
    )

    expect(result.mode).toBe('advantage')
    expect(result.rolls).toHaveLength(2)
    expect(result.kept).toEqual([1, 1])
    expect(result.total).toBe(5)
  })

  it('ignores advantage and disadvantage for multiple d20 dice', () => {
    const result = rollDice(
      { expression: '2d20', mode: 'advantage' },
      sequenceRng([0, 0]),
      () => 'roll-7'
    )

    expect(result.rolls).toHaveLength(2)
    expect(result.kept).toEqual([1, 1])
    expect(keptD20Value(result)).toBeNull()
    expect(isNatural20(result)).toBe(false)
  })

  it('does not mutate the request', () => {
    const request = Object.freeze<DiceRollRequest>({
      expression: '1d20+2',
      mode: 'normal',
      actorId: 'pc-1'
    })

    const result = rollDice(request, sequenceRng([0.95]), () => 'roll-8')

    expect(request).toEqual({ expression: '1d20+2', mode: 'normal', actorId: 'pc-1' })
    expect(result.total).toBe(22)
  })

  it('uses the injected id factory and generates unique ids by default', () => {
    const injected = rollDice(
      { expression: '1d4', mode: 'normal' },
      sequenceRng([0]),
      () => 'custom-id'
    )
    const first = rollDice({ expression: '1d4', mode: 'normal' }, sequenceRng([0]))
    const second = rollDice({ expression: '1d4', mode: 'normal' }, sequenceRng([0]))

    expect(injected.id).toBe('custom-id')
    expect(first.id.length).toBeGreaterThan(0)
    expect(first.id).not.toBe(second.id)
  })
})

describe('mixed dice expressions', () => {
  it('parses multiple dice terms and a final modifier', () => {
    expect(parseDiceTerms('1d2 + 3d6 + 2')).toEqual({
      terms: [
        { count: 1, sides: 2 },
        { count: 3, sides: 6 }
      ],
      modifier: 2
    })

    expect(parseDiceTerms('2d6+1d8-1')).toEqual({
      terms: [
        { count: 2, sides: 6 },
        { count: 1, sides: 8 }
      ],
      modifier: -1
    })
  })

  it('rolls all mixed terms and sums them', () => {
    const result = rollDice(
      { expression: '1d2+3d6+2', mode: 'normal' },
      sequenceRng([0.5, 0, 0, 0])
    )

    expect(result.rolls.map((roll) => roll.sides)).toEqual([2, 6, 6, 6])
    expect(result.kept).toEqual([2, 1, 1, 1])
    expect(result.modifier).toBe(2)
    expect(result.total).toBe(7)
  })

  it('keeps advantage only for a single d20 term', () => {
    const result = rollDice(
      { expression: '1d20+1d4', mode: 'advantage' },
      sequenceRng([0, 0.5, 0])
    )

    expect(result.rolls).toHaveLength(2)
    expect(result.kept).toEqual([1, 3])
    expect(keptD20Value(result)).toBeNull()
  })
})

describe('natural 20 and natural 1 helpers', () => {
  it('detects a natural 20 on the kept advantage die', () => {
    const result = rollDice(
      { expression: '1d20+5', mode: 'advantage' },
      sequenceRng([0, 0.999]),
      () => 'roll-9'
    )

    expect(result.kept).toEqual([20])
    expect(keptD20Value(result)).toBe(20)
    expect(isNatural20(result)).toBe(true)
    expect(isNatural1(result)).toBe(false)
  })

  it('detects a natural 1 on the kept disadvantage die', () => {
    const result = rollDice(
      { expression: '1d20+5', mode: 'disadvantage' },
      sequenceRng([0, 0.999]),
      () => 'roll-10'
    )

    expect(result.kept).toEqual([1])
    expect(isNatural1(result)).toBe(true)
    expect(isNatural20(result)).toBe(false)
  })

  it('returns null for results that are not a single d20', () => {
    const damage = rollDice(
      { expression: '2d6', mode: 'normal' },
      sequenceRng([0, 0]),
      () => 'roll-11'
    )

    expect(keptD20Value(damage)).toBeNull()
    expect(isNatural20(damage)).toBe(false)
    expect(isNatural1(damage)).toBe(false)
  })
})

describe('rollD20', () => {
  it('builds a positive modifier expression', () => {
    const result = rollD20(7, 'normal', sequenceRng([0.5]), () => 'attack-1')

    expect(result.expression).toBe('1d20+7')
    expect(result.total).toBe(18)
  })

  it('builds a negative modifier expression', () => {
    const result = rollD20(-2, 'normal', sequenceRng([0]), () => 'attack-2')

    expect(result.expression).toBe('1d20-2')
    expect(result.total).toBe(-1)
  })

  it('passes the mode through', () => {
    const result = rollD20(0, 'advantage', sequenceRng([0.1, 0.9]), () => 'attack-3')

    expect(result.mode).toBe('advantage')
    expect(result.rolls).toHaveLength(2)
    expect(result.kept).toEqual([19])
  })

  it('rejects a non-integer modifier', () => {
    expect(() => rollD20(1.5, 'normal', sequenceRng([0.5]))).toThrow(RangeError)
  })
})
