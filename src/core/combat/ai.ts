import type { Cell, Combatant, CombatState } from '../../shared/contracts'
import { conditionCasterId, isHostileTo } from '../combatControl'
import type { Rng } from '../rng'
import {
  announceBossTelegraph,
  clearBossTelegraph,
  isBossTelegraphReady
} from './boss'
import {
  cellKey,
  chebyshevDistance,
  nextStepToward,
  livingTokenFootprints,
  tokenForCombatant
} from './geometry'
import { attackCombatant, isCombatantAlive, moveCombatant } from './machine'
import type {
  EnemyArchetype,
  EnemyArchetypeRegistry,
  EnemyAttackProfile,
  EnemyTurnPlan,
  TargetPriority
} from './types'

/**
 * Deterministic scripted enemy AI.
 *
 * A plan is a pure decision over the current state: no state is mutated and no
 * randomness is consumed. Execution applies the planned move and attack through
 * the same public state-machine functions a player action would use. Attacks
 * are the only place a seeded `Rng` is consulted (through `attackCombatant`).
 */

export interface PlanEnemyTurnInput {
  combat: CombatState
  archetypes: EnemyArchetypeRegistry
}

export interface ExecuteEnemyTurnInput extends PlanEnemyTurnInput {
  rng?: Rng
  /** Host-owned sheet lookup used by the target's concentration save. */
  targetConcentrationSaveBonus?: (targetId: string) => number | undefined
}

export function planEnemyTurn(input: PlanEnemyTurnInput): EnemyTurnPlan | null {
  const { combat } = input
  if (combat.status !== 'active') {
    return null
  }

  const active = combat.combatants.find(
    (combatant) => combatant.isActive && combatant.kind === 'enemy' && isCombatantAlive(combatant)
  )
  if (active === undefined) {
    return null
  }

  if (active.archetypeId === undefined) {
    throw new Error(`У врага ${active.name} не указан архетип.`)
  }
  const archetype = input.archetypes[active.archetypeId]
  if (archetype === undefined) {
    throw new Error(`Неизвестный архетип врага: ${active.archetypeId}.`)
  }

  // Hostility is effective-side based. A dominated enemy targets its former
  // allies; a charmed enemy may still fight the party but never its charmer.
  // A normal enemy treats dominated enemies as traitors and can attack them.
  const charmerId = conditionCasterId(active, 'charmed')
  const targets = combat.combatants.filter(
    (combatant) =>
      combatant.id !== active.id &&
      isCombatantAlive(combatant) &&
      isHostileTo(active, combatant) &&
      (charmerId === undefined || combatant.id !== charmerId)
  )
  if (targets.length === 0) {
    return null
  }
  const target = chooseTarget(combat, archetype.targetPriority, targets)
  if (target === undefined) {
    return null
  }

  const phase2 =
    combat.phase !== undefined &&
    combat.phase !== null &&
    combat.phase.combatantId === active.id &&
    combat.phase.index >= 2
  const boss = phase2 ? archetype.boss : undefined

  let attackProfile: EnemyAttackProfile | null = archetype.attack
  let announceTelegraph: EnemyTurnPlan['announceTelegraph'] = null
  let clearTelegraph = false
  let wantsAttack = true

  if (boss !== undefined) {
    if (combat.phase !== undefined && combat.phase !== null && combat.phase.telegraph !== null) {
      if (isBossTelegraphReady(combat)) {
        attackProfile = boss.telegraph.attack
        clearTelegraph = true
      } else {
        attackProfile = boss.telegraph.attack
        wantsAttack = false
      }
    } else {
      attackProfile = boss.telegraph.attack
      announceTelegraph = {
        abilityId: boss.telegraph.id,
        name: boss.telegraph.name,
        announcement: boss.telegraph.announcement,
        delayRounds: boss.telegraph.delayRounds ?? 1
      }
      wantsAttack = false
    }
  }

  const speed =
    boss?.phase2Speed ?? active.speed ?? archetype.speed
  const movementBudget = Math.max(0, speed - active.economy.movementUsed)
  const maxSteps = Math.floor(movementBudget / 5)
  const reach = attackProfile?.reachFeet ?? archetype.attack.reachFeet

  const actorToken = tokenForCombatant(combat.tokens, active.id)
  const targetToken = tokenForCombatant(combat.tokens, target.id)
  let path: Cell[] = []
  let inRange = true

  if (
    actorToken !== undefined &&
    targetToken !== undefined &&
    combat.setup !== undefined
  ) {
    const blocked = new Set(
      livingTokenFootprints(combat.combatants, combat.tokens, active.id).keys()
    )
    let current = actorToken.cell
    while (chebyshevDistance(current, targetToken.cell) * 5 > reach && path.length < maxSteps) {
      const step = nextStepToward(
        current,
        targetToken.cell,
        blocked,
        combat.setup,
        actorToken.size
      )
      if (step === null) {
        break
      }
      path.push(step)
      blocked.add(cellKey(step))
      current = step
    }
    inRange = chebyshevDistance(current, targetToken.cell) * 5 <= reach
  }

  const attack = wantsAttack && inRange && attackProfile !== null ? attackProfile : null
  const attackTargetId = attack === null ? null : target.id

  return {
    combatantId: active.id,
    archetypeId: archetype.id,
    archetypeName: archetype.name,
    targetId: target.id,
    path,
    attack,
    attackTargetId,
    announceTelegraph,
    clearTelegraph,
    rationale: rationaleFor(archetype, target, path.length, attack, announceTelegraph)
  }
}

/** Applies one planned enemy turn. It does not advance the turn by itself. */
export function executeEnemyTurn(input: ExecuteEnemyTurnInput): CombatState {
  const plan = planEnemyTurn({ combat: input.combat, archetypes: input.archetypes })
  if (plan === null) {
    return input.combat
  }

  let combat = input.combat
  const destination = plan.path[plan.path.length - 1]
  if (destination !== undefined) {
    combat = moveCombatant({
      combat,
      combatantId: plan.combatantId,
      to: destination,
      path: plan.path
    })
  }

  if (plan.announceTelegraph !== null) {
    combat = announceBossTelegraph(combat, plan.announceTelegraph)
  }

  if (plan.attack !== null && plan.attackTargetId !== null) {
    const concentrationBonus = input.targetConcentrationSaveBonus?.(plan.attackTargetId)
    const resolution = attackCombatant({
      combat,
      actorId: plan.combatantId,
      targetId: plan.attackTargetId,
      profile: plan.attack,
      ...(concentrationBonus === undefined
        ? {}
        : { targetConcentrationSaveBonus: concentrationBonus }),
      ...(input.rng === undefined ? {} : { rng: input.rng })
    })
    combat = resolution.combat
    if (plan.clearTelegraph) {
      combat = clearBossTelegraph(combat)
    }
  }

  return combat
}

function chooseTarget(
  combat: CombatState,
  priority: TargetPriority,
  candidates: readonly Combatant[]
): Combatant | undefined {
  const scored = candidates.map((combatant) => ({
    combatant,
    distance: distanceBetween(combat, combatant.id, activeEnemyId(combat))
  }))

  scored.sort((left, right) => {
    if (priority === 'nearest') {
      return (
        left.distance - right.distance ||
        left.combatant.hp.current - right.combatant.hp.current ||
        compareIds(left.combatant, right.combatant)
      )
    }
    if (priority === 'lowest-hp') {
      return (
        left.combatant.hp.current - right.combatant.hp.current ||
        left.distance - right.distance ||
        compareIds(left.combatant, right.combatant)
      )
    }
    return (
      right.combatant.hp.max - left.combatant.hp.max ||
      right.combatant.hp.current - left.combatant.hp.current ||
      left.distance - right.distance ||
      compareIds(left.combatant, right.combatant)
    )
  })

  return scored[0]?.combatant
}

function activeEnemyId(combat: CombatState): string | undefined {
  return combat.combatants.find((combatant) => combatant.isActive)?.id
}

function distanceBetween(
  combat: CombatState,
  targetId: string,
  actorId: string | undefined
): number {
  if (actorId === undefined) {
    return 0
  }
  const actorToken = tokenForCombatant(combat.tokens, actorId)
  const targetToken = tokenForCombatant(combat.tokens, targetId)
  if (actorToken === undefined || targetToken === undefined) {
    return 0
  }
  return chebyshevDistance(actorToken.cell, targetToken.cell)
}

function compareIds(left: Combatant, right: Combatant): number {
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0
}

function rationaleFor(
  archetype: EnemyArchetype,
  target: Combatant,
  steps: number,
  attack: EnemyAttackProfile | null,
  announce: EnemyTurnPlan['announceTelegraph']
): string {
  if (announce !== null) {
    return `${archetype.name} объявляет «${announce.name}» и готовит удар.`
  }
  if (attack !== null) {
    const movement = steps > 0 ? `, сближается на ${steps * 5} фт` : ''
    return `${archetype.name} атакует ${target.name} («${attack.name}»${movement}).`
  }
  if (archetype.behavior === 'boss') {
    return `${archetype.name} выжидает момент для телеграфированной атаки.`
  }
  return `${archetype.name} сближается с ${target.name}.`
}
