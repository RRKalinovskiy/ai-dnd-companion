import { z } from 'zod'

import type { CombatState } from '../shared/contracts'
import { beginCombat, startCombat } from '../core/combat/machine'
import type {
  CombatantSeed,
  CombatMap,
  StartCombatInput
} from '../core/combat/types'
import type { Rng } from '../core/rng'
import { getEnemyArchetype } from './enemies'

/**
 * Authored V0 encounter and map definitions.
 *
 * Encounters own composition and deterministic spawn zones; the core owns
 * initiative, placement validation, movement, attacks, and phases. No renderer
 * or storage imports are allowed here.
 */

export const SpawnZoneSchema = z
  .object({
    x: z.number().int().min(0),
    y: z.number().int().min(0),
    width: z.number().int().min(1).max(100),
    height: z.number().int().min(1).max(100)
  })
  .strict()

export const CombatMapDefinitionSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(120),
    width: z.number().int().min(4).max(60),
    height: z.number().int().min(4).max(60)
  })
  .strict()

export const EnemyGroupSchema = z
  .object({
    archetypeId: z.string().min(1).max(100),
    count: z.number().int().min(1).max(12),
    idPrefix: z.string().min(1).max(80),
    name: z.string().min(1).max(120).optional()
  })
  .strict()

export const EncounterDefinitionSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(120),
    version: z.number().int().min(1),
    mapId: z.string().min(1).max(100),
    objective: z.string().min(1).max(300),
    partySpawn: SpawnZoneSchema,
    enemySpawn: SpawnZoneSchema,
    groups: z.array(EnemyGroupSchema).min(1).max(12),
    bossId: z.string().min(1).max(100).optional()
  })
  .strict()

export type CombatMapDefinition = z.infer<typeof CombatMapDefinitionSchema>
export type EncounterDefinition = z.infer<typeof EncounterDefinitionSchema>
export type EnemyGroup = z.infer<typeof EnemyGroupSchema>

export const combatMaps: Readonly<Record<string, CombatMapDefinition>> = {
  'forest-road': {
    id: 'forest-road',
    name: 'Лесная дорога',
    width: 20,
    height: 12
  },
  'crown-hall': {
    id: 'crown-hall',
    name: 'Зал короны',
    width: 24,
    height: 14
  }
}

export const encounters: Readonly<Record<string, EncounterDefinition>> = {
  'goblin-ambush': {
    id: 'goblin-ambush',
    name: 'Засада гоблинов',
    version: 1,
    mapId: 'forest-road',
    objective: 'Пробиться через засаду на лесной дороге.',
    partySpawn: { x: 1, y: 3, width: 2, height: 5 },
    enemySpawn: { x: 15, y: 2, width: 4, height: 8 },
    groups: [
      { archetypeId: 'goblin', count: 2, idPrefix: 'goblin', name: 'Гоблин' },
      { archetypeId: 'hobgoblin', count: 1, idPrefix: 'hobgoblin-1', name: 'Хобгоблин' },
      { archetypeId: 'bugbear', count: 1, idPrefix: 'bugbear', name: 'Медвежатник' }
    ]
  },
  'wolf-pack': {
    id: 'wolf-pack',
    name: 'Волчья стая',
    version: 1,
    mapId: 'forest-road',
    objective: 'Отбиться от голодной стаи волков на лесной дороге.',
    partySpawn: { x: 1, y: 4, width: 2, height: 4 },
    enemySpawn: { x: 14, y: 2, width: 5, height: 8 },
    groups: [
      { archetypeId: 'wolf', count: 4, idPrefix: 'wolf', name: 'Волк' }
    ]
  },
  'crown-hall': {
    id: 'crown-hall',
    name: 'Зал короны',
    version: 1,
    mapId: 'crown-hall',
    objective: 'Победить Стража короны и отобрать древнюю корону.',
    partySpawn: { x: 2, y: 4, width: 3, height: 6 },
    enemySpawn: { x: 18, y: 2, width: 5, height: 10 },
    groups: [
      { archetypeId: 'crown-guard', count: 1, idPrefix: 'crown-guard', name: 'Страж короны' },
      { archetypeId: 'hobgoblin', count: 2, idPrefix: 'hobgoblin', name: 'Почётный страж' }
    ],
    bossId: 'crown-guard'
  }
}

export const encounterIds = Object.freeze(Object.keys(encounters))

export function getEncounter(id: string): EncounterDefinition | undefined {
  return encounters[id]
}

export function getCombatMap(id: string): CombatMapDefinition | undefined {
  return combatMaps[id]
}

export function listEncounters(): readonly EncounterDefinition[] {
  return Object.freeze(Object.values(encounters))
}

/** Builds deterministic enemy combatant seeds from an authored encounter. */
export function createEnemyCombatants(encounterId: string): CombatantSeed[] {
  const encounter = requireEncounter(encounterId)
  const seeds: CombatantSeed[] = []
  const usedIds = new Set<string>()

  for (const group of encounter.groups) {
    const archetype = getEnemyArchetype(group.archetypeId)
    if (archetype === undefined) {
      throw new Error(
        `Encounter ${encounter.id} ссылается на неизвестный архетип ${group.archetypeId}.`
      )
    }

    for (let index = 0; index < group.count; index += 1) {
      const id =
        group.count === 1 ? group.idPrefix : `${group.idPrefix}-${index + 1}`
      if (usedIds.has(id)) {
        throw new Error(`Encounter ${encounter.id} создаёт повторяющийся id врага: ${id}.`)
      }
      usedIds.add(id)

      const name =
        group.name === undefined
          ? group.count === 1
            ? archetype.name
            : `${archetype.name} ${index + 1}`
          : group.count === 1
            ? group.name
            : `${group.name} ${index + 1}`

      seeds.push({
        id,
        name,
        kind: 'enemy',
        hp: { current: archetype.maxHp, max: archetype.maxHp, temp: 0 },
        ac: archetype.ac,
        speed: archetype.speed,
        initiativeBonus: archetype.initiativeBonus,
        dexterity: archetype.dexterity,
        conditions: [],
        archetypeId: archetype.id
      })
    }
  }

  return seeds
}

/**
 * XP for every defeated enemy in a finished combat. Defeated means 0 HP or
 * the explicit `dead` condition, matching `buildCombatResult`. Unknown
 * archetypes contribute 0 rather than throwing: a legacy or custom combatant
 * must not make the result unreachable.
 */
export function combatExperienceFor(combat: CombatState): number {
  let total = 0
  for (const combatant of combat.combatants) {
    if (combatant.kind !== 'enemy' || combatant.archetypeId === undefined) {
      continue
    }
    const defeated =
      combatant.hp.current <= 0 || combatant.conditions.includes('dead')
    if (!defeated) {
      continue
    }
    total += getEnemyArchetype(combatant.archetypeId)?.xp ?? 0
  }
  return total
}

/**
 * Assembles a core `StartCombatInput`: party seeds plus authored enemies, map,
 * spawn zones, objective, and boss config. The core validates every reference
 * and auto-places tokens deterministically.
 */
export function createEncounterBattle(
  encounterId: string,
  party: readonly CombatantSeed[]
): StartCombatInput {
  const encounter = requireEncounter(encounterId)
  const map = getCombatMap(encounter.mapId)
  if (map === undefined) {
    throw new Error(`Encounter ${encounter.id} ссылается на неизвестную карту ${encounter.mapId}.`)
  }

  const enemies = createEnemyCombatants(encounter.id)
  const boss = buildBossConfig(encounter, enemies)

  return {
    encounterId: encounter.id,
    map: toCombatMap(map),
    combatants: [...party, ...enemies],
    spawns: {
      party: { ...encounter.partySpawn },
      enemies: { ...encounter.enemySpawn }
    },
    objective: encounter.objective,
    deathSaves: true,
    ...(boss === undefined ? {} : { boss })
  }
}

/** Starts an authored encounter in `setup` (no initiative yet). */
export function startEncounterCombat(
  encounterId: string,
  party: readonly CombatantSeed[],
  options: { combatId?: string; deathSaves?: boolean } = {}
): CombatState {
  const input = createEncounterBattle(encounterId, party)
  return startCombat({
    ...input,
    deathSaves: options.deathSaves ?? input.deathSaves ?? true,
    ...(options.combatId === undefined ? {} : { combatId: options.combatId })
  })
}

/** Convenience for tests and the sandbox: setup plus a seeded `begin`. */
export function beginEncounterCombat(
  encounterId: string,
  party: readonly CombatantSeed[],
  rng: Rng = Math.random
): CombatState {
  return beginCombat(startEncounterCombat(encounterId, party), rng)
}

function buildBossConfig(
  encounter: EncounterDefinition,
  enemies: readonly CombatantSeed[]
): StartCombatInput['boss'] {
  if (encounter.bossId === undefined) {
    return undefined
  }

  const bossGroup = encounter.groups.find((group) => group.archetypeId === encounter.bossId)
  const bossArchetype = getEnemyArchetype(encounter.bossId)
  if (bossGroup === undefined || bossArchetype === undefined || bossArchetype.boss === undefined) {
    throw new Error(`Encounter ${encounter.id} объявляет босса без boss-профиля.`)
  }

  const bossSeed = enemies.find((seed) => seed.archetypeId === bossArchetype.id)
  if (bossSeed === undefined) {
    throw new Error(`Encounter ${encounter.id} не создаёт токен босса.`)
  }

  return {
    combatantId: bossSeed.id,
    name: bossArchetype.name,
    phase2Name: bossArchetype.boss.phase2Name,
    atHpPercent: bossArchetype.boss.phase2AtHpPercent
  }
}

function toCombatMap(map: CombatMapDefinition): CombatMap {
  return { id: map.id, width: map.width, height: map.height }
}

function requireEncounter(id: string): EncounterDefinition {
  const encounter = getEncounter(id.trim())
  if (encounter === undefined) {
    throw new Error(
      `Неизвестное столкновение: «${id}». Доступно: ${encounterIds.join(', ')}.`
    )
  }
  return encounter
}
