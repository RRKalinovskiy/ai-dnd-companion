import type {
  Cell,
  CombatPhase,
  CombatState,
  Combatant,
  CombatToken,
  HitPoints
} from '@shared/contracts'
import { effectiveHostility } from '../../core/combatControl'
import { localizedName } from '../../i18n/contentRu'
import { createTranslator } from '../../i18n/translator'
import { ru } from '../../i18n/ru'
import type { TranslationParams } from '../../i18n/types'

/**
 * Pure view-model helpers for `CombatWindow`.
 *
 * This module owns presentation-order and display helpers only. It never
 * mutates combat state and contains no React or DOM access, so it can be
 * unit-tested in the node test environment.
 */

/** Minimal translator shape; components pass the active `useI18n().t`. */
export type Translate = (key: string, params?: TranslationParams) => string

/**
 * Module-level Russian translator keeps the pure helpers usable without a
 * provider (unit tests, SSR fallbacks). React call sites pass `t` explicitly.
 */
const defaultTranslate = createTranslator(ru).t

export const FEET_PER_CELL = 5
export const DEFAULT_SPEED = 30

export type CombatantSide = 'party' | 'enemy' | 'neutral'

export interface CombatTokenView {
  token: CombatToken
  combatant: Combatant
  /** True only for the token's top-left cell; footprints cover the rest. */
  isAnchor: boolean
}

export interface MoveCheck {
  allowed: boolean
  reason: string
  costFeet: number
}

export interface BossStatus {
  phase: CombatPhase
  combatant: Combatant | null
}

const KIND_KEYS: Record<Combatant['kind'], string> = {
  player: 'combat.kind.player',
  companion: 'combat.kind.companion',
  enemy: 'combat.kind.enemy',
  npc: 'combat.kind.npc'
}

const SIDE_KEYS: Record<CombatantSide, string> = {
  party: 'combat.side.party',
  enemy: 'combat.side.enemy',
  neutral: 'combat.side.neutral'
}

const STATUS_KEYS: Record<CombatState['status'], string> = {
  setup: 'combat.setup',
  active: 'combat.statusActive',
  ended: 'combat.statusEnded'
}

const STATUS_BADGES: Record<CombatState['status'], string> = {
  setup: 'badge badge--warning',
  active: 'badge badge--danger',
  ended: 'badge badge--info'
}

const ENCOUNTER_KEYS: Record<string, string> = {
  'goblin-ambush': 'combat.encounter.goblinAmbush',
  'crown-hall': 'combat.encounter.crownHall',
  'wolf-pack': 'combat.encounter.wolfPack'
}

const MAP_KEYS: Record<string, string> = {
  'forest-road': 'combat.map.forestRoad',
  'crown-hall': 'combat.map.crownHall'
}

/**
 * Source-language fallbacks for condition ids missing from the content name
 * tables. Russian names come from `localizedName('condition', ...)`.
 */
const CONDITION_FALLBACKS: Record<string, string> = {
  'faerie-fired': 'Faerie Fired',
  dead: 'Dead',
  unconscious: 'Unconscious',
  prone: 'Prone',
  frightened: 'Frightened',
  poisoned: 'Poisoned',
  restrained: 'Restrained',
  stunned: 'Stunned',
  blinded: 'Blinded',
  deafened: 'Deafened',
  charmed: 'Charmed',
  grappled: 'Grappled',
  invisible: 'Invisible',
  paralyzed: 'Paralyzed',
  petrified: 'Petrified',
  exhaustion: 'Exhaustion',
  incapacitated: 'Incapacitated'
}

const INCAPACITATING_CONDITIONS = new Set([
  'incapacitated',
  'stunned',
  'paralyzed',
  'petrified',
  'unconscious'
])

export function titleCaseId(value: string): string {
  return value
    .split(/[-_\s]+/)
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

export function kindLabel(
  kind: Combatant['kind'],
  t: Translate = defaultTranslate
): string {
  return t(KIND_KEYS[kind])
}

export function sideLabel(
  side: CombatantSide,
  t: Translate = defaultTranslate
): string {
  return t(SIDE_KEYS[side])
}

export function combatantSide(combatant: Combatant): CombatantSide {
  // `dominated` flips the effective side without changing `kind`: the card
  // and token use the party/enemy colour the creature currently fights for.
  return effectiveHostility(combatant)
}

export function encounterLabel(
  encounterId: string,
  t: Translate = defaultTranslate
): string {
  const key = ENCOUNTER_KEYS[encounterId]
  return key === undefined ? titleCaseId(encounterId) : t(key)
}

export function mapLabel(
  mapId: string | undefined,
  t: Translate = defaultTranslate
): string {
  if (mapId === undefined || mapId.length === 0) return t('combat.map.unknown')
  const key = MAP_KEYS[mapId]
  return key === undefined ? titleCaseId(mapId) : t(key)
}

export function statusLabel(
  status: CombatState['status'],
  t: Translate = defaultTranslate
): string {
  return t(STATUS_KEYS[status])
}

export function statusBadgeClass(status: CombatState['status']): string {
  return STATUS_BADGES[status]
}

export function formatRound(round: number): string {
  return String(Math.max(1, Math.trunc(round))).padStart(2, '0')
}

export function formatSigned(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`
}

export function hpPercent(hp: HitPoints): number {
  if (hp.max <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((hp.current / hp.max) * 100)))
}

export function hpMeterFillClass(percent: number): string {
  if (percent <= 25) return 'meter__fill meter__fill--danger'
  if (percent <= 50) return 'meter__fill meter__fill--warning'
  return 'meter__fill'
}

export function isLiving(combatant: Combatant): boolean {
  return combatant.hp.current > 0
}

export function isIncapacitating(conditions: readonly string[]): boolean {
  return conditions.some((condition) => INCAPACITATING_CONDITIONS.has(condition))
}

export function conditionLabel(condition: string): string {
  return localizedName(
    'condition',
    condition,
    CONDITION_FALLBACKS[condition] ?? titleCaseId(condition)
  )
}

export function spellLabel(spellId: string): string {
  return localizedName('spell', spellId, titleCaseId(spellId))
}

export function conditionDescription(
  condition: string,
  rounds: number | undefined,
  sourceName: string | undefined,
  t: Translate = defaultTranslate
): string {
  const parts = [conditionLabel(condition)]
  if (rounds !== undefined) {
    parts.push(t('combat.conditionTimer', { count: rounds }))
  }
  if (sourceName !== undefined) {
    parts.push(t('combat.conditionSource', { name: sourceName }))
  }
  return parts.join(', ')
}

export function uniqueConditions(conditions: readonly string[]): string[] {
  return Array.from(new Set(conditions))
}

export function activeCombatant(
  combat: Pick<CombatState, 'combatants'>
): Combatant | null {
  return combat.combatants.find((combatant) => combatant.isActive) ?? null
}

/**
 * Core turn order: initiative descending, dexterity descending, then name/id.
 * A setup combat has no rolled initiative, so the engine's placement order is
 * kept instead of inventing a sort.
 */
export function sortForInitiative(
  combat: Pick<CombatState, 'combatants' | 'status'>
): Combatant[] {
  if (combat.status === 'setup') {
    return [...combat.combatants]
  }

  return [...combat.combatants].sort((left, right) => {
    if (right.initiative !== left.initiative) {
      return right.initiative - left.initiative
    }
    const leftDex = left.dexterity ?? 0
    const rightDex = right.dexterity ?? 0
    if (rightDex !== leftDex) {
      return rightDex - leftDex
    }
    const byName = left.name.localeCompare(right.name, 'ru')
    if (byName !== 0) return byName
    return left.id.localeCompare(right.id, 'ru')
  })
}

export function initiativeValueLabel(
  combatant: Combatant,
  status: CombatState['status']
): string {
  return status === 'setup' ? '—' : String(combatant.initiative)
}

export function livingEnemies(
  combat: Pick<CombatState, 'combatants'>
): Combatant[] {
  return combat.combatants.filter(
    (combatant) => combatant.kind === 'enemy' && isLiving(combatant)
  )
}

export function cellKey(cell: Cell): string {
  return `${cell.x},${cell.y}`
}

export function tokenForCombatant(
  tokens: readonly CombatToken[] | undefined,
  combatantId: string
): CombatToken | undefined {
  return tokens?.find((token) => token.combatantId === combatantId)
}

/** Maps every covered cell to its token, including footprints of size > 1. */
export function buildTokenMap(
  combat: Pick<CombatState, 'tokens' | 'combatants'>
): Map<string, CombatTokenView> {
  const byId = new Map(
    combat.combatants.map((combatant) => [combatant.id, combatant] as const)
  )
  const map = new Map<string, CombatTokenView>()

  for (const token of combat.tokens ?? []) {
    const combatant = byId.get(token.combatantId)
    if (combatant === undefined) continue

    const size = token.size ?? 1
    for (let dy = 0; dy < size; dy += 1) {
      for (let dx = 0; dx < size; dx += 1) {
        const cell = { x: token.cell.x + dx, y: token.cell.y + dy }
        map.set(cellKey(cell), {
          token,
          combatant,
          isAnchor: dx === 0 && dy === 0
        })
      }
    }
  }

  return map
}

export function tokenAtCell(
  tokensByCell: ReadonlyMap<string, CombatTokenView>,
  cell: Cell
): CombatTokenView | undefined {
  return tokensByCell.get(cellKey(cell))
}

export function combatantSpeed(combatant: Combatant): number {
  return combatant.speed ?? DEFAULT_SPEED
}

export function movementRemaining(combatant: Combatant): number {
  return Math.max(0, combatantSpeed(combatant) - Math.max(0, combatant.economy.movementUsed))
}

export function chebyshevDistance(left: Cell, right: Cell): number {
  return Math.max(Math.abs(left.x - right.x), Math.abs(left.y - right.y))
}

/**
 * UI-side movement hint. The engine remains authoritative: a destination may
 * still be rejected by walls, path rules, or action economy on dispatch.
 */
export function canMoveToCell(
  combat: Pick<CombatState, 'status' | 'setup' | 'combatants' | 'tokens'>,
  active: Combatant,
  cell: Cell,
  tokensByCell: ReadonlyMap<string, CombatTokenView>,
  t: Translate = defaultTranslate
): MoveCheck {
  const deny = (reason: string): MoveCheck => ({ allowed: false, reason, costFeet: 0 })

  if (combat.status !== 'active') return deny(t('combat.move.noCombat'))
  if (!isLiving(active)) return deny(t('combat.move.activeDown'))
  if (isIncapacitating(active.conditions)) {
    return deny(t('combat.move.incapacitated'))
  }
  if (combat.setup === undefined) return deny(t('combat.move.noGrid'))

  if (
    !Number.isInteger(cell.x) ||
    !Number.isInteger(cell.y) ||
    cell.x < 0 ||
    cell.y < 0 ||
    cell.x >= combat.setup.width ||
    cell.y >= combat.setup.height
  ) {
    return deny(t('combat.move.outside'))
  }

  const origin = tokenForCombatant(combat.tokens, active.id)
  if (origin === undefined) return deny(t('combat.move.noToken'))

  const occupant = tokensByCell.get(cellKey(cell))
  if (occupant !== undefined && occupant.combatant.id === active.id) {
    return deny(t('combat.move.alreadyHere'))
  }
  if (occupant !== undefined) {
    return deny(t('combat.move.occupied', { name: occupant.combatant.name }))
  }

  const distance = chebyshevDistance(origin.cell, cell)
  if (distance <= 0) return deny(t('combat.move.alreadyHere'))

  const costFeet = distance * FEET_PER_CELL
  const remaining = movementRemaining(active)
  if (costFeet > remaining) {
    return deny(t('combat.move.notEnough', { remaining }))
  }

  return {
    allowed: true,
    reason: t('combat.move.ok', { feet: costFeet }),
    costFeet
  }
}

export function bossStatus(
  combat: Pick<CombatState, 'phase' | 'combatants'>
): BossStatus | null {
  const phase = combat.phase ?? null
  if (phase === null) return null
  return {
    phase,
    combatant:
      combat.combatants.find((combatant) => combatant.id === phase.combatantId) ?? null
  }
}

export function bossPhaseLabel(
  phase: CombatPhase,
  t: Translate = defaultTranslate
): string {
  const name = phase.index >= 2 ? phase.phase2Name : phase.name
  return t('combat.bossPhase', { index: phase.index, name })
}
