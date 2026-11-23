import type { DiceMode, DiceRollRequest, DiceRollResult } from '../shared/contracts'
import { rollDie, type Rng } from './rng'

/** A validated dice expression: `count` dice with `sides` faces plus a flat modifier. */
export interface ParsedDiceExpression {
  count: number
  sides: number
  modifier: number
}

export interface ParsedDiceTerm {
  count: number
  sides: number
}

export interface ParsedDiceTerms {
  terms: ParsedDiceTerm[]
  modifier: number
}

const EXPRESSION_PATTERN = /^\s*(\d*)\s*[dD]\s*(\d+)\s*(?:([+-])\s*(\d+)\s*)?$/
const DEFAULT_DIE_COUNT = 1
const MAX_DIE_COUNT = 1000
const MAX_DIE_SIDES = 1000

/**
 * Parses expressions such as `1d20+5`, `2d6+3`, `d20`, or `4d6-1`.
 * Whitespace between tokens is allowed. Throws on malformed input.
 */
/**
 * Parses a mixed expression such as `1d2+3d6+2` or `2d6+1d8-1`.
 * Dice terms are joined by `+`; the final flat modifier may be `+N`/`-N`.
 */
export function parseDiceTerms(expression: string): ParsedDiceTerms {
  const trimmed = expression.trim()
  if (trimmed.length === 0) {
    throw new Error(`Invalid dice expression: "${expression}"`)
  }

  const modifierMatch = /([+-])\s*(\d+)\s*$/.exec(trimmed)
  const body = modifierMatch === null ? trimmed : trimmed.slice(0, modifierMatch.index)
  const modifier = modifierMatch === null ? 0 : Number.parseInt(`${modifierMatch[1]}${modifierMatch[2]}`, 10)
  if (!Number.isSafeInteger(modifier)) {
    throw new RangeError(`Dice modifier must be a safe integer, received: ${modifier}`)
  }

  const terms: ParsedDiceTerm[] = []
  for (const part of body.split('+')) {
    const match = /^\s*(\d*)\s*[dD]\s*(\d+)\s*$/.exec(part)
    if (match === null) {
      throw new Error(`Invalid dice expression: "${expression}"`)
    }
    const count = match[1] === '' ? DEFAULT_DIE_COUNT : Number.parseInt(match[1] ?? '', 10)
    const sides = Number.parseInt(match[2] ?? '', 10)
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_DIE_COUNT) {
      throw new RangeError(`Dice count must be between 1 and ${MAX_DIE_COUNT}, received: ${count}`)
    }
    if (!Number.isSafeInteger(sides) || sides < 1 || sides > MAX_DIE_SIDES) {
      throw new RangeError(`Die sides must be between 1 and ${MAX_DIE_SIDES}, received: ${sides}`)
    }
    terms.push({ count, sides })
  }

  if (terms.length === 0) {
    throw new Error('Dice expression must contain at least one die')
  }

  return { terms, modifier }
}

export function parseDiceExpression(expression: string): ParsedDiceExpression {
  const match = EXPRESSION_PATTERN.exec(expression)
  if (match === null) {
    throw new Error(`Invalid dice expression: "${expression}"`)
  }

  const rawCount = match[1] ?? ''
  const rawSides = match[2] ?? ''
  const sign = match[3] ?? ''
  const rawModifier = match[4] ?? '0'

  const count = rawCount === '' ? DEFAULT_DIE_COUNT : Number.parseInt(rawCount, 10)
  const sides = Number.parseInt(rawSides, 10)
  const modifierValue = Number.parseInt(rawModifier, 10)
  const modifier = sign === '-' ? -modifierValue : modifierValue

  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_DIE_COUNT) {
    throw new RangeError(`Dice count must be between 1 and ${MAX_DIE_COUNT}, received: ${count}`)
  }
  if (!Number.isSafeInteger(sides) || sides < 1 || sides > MAX_DIE_SIDES) {
    throw new RangeError(`Die sides must be between 1 and ${MAX_DIE_SIDES}, received: ${sides}`)
  }
  if (!Number.isSafeInteger(modifier)) {
    throw new RangeError(`Dice modifier must be a safe integer, received: ${modifier}`)
  }

  return { count, sides, modifier }
}

interface CryptoLike {
  randomUUID?: () => string
}

let fallbackIdCounter = 0

/**
 * Uses the platform UUID generator when available and otherwise falls back to
 * a monotonic counter. No Node import is required.
 */
function defaultIdFactory(): string {
  const cryptoApi = (globalThis as unknown as { crypto?: CryptoLike }).crypto
  if (cryptoApi !== undefined && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID()
  }

  fallbackIdCounter += 1
  return `roll-${Date.now().toString(36)}-${fallbackIdCounter.toString(36)}`
}

/**
 * Rolls a parsed expression and returns a result shaped exactly like
 * `DiceRollResult` from the shared contract.
 *
 * Advantage/disadvantage applies only to a single d20 (attack rolls, saving
 * throws, ability checks): two d20 are rolled and one is kept. For every other
 * expression the mode is recorded in the result but has no mechanical effect,
 * so `2d6+3` still rolls exactly two dice in any mode.
 *
 * The request is never mutated. Pass a seeded `rng` for deterministic replay
 * and an `idFactory` for stable ids in tests or event sourcing.
 */
export function rollDice(
  request: DiceRollRequest,
  rng: Rng = Math.random,
  idFactory: () => string = defaultIdFactory
): DiceRollResult {
  const parsed = parseDiceTerms(request.expression)
  const mode: DiceMode = request.mode ?? 'normal'

  const rolls: DiceRollResult['rolls'] = []
  const kept: number[] = []

  const usesAdvantage =
    mode !== 'normal' &&
    parsed.terms.length === 1 &&
    parsed.terms[0]?.count === 1 &&
    parsed.terms[0]?.sides === 20

  if (usesAdvantage) {
    const first = rollDie(20, rng)
    const second = rollDie(20, rng)
    rolls.push({ sides: 20, value: first }, { sides: 20, value: second })
    kept.push(mode === 'advantage' ? Math.max(first, second) : Math.min(first, second))
  } else {
    for (const term of parsed.terms) {
      for (let index = 0; index < term.count; index += 1) {
        const value = rollDie(term.sides, rng)
        rolls.push({ sides: term.sides, value })
        kept.push(value)
      }
    }
  }

  const total = kept.reduce((sum, value) => sum + value, 0) + parsed.modifier

  const result: DiceRollResult = {
    id: idFactory(),
    expression: request.expression,
    mode,
    rolls,
    kept,
    modifier: parsed.modifier,
    total,
    timestamp: new Date().toISOString()
  }

  if (request.actorId !== undefined) {
    result.actorId = request.actorId
  }
  if (request.reason !== undefined) {
    result.reason = request.reason
  }

  return result
}

/**
 * Convenience helper for attack rolls, saving throws, and ability checks.
 * Returns the full `DiceRollResult`, so callers can read `.total`,
 * `isNatural20`, or `isNatural1`.
 */
export function rollD20(
  modifier = 0,
  mode: DiceMode = 'normal',
  rng: Rng = Math.random,
  idFactory: () => string = defaultIdFactory
): DiceRollResult {
  if (!Number.isInteger(modifier)) {
    throw new RangeError(`d20 modifier must be an integer, received: ${modifier}`)
  }

  const sign = modifier >= 0 ? '+' : ''
  return rollDice({ expression: `1d20${sign}${modifier}`, mode }, rng, idFactory)
}

/**
 * Returns the kept d20 value when the result represents exactly one kept d20,
 * or null when the result is not a single-d20 roll (for example `2d6` or `2d20`).
 */
export function keptD20Value(result: DiceRollResult): number | null {
  const hasRolls = result.rolls.length > 0
  const onlyD20 = result.rolls.every((roll) => roll.sides === 20)
  if (!hasRolls || !onlyD20 || result.kept.length !== 1) {
    return null
  }

  return result.kept[0] ?? null
}

/** True when the kept d20 shows 20 (a critical hit or automatic success). */
export function isNatural20(result: DiceRollResult): boolean {
  return keptD20Value(result) === 20
}

/** True when the kept d20 shows 1 (a critical miss or automatic failure). */
export function isNatural1(result: DiceRollResult): boolean {
  return keptD20Value(result) === 1
}
