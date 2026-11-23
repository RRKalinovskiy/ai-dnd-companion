import type { Combatant, CombatState, DeathSaves } from '../shared/contracts'
import { rollDie, type Rng } from './rng'

/**
 * Simplified death saves for the Phase 8 demo (W8.1).
 *
 * Rules:
 * - a player character at 0 HP is dying and rolls one d20 at the start of each
 *   of its turns: 10+ is a success, 9 or less is a failure;
 * - three successes make the character stable (still unconscious at 0 HP);
 * - three failures kill the character (`dead` condition, terminal outcome);
 * - a natural 20 restores 1 HP, removes `unconscious` and clears the counters;
 * - a natural 1 adds two failures;
 * - damage dealt to a character already at 0 HP adds one failure, or two on a
 *   critical hit.
 *
 * Everything here is pure and deterministic: rolls use the injected seeded
 * `Rng`, no clock is read, and inputs are never mutated.
 */

export const DEATH_SAVE_SUCCESS_THRESHOLD = 10
export const DEATH_SAVE_LIMIT = 3

const D20_SIDES = 20
const UNCONSCIOUS = 'unconscious'
const DEAD = 'dead'

export interface DeathSaveResolution {
  combat: CombatState
  /** Natural d20 value, before any modifier (there is no modifier). */
  natural: number
  success: boolean
  /** Natural 20: 1 HP and consciousness. */
  revived: boolean
  /** Natural 1: two failures instead of one. */
  criticalFailure: boolean
  /** Three successes reached on this roll. */
  stable: boolean
  /** Three failures reached on this roll. */
  dead: boolean
}

/** Roll metadata plus the log lines to merge; `resolve` strips the log. */
type DeathSaveOutcome = Omit<DeathSaveResolution, 'combat'> & { log: string[] }

export function isDeadCombatant(combatant: Combatant): boolean {
  return combatant.conditions.includes(DEAD)
}

/** A player at 0 HP that can still be stabilized by successful saves. */
export function isDyingCombatant(combatant: Combatant): boolean {
  return (
    combatant.kind === 'player' &&
    combatant.hp.current <= 0 &&
    !isDeadCombatant(combatant) &&
    combatant.deathSaves?.stable !== true
  )
}

/** A player that reached three successes and no longer rolls saves. */
export function isStableCombatant(combatant: Combatant): boolean {
  return (
    combatant.kind === 'player' &&
    combatant.hp.current <= 0 &&
    !isDeadCombatant(combatant) &&
    combatant.deathSaves?.stable === true
  )
}

/** True while at least one player still has to roll a death save. */
export function hasPendingDeathSaves(combat: CombatState): boolean {
  return combat.deathSavesEnabled === true && combat.combatants.some(isDyingCombatant)
}

/**
 * A downed player can still be hit by an attack while death saves are on; the
 * hit adds failures instead of negative HP. Dead targets remain untouchable.
 */
export function isDeathSaveTarget(combat: CombatState, combatant: Combatant): boolean {
  return (
    combat.deathSavesEnabled === true &&
    combatant.kind === 'player' &&
    combatant.hp.current <= 0 &&
    !isDeadCombatant(combatant)
  )
}

/** Marks a player that just dropped to 0 HP as dying (fresh 0/0 counters). */
export function markDying(combatant: Combatant): Combatant {
  if (
    combatant.kind !== 'player' ||
    combatant.hp.current > 0 ||
    isDeadCombatant(combatant)
  ) {
    return combatant
  }

  return {
    ...combatant,
    deathSaves: { successes: 0, failures: 0, stable: false }
  }
}

/**
 * Removes pending save state once the character is no longer dying. Used by
 * healing and by the engine projection so a revived sheet never keeps stale
 * counters.
 */
export function clearDeathSaves(combatant: Combatant): Combatant {
  if (combatant.deathSaves === undefined) {
    return combatant
  }
  const next: Combatant = { ...combatant }
  delete next.deathSaves
  return next
}

/**
 * Applies damage failures to a character already at 0 HP. Returns the updated
 * combatant and whether this damage killed it. Callers own logging.
 */
export function applyDeathSaveDamage(
  combatant: Combatant,
  failures: number
): { combatant: Combatant; dead: boolean } {
  if (!Number.isInteger(failures) || failures < 1 || failures > 2) {
    throw new Error('Урон по лежащему добавляет один или два провала спасброска.')
  }
  if (combatant.kind !== 'player' || combatant.hp.current > 0 || isDeadCombatant(combatant)) {
    return { combatant, dead: isDeadCombatant(combatant) }
  }

  const current = normalizeCounters(combatant.deathSaves)
  const total = Math.min(DEATH_SAVE_LIMIT, current.failures + failures)
  if (total >= DEATH_SAVE_LIMIT) {
    return { combatant: kill(combatant, current.successes, total), dead: true }
  }

  return {
    combatant: {
      ...combatant,
      deathSaves: {
        successes: current.successes,
        failures: total,
        stable: false
      }
    },
    dead: false
  }
}

/**
 * One death saving throw at the start of a dying player's turn. The caller
 * makes the combatant active first; this function only resolves the roll.
 */
export function rollDeathSave(
  combat: CombatState,
  combatantId: string,
  rng: Rng = Math.random
): DeathSaveResolution {
  if (combat.status !== 'active') {
    throw new Error('Спасброски от смерти делаются только в активном бою.')
  }

  const target = combat.combatants.find((candidate) => candidate.id === combatantId)
  if (target === undefined) {
    throw new Error(`Участник боя не найден: ${combatantId}.`)
  }
  if (target.kind !== 'player') {
    throw new Error(`${target.name} не герой: спасброски от смерти не применяются.`)
  }
  if (target.hp.current > 0) {
    throw new Error(`${target.name} в сознании и не делает спасбросок от смерти.`)
  }
  if (isDeadCombatant(target)) {
    throw new Error(`${target.name} уже мёртв.`)
  }
  if (isStableCombatant(target)) {
    throw new Error(`${target.name} стабилен и не делает спасбросок от смерти.`)
  }

  const natural = rollDie(D20_SIDES, rng)
  const log = [...combat.log]

  if (natural === 20) {
    const revived: Combatant = {
      ...clearDeathSaves(target),
      hp: { ...target.hp, current: 1 },
      conditions: target.conditions.filter(
        (condition) => condition !== UNCONSCIOUS && condition !== DEAD
      )
    }
    log.push(
      `Спасбросок от смерти (${target.name}): 20 — герой приходит в сознание с 1 HP.`
    )
    return resolve(combat, revived, {
      natural,
      success: true,
      revived: true,
      criticalFailure: false,
      stable: false,
      dead: false,
      log
    })
  }

  const current = normalizeCounters(target.deathSaves)

  if (natural === 1) {
    const failures = Math.min(DEATH_SAVE_LIMIT, current.failures + 2)
    log.push(
      `Спасбросок от смерти (${target.name}): 1 — два провала (${failures}/${DEATH_SAVE_LIMIT}).`
    )
    return resolveFailure(combat, target, current, failures, {
      natural,
      success: false,
      revived: false,
      criticalFailure: true,
      stable: false,
      dead: failures >= DEATH_SAVE_LIMIT,
      log
    })
  }

  if (natural >= DEATH_SAVE_SUCCESS_THRESHOLD) {
    const successes = Math.min(DEATH_SAVE_LIMIT, current.successes + 1)
    if (successes >= DEATH_SAVE_LIMIT) {
      const stable: Combatant = {
        ...target,
        conditions: target.conditions.includes(UNCONSCIOUS)
          ? [...target.conditions]
          : [...target.conditions, UNCONSCIOUS],
        deathSaves: { successes: 0, failures: 0, stable: true }
      }
      log.push(
        `Спасбросок от смерти (${target.name}): ${natural} — успех, герой стабилен (0 HP).`
      )
      return resolve(combat, stable, {
        natural,
        success: true,
        revived: false,
        criticalFailure: false,
        stable: true,
        dead: false,
        log
      })
    }

    log.push(
      `Спасбросок от смерти (${target.name}): ${natural} — успех (${successes}/${DEATH_SAVE_LIMIT}).`
    )
    return resolve(
      combat,
      withCounters(target, successes, current.failures, false),
      {
        natural,
        success: true,
        revived: false,
        criticalFailure: false,
        stable: false,
        dead: false,
        log
      }
    )
  }

  const failures = Math.min(DEATH_SAVE_LIMIT, current.failures + 1)
  log.push(
    `Спасбросок от смерти (${target.name}): ${natural} — провал (${failures}/${DEATH_SAVE_LIMIT}).`
  )
  return resolveFailure(combat, target, current, failures, {
    natural,
    success: false,
    revived: false,
    criticalFailure: false,
    stable: false,
    dead: failures >= DEATH_SAVE_LIMIT,
    log
  })
}

/**
 * Explicit stabilization (for example a future Medicine action): clears the
 * counters and leaves the character unconscious at 0 HP.
 */
export function stabilizeCombatant(combat: CombatState, combatantId: string): CombatState {
  const target = combat.combatants.find((candidate) => candidate.id === combatantId)
  if (target === undefined) {
    throw new Error(`Участник боя не найден: ${combatantId}.`)
  }
  if (target.kind !== 'player' || target.hp.current > 0 || isDeadCombatant(target)) {
    throw new Error('Стабилизировать можно только живого героя с 0 HP.')
  }

  const stable: Combatant = {
    ...target,
    conditions: target.conditions.includes(UNCONSCIOUS)
      ? [...target.conditions]
      : [...target.conditions, UNCONSCIOUS],
    deathSaves: { successes: 0, failures: 0, stable: true }
  }
  return replaceCombatant(combat, stable, [
    ...combat.log,
    `${target.name} стабилизирован: счётчики спасбросков сброшены.`
  ])
}

/** Clears counters on every combatant that is above 0 HP. */
export function normalizeDeathSaves(combat: CombatState): CombatState {
  let changed = false
  const combatants = combat.combatants.map((combatant) => {
    if (combatant.hp.current > 0 && combatant.deathSaves !== undefined) {
      changed = true
      return clearDeathSaves(combatant)
    }
    return combatant
  })
  return changed ? { ...combat, combatants } : combat
}

/** Removes pending counters when a fight is explicitly cancelled. */
export function clearPendingDeathSaves(combat: CombatState): CombatState {
  if (!combat.deathSavesEnabled) {
    return combat
  }
  let changed = false
  const combatants = combat.combatants.map((combatant) => {
    if (combatant.deathSaves === undefined) {
      return combatant
    }
    changed = true
    return clearDeathSaves(combatant)
  })
  return changed ? { ...combat, combatants } : combat
}

function resolveFailure(
  combat: CombatState,
  target: Combatant,
  current: DeathSaves,
  failures: number,
  result: DeathSaveOutcome
): DeathSaveResolution {
  if (failures >= DEATH_SAVE_LIMIT) {
    return resolve(combat, kill(target, current.successes, failures), result)
  }
  return resolve(
    combat,
    withCounters(target, current.successes, failures, false),
    result
  )
}

function resolve(
  combat: CombatState,
  combatant: Combatant,
  result: DeathSaveOutcome
): DeathSaveResolution {
  const { log, ...metadata } = result
  return {
    combat: replaceCombatant(combat, combatant, log),
    ...metadata
  }
}

function withCounters(
  combatant: Combatant,
  successes: number,
  failures: number,
  stable: boolean
): Combatant {
  return {
    ...combatant,
    deathSaves: { successes, failures, stable }
  }
}

function kill(combatant: Combatant, successes: number, failures: number): Combatant {
  return {
    ...combatant,
    conditions: [
      ...combatant.conditions.filter((condition) => condition !== UNCONSCIOUS),
      DEAD
    ],
    isActive: false,
    deathSaves: {
      successes,
      failures: Math.min(DEATH_SAVE_LIMIT, failures),
      stable: false
    }
  }
}

function normalizeCounters(value: DeathSaves | undefined): DeathSaves {
  return {
    successes: value?.successes ?? 0,
    failures: value?.failures ?? 0,
    stable: value?.stable ?? false
  }
}

function replaceCombatant(
  combat: CombatState,
  combatant: Combatant,
  log: string[]
): CombatState {
  return {
    ...combat,
    combatants: combat.combatants.map((candidate) =>
      candidate.id === combatant.id ? combatant : candidate
    ),
    log
  }
}
