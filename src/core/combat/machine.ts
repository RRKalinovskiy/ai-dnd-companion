import type {
  Cell,
  Combatant,
  CombatState,
  CombatToken,
  HitPoints
} from '../../shared/contracts'
import {
  endCombat as legacyEndCombat,
  nextTurn as legacyNextTurn,
  resolveAttack as legacyResolveAttack
} from '../combat'
import { createCombatId } from '../combatId'
import { hasIncapacitatingCondition } from '../conditions'
import { isDeathSaveTarget } from '../deathSaves'
import { emptyEconomy, resetEconomy, spendAttack } from '../economy'
import { rollDie, type Rng } from '../rng'
import { checkBossPhase } from './boss'
import {
  cellKey,
  chebyshevDistance,
  directPath,
  isCellWithinMap,
  isFootprintWithinMap,
  livingTokenFootprints,
  tokenFootprint,
  tokenForCombatant
} from './geometry'
import { placeCombatTokens } from './placement'
import type {
  AttackCombatantInput,
  AttackProfile,
  CombatAttackResult,
  CombatantSeed,
  MoveCombatantInput,
  StartCombatInput
} from './types'

/**
 * Phase 6 V0 combat state machine.
 *
 * `startCombat` only builds a validated `setup` state: no initiative is rolled
 * and nobody is active. Each call gets a per-instance `combatId` (unless the
 * caller injects one for deterministic tests), while `encounterId` keeps the
 * authored content identity. `beginCombat` rolls initiative and opens round 1.
 * `moveCombatant`, `attackCombatant`, `nextTurn`, and `endCombat` require an
 * active combat. Every function is pure and returns a fresh state.
 *
 * Legacy `src/core/combat.ts` remains the engine-facing vertical slice and is
 * reused here for the d20/AC/HP math, round transitions, and explicit end.
 */

const D20_SIDES = 20
const FEET_PER_CELL = 5
const DEFAULT_SPEED = 30

export function isCombatantAlive(combatant: Combatant): boolean {
  return combatant.hp.current > 0
}

/** Creates a `setup` combat and auto-places one token per combatant. */
export function startCombat(input: StartCombatInput): CombatState {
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
    validateSeed(seed)
    if (seenIds.has(seed.id)) {
      throw new Error(`Повторяющийся идентификатор участника боя: ${seed.id}.`)
    }
    seenIds.add(seed.id)
  }
  if (!input.combatants.some((seed) => seed.hp.current > 0)) {
    throw new Error('Нельзя начать бой: все участники уже повержены.')
  }
  if (input.boss !== undefined) {
    const boss = input.combatants.find((seed) => seed.id === input.boss?.combatantId)
    if (boss === undefined) {
      throw new Error(`Босс не найден среди участников боя: ${input.boss.combatantId}.`)
    }
    if (boss.kind !== 'enemy') {
      throw new Error('Боссом может быть только враждебный участник боя.')
    }
    if (
      !Number.isInteger(input.boss.atHpPercent) ||
      input.boss.atHpPercent < 1 ||
      input.boss.atHpPercent > 99
    ) {
      throw new Error('Порог второй фазы должен быть целым числом от 1 до 99.')
    }
  }

  const combatants = input.combatants.map(toCombatant)
  const tokens = placeCombatTokens({
    map: input.map,
    combatants: input.combatants,
    ...(input.tokens === undefined ? {} : { tokens: input.tokens }),
    ...(input.spawns === undefined ? {} : { spawns: input.spawns })
  })

  const phase =
    input.boss === undefined
      ? null
      : {
          combatantId: input.boss.combatantId,
          index: 1,
          name: input.boss.name,
          phase2Name: input.boss.phase2Name,
          atHpPercent: input.boss.atHpPercent,
          changedAtRound: null,
          telegraph: null
        }

  const setup = {
    mapId: input.map.id,
    width: input.map.width,
    height: input.map.height,
    ...(input.objective === undefined ? {} : { objective: input.objective })
  }

  return {
    id: input.combatId?.trim() ?? createCombatId(encounterId),
    encounterId,
    round: 1,
    turnIndex: 0,
    status: 'setup',
    combatants,
    // Kept for `CombatResult.partyBefore`: initiative, damage and conditions
    // all rewrite `combatants`, so the starting party would otherwise be lost.
    beforeCombatants: combatants.map(cloneCombatant),
    log: [
      `Подготовка боя «${encounterId}».`,
      'Инициатива ещё не брошена. Токены готовы.'
    ],
    setup,
    tokens,
    phase,
    deathSavesEnabled: input.deathSaves ?? false
  }
}

/** Rolls initiative, sorts the order, and opens round 1. */
export function beginCombat(combat: CombatState, rng: Rng = Math.random): CombatState {
  if (combat.status === 'active') {
    throw new Error('Бой уже начался.')
  }
  if (combat.status === 'ended') {
    throw new Error('Бой уже завершён.')
  }
  if (!combat.combatants.some(isCombatantAlive)) {
    throw new Error('Нельзя начать бой: все участники повержены.')
  }

  const rolled = combat.combatants.map((combatant) => ({
    ...combatant,
    initiative: rollDie(D20_SIDES, rng) + (combatant.initiativeBonus ?? 0),
    isActive: false,
    economy: emptyEconomy()
  }))

  const sorted = [...rolled].sort((left, right) => {
    if (right.initiative !== left.initiative) {
      return right.initiative - left.initiative
    }
    const leftDex = left.dexterity ?? 0
    const rightDex = right.dexterity ?? 0
    if (rightDex !== leftDex) {
      return rightDex - leftDex
    }
    return compareText(left.name, right.name) || compareText(left.id, right.id)
  })

  const firstLivingIndex = sorted.findIndex(isCombatantAlive)
  if (firstLivingIndex === -1) {
    throw new Error('Нельзя начать бой: все участники повержены.')
  }

  const ordered = sorted.map((combatant, index) => ({
    ...combatant,
    isActive: index === firstLivingIndex,
    economy: index === firstLivingIndex ? resetEconomy() : emptyEconomy()
  }))
  const first = ordered[firstLivingIndex]

  return {
    ...combat,
    round: 1,
    turnIndex: firstLivingIndex,
    status: 'active',
    combatants: ordered,
    log: [
      ...combat.log,
      'Бой начался. Раунд 1.',
      ...ordered.map((combatant) => `Инициатива: ${combatant.name} — ${combatant.initiative}.`),
      ...(first === undefined ? [] : [`Ход: ${first.name}.`])
    ]
  }
}

/** Moves the active combatant along a validated grid path. */
export function moveCombatant(input: MoveCombatantInput): CombatState {
  const { combat } = input
  requireActiveCombat(combat)
  const actor = findCombatant(combat, input.combatantId)
  if (!isCombatantAlive(actor)) {
    throw new Error(`${actor.name} не может двигаться: у него 0 HP.`)
  }
  if (!actor.isActive) {
    throw new Error(`Сейчас не ход ${actor.name}.`)
  }
  if (hasIncapacitatingCondition(actor.conditions)) {
    throw new Error(`${actor.name} недееспособен и не может двигаться.`)
  }
  if (combat.setup === undefined) {
    throw new Error('Сетка боя не инициализирована.')
  }
  if (combat.tokens === undefined) {
    throw new Error('Токены боя не инициализированы.')
  }

  const actorToken = tokenForCombatant(combat.tokens, actor.id)
  if (actorToken === undefined) {
    throw new Error(`Токен ${actor.name} не найден.`)
  }

  const path = normaliseMovementPath(actorToken, input, combat)
  const blocked = livingTokenFootprints(combat.combatants, combat.tokens, actor.id)
  for (const step of path) {
    if (!isCellWithinMap(step, combat.setup)) {
      throw new Error(`Клетка ${step.x},${step.y} вне карты боя.`)
    }
    if (blocked.has(cellKey(step))) {
      throw new Error(`Клетка ${step.x},${step.y} занята.`)
    }
  }

  const destination = path[path.length - 1]
  if (destination === undefined) {
    throw new Error('Путь перемещения пуст.')
  }
  if (!isFootprintWithinMap(destination, actorToken.size, combat.setup)) {
    throw new Error(`Токен ${actor.name} не помещается в клетку ${destination.x},${destination.y}.`)
  }
  for (const cell of tokenFootprint({ cell: destination, size: actorToken.size })) {
    if (blocked.has(cellKey(cell))) {
      throw new Error(`Клетка ${cell.x},${cell.y} занята.`)
    }
  }

  const speed = actor.speed ?? DEFAULT_SPEED
  const budget = speed - actor.economy.movementUsed
  const cost = path.length * FEET_PER_CELL
  if (cost > budget) {
    throw new Error(
      `Недостаточно движения: нужно ${cost} фт, осталось ${Math.max(0, budget)} фт.`
    )
  }

  const movementUsed = actor.economy.movementUsed + cost
  const tokens = combat.tokens.map((token) =>
    token.combatantId === actor.id ? { ...token, cell: { ...destination } } : token
  )
  const combatants = combat.combatants.map((combatant) =>
    combatant.id === actor.id
      ? { ...combatant, economy: { ...combatant.economy, movementUsed } }
      : combatant
  )

  return {
    ...combat,
    tokens,
    combatants,
    log: [
      ...combat.log,
      `Перемещение: ${actor.name} — ${cost} фт (${movementUsed}/${speed}).`
    ]
  }
}

/**
 * Resolves one attack for the active combatant. Range is checked only when
 * both tokens exist, so pure callers that build a state without a grid can
 * still test the d20 math.
 */
export function attackCombatant(input: AttackCombatantInput): CombatAttackResult {
  const { combat } = input
  requireActiveCombat(combat)

  const actor = findCombatant(combat, input.actorId)
  const target = findCombatant(combat, input.targetId)
  if (!isCombatantAlive(actor)) {
    throw new Error(`${actor.name} не может действовать: у него 0 HP.`)
  }
  if (!isCombatantAlive(target) && !isDeathSaveTarget(combat, target)) {
    throw new Error(`${target.name} уже повержен.`)
  }
  if (!actor.isActive) {
    throw new Error(`Сейчас не ход ${actor.name}.`)
  }
  if (hasIncapacitatingCondition(actor.conditions)) {
    throw new Error(`${actor.name} недееспособен и не может атаковать.`)
  }

  assertWithinReach(combat, actor, target, input.profile)

  const economy = spendAttack(actor.economy ?? emptyEconomy(), input.maxAttacks ?? 1)
  const combatWithEconomy: CombatState = {
    ...combat,
    combatants: combat.combatants.map((combatant) =>
      combatant.id === actor.id ? { ...combatant, economy } : combatant
    )
  }

  const resolution = legacyResolveAttack({
    combat: combatWithEconomy,
    actorId: actor.id,
    targetId: target.id,
    attackBonus: input.profile.attackBonus,
    damageExpression: input.profile.damageExpression,
    ...(input.mode === undefined ? {} : { mode: input.mode }),
    ...(input.targetConcentrationSaveBonus === undefined
      ? {}
      : { targetConcentrationSaveBonus: input.targetConcentrationSaveBonus }),
    rng: input.rng ?? Math.random
  })

  return {
    combat: checkBossPhase(resolution.combat),
    hit: resolution.hit,
    critical: resolution.critical,
    damage: resolution.damage,
    roll: resolution.roll
  }
}

/** Passes the turn using the shared round/condition/economy rules. */
export function nextTurn(combat: CombatState): CombatState {
  requireActiveCombat(combat)
  return checkBossPhase(legacyNextTurn(combat))
}

/** Explicitly closes the combat. Does not heal, delete, or end a campaign. */
export function endCombat(combat: CombatState): CombatState {
  return legacyEndCombat(combat)
}

function toCombatant(seed: CombatantSeed): Combatant {
  const combatant: Combatant = {
    id: seed.id,
    name: seed.name,
    kind: seed.kind,
    hp: copyHitPoints(seed.hp),
    ac: seed.ac,
    initiative: 0,
    conditions: [...(seed.conditions ?? [])],
    isActive: false,
    economy: emptyEconomy()
  }
  if (seed.characterId !== undefined) {
    combatant.characterId = seed.characterId
  }
  if (seed.speed !== undefined) {
    combatant.speed = seed.speed
  }
  if (seed.initiativeBonus !== undefined) {
    combatant.initiativeBonus = seed.initiativeBonus
  }
  if (seed.dexterity !== undefined) {
    combatant.dexterity = seed.dexterity
  }
  if (seed.archetypeId !== undefined) {
    combatant.archetypeId = seed.archetypeId
  }
  if (seed.spellSaveDc !== undefined) {
    combatant.spellSaveDc = seed.spellSaveDc
  }
  if (seed.conditionTimers !== undefined) {
    combatant.conditionTimers = { ...seed.conditionTimers }
  }
  if (seed.conditionSources !== undefined) {
    combatant.conditionSources = { ...seed.conditionSources }
  }
  if (seed.conditionCasterIds !== undefined) {
    combatant.conditionCasterIds = { ...seed.conditionCasterIds }
  }
  if (seed.concentrationSpellId !== undefined) {
    combatant.concentrationSpellId = seed.concentrationSpellId
  }
  if (seed.deathSaves !== undefined) {
    combatant.deathSaves = { ...seed.deathSaves }
  }
  return combatant
}

function validateSeed(seed: CombatantSeed): void {
  if (seed.id.trim() === '') {
    throw new Error('У каждого участника боя должен быть идентификатор.')
  }
  if (seed.name.trim() === '') {
    throw new Error(`У участника ${seed.id} должно быть имя.`)
  }
  if (!isValidHitPoints(seed.hp)) {
    throw new Error(`Некорректные HP участника ${seed.name}.`)
  }
  if (!Number.isInteger(seed.ac) || seed.ac < 0) {
    throw new Error(`AC участника ${seed.name} должен быть целым числом не меньше 0.`)
  }
  if (seed.speed !== undefined && (!Number.isInteger(seed.speed) || seed.speed < 0)) {
    throw new Error(`Скорость участника ${seed.name} должна быть целым числом не меньше 0.`)
  }
  if (
    seed.initiativeBonus !== undefined &&
    !Number.isInteger(seed.initiativeBonus)
  ) {
    throw new Error(`Бонус инициативы ${seed.name} должен быть целым числом.`)
  }
}

function isValidHitPoints(hp: HitPoints): boolean {
  return (
    Number.isInteger(hp.current) &&
    Number.isInteger(hp.max) &&
    Number.isInteger(hp.temp) &&
    hp.max >= 0 &&
    hp.current >= 0 &&
    hp.current <= hp.max &&
    hp.temp >= 0
  )
}

function copyHitPoints(hp: HitPoints): HitPoints {
  return { current: hp.current, max: hp.max, temp: hp.temp }
}

function cloneCombatant(combatant: Combatant): Combatant {
  return {
    ...combatant,
    hp: copyHitPoints(combatant.hp),
    conditions: [...combatant.conditions],
    economy: { ...combatant.economy },
    ...(combatant.conditionTimers === undefined
      ? {}
      : { conditionTimers: { ...combatant.conditionTimers } }),
    ...(combatant.conditionSources === undefined
      ? {}
      : { conditionSources: { ...combatant.conditionSources } }),
    ...(combatant.conditionCasterIds === undefined
      ? {}
      : { conditionCasterIds: { ...combatant.conditionCasterIds } }),
    ...(combatant.deathSaves === undefined
      ? {}
      : { deathSaves: { ...combatant.deathSaves } })
  }
}

function requireActiveCombat(combat: CombatState): void {
  if (combat.status === 'ended') {
    throw new Error('Бой уже завершён.')
  }
  if (combat.status !== 'active') {
    throw new Error('Бой ещё не начался.')
  }
}

function findCombatant(combat: CombatState, id: string): Combatant {
  const combatant = combat.combatants.find((candidate) => candidate.id === id)
  if (combatant === undefined) {
    throw new Error(`Участник боя не найден: ${id}.`)
  }
  return combatant
}

function normaliseMovementPath(
  actorToken: CombatToken,
  input: MoveCombatantInput,
  combat: CombatState
): Cell[] {
  if (combat.setup === undefined) {
    throw new Error('Сетка боя не инициализирована.')
  }
  if (!isCellWithinMap(input.to, combat.setup)) {
    throw new Error(`Клетка ${input.to.x},${input.to.y} вне карты боя.`)
  }

  const path = input.path === undefined
    ? directPath(actorToken.cell, input.to)
    : input.path.map((cell) => ({ ...cell }))

  if (path.length === 0) {
    throw new Error('Участник уже находится в этой клетке.')
  }

  const seen = new Set<string>()
  let previous = actorToken.cell
  for (const step of path) {
    if (chebyshevDistance(previous, step) !== 1) {
      throw new Error('Путь перемещения должен состоять из соседних клеток.')
    }
    if (seen.has(cellKey(step))) {
      throw new Error('Путь перемещения не может повторять клетки.')
    }
    seen.add(cellKey(step))
    previous = step
  }

  const destination = path[path.length - 1]
  if (destination === undefined || destination.x !== input.to.x || destination.y !== input.to.y) {
    throw new Error('Путь перемещения должен заканчиваться в указанной клетке.')
  }
  return path
}

function assertWithinReach(
  combat: CombatState,
  actor: Combatant,
  target: Combatant,
  profile: AttackProfile
): void {
  const actorToken = tokenForCombatant(combat.tokens, actor.id)
  const targetToken = tokenForCombatant(combat.tokens, target.id)
  if (actorToken === undefined || targetToken === undefined) {
    return
  }

  const reach = profile.reachFeet ?? FEET_PER_CELL
  const distance = chebyshevDistance(actorToken.cell, targetToken.cell) * FEET_PER_CELL
  if (distance > reach) {
    throw new Error(
      `${target.name} вне досягаемости: ${distance} фт при радиусе ${reach} фт.`
    )
  }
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
