import type { Combatant, CombatState } from '../shared/contracts'
import { localizedName } from '../i18n/contentRu'

/**
 * Condition lifecycle for the D&D 5e 2014 vertical slice.
 *
 * `conditions` holds condition ids. `conditionTimers`, `conditionSources` and
 * `conditionCasterIds` are parallel dictionaries keyed by the same id: a
 * condition without a timer never expires on its own, a condition without a
 * source is not tied to a spell, and a condition without a caster is not tied
 * to a specific creature (charmed/dominated need the charmer). Condition ids
 * are opaque and stored verbatim. Every function is pure: the inputs are never
 * mutated and changed combatants or records are returned as fresh objects.
 */

export interface ConditionOptions {
  /** Remaining rounds. Zero is written as-is and expires on the next tick. */
  rounds?: number
  /** Spell that applied the condition, used to clean up concentration. */
  sourceSpellId?: string
  /** Creature that applied the condition (the charmer for charmed/dominated). */
  casterId?: string
}

const INCAPACITATING_CONDITIONS = new Set([
  'incapacitated',
  'stunned',
  'paralyzed',
  'petrified',
  'unconscious'
])

/** True when a condition prevents actions and concentration. */
export function hasIncapacitatingCondition(conditions: readonly string[]): boolean {
  return conditions.some((condition) => INCAPACITATING_CONDITIONS.has(condition))
}

/**
 * Adds a condition unless it is already present.
 *
 * A duplicate is never appended twice; passing `rounds` or `sourceSpellId`
 * refreshes the matching entry instead. Without options the existing timer
 * and source are left untouched.
 */
export function applyCondition(
  combatant: Combatant,
  condition: string,
  options: ConditionOptions = {}
): Combatant {
  const key = conditionKey(condition)
  const rounds = options.rounds
  if (rounds !== undefined && (!Number.isInteger(rounds) || rounds < 0)) {
    throw new Error('Длительность состояния должна быть целым числом не меньше 0.')
  }

  const source = options.sourceSpellId ?? ''
  const hasSource = source !== ''
  const casterId = options.casterId ?? ''
  const hasCaster = casterId !== ''
  const hasCondition = combatant.conditions.includes(key)
  const timerChanged =
    rounds !== undefined && combatant.conditionTimers?.[key] !== rounds
  const sourceChanged =
    hasSource && combatant.conditionSources?.[key] !== source
  const casterChanged =
    hasCaster && combatant.conditionCasterIds?.[key] !== casterId

  if (hasCondition && !timerChanged && !sourceChanged && !casterChanged) {
    return combatant
  }

  const next: Combatant = {
    ...combatant,
    conditions: hasCondition ? combatant.conditions : [...combatant.conditions, key]
  }
  if (rounds !== undefined) {
    next.conditionTimers = {
      ...combatant.conditionTimers,
      [key]: rounds
    }
  }
  if (hasSource) {
    next.conditionSources = {
      ...combatant.conditionSources,
      [key]: source
    }
  }
  if (hasCaster) {
    next.conditionCasterIds = {
      ...combatant.conditionCasterIds,
      [key]: casterId
    }
  }

  return next
}

/**
 * Removes a condition together with its timer and source entries. Unknown
 * conditions and already-clean dictionaries leave the combatant unchanged.
 */
export function removeCondition(combatant: Combatant, condition: string): Combatant {
  const key = conditionKey(condition)
  const hasCondition = combatant.conditions.includes(key)
  const timers = withoutKey(combatant.conditionTimers, key)
  const sources = withoutKey(combatant.conditionSources, key)
  const casters = withoutKey(combatant.conditionCasterIds, key)

  if (
    !hasCondition &&
    timers === combatant.conditionTimers &&
    sources === combatant.conditionSources &&
    casters === combatant.conditionCasterIds
  ) {
    return combatant
  }

  return withConditionDictionaries(
    {
      ...combatant,
      conditions: hasCondition
        ? combatant.conditions.filter((candidate) => candidate !== key)
        : combatant.conditions
    },
    timers,
    sources,
    casters
  )
}

/**
 * Removes every condition applied by one spell across the whole combat.
 * Conditions from other sources, untracked conditions, and timers keep their
 * place. The input state is never mutated.
 */
export function removeConditionsBySource(
  combat: CombatState,
  sourceSpellId: string
): CombatState {
  const combatants = combat.combatants.map((combatant) => {
    const sources = combatant.conditionSources
    if (sources === undefined) {
      return combatant
    }

    const governed = combatant.conditions.filter(
      (condition) => sources[condition] === sourceSpellId
    )
    return governed.reduce(
      (current, condition) => removeCondition(current, condition),
      combatant
    )
  })

  return {
    ...combat,
    combatants
  }
}

/**
 * Advances every condition timer by one round for every combatant.
 *
 * Timers that reach zero remove their condition, timer, and source. Conditions
 * without a timer survive indefinitely. Returns a new state and never mutates
 * the incoming one.
 */
export function tickRoundConditions(combat: CombatState): CombatState {
  const expiredLogs: string[] = []
  const combatants = combat.combatants.map((combatant) => {
    const result = tickCombatant(combatant)
    for (const condition of result.expired) {
      const label = localizedName('condition', condition, condition)
      expiredLogs.push(`Состояние «${label}» у ${combatant.name} заканчивается.`)
    }
    return result.combatant
  })

  return {
    ...combat,
    combatants,
    log: expiredLogs.length === 0 ? combat.log : [...combat.log, ...expiredLogs]
  }
}

/** Remaining rounds for a condition, or `undefined` when it has no timer. */
export function conditionRounds(
  combatant: Combatant,
  condition: string
): number | undefined {
  return combatant.conditionTimers?.[conditionKey(condition)]
}

interface CombatantTickResult {
  combatant: Combatant
  expired: string[]
}

function tickCombatant(combatant: Combatant): CombatantTickResult {
  const timers = combatant.conditionTimers
  if (timers === undefined || Object.keys(timers).length === 0) {
    return { combatant, expired: [] }
  }

  const nextTimers: Record<string, number> = {}
  const expired = new Set<string>()

  for (const [condition, rounds] of Object.entries(timers)) {
    const remaining = rounds - 1
    if (remaining > 0) {
      nextTimers[condition] = remaining
    } else {
      expired.add(condition)
    }
  }

  if (expired.size === 0) {
    return {
      combatant: withConditionDictionaries(
        combatant,
        nextTimers,
        combatant.conditionSources,
        combatant.conditionCasterIds
      ),
      expired: []
    }
  }

  const conditions = combatant.conditions.filter(
    (condition) => !expired.has(condition)
  )
  const sources = withoutKeys(combatant.conditionSources, expired)
  const casters = withoutKeys(combatant.conditionCasterIds, expired)

  return {
    combatant: withConditionDictionaries(
      {
        ...combatant,
        conditions
      },
      Object.keys(nextTimers).length === 0 ? undefined : nextTimers,
      sources,
      casters
    ),
    expired: [...expired].filter((condition) => combatant.conditions.includes(condition))
  }
}

function conditionKey(condition: string): string {
  if (condition.trim() === '') {
    throw new Error('Состояние должно иметь непустое название.')
  }
  return condition
}

/** Returns the same record when the key is absent, otherwise a fresh copy. */
function withoutKey<T>(
  record: Record<string, T> | undefined,
  key: string
): Record<string, T> | undefined {
  if (record === undefined || !Object.prototype.hasOwnProperty.call(record, key)) {
    return record
  }

  const next: Record<string, T> = { ...record }
  delete next[key]
  return Object.keys(next).length === 0 ? undefined : next
}

/** Returns `undefined` when every listed key was absent. */
function withoutKeys<T>(
  record: Record<string, T> | undefined,
  keys: ReadonlySet<string>
): Record<string, T> | undefined {
  if (record === undefined) {
    return undefined
  }

  let next: Record<string, T> | undefined
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) {
      continue
    }
    next ??= { ...record }
    delete next[key]
  }

  if (next === undefined) {
    return record
  }
  return Object.keys(next).length === 0 ? undefined : next
}

/**
 * Attaches the dictionaries, dropping empty ones so serialized combatants do
 * not grow `{}` placeholders. The caller owns the passed objects.
 */
function withConditionDictionaries(
  combatant: Combatant,
  timers: Record<string, number> | undefined,
  sources: Record<string, string> | undefined,
  casters: Record<string, string> | undefined
): Combatant {
  const next: Combatant = { ...combatant }

  if (timers === undefined) {
    delete next.conditionTimers
  } else {
    next.conditionTimers = timers
  }
  if (sources === undefined) {
    delete next.conditionSources
  } else {
    next.conditionSources = sources
  }
  if (casters === undefined) {
    delete next.conditionCasterIds
  } else {
    next.conditionCasterIds = casters
  }

  return next
}
