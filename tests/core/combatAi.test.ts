import { describe, expect, it } from 'vitest'
import type { CombatState } from '@shared/contracts'
import { enemyArchetypes } from '@content/enemies'
import {
  executeEnemyTurn,
  planEnemyTurn
} from '@core/combat/ai'
import { beginCombat, startCombat } from '@core/combat/machine'
import type { CombatantSeed, StartCombatInput } from '@core/combat/types'
import { createSeededRng, type Rng } from '@core/rng'

function sequenceRng(...values: number[]): Rng {
  let index = 0
  return () => {
    const value = values[index]
    index += 1
    if (value === undefined) {
      throw new Error('RNG sequence exhausted')
    }
    return value
  }
}

function d20Face(face: number): number {
  return (face - 1) / 20
}

function dFace(face: number, sides: number): number {
  return (face - 1) / sides
}

function makeHero(
  id: string,
  name: string,
  overrides: Partial<CombatantSeed> = {}
): CombatantSeed {
  return {
    id,
    name,
    kind: 'player',
    hp: { current: 20, max: 20, temp: 0 },
    ac: 15,
    speed: 30,
    initiativeBonus: 0,
    dexterity: 10,
    conditions: [],
    ...overrides
  }
}

function makeEnemy(
  id: string,
  name: string,
  archetypeId: string,
  overrides: Partial<CombatantSeed> = {}
): CombatantSeed {
  const archetype = enemyArchetypes[archetypeId]
  if (archetype === undefined) {
    throw new Error(`Unknown test archetype ${archetypeId}`)
  }
  return {
    id,
    name,
    kind: 'enemy',
    hp: { current: archetype.maxHp, max: archetype.maxHp, temp: 0 },
    ac: archetype.ac,
    speed: archetype.speed,
    initiativeBonus: archetype.initiativeBonus,
    dexterity: archetype.dexterity,
    conditions: [],
    archetypeId,
    ...overrides
  }
}

function makeInput(
  combatants: CombatantSeed[],
  placements: Array<{ id: string; x: number; y: number }>,
  overrides: Partial<StartCombatInput> = {}
): StartCombatInput {
  return {
    encounterId: 'ai-test',
    map: { id: 'ai-map', width: 20, height: 12 },
    combatants,
    tokens: placements.map((placement) => ({
      combatantId: placement.id,
      cell: { x: placement.x, y: placement.y }
    })),
    ...overrides
  }
}

function beginWithEnemyActive(input: StartCombatInput): CombatState {
  const setup = startCombat(input)
  const activeEnemy = setup.combatants.find((combatant) => combatant.kind === 'enemy')
  const order = setup.combatants.map((combatant) =>
    combatant.id === activeEnemy?.id ? d20Face(20) : d20Face(1)
  )
  return beginCombat(setup, sequenceRng(...order))
}

function combatant(combat: CombatState, id: string) {
  const found = combat.combatants.find((candidate) => candidate.id === id)
  if (found === undefined) {
    throw new Error(`Combatant ${id} not found`)
  }
  return found
}

describe('scripted enemy AI: target selection', () => {
  const placements = [
    { id: 'enemy', x: 5, y: 6 },
    { id: 'wounded', x: 8, y: 6 },
    { id: 'nearest', x: 5, y: 7 },
    { id: 'tank', x: 10, y: 10 }
  ]

  function battle(archetypeId: string): CombatState {
    return beginWithEnemyActive(
      makeInput(
        [
          makeEnemy('enemy', 'Враг', archetypeId),
          makeHero('wounded', 'Раненый', {
            hp: { current: 3, max: 20, temp: 0 },
            ac: 10
          }),
          makeHero('nearest', 'Ближний', {
            hp: { current: 20, max: 20, temp: 0 },
            ac: 10
          }),
          makeHero('tank', 'Танк', {
            hp: { current: 30, max: 30, temp: 0 },
            ac: 18
          })
        ],
        placements
      )
    )
  }

  it('goblin finishes the lowest-HP target even at greater distance', () => {
    const plan = planEnemyTurn({ combat: battle('goblin'), archetypes: enemyArchetypes })
    expect(plan?.targetId).toBe('wounded')
    expect(plan?.archetypeId).toBe('goblin')
  })

  it('hobgoblin holds the nearest target', () => {
    const plan = planEnemyTurn({ combat: battle('hobgoblin'), archetypes: enemyArchetypes })
    expect(plan?.targetId).toBe('nearest')
  })

  it('bugbear walks toward the highest-threat target', () => {
    const plan = planEnemyTurn({ combat: battle('bugbear'), archetypes: enemyArchetypes })
    expect(plan?.targetId).toBe('tank')
  })
})

describe('scripted enemy AI: actions', () => {
  function duel(archetypeId: string, combatId?: string): CombatState {
    return beginWithEnemyActive(
      makeInput(
        [
          makeEnemy('enemy', 'Враг', archetypeId),
          makeHero('hero', 'Герой', {
            hp: { current: 40, max: 40, temp: 0 },
            ac: 10
          }),
          makeEnemy('ally', 'Союзник врага', 'goblin')
        ],
        [
          { id: 'enemy', x: 2, y: 2 },
          { id: 'hero', x: 6, y: 2 },
          { id: 'ally', x: 2, y: 3 }
        ],
        combatId === undefined ? {} : { combatId }
      )
    )
  }

  it('each V0 archetype moves into range and attacks a party target', () => {
    const cases: Array<{
      id: string
      rng: Rng
      expectedDamage: number
    }> = [
      {
        id: 'goblin',
        // d20 10 + 4 = 14 vs AC 10; 1d6 = 4 + 2.
        rng: sequenceRng(d20Face(10), dFace(4, 6)),
        expectedDamage: 6
      },
      {
        id: 'hobgoblin',
        // d20 10 + 3 = 13; 1d8 = 4 + 1.
        rng: sequenceRng(d20Face(10), dFace(4, 8)),
        expectedDamage: 5
      },
      {
        id: 'bugbear',
        // d20 10 + 4 = 14; 2d8 = 4 + 5, +2.
        rng: sequenceRng(d20Face(10), dFace(4, 8), dFace(5, 8)),
        expectedDamage: 11
      }
    ]

    for (const testCase of cases) {
      const before = duel(testCase.id)
      const after = executeEnemyTurn({
        combat: before,
        archetypes: enemyArchetypes,
        rng: testCase.rng
      })

      expect(combatant(after, 'hero').hp.current).toBe(40 - testCase.expectedDamage)
      expect(combatant(after, 'ally').hp.current).toBe(7)
      expect(combatant(after, 'enemy').economy.actionUsed).toBe(true)
      expect(
        after.log.some((line) => line.includes(`Перемещение: ${combatant(after, 'enemy').name}`))
      ).toBe(true)
      expect(after.log.some((line) => line.includes('попадание'))).toBe(true)
      expect(before).not.toEqual(after)
      expect(combatant(before, 'hero').hp.current).toBe(40)
    }
  })

  it('is deterministic for the same state and seed', () => {
    const run = (): CombatState =>
      executeEnemyTurn({
        combat: duel('bugbear', 'combat-ai-determinism'),
        archetypes: enemyArchetypes,
        rng: createSeededRng(424242)
      })

    expect(run()).toEqual(run())
  })

  it('returns the same state when there is no active enemy', () => {
    const combat = duel('goblin')
    const noActive = {
      ...combat,
      combatants: combat.combatants.map((candidate) => ({
        ...candidate,
        isActive: false
      }))
    }
    expect(executeEnemyTurn({ combat: noActive, archetypes: enemyArchetypes })).toBe(noActive)
  })
})

describe('scripted enemy AI: boss telegraph', () => {
  function bossBattle(): CombatState {
    const setup = startCombat(
      makeInput(
        [
          makeHero('hero', 'Герой', {
            hp: { current: 40, max: 40, temp: 0 },
            ac: 15
          }),
          makeEnemy('crown-guard', 'Страж короны', 'crown-guard', {
            hp: { current: 90, max: 180, temp: 0 }
          })
        ],
        [
          { id: 'hero', x: 2, y: 2 },
          { id: 'crown-guard', x: 4, y: 2 }
        ],
        {
          boss: {
            combatantId: 'crown-guard',
            name: 'Страж короны',
            phase2Name: 'Ярость короны',
            atHpPercent: 50
          }
        }
      )
    )
    const active = beginCombat(setup, sequenceRng(d20Face(20), d20Face(1)))
    return {
      ...active,
      phase:
        active.phase === undefined || active.phase === null
          ? null
          : { ...active.phase, index: 2, changedAtRound: 1 },
      combatants: active.combatants.map((candidate) => ({
        ...candidate,
        isActive: candidate.id === 'crown-guard'
      }))
    }
  }

  it('announces the crown strike, waits one round, then executes it once', () => {
    const announced = executeEnemyTurn({
      combat: bossBattle(),
      archetypes: enemyArchetypes
    })

    expect(combatant(announced, 'hero').hp.current).toBe(40)
    expect(announced.phase?.telegraph).toMatchObject({
      abilityId: 'crown-strike',
      announcedAtRound: 1,
      readyAtRound: 2
    })
    expect(
      announced.log.some((line) => line.includes('Удар обрушится в следующем раунде'))
    ).toBe(true)

    const stillWaiting = executeEnemyTurn({
      combat: announced,
      archetypes: enemyArchetypes
    })
    expect(combatant(stillWaiting, 'hero').hp.current).toBe(40)
    expect(stillWaiting.phase?.telegraph?.abilityId).toBe('crown-strike')

    const ready = {
      ...announced,
      round: 2,
      combatants: announced.combatants.map((candidate) => ({
        ...candidate,
        isActive: candidate.id === 'crown-guard'
      }))
    }
    const struck = executeEnemyTurn({
      combat: ready,
      archetypes: enemyArchetypes,
      // d20 10 + 8 = 18 vs AC 15; 3d8 = 4 + 4 + 5, +5 = 18.
      rng: sequenceRng(d20Face(10), dFace(4, 8), dFace(4, 8), dFace(5, 8))
    })

    expect(combatant(struck, 'hero').hp.current).toBe(22)
    expect(struck.phase?.telegraph).toBeNull()
    expect(struck.log.some((line) => line.includes('Урон: 18'))).toBe(true)
  })
})
