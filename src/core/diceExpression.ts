/**
 * Canonical dice expression builder for the dice tray UI.
 *
 * This module is pure and platform-agnostic: it only validates and formats
 * user input into an expression string. Randomness and roll results stay in
 * `dice.ts`, so the UI can pass `buildDiceExpression(...)` to `rollDice`.
 */

/** A single group of identical dice, for example `2d6`. */
export interface DiceTerm {
  /** Number of dice in this group. Zero-count terms are dropped. */
  count: number
  /** Number of faces on each die. */
  sides: number
}

/** Dice presets offered by the UI, from d2 to d100. */
export const DICE_SIDES = [2, 4, 6, 8, 10, 12, 20, 100] as const
export type DiceSides = (typeof DICE_SIDES)[number]

/** Maximum number of dice in a single term, enforced per die type. */
export const MAX_DIE_COUNT = 100

/** Maximum number of faces, matching the limit accepted by the dice roller. */
export const MAX_DIE_SIDES = 1000

function assertTermCount(term: DiceTerm, index: number): void {
  if (term === null || typeof term !== 'object') {
    throw new TypeError(`Dice term at index ${index} must be an object`)
  }

  const count = term.count
  if (!Number.isInteger(count) || count < 0 || count > MAX_DIE_COUNT) {
    throw new RangeError(
      `Dice count at index ${index} must be an integer between 0 and ${MAX_DIE_COUNT}, received: ${count}`
    )
  }
}

function assertTermSides(sides: number, index: number): void {
  if (!Number.isInteger(sides) || sides < 1 || sides > MAX_DIE_SIDES) {
    throw new RangeError(
      `Die sides at index ${index} must be an integer between 1 and ${MAX_DIE_SIDES}, received: ${sides}`
    )
  }
}

/**
 * Drops zero-count terms and merges terms that use the same die type while
 * preserving the order in which each die type first appeared.
 *
 * A zero-count term is discarded before its `sides` value is validated, so an
 * empty draft row such as `{ count: 0, sides: 0 }` is allowed. The merged
 * count for one die type must still fit the `MAX_DIE_COUNT` limit.
 *
 * The input is never mutated and the returned terms are new objects.
 */
export function normalizeDiceTerms(terms: DiceTerm[]): DiceTerm[] {
  if (!Array.isArray(terms)) {
    throw new TypeError('Dice terms must be an array')
  }

  const countsBySides = new Map<number, number>()

  terms.forEach((term, index) => {
    assertTermCount(term, index)

    if (term.count === 0) {
      return
    }

    assertTermSides(term.sides, index)
    countsBySides.set(term.sides, (countsBySides.get(term.sides) ?? 0) + term.count)
  })

  const normalized: DiceTerm[] = []

  for (const [sides, count] of countsBySides) {
    if (count > MAX_DIE_COUNT) {
      throw new RangeError(
        `Combined dice count for d${sides} must not exceed ${MAX_DIE_COUNT}, received: ${count}`
      )
    }

    normalized.push({ count, sides })
  }

  return normalized
}

/**
 * Builds a canonical expression such as `1d20`, `1d2+3d6`, or `2d6+1d8-1`.
 *
 * Terms with count 0 are dropped and repeated die types are merged by
 * `normalizeDiceTerms`. A zero modifier is omitted; a negative modifier is
 * appended with its sign.
 *
 * @throws {RangeError} When a count, sides value, or modifier is not a valid
 * integer or is outside its allowed range.
 * @throws {Error} When no dice remain after dropping zero-count terms.
 */
export function buildDiceExpression(terms: DiceTerm[], modifier = 0): string {
  if (!Number.isSafeInteger(modifier)) {
    throw new RangeError(`Dice modifier must be a safe integer, received: ${modifier}`)
  }

  const normalized = normalizeDiceTerms(terms)
  if (normalized.length === 0) {
    throw new Error('Dice expression must contain at least one die')
  }

  const dice = normalized.map((term) => `${term.count}d${term.sides}`).join('+')

  if (modifier === 0) {
    return dice
  }

  return modifier > 0 ? `${dice}+${modifier}` : `${dice}${modifier}`
}
