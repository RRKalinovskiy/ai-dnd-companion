import type { Combatant, CombatState, DiceMode, HitPoints } from '../shared/contracts'
import { formatModifier } from './abilities'
import { createCombatId } from './combatId'
import {
  removeCondition,
  removeConditionsBySource,
  tickRoundConditions
} from './conditions'
import { checkConcentration } from './concentration'
import {
  isNatural1,
  isNatural20,
  keptD20Value,
  parseDiceExpression,
  rollD20,
  rollDice
} from './dice'
import {
  applyDeathSaveDamage,
  clearPendingDeathSaves,
  isDeadCombatant,
  isDeathSaveTarget,
  isDyingCombatant,
  markDying
} from './deathSaves'
import { emptyEconomy, resetEconomy } from './economy'
import { rollDie, type Rng } from './rng'

/**
 * Combat rules for the D&D 5e 2014 vertical slice.
 *
 * Everything here is pure: input states are never mutated, every roll goes
 * through the seeded `Rng` from `./rng`, and the returned state is a new object.
 * The module has no Electron, React, SQLite, or network imports.
 */

/**
 * A combatant seed may carry two pieces of information that the shared
 * `Combatant` contract does not store: the initiative bonus and the Dexterity
 * score used as a tie-breaker. They are optional so plain `Combatant` values
 * can still be passed to `startCombat`.
 */
export type CombatantSeed = Combatant & {
  initiativeBonus?: number
  dexterity?: number
}

export interface StartCombatInput {
  encounterId: string
  /** Optional per-instance id; production callers omit it. */
  combatId?: string
  combatants: CombatantSeed[]
}

export interface ResolveAttackInput {
  combat: CombatState
  actorId: string
  targetId: string
  attackBonus: number
  damageExpression: string
  mode?: DiceMode
  /** CON save bonus used when the target is concentrating and takes damage. */
  targetConcentrationSaveBonus?: number
  rng?: Rng
}

export interface AttackRollResult {
  /** The natural d20 value, before the attack bonus. */
  natural: number
  /** d20 + attackBonus. */
  total: number
  attackBonus: number
  targetAc: number
}

export interface AttackResolution {
  combat: CombatState
  hit: boolean
  critical: boolean
  roll: AttackRollResult
  /** Damage rolled before temporary HP absorption. Zero on a miss. */
  damage: number
}

const D20_SIDES = 20

/** True while the combatant has at least 1 current hit point. */
export function isAlive(combatant: Combatant): boolean {
  return combatant.hp.current > 0
}

/**
 * Rolls initiative for every combatant, sorts the order (highest first, then
 * Dexterity, then name), and starts round 1.
 */
export function startCombat(input: StartCombatInput, rng: Rng = Math.random): CombatState {
  const encounterId = input.encounterId.trim()
  if (encounterId === '') {
    throw new Error('Не указан идентификатор столкновения.')
  }
  if (input.combatId !== undefined && input.combatId.trim() === '') {
    throw new Error('Идентификатор боя не может быть пустым.')
  }
  if (input.combatants.length === 0) {
    throw new Error('Для начала боя нужен хотя бы один участник.')
  }

  const seenIds = new Set<string>()
  for (const seed of input.combatants) {
    if (seed.id.trim() === '') {
      throw new Error('У каждого участника боя должен быть идентификатор.')
    }
    if (seenIds.has(seed.id)) {
      throw new Error(`Повторяющийся идентификатор участника боя: ${seed.id}.`)
    }
    seenIds.add(seed.id)

    const bonus = seed.initiativeBonus ?? 0
    if (!Number.isInteger(bonus)) {
      throw new Error(`Бонус инициативы ${seed.name} должен быть целым числом.`)
    }
  }

  if (!input.combatants.some(isAlive)) {
    throw new Error('Нельзя начать бой: все участники уже повержены.')
  }

  const rolled = input.combatants.map((seed): Combatant => {
    const initiative = rollDie(D20_SIDES, rng) + (seed.initiativeBonus ?? 0)
    const combatant: Combatant = {
      id: seed.id,
      name: seed.name,
      kind: seed.kind,
      hp: copyHitPoints(seed.hp),
      ac: seed.ac,
      initiative,
      conditions: [...seed.conditions],
      isActive: false,
      economy: emptyEconomy(),
      ...(seed.conditionTimers === undefined
        ? {}
        : { conditionTimers: { ...seed.conditionTimers } }),
      ...(seed.conditionSources === undefined
        ? {}
        : { conditionSources: { ...seed.conditionSources } }),
      ...(seed.conditionCasterIds === undefined
        ? {}
        : { conditionCasterIds: { ...seed.conditionCasterIds } }),
      ...(seed.concentrationSpellId === undefined
        ? {}
        : { concentrationSpellId: seed.concentrationSpellId })
    }
    if (seed.characterId !== undefined) {
      combatant.characterId = seed.characterId
    }
    if (seed.spellSaveDc !== undefined) {
      combatant.spellSaveDc = seed.spellSaveDc
    }
    return combatant
  })

  const dexterity = new Map<string, number>()
  for (const seed of input.combatants) {
    dexterity.set(seed.id, seed.dexterity ?? 0)
  }

  const sorted = [...rolled].sort((left, right) => {
    if (right.initiative !== left.initiative) {
      return right.initiative - left.initiative
    }
    const leftDex = dexterity.get(left.id) ?? 0
    const rightDex = dexterity.get(right.id) ?? 0
    if (rightDex !== leftDex) {
      return rightDex - leftDex
    }
    return compareText(left.name, right.name) || compareText(left.id, right.id)
  })

  const firstLivingIndex = sorted.findIndex(isAlive)
  const ordered = sorted.map((combatant, index) => ({
    ...combatant,
    isActive: index === firstLivingIndex
  }))

  const log: string[] = [
    `Бой «${encounterId}» начался.`,
    ...ordered.map((combatant) => `Инициатива: ${combatant.name} — ${combatant.initiative}.`)
  ]
  const first = ordered[firstLivingIndex]
  if (first !== undefined) {
    log.push(`Ход: ${first.name}.`)
  }

  return {
    id: input.combatId?.trim() ?? createCombatId(encounterId),
    encounterId,
    round: 1,
    turnIndex: firstLivingIndex,
    status: 'active',
    combatants: ordered,
    log
  }
}

/**
 * Resolves one weapon attack.
 *
 * - d20 + `attackBonus` against the target's AC;
 * - a natural 20 always hits and is critical (dice are doubled, the flat
 *   modifier is applied once);
 * - a natural 1 always misses;
 * - temporary HP absorbs damage before current HP;
 * - a hit that deals damage to a concentrating target forces a Constitution
 *   saving throw; failure ends concentration and removes its conditions.
 *
 * Action economy is not spent here: the caller (engine) decides which attack
 * to charge. This function only requires that the actor's turn is active.
 */
export function resolveAttack(input: ResolveAttackInput): AttackResolution {
  const { combat } = input
  if (combat.status === 'ended') {
    throw new Error('Бой уже завершён.')
  }
  if (combat.status !== 'active') {
    throw new Error('Бой ещё не начался.')
  }

  const actor = findCombatant(combat, input.actorId)
  const target = findCombatant(combat, input.targetId)

  if (actor.id === target.id) {
    throw new Error('Нельзя атаковать самого себя.')
  }
  if (!isAlive(actor)) {
    throw new Error(`${actor.name} не может действовать: у него 0 HP.`)
  }
  // A dying hero remains a legal target: the hit adds death-save failures
  // instead of negative HP. Dead and non-hero combatants stay untouchable.
  if (!isAlive(target) && !isDeathSaveTarget(combat, target)) {
    throw new Error(`${target.name} уже повержен.`)
  }
  if (!actor.isActive) {
    throw new Error(`Сейчас не ход ${actor.name}.`)
  }
  if (!Number.isInteger(input.attackBonus)) {
    throw new Error('Бонус атаки должен быть целым числом.')
  }

  const rng = input.rng ?? Math.random
  const attackRoll = rollD20(input.attackBonus, input.mode ?? 'normal', rng)
  const natural = keptD20Value(attackRoll) ?? 0
  const critical = isNatural20(attackRoll)
  const automaticMiss = isNatural1(attackRoll)
  const hit = critical || (!automaticMiss && attackRoll.total >= target.ac)

  let damage = 0
  let damageExpression: string | null = null
  if (hit) {
    damageExpression = critical
      ? doubleDiceExpression(input.damageExpression)
      : input.damageExpression
    const damageRoll = rollDamage(damageExpression, rng)
    damage = Math.max(0, damageRoll)
  }

  const wasDown = target.hp.current <= 0
  const hp = hit ? applyDamage(target.hp, damage) : copyHitPoints(target.hp)
  const conditions = [...target.conditions]
  if (hit && hp.current === 0) {
    const defeatedCondition = target.kind === 'enemy' ? 'dead' : 'unconscious'
    if (!conditions.includes(defeatedCondition)) {
      conditions.push(defeatedCondition)
    }
  }

  let updatedTarget: Combatant = {
    ...target,
    hp,
    conditions,
    isActive: hp.current > 0 ? target.isActive : false
  }

  // Damage to a hero already at 0 HP does not reduce HP further; it adds one
  // death-save failure, or two on a critical hit.
  if (
    hit &&
    damage > 0 &&
    wasDown &&
    combat.deathSavesEnabled &&
    updatedTarget.kind === 'player' &&
    !isDeadCombatant(updatedTarget)
  ) {
    const failure = applyDeathSaveDamage(updatedTarget, critical ? 2 : 1)
    updatedTarget = {
      ...failure.combatant,
      hp: { ...updatedTarget.hp, current: 0 }
    }
  } else if (
    hit &&
    hp.current === 0 &&
    updatedTarget.kind === 'player' &&
    combat.deathSavesEnabled
  ) {
    updatedTarget = markDying(updatedTarget)
  }
  // Hypnotic Pattern and similar effects end when the creature takes damage.
  const effectiveTarget =
    hit && damage > 0 ? removeCondition(updatedTarget, 'incapacitated') : updatedTarget

  let updatedCombatants = combat.combatants.map((combatant) => {
    if (combatant.id === effectiveTarget.id) {
      return effectiveTarget
    }
    return combatant
  })

  const log = [...combat.log]
  const attackText =
    `Атака ${actor.name} по ${target.name}: ` +
    `${natural} ${formatModifier(input.attackBonus)} = ${attackRoll.total} против AC ${target.ac}`
  if (critical) {
    log.push(`${attackText} — критическое попадание!`)
  } else if (hit) {
    log.push(`${attackText} — попадание.`)
  } else if (automaticMiss) {
    log.push(`${attackText} — промах (натуральная 1).`)
  } else {
    log.push(`${attackText} — промах.`)
  }

  if (hit && damageExpression !== null) {
    log.push(
      `Урон: ${damage} (${damageExpression}). ${target.name}: ${hp.current}/${hp.max} HP.`
    )
    if (wasDown && combat.deathSavesEnabled && target.kind === 'player') {
      const failures = updatedTarget.deathSaves?.failures ?? 0
      if (isDeadCombatant(updatedTarget)) {
        log.push(`${target.name} погибает от ран: ${failures}/3 провала спасбросков.`)
      } else {
        log.push(
          `Урон по лежащему: ${target.name} — провал спасброска (${failures}/3).`
        )
      }
    } else if (hp.current === 0) {
      log.push(`${target.name} повержен.`)
    }
  }

  if (hit && damage > 0) {
    const concentration = checkConcentration({
      combatant: effectiveTarget,
      damage,
      saveBonus: input.targetConcentrationSaveBonus ?? 0,
      rng
    })

    if (concentration.broken && concentration.previousSpellId !== undefined) {
      const previousSpellId = concentration.previousSpellId
      updatedCombatants = updatedCombatants.map((combatant) =>
        combatant.id === concentration.combatant.id ? concentration.combatant : combatant
      )
      log.push(
        concentration.dc === 0
          ? `Концентрация ${target.name} на «${previousSpellId}» прервана: цель потеряла сознание.`
          : `Концентрация ${target.name} на «${previousSpellId}» прервана (DC ${concentration.dc}).`
      )
      updatedCombatants = removeConditionsBySource(
        { ...combat, combatants: updatedCombatants, log },
        previousSpellId
      ).combatants
    } else if (target.concentrationSpellId !== undefined) {
      log.push(
        `Концентрация ${target.name} сохранена (DC ${concentration.dc}, проверка ${concentration.total}).`
      )
    }
  }

  const livingEnemies = updatedCombatants.filter(
    (combatant) => combatant.kind === 'enemy' && isAlive(combatant)
  ).length
  const livingParty = updatedCombatants.filter(
    (combatant) => combatant.kind !== 'enemy' && isAlive(combatant)
  ).length
  const players = updatedCombatants.filter((combatant) => combatant.kind === 'player')
  const allPlayersDead =
    players.length > 0 && players.every((combatant) => isDeadCombatant(combatant))
  const dyingPlayer = players.some((combatant) => isDyingCombatant(combatant))
  // With demo death saves the fight continues while a hero can still die or
  // stabilize. It ends when the enemies are down, every PC is dead (TPK), or
  // nobody in the party is conscious or dying (stable PCs stop the clock).
  const ended = combat.deathSavesEnabled
    ? livingEnemies === 0 || allPlayersDead || (livingParty === 0 && !dyingPlayer)
    : livingEnemies === 0 || livingParty === 0
  const finalCombatants = ended
    ? updatedCombatants.map((combatant) => ({ ...combatant, isActive: false }))
    : updatedCombatants
  if (ended) {
    log.push('Бой завершён.')
  }

  const nextCombat: CombatState = {
    ...combat,
    status: ended ? 'ended' : combat.status,
    combatants: finalCombatants,
    log
  }

  return {
    // Ending the fight abandons pending death saves; `dead` and `unconscious`
    // conditions stay, but the counters do not survive into the result.
    combat: ended ? clearPendingDeathSaves(nextCombat) : nextCombat,
    hit,
    critical,
    roll: {
      natural,
      total: attackRoll.total,
      attackBonus: input.attackBonus,
      targetAc: target.ac
    },
    damage
  }
}

/**
 * Passes the turn to the next living combatant. Wraps to round + 1. When only
 * one living combatant remains, the combat ends instead of granting a turn.
 *
 * The incoming combatant receives a fresh action economy for the new turn;
 * every other combatant keeps its economy untouched.
 */
export function nextTurn(combat: CombatState): CombatState {
  if (combat.status === 'ended') {
    throw new Error('Бой уже завершён.')
  }
  if (combat.status !== 'active') {
    throw new Error('Бой ещё не начался.')
  }

  const participates = (combatant: Combatant): boolean =>
    isAlive(combatant) ||
    (combat.deathSavesEnabled === true && isDyingCombatant(combatant))
  const participants = combat.combatants.filter(participates)
  const living = combat.combatants.filter(isAlive)

  if (combat.deathSavesEnabled) {
    const players = combat.combatants.filter((combatant) => combatant.kind === 'player')
    const allPlayersDead =
      players.length > 0 && players.every((combatant) => isDeadCombatant(combatant))
    const livingEnemies = combat.combatants.some(
      (combatant) => combatant.kind === 'enemy' && isAlive(combatant)
    )
    const livingParty = combat.combatants.some(
      (combatant) => combatant.kind !== 'enemy' && isAlive(combatant)
    )
    const dyingPlayer = players.some((combatant) => isDyingCombatant(combatant))
    if (!livingEnemies || allPlayersDead || (!livingParty && !dyingPlayer)) {
      return finishCombat(combat, living[0])
    }
  } else if (living.length <= 1) {
    return finishCombat(combat, living[0])
  }

  if (participants.length <= 1) {
    return finishCombat(combat, participants[0])
  }

  const total = combat.combatants.length
  let index = combat.turnIndex
  let round = combat.round
  let nextIndex = -1

  for (let step = 0; step < total; step += 1) {
    index = (index + 1) % total
    if (index === 0) {
      round += 1
    }
    const candidate = combat.combatants[index]
    if (candidate !== undefined && participates(candidate)) {
      nextIndex = index
      break
    }
  }

  if (nextIndex === -1) {
    return finishCombat(combat, undefined)
  }

  const next = combat.combatants[nextIndex]
  if (next === undefined) {
    return finishCombat(combat, undefined)
  }

  const combatants = combat.combatants.map((combatant, index) => {
    if (index === nextIndex) {
      return { ...combatant, isActive: true, economy: resetEconomy() }
    }
    return { ...combatant, isActive: false }
  })

  const message = round === combat.round ? `Ход: ${next.name}.` : `Раунд ${round}. Ход: ${next.name}.`

  const advanced: CombatState = {
    ...combat,
    round,
    turnIndex: nextIndex,
    combatants,
    log: [...combat.log, message]
  }

  // Tick timed conditions exactly once, on the round boundary. Direct callers
  // of nextTurn get the same lifecycle as calls through the engine reducer.
  return round !== combat.round ? tickRoundConditions(advanced) : advanced
}

/** Ends the combat explicitly and clears the active-turn marker. */
export function endCombat(combat: CombatState): CombatState {
  if (combat.status === 'ended') {
    return combat
  }

  const ended: CombatState = {
    ...combat,
    status: 'ended',
    combatants: combat.combatants.map((combatant) => ({
      ...combatant,
      isActive: false
    })),
    log: [...combat.log, 'Бой завершён.']
  }
  // Explicit cancellation abandons pending death saves; the hero stays at
  // 0 HP and unconscious, but no counters survive into the result.
  return clearPendingDeathSaves(ended)
}

function finishCombat(combat: CombatState, survivor: Combatant | undefined): CombatState {
  const message =
    survivor === undefined
      ? 'Бой завершён: все участники повержены.'
      : `Бой завершён: ${survivor.name} остался единственным живым.`

  return clearPendingDeathSaves({
    ...combat,
    status: 'ended',
    combatants: combat.combatants.map((combatant) => ({
      ...combatant,
      isActive: false
    })),
    log: [...combat.log, message]
  })
}

function findCombatant(combat: CombatState, id: string): Combatant {
  const combatant = combat.combatants.find((candidate) => candidate.id === id)
  if (combatant === undefined) {
    throw new Error(`Участник боя не найден: ${id}.`)
  }
  return combatant
}

function copyHitPoints(hp: HitPoints): HitPoints {
  return { current: hp.current, max: hp.max, temp: hp.temp }
}

/** Temporary HP absorbs damage first; current HP never drops below zero. */
function applyDamage(hp: HitPoints, damage: number): HitPoints {
  const absorbed = Math.min(hp.temp, damage)
  const remaining = damage - absorbed
  return {
    current: Math.max(0, hp.current - remaining),
    max: hp.max,
    temp: hp.temp - absorbed
  }
}

/**
 * Turns `1d8+3` into `2d8+3` for a critical hit. The modifier is applied once.
 * Uses the 2A dice parser so malformed expressions fail before any roll.
 */
function doubleDiceExpression(expression: string): string {
  try {
    const parsed = parseDiceExpression(expression)
    const modifier =
      parsed.modifier === 0 ? '' : parsed.modifier > 0 ? `+${parsed.modifier}` : `${parsed.modifier}`
    return `${parsed.count * 2}d${parsed.sides}${modifier}`
  } catch (error) {
    throw damageError(expression, error)
  }
}

function rollDamage(expression: string, rng: Rng): number {
  try {
    return rollDice({ expression, mode: 'normal' }, rng).total
  } catch (error) {
    throw damageError(expression, error)
  }
}

function damageError(expression: string, error: unknown): Error {
  const details = error instanceof Error ? error.message : String(error)
  return new Error(`Не удалось рассчитать урон «${expression}»: ${details}`)
}

function compareText(left: string, right: string): number {
  const normalizedLeft = left.toLocaleLowerCase('ru')
  const normalizedRight = right.toLocaleLowerCase('ru')
  if (normalizedLeft < normalizedRight) {
    return -1
  }
  if (normalizedLeft > normalizedRight) {
    return 1
  }
  return 0
}
