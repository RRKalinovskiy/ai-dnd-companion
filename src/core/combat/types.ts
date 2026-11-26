import type {
  Cell,
  CombatantKind,
  CombatState,
  DeathSaves,
  DiceMode,
  HitPoints
} from '../../shared/contracts'
import type { Rng } from '../rng'

/**
 * Pure combat-core types for Phase 6 V0.
 *
 * Content supplies authored `EnemyArchetype` values; the state machine and the
 * scripted enemy AI consume them without importing `src/content`. That keeps
 * the core reusable from tests, the main-process sandbox, and later the game
 * service.
 */

export type EnemyBehavior = 'skirmisher' | 'soldier' | 'brute' | 'boss'

export type TargetPriority = 'lowest-hp' | 'nearest' | 'highest-threat'

export interface EnemyAttackProfile {
  name: string
  attackBonus: number
  damageExpression: string
  reachFeet: number
}

export interface BossTelegraphProfile {
  id: string
  name: string
  announcement: string
  attack: EnemyAttackProfile
  /** Rounds between the announcement and the strike. V0 uses 1. */
  delayRounds?: number
}

export interface BossPhaseProfile {
  phase2AtHpPercent: number
  phase2Name: string
  phase2Attack: EnemyAttackProfile
  phase2Speed?: number
  telegraph: BossTelegraphProfile
}

export interface EnemyArchetype {
  id: string
  name: string
  behavior: EnemyBehavior
  ac: number
  maxHp: number
  /** XP awarded when this enemy is defeated (DMG 2014 challenge rating table). */
  xp: number
  speed: number
  initiativeBonus: number
  dexterity: number
  attack: EnemyAttackProfile
  targetPriority: TargetPriority
  boss?: BossPhaseProfile
}

export type EnemyArchetypeRegistry = Readonly<Record<string, EnemyArchetype>>

export interface CombatMap {
  id: string
  width: number
  height: number
}

/** Inclusive-origin rectangle used for deterministic auto-placement. */
export interface SpawnZone {
  x: number
  y: number
  width: number
  height: number
}

export interface CombatantSeed {
  id: string
  name: string
  kind: CombatantKind
  characterId?: string
  hp: HitPoints
  ac: number
  speed?: number
  initiativeBonus?: number
  dexterity?: number
  conditions?: readonly string[]
  conditionTimers?: Record<string, number>
  conditionSources?: Record<string, string>
  conditionCasterIds?: Record<string, string>
  concentrationSpellId?: string
  archetypeId?: string
  /** Innate spell save DC for a sheet-less caster; control spells fall back to 13. */
  spellSaveDc?: number
  /** Pending demo death saves; absent unless the fight restores a dying hero. */
  deathSaves?: DeathSaves
}

export interface CombatTokenPlacement {
  combatantId: string
  cell: Cell
  size?: number
}

export interface CombatBossConfig {
  combatantId: string
  name: string
  phase2Name: string
  atHpPercent: number
}

export interface StartCombatInput {
  encounterId: string
  /**
   * Optional per-instance id. Production callers omit it and let the core mint
   * a unique id; deterministic tests may inject one.
   */
  combatId?: string
  map: CombatMap
  combatants: CombatantSeed[]
  /** Optional explicit placements; missing combatants are auto-placed. */
  tokens?: CombatTokenPlacement[]
  /** Deterministic auto-placement zones for party and enemies. */
  spawns?: {
    party: SpawnZone
    enemies: SpawnZone
  }
  objective?: string
  boss?: CombatBossConfig
  /** Enables the simplified demo death saves (Phase 8 W8.1). */
  deathSaves?: boolean
}

export interface MoveCombatantInput {
  combat: CombatState
  combatantId: string
  to: Cell
  /** Movement steps from the current cell, excluding the start cell. */
  path?: Cell[]
}

export interface AttackProfile {
  name?: string
  attackBonus: number
  damageExpression: string
  /** Validated against tokens when both are present. Defaults to 5 ft. */
  reachFeet?: number
}

export interface AttackCombatantInput {
  combat: CombatState
  actorId: string
  targetId: string
  profile: AttackProfile
  mode?: DiceMode
  /** Attacks granted by one Attack action. Defaults to 1. */
  maxAttacks?: number
  /** CON save bonus used when the target is concentrating and takes damage. */
  targetConcentrationSaveBonus?: number
  rng?: Rng
}

export interface CombatAttackResult {
  combat: CombatState
  hit: boolean
  critical: boolean
  damage: number
  roll: {
    natural: number
    total: number
    attackBonus: number
    targetAc: number
  }
}

export interface TelegraphAnnouncement {
  abilityId: string
  name: string
  announcement: string
  delayRounds?: number
}

export interface EnemyTurnPlan {
  combatantId: string
  archetypeId: string
  archetypeName: string
  targetId: string | null
  /** Steps to execute before attacking, excluding the current cell. */
  path: Cell[]
  attack: EnemyAttackProfile | null
  attackTargetId: string | null
  announceTelegraph: TelegraphAnnouncement | null
  clearTelegraph: boolean
  rationale: string
}
