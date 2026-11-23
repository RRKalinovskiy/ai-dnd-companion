import type {
  CombatObjectiveResult,
  CombatOutcome,
  CombatPartyMemberState,
  CombatResult
} from '@shared/phase6'

import { createTranslator } from '../../i18n/translator'
import { ru } from '../../i18n/ru'
import type { TranslationParams } from '../../i18n/types'

/**
 * Pure presentation model for `CombatResultCard`.
 *
 * It owns outcome copy and derived rows only: no React, no DOM, no engine
 * calls, no campaign mutation. The optional translator lets the card render the
 * active locale; the default keeps node tests provider-free.
 */

export type CombatResultTone =
  | 'victory'
  | 'defeat'
  | 'retreat'
  | 'enemies-fled'
  | 'terminal'

export interface CombatResultCopy {
  title: string
  description: string
  tone: CombatResultTone
  badgeClass: string
}

export interface CombatResultPartyRow {
  id: string
  name: string
  beforeHp: number
  maxHp: number
  afterHp: number | null
  status: string
  statusTone: 'ok' | 'wounded' | 'down' | 'dead'
}

/** Minimal translator shape; components pass the active `useI18n().t`. */
export type Translate = (key: string, params?: TranslationParams) => string

const defaultTranslate = createTranslator(ru).t

interface OutcomeCopyKeys {
  title: string
  description: string
  tone: CombatResultTone
  badgeClass: string
}

const OUTCOME_KEYS: Record<CombatOutcome, OutcomeCopyKeys> = {
  victory: {
    title: 'combat.result.outcome.victory.title',
    description: 'combat.result.outcome.victory.description',
    tone: 'victory',
    badgeClass: 'badge badge--success'
  },
  defeat: {
    title: 'combat.result.outcome.defeat.title',
    description: 'combat.result.outcome.defeat.description',
    tone: 'defeat',
    badgeClass: 'badge badge--danger'
  },
  retreat: {
    title: 'combat.result.outcome.retreat.title',
    description: 'combat.result.outcome.retreat.description',
    tone: 'retreat',
    badgeClass: 'badge badge--warning'
  },
  'enemies-fled': {
    title: 'combat.result.outcome.enemiesFled.title',
    description: 'combat.result.outcome.enemiesFled.description',
    tone: 'enemies-fled',
    badgeClass: 'badge badge--info'
  },
  'character-death': {
    title: 'combat.result.outcome.characterDeath.title',
    description: 'combat.result.outcome.characterDeath.description',
    tone: 'terminal',
    badgeClass: 'badge badge--danger'
  },
  tpk: {
    title: 'combat.result.outcome.tpk.title',
    description: 'combat.result.outcome.tpk.description',
    tone: 'terminal',
    badgeClass: 'badge badge--danger'
  }
}

const OBJECTIVE_KEYS: Record<CombatObjectiveResult, string> = {
  complete: 'combat.result.objective.complete',
  partial: 'combat.result.objective.partial',
  failed: 'combat.result.objective.failed',
  none: 'combat.result.objective.none'
}

const TERMINAL_CAUSE_KEYS: Partial<Record<CombatOutcome, string>> = {
  'character-death': 'combat.result.cause.characterDeath',
  tpk: 'combat.result.cause.tpk'
}

export function combatResultCopy(
  outcome: CombatOutcome,
  t: Translate = defaultTranslate
): CombatResultCopy {
  const copy = OUTCOME_KEYS[outcome]
  return {
    title: t(copy.title),
    description: t(copy.description),
    tone: copy.tone,
    badgeClass: copy.badgeClass
  }
}

export function outcomeLabel(
  outcome: CombatOutcome,
  t: Translate = defaultTranslate
): string {
  // `OUTCOMES.map(outcomeLabel)` passes the array index as the second argument;
  // keep the label helper safe for that call style.
  const translate = typeof t === 'function' ? t : defaultTranslate
  return translate(OUTCOME_KEYS[outcome].title)
}

export function isTerminalOutcome(outcome: CombatOutcome): boolean {
  return outcome === 'character-death' || outcome === 'tpk'
}

/** Campaign ending reason for the terminal fixture cards; `null` otherwise. */
export function terminalCauseLabel(
  outcome: CombatOutcome,
  t: Translate = defaultTranslate
): string | null {
  const key = TERMINAL_CAUSE_KEYS[outcome]
  return key === undefined ? null : t(key)
}

export function objectiveLabel(
  objective: CombatObjectiveResult,
  t: Translate = defaultTranslate
): string {
  return t(OBJECTIVE_KEYS[objective])
}

export function partyStatusLabel(
  member: CombatPartyMemberState,
  t: Translate = defaultTranslate
): string {
  if (!member.alive) {
    return t('combat.result.status.dead')
  }
  if (member.hp <= 0) {
    return t('combat.result.status.down')
  }
  if (member.hp < member.maxHp) {
    return t('combat.result.status.wounded')
  }
  return t('combat.result.status.ok')
}

export function partyStatusTone(
  member: CombatPartyMemberState
): CombatResultPartyRow['statusTone'] {
  if (!member.alive) {
    return 'dead'
  }
  if (member.hp <= 0) {
    return 'down'
  }
  if (member.hp < member.maxHp) {
    return 'wounded'
  }
  return 'ok'
}

/** Joins before/after by id so the card can show one row per party member. */
export function partyResultRows(
  result: CombatResult,
  t: Translate = defaultTranslate
): CombatResultPartyRow[] {
  return result.partyBefore.map((before) => {
    const after =
      result.partyAfter.find((candidate) => candidate.id === before.id) ?? null
    const current = after ?? before
    return {
      id: before.id,
      name: before.name,
      beforeHp: before.hp,
      maxHp: before.maxHp,
      afterHp: after?.hp ?? null,
      status: partyStatusLabel(current, t),
      statusTone: partyStatusTone(current)
    }
  })
}

export function defeatedEnemyCount(result: CombatResult): number {
  return result.enemies.filter((enemy) => enemy.defeated).length
}

/** Retreat explicitly has no loot; every other outcome may show a reward. */
export function showsLoot(outcome: CombatOutcome): boolean {
  return outcome !== 'retreat'
}

export function showsEndingCard(outcome: CombatOutcome): boolean {
  return terminalCauseLabel(outcome) !== null
}
