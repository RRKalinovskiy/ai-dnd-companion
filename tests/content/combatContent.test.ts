import { describe, expect, it } from 'vitest'
import { CombatStateSchema } from '@shared/contracts'
import { executeEnemyTurn } from '@core/combat/ai'
import { nextTurn } from '@core/combat/machine'
import type { CombatantSeed } from '@core/combat/types'
import { createSeededRng } from '@core/rng'
import {
  CombatMapDefinitionSchema,
  EncounterDefinitionSchema,
  beginEncounterCombat,
  combatMaps,
  createEnemyCombatants,
  encounters,
  getCombatMap,
  getEncounter,
  listEncounters,
  startEncounterCombat
} from '@content/encounters'
import {
  EnemyArchetypeSchema,
  enemyArchetypes,
  getEnemyArchetype
} from '@content/enemies'

function makeHero(id: string, name: string): CombatantSeed {
  return {
    id,
    name,
    kind: 'player',
    hp: { current: 20, max: 20, temp: 0 },
    ac: 15,
    speed: 30,
    initiativeBonus: 0,
    dexterity: 10,
    conditions: []
  }
}

const party: CombatantSeed[] = [
  makeHero('hero-1', 'Элара'),
  makeHero('hero-2', 'Дорна')
]

function isInsideZone(
  cell: { x: number; y: number },
  zone: { x: number; y: number; width: number; height: number }
): boolean {
  return (
    cell.x >= zone.x &&
    cell.y >= zone.y &&
    cell.x < zone.x + zone.width &&
    cell.y < zone.y + zone.height
  )
}

describe('combat content schemas', () => {
  it('parses every authored archetype and encounter', () => {
    for (const archetype of Object.values(enemyArchetypes)) {
      expect(EnemyArchetypeSchema.parse(archetype)).toEqual(archetype)
    }
    for (const encounter of Object.values(encounters)) {
      expect(EncounterDefinitionSchema.parse(encounter)).toEqual(encounter)
    }
    for (const map of Object.values(combatMaps)) {
      expect(CombatMapDefinitionSchema.parse(map)).toEqual(map)
    }
  })

  it('rejects unknown fields instead of silently accepting them', () => {
    const goblin = getEnemyArchetype('goblin')
    expect(goblin).toBeDefined()
    const archetype = EnemyArchetypeSchema.safeParse({ ...goblin, lair: true })
    expect(archetype.success).toBe(false)

    const encounter = getEncounter('goblin-ambush')
    expect(encounter).toBeDefined()
    const parsed = EncounterDefinitionSchema.safeParse({
      ...encounter,
      legendary: true
    })
    expect(parsed.success).toBe(false)
  })

  it('keeps every reference inside authored content and inside the map', () => {
    const ids = new Set<string>()
    for (const encounter of listEncounters()) {
      expect(ids.has(encounter.id)).toBe(false)
      ids.add(encounter.id)

      const map = getCombatMap(encounter.mapId)
      expect(map).toBeDefined()
      if (map === undefined) {
        continue
      }

      expect(encounter.partySpawn.x + encounter.partySpawn.width).toBeLessThanOrEqual(map.width)
      expect(encounter.partySpawn.y + encounter.partySpawn.height).toBeLessThanOrEqual(map.height)
      expect(encounter.enemySpawn.x + encounter.enemySpawn.width).toBeLessThanOrEqual(map.width)
      expect(encounter.enemySpawn.y + encounter.enemySpawn.height).toBeLessThanOrEqual(map.height)

      let enemyCount = 0
      for (const group of encounter.groups) {
        expect(getEnemyArchetype(group.archetypeId)).toBeDefined()
        enemyCount += group.count
      }
      expect(enemyCount).toBeGreaterThanOrEqual(1)
      expect(enemyCount).toBeLessThanOrEqual(
        encounter.enemySpawn.width * encounter.enemySpawn.height
      )

      if (encounter.bossId !== undefined) {
        const bossGroup = encounter.groups.find(
          (group) => group.archetypeId === encounter.bossId
        )
        const bossArchetype = getEnemyArchetype(encounter.bossId)
        expect(bossGroup).toBeDefined()
        expect(bossArchetype?.boss).toBeDefined()
      }
    }
  })

  it('authors the V0 boss as 180 HP with a single 50% phase and one telegraph', () => {
    const boss = getEnemyArchetype('crown-guard')
    expect(boss).toBeDefined()
    expect(boss?.maxHp).toBe(180)
    expect(boss?.boss?.phase2AtHpPercent).toBe(50)
    expect(boss?.boss?.telegraph.id).toBe('crown-strike')
    expect(boss?.boss?.telegraph.attack.damageExpression).toBe('3d8+5')
    expect(Object.prototype.hasOwnProperty.call(boss, 'lair')).toBe(false)
    expect(Object.prototype.hasOwnProperty.call(boss, 'legendary')).toBe(false)
  })

  it('puts all three playable archetypes into goblin-ambush', () => {
    const ambush = getEncounter('goblin-ambush')
    expect(ambush).toBeDefined()
    const archetypes = new Set(ambush?.groups.map((group) => group.archetypeId))
    expect(archetypes).toEqual(new Set(['goblin', 'hobgoblin', 'bugbear']))
  })
})

describe('authored encounter composition and auto-placement', () => {
  it('creates deterministic enemy ids and stats', () => {
    const first = createEnemyCombatants('goblin-ambush')
    const second = createEnemyCombatants('goblin-ambush')

    expect(first).toEqual(second)
    expect(first.map((enemy) => enemy.id)).toEqual([
      'goblin-1',
      'goblin-2',
      'hobgoblin-1',
      'bugbear'
    ])
    expect(first.every((enemy) => enemy.kind === 'enemy')).toBe(true)
    expect(first.find((enemy) => enemy.archetypeId === 'bugbear')?.hp.max).toBe(27)
  })

  it('starts goblin-ambush in setup with per-instance ids and deterministic tokens', () => {
    const combat = startEncounterCombat('goblin-ambush', party)
    const copy = startEncounterCombat('goblin-ambush', structuredClone(party))

    expect(combat.id).not.toBe(copy.id)
    expect(combat.id.startsWith('combat-goblin-ambush-')).toBe(true)
    expect(copy.id.startsWith('combat-goblin-ambush-')).toBe(true)
    expect({ ...combat, id: 'combat-fixed' }).toEqual({ ...copy, id: 'combat-fixed' })
    expect(combat.status).toBe('setup')
    expect(combat.encounterId).toBe('goblin-ambush')
    expect(combat.setup).toMatchObject({ mapId: 'forest-road', width: 20, height: 12 })
    expect(combat.phase).toBeNull()
    expect(combat.tokens).toHaveLength(6)
    expect(CombatStateSchema.parse(combat)).toEqual(combat)

    const encounter = getEncounter('goblin-ambush')
    expect(encounter).toBeDefined()
    const seen = new Set<string>()
    for (const token of combat.tokens ?? []) {
      const key = `${token.cell.x},${token.cell.y}`
      expect(seen.has(key)).toBe(false)
      seen.add(key)
      expect(token.cell.x).toBeGreaterThanOrEqual(0)
      expect(token.cell.y).toBeGreaterThanOrEqual(0)
      expect(token.cell.x).toBeLessThan(20)
      expect(token.cell.y).toBeLessThan(12)

      const member = combat.combatants.find(
        (candidate) => candidate.id === token.combatantId
      )
      expect(member).toBeDefined()
      if (member?.kind === 'enemy') {
        expect(isInsideZone(token.cell, encounter?.enemySpawn ?? { x: 0, y: 0, width: 0, height: 0 })).toBe(true)
      } else {
        expect(isInsideZone(token.cell, encounter?.partySpawn ?? { x: 0, y: 0, width: 0, height: 0 })).toBe(true)
      }
    }
  })

  it('starts crown-hall with the boss phase and begin rolls initiative', () => {
    const setup = startEncounterCombat('crown-hall', party)
    expect(setup.status).toBe('setup')
    expect(setup.setup).toMatchObject({ mapId: 'crown-hall', width: 24, height: 14 })
    expect(setup.tokens).toHaveLength(5)
    expect(setup.phase).toMatchObject({
      combatantId: 'crown-guard',
      index: 1,
      name: 'Страж короны',
      phase2Name: 'Ярость короны',
      atHpPercent: 50,
      changedAtRound: null,
      telegraph: null
    })
    expect(setup.combatants.find((candidate) => candidate.id === 'crown-guard')?.hp.max).toBe(180)
    expect(CombatStateSchema.parse(setup)).toEqual(setup)

    const active = beginEncounterCombat('crown-hall', party, createSeededRng(101))
    expect(active.status).toBe('active')
    expect(active.round).toBe(1)
    expect(active.combatants.filter((candidate) => candidate.isActive)).toHaveLength(1)
    expect(active.phase?.index).toBe(1)
    expect(active.tokens).toHaveLength(5)
  })

  it('plays deterministic rounds of goblin-ambush with scripted enemies', () => {
    const rng = createSeededRng(9001)
    const durableParty = [
      makeHero('hero-1', 'Элара'),
      makeHero('hero-2', 'Дорна'),
      makeHero('hero-3', 'Кай'),
      makeHero('hero-4', 'Лиэль')
    ].map((hero) => ({ ...hero, hp: { current: 40, max: 40, temp: 0 } }))

    let combat = beginEncounterCombat('goblin-ambush', durableParty, rng)
    let steps = 0
    while (combat.status === 'active' && combat.round < 8 && steps < 120) {
      combat = executeEnemyTurn({ combat, archetypes: enemyArchetypes, rng })
      if (combat.status === 'ended') {
        break
      }
      combat = nextTurn(combat)
      steps += 1
    }

    expect(combat.round).toBeGreaterThanOrEqual(4)
    expect(combat.log.some((line) => line.includes('Перемещение:'))).toBe(true)
    expect(combat.log.some((line) => line.includes('попадание'))).toBe(true)
    expect(combat.tokens).toHaveLength(8)
  })
})
