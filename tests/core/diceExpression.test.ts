import { describe, expect, it } from 'vitest'
import type { DiceTerm } from '../../src/core/diceExpression'
import {
  DICE_SIDES,
  MAX_DIE_COUNT,
  MAX_DIE_SIDES,
  buildDiceExpression,
  normalizeDiceTerms
} from '../../src/core/diceExpression'
import { parseDiceExpression, rollDice } from '../../src/core/dice'

/** Returns the given values in order, then keeps returning 0. */
function sequenceRng(values: number[]): () => number {
  let index = 0
  return () => {
    const value = values[index] ?? 0
    index += 1
    return value
  }
}

describe('buildDiceExpression', () => {
  it('builds a single term with an explicit count', () => {
    expect(buildDiceExpression([{ count: 1, sides: 20 }])).toBe('1d20')
    expect(buildDiceExpression([{ count: 4, sides: 6 }])).toBe('4d6')
  })

  it('builds mixed terms', () => {
    expect(
      buildDiceExpression([
        { count: 1, sides: 2 },
        { count: 3, sides: 6 }
      ])
    ).toBe('1d2+3d6')

    expect(
      buildDiceExpression(
        [
          { count: 2, sides: 6 },
          { count: 1, sides: 8 }
        ],
        -1
      )
    ).toBe('2d6+1d8-1')
  })

  it.each(DICE_SIDES)('supports the d%s preset', (sides) => {
    expect(buildDiceExpression([{ count: 1, sides }])).toBe(`1d${sides}`)
  })

  it('keeps the order in which die types first appear', () => {
    expect(
      buildDiceExpression([
        { count: 1, sides: 8 },
        { count: 2, sides: 6 }
      ])
    ).toBe('1d8+2d6')
  })

  it('omits a zero modifier', () => {
    expect(buildDiceExpression([{ count: 2, sides: 6 }])).toBe('2d6')
    expect(buildDiceExpression([{ count: 2, sides: 6 }], 0)).toBe('2d6')
  })

  it('adds positive and negative modifiers', () => {
    expect(buildDiceExpression([{ count: 1, sides: 20 }], 5)).toBe('1d20+5')
    expect(buildDiceExpression([{ count: 1, sides: 20 }], -3)).toBe('1d20-3')
  })

  it('drops zero-count terms', () => {
    expect(
      buildDiceExpression([
        { count: 0, sides: 20 },
        { count: 2, sides: 6 }
      ])
    ).toBe('2d6')
  })

  it('merges terms with the same sides and sums their counts', () => {
    expect(
      buildDiceExpression([
        { count: 1, sides: 6 },
        { count: 1, sides: 20 },
        { count: 2, sides: 6 }
      ])
    ).toBe('3d6+1d20')
  })

  it('deep-merges terms supplied more than once', () => {
    expect(
      buildDiceExpression([
        { count: 0, sides: 20 },
        { count: 100, sides: 6 },
        { count: 0, sides: 8 }
      ])
    ).toBe('100d6')
  })

  it('does not mutate its input', () => {
    const terms: DiceTerm[] = [
      { count: 1, sides: 6 },
      { count: 2, sides: 20 }
    ]

    buildDiceExpression(terms, 4)

    expect(terms).toEqual([
      { count: 1, sides: 6 },
      { count: 2, sides: 20 }
    ])
  })

  it('throws when no dice remain', () => {
    expect(() => buildDiceExpression([])).toThrow(/at least one die/)
    expect(() => buildDiceExpression([{ count: 0, sides: 20 }])).toThrow(/at least one die/)
    expect(() => buildDiceExpression([{ count: 0, sides: 20 }], 3)).toThrow(/at least one die/)
  })

  it('throws when merged terms exceed the dice count limit', () => {
    expect(() =>
      buildDiceExpression([
        { count: 60, sides: 6 },
        { count: 41, sides: 6 }
      ])
    ).toThrow(RangeError)

    expect(
      buildDiceExpression([
        { count: 60, sides: 6 },
        { count: 40, sides: 6 }
      ])
    ).toBe('100d6')
  })

  it('accepts the maximum count and sides', () => {
    expect(
      buildDiceExpression([{ count: MAX_DIE_COUNT, sides: MAX_DIE_SIDES }], -3)
    ).toBe('100d1000-3')
  })
})

describe('normalizeDiceTerms', () => {
  it('returns an empty array for no terms', () => {
    expect(normalizeDiceTerms([])).toEqual([])
  })

  it('drops zero-count terms and keeps the remaining order', () => {
    expect(
      normalizeDiceTerms([
        { count: 0, sides: 20 },
        { count: 2, sides: 8 },
        { count: 1, sides: 6 }
      ])
    ).toEqual([
      { count: 2, sides: 8 },
      { count: 1, sides: 6 }
    ])
  })

  it('allows an empty draft row with no die selected', () => {
    expect(normalizeDiceTerms([{ count: 0, sides: 0 }])).toEqual([])
  })

  it('sums terms that share sides', () => {
    expect(
      normalizeDiceTerms([
        { count: 2, sides: 6 },
        { count: 1, sides: 6 }
      ])
    ).toEqual([{ count: 3, sides: 6 }])
  })

  it('keeps different sides as separate terms', () => {
    expect(
      normalizeDiceTerms([
        { count: 1, sides: 8 },
        { count: 1, sides: 6 }
      ])
    ).toEqual([
      { count: 1, sides: 8 },
      { count: 1, sides: 6 }
    ])
  })

  it('does not mutate the input and returns new objects', () => {
    const terms: DiceTerm[] = [
      { count: 1, sides: 6 },
      { count: 2, sides: 6 }
    ]

    const normalized = normalizeDiceTerms(terms)

    expect(normalized).toEqual([{ count: 3, sides: 6 }])
    expect(normalized).not.toBe(terms)
    expect(normalized[0]).not.toBe(terms[0])
    expect(terms).toEqual([
      { count: 1, sides: 6 },
      { count: 2, sides: 6 }
    ])
  })
})

describe('dice expression validation', () => {
  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, MAX_DIE_COUNT + 1])(
    'rejects an invalid term count %s',
    (count) => {
      expect(() => normalizeDiceTerms([{ count, sides: 6 }])).toThrow(RangeError)
      expect(() => buildDiceExpression([{ count, sides: 6 }])).toThrow(RangeError)
    }
  )

  it.each([0, -4, 6.5, Number.NaN, MAX_DIE_SIDES + 1])(
    'rejects invalid sides %s',
    (sides) => {
      expect(() => normalizeDiceTerms([{ count: 1, sides }])).toThrow(RangeError)
      expect(() => buildDiceExpression([{ count: 1, sides }])).toThrow(RangeError)
    }
  )

  it.each([1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects an invalid modifier %s',
    (modifier) => {
      expect(() => buildDiceExpression([{ count: 1, sides: 20 }], modifier)).toThrow(RangeError)
    }
  )

  it('rejects malformed terms', () => {
    expect(() => normalizeDiceTerms([null as unknown as DiceTerm])).toThrow(TypeError)
    expect(() =>
      buildDiceExpression([undefined as unknown as DiceTerm])
    ).toThrow(TypeError)
    expect(() => normalizeDiceTerms(null as unknown as DiceTerm[])).toThrow(TypeError)
  })
})

describe('rollDice integration', () => {
  it('produces a single-term expression that the core roller accepts', () => {
    const expression = buildDiceExpression([{ count: 2, sides: 6 }], 3)

    const result = rollDice(
      { expression, mode: 'normal' },
      sequenceRng([0, 0.5]),
      () => 'roll-expression-1'
    )

    expect(result.expression).toBe('2d6+3')
    expect(result.total).toBe(8)
    expect(result.modifier).toBe(3)
  })

  it('round-trips a single term through the existing parser', () => {
    const expression = buildDiceExpression([{ count: 3, sides: 8 }], -2)

    expect(parseDiceExpression(expression)).toEqual({ count: 3, sides: 8, modifier: -2 })
  })
})
