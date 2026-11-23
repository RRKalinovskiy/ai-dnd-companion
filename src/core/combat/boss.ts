import type { CombatState } from '../../shared/contracts'
import type { TelegraphAnnouncement } from './types'

/**
 * Boss phase runtime.
 *
 * The transition is HP-driven and idempotent: once `phase.index` is 2 it can
 * never fire again. The telegraph cycle also lives here because it must be
 * serializable in `CombatState`, not in a content-object side channel.
 */

export function checkBossPhase(combat: CombatState): CombatState {
  const phase = combat.phase
  if (phase === undefined || phase === null || phase.index !== 1) {
    return combat
  }
  if (combat.status !== 'active') {
    return combat
  }

  const boss = combat.combatants.find((combatant) => combatant.id === phase.combatantId)
  if (boss === undefined || boss.hp.current <= 0 || boss.hp.max <= 0) {
    return combat
  }

  if (boss.hp.current * 100 > boss.hp.max * phase.atHpPercent) {
    return combat
  }

  return {
    ...combat,
    phase: {
      ...phase,
      index: 2,
      changedAtRound: combat.round,
      telegraph: null
    },
    log: [...combat.log, `Фаза 2: ${phase.phase2Name}.`]
  }
}

export function announceBossTelegraph(
  combat: CombatState,
  announcement: TelegraphAnnouncement
): CombatState {
  const phase = combat.phase
  if (phase === undefined || phase === null) {
    throw new Error('У этого боя нет фазы босса.')
  }
  if (phase.index < 2) {
    throw new Error('Телеграф доступен только во второй фазе.')
  }
  if (phase.telegraph !== null) {
    throw new Error('Телеграф уже объявлен.')
  }

  return {
    ...combat,
    phase: {
      ...phase,
      telegraph: {
        abilityId: announcement.abilityId,
        name: announcement.name,
        announcement: announcement.announcement,
        announcedAtRound: combat.round,
        readyAtRound: combat.round + (announcement.delayRounds ?? 1)
      }
    },
    log: [...combat.log, announcement.announcement]
  }
}

export function clearBossTelegraph(combat: CombatState): CombatState {
  const phase = combat.phase
  if (phase === undefined || phase === null || phase.telegraph === null) {
    return combat
  }
  return {
    ...combat,
    phase: {
      ...phase,
      telegraph: null
    }
  }
}

export function isBossTelegraphReady(combat: CombatState): boolean {
  const phase = combat.phase
  if (phase === undefined || phase === null || phase.telegraph === null) {
    return false
  }
  return combat.round >= phase.telegraph.readyAtRound
}
