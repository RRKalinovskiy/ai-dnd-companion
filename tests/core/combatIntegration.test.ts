import { describe, expect, it } from 'vitest'

import type { CombatState, GameSnapshot } from '@shared/contracts'
import { createInitialSnapshot } from '@content/seed'
import { beginCombat, startCombat } from '@core/combat/machine'
import type { CombatantSeed, StartCombatInput } from '@core/combat/types'
import { buildCombatResult } from '@core/combatResult'
import { reduceGameIntent } from '@core/engine'
import type { Rng } from '@core/rng'

/**
 * Cross-layer combat integration.
 *
 * These tests drive the public reducer/result boundary with authored-style
 * fixtures and a seeded RNG. They deliberately avoid storage, AI and the
 * renderer; the sandbox and GameService equivalents live in `tests/main`.
 */

const PLAYER_ID = 'pc-liyel'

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

function playerSeed(overrides: Partial<CombatantSeed> = {}): CombatantSeed {
  return {
    id: PLAYER_ID,
    name: 'Лиэль',
    kind: 'player',
    characterId: PLAYER_ID,
    hp: { current: 20, max: 20, temp: 0 },
    ac: 15,
    speed: 30,
    initiativeBonus: 20,
    dexterity: 20,
    conditions: [],
    ...overrides
  }
}

function enemySeed(id: string, overrides: Partial<CombatantSeed> = {}): CombatantSeed {
  return {
    id,
    name: 'Гоблин',
    kind: 'enemy',
    hp: { current: 30, max: 30, temp: 0 },
    ac: 10,
    speed: 30,
    initiativeBonus: 0,
    dexterity: 10,
    conditions: [],
    ...overrides
  }
}

interface ArenaOptions {
  width?: number
  height?: number
  boss?: StartCombatInput['boss']
  combatId?: string
}

interface Arena {
  setup: CombatState
  snapshot: GameSnapshot
}

function arena(
  combatants: CombatantSeed[],
  placements: Array<{ id: string; x: number; y: number }>,
  options: ArenaOptions = {}
): Arena {
  const setup = startCombat({
    encounterId: 'combat-integration',
    map: {
      id: 'combat-integration-map',
      width: options.width ?? 10,
      height: options.height ?? 10
    },
    combatants,
    tokens: placements.map((placement) => ({
      combatantId: placement.id,
      cell: { x: placement.x, y: placement.y }
    })),
    ...(options.boss === undefined ? {} : { boss: options.boss }),
    ...(options.combatId === undefined ? {} : { combatId: options.combatId })
  })

  return {
    setup,
    snapshot: { ...createInitialSnapshot(), combat: setup }
  }
}

function begun(arenaState: Arena, rng: Rng): GameSnapshot {
  return {
    ...arenaState.snapshot,
    combat: beginCombat(arenaState.setup, rng)
  }
}

function requireCombat(snapshot: GameSnapshot): CombatState {
  if (snapshot.combat === null) {
    throw new Error('missing combat')
  }
  return snapshot.combat
}

function combatant(combat: CombatState, id: string) {
  const found = combat.combatants.find((candidate) => candidate.id === id)
  if (found === undefined) {
    throw new Error(`missing combatant ${id}`)
  }
  return found
}

function tokenCell(combat: CombatState, id: string) {
  const token = combat.tokens?.find((candidate) => candidate.combatantId === id)
  if (token === undefined) {
    throw new Error(`missing token ${id}`)
  }
  return token.cell
}

function attackBattle(enemyOverrides: Partial<CombatantSeed> = {}): GameSnapshot {
  const state = arena(
    [playerSeed(), enemySeed('goblin-1', { ac: 17, ...enemyOverrides })],
    [
      { id: PLAYER_ID, x: 1, y: 1 },
      { id: 'goblin-1', x: 2, y: 1 }
    ]
  )
  return begun(state, sequenceRng(d20Face(20), d20Face(1)))
}

describe('combat integration: movement through reduceGameIntent', () => {
  function movementBattle(): GameSnapshot {
    const state = arena(
      [playerSeed(), enemySeed('goblin-1')],
      [
        { id: PLAYER_ID, x: 1, y: 1 },
        { id: 'goblin-1', x: 9, y: 9 }
      ]
    )
    return begun(state, sequenceRng(d20Face(20), d20Face(1)))
  }

  it('accepts an explicit adjacent path and a direct path, charging 5 ft per cell', () => {
    const start = movementBattle()

    const first = reduceGameIntent(start, {
      type: 'combat.move',
      combatantId: PLAYER_ID,
      to: { x: 3, y: 3 },
      path: [
        { x: 2, y: 2 },
        { x: 3, y: 3 }
      ]
    })
    expect(tokenCell(requireCombat(first), PLAYER_ID)).toEqual({ x: 3, y: 3 })
    expect(combatant(requireCombat(first), PLAYER_ID).economy.movementUsed).toBe(10)

    const second = reduceGameIntent(first, {
      type: 'combat.move',
      combatantId: PLAYER_ID,
      to: { x: 5, y: 5 }
    })
    expect(tokenCell(requireCombat(second), PLAYER_ID)).toEqual({ x: 5, y: 5 })
    expect(combatant(requireCombat(second), PLAYER_ID).economy.movementUsed).toBe(20)
  })

  it('allows a full-speed move and rejects the next step over budget', () => {
    const start = movementBattle()

    const moved = reduceGameIntent(start, {
      type: 'combat.move',
      combatantId: PLAYER_ID,
      to: { x: 7, y: 1 }
    })
    expect(combatant(requireCombat(moved), PLAYER_ID).economy.movementUsed).toBe(30)

    expect(() =>
      reduceGameIntent(moved, {
        type: 'combat.move',
        combatantId: PLAYER_ID,
        to: { x: 8, y: 1 }
      })
    ).toThrow(/Недостаточно движения/)

    expect(tokenCell(requireCombat(moved), PLAYER_ID)).toEqual({ x: 7, y: 1 })
    expect(combatant(requireCombat(moved), PLAYER_ID).economy.movementUsed).toBe(30)
  })

  it('rejects occupied destinations, occupied path cells and out-of-bounds moves', () => {
    const state = arena(
      [playerSeed(), enemySeed('goblin-1')],
      [
        { id: PLAYER_ID, x: 1, y: 1 },
        { id: 'goblin-1', x: 3, y: 1 }
      ]
    )
    const start = begun(state, sequenceRng(d20Face(20), d20Face(1)))

    expect(() =>
      reduceGameIntent(start, {
        type: 'combat.move',
        combatantId: PLAYER_ID,
        to: { x: 3, y: 1 }
      })
    ).toThrow(/занята/)

    expect(() =>
      reduceGameIntent(start, {
        type: 'combat.move',
        combatantId: PLAYER_ID,
        to: { x: 4, y: 1 },
        path: [
          { x: 2, y: 1 },
          { x: 3, y: 1 },
          { x: 4, y: 1 }
        ]
      })
    ).toThrow(/занята/)

    expect(() =>
      reduceGameIntent(start, {
        type: 'combat.move',
        combatantId: PLAYER_ID,
        to: { x: 10, y: 1 }
      })
    ).toThrow(/вне карты/)

    expect(() =>
      reduceGameIntent(start, {
        type: 'combat.move',
        combatantId: PLAYER_ID,
        to: { x: -1, y: 1 }
      })
    ).toThrow(/вне карты/)

    expect(tokenCell(requireCombat(start), PLAYER_ID)).toEqual({ x: 1, y: 1 })
    expect(combatant(requireCombat(start), PLAYER_ID).economy.movementUsed).toBe(0)
  })
})

describe('combat integration: attacks resolve against AC', () => {
  it('hits at exactly AC, applies weapon damage and spends the action', () => {
    // Sheet attack bonus is +7 (DEX 16, proficiency +4); AC 17 is an exact hit.
    const start = attackBattle()
    const after = reduceGameIntent(
      start,
      { type: 'combat.attack', actorId: PLAYER_ID, targetId: 'goblin-1' },
      sequenceRng(d20Face(10), dFace(4, 6))
    )
    const combat = requireCombat(after)

    expect(combatant(combat, 'goblin-1').hp.current).toBe(23)
    expect(combatant(combat, PLAYER_ID).economy.actionUsed).toBe(true)
    expect(combat.log.some((line) => line.includes('попадание'))).toBe(true)
    expect(combat.log.some((line) => line.includes('Урон: 7'))).toBe(true)
  })

  it('misses one point below AC and deals no damage', () => {
    const start = attackBattle()
    const after = reduceGameIntent(
      start,
      { type: 'combat.attack', actorId: PLAYER_ID, targetId: 'goblin-1' },
      sequenceRng(d20Face(9))
    )
    const combat = requireCombat(after)

    expect(combatant(combat, 'goblin-1').hp.current).toBe(30)
    expect(combatant(combat, PLAYER_ID).economy.actionUsed).toBe(true)
    expect(combat.log.some((line) => line.includes('промах'))).toBe(true)
    expect(combat.log.some((line) => line.includes('Урон:'))).toBe(false)
  })

  it('breaks enemy concentration on a failed save and removes sourced conditions', () => {
    const state = arena(
      [
        playerSeed(),
        enemySeed('goblin-1', {
          ac: 5,
          conditions: ['blessed'],
          conditionSources: { blessed: 'bless' },
          concentrationSpellId: 'bless'
        })
      ],
      [
        { id: PLAYER_ID, x: 1, y: 1 },
        { id: 'goblin-1', x: 2, y: 1 }
      ]
    )
    const start = begun(state, sequenceRng(d20Face(20), d20Face(1)))

    const after = reduceGameIntent(
      start,
      { type: 'combat.attack', actorId: PLAYER_ID, targetId: 'goblin-1' },
      sequenceRng(d20Face(10), dFace(4, 6), d20Face(1))
    )
    const goblin = combatant(requireCombat(after), 'goblin-1')

    expect(goblin.hp.current).toBe(23)
    expect(goblin.concentrationSpellId).toBeUndefined()
    expect(goblin.conditions).toEqual([])
    expect(goblin.conditionSources).toBeUndefined()
    expect(requireCombat(after).log.some((line) => line.includes('Концентрация'))).toBe(true)
  })

  it('uses the party CON save when an enemy damages a concentrating player', () => {
    const state = arena(
      [
        playerSeed({
          hp: { current: 20, max: 20, temp: 0 },
          ac: 15,
          conditions: ['blessed'],
          conditionSources: { blessed: 'bless' },
          concentrationSpellId: 'bless'
        }),
        enemySeed('goblin-1', {
          hp: { current: 7, max: 7, temp: 0 },
          ac: 15,
          initiativeBonus: 20,
          archetypeId: 'goblin'
        })
      ],
      [
        { id: PLAYER_ID, x: 1, y: 1 },
        { id: 'goblin-1', x: 2, y: 1 }
      ]
    )

    // Initiative: player 1, goblin 20. Goblin hits AC 15 (15 + 4), deals 6.
    // The player's CON save is +2, so d20 8 reaches DC 10 exactly.
    const after = reduceGameIntent(
      state.snapshot,
      { type: 'combat.begin' },
      sequenceRng(d20Face(1), d20Face(20), d20Face(15), dFace(4, 6), d20Face(8))
    )
    const player = combatant(requireCombat(after), PLAYER_ID)

    expect(player.hp.current).toBe(14)
    expect(player.concentrationSpellId).toBe('bless')
    expect(player.conditions).toEqual(['blessed'])
    expect(requireCombat(after).log.some((line) => line.includes('Концентрация'))).toBe(true)
    expect(requireCombat(after).log.some((line) => line.includes('сохранена'))).toBe(true)
  })

  it('transitions a boss to phase 2 once at the HP threshold', () => {
    const state = arena(
      [
        playerSeed(),
        enemySeed('crown-guard', {
          name: 'Страж короны',
          hp: { current: 95, max: 180, temp: 0 },
          ac: 18
        })
      ],
      [
        { id: PLAYER_ID, x: 1, y: 1 },
        { id: 'crown-guard', x: 2, y: 1 }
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
    const start = begun(state, sequenceRng(d20Face(20), d20Face(1)))

    // Natural 20 is a critical: 2d6 + 3 damage moves 95 HP below 50%.
    const first = reduceGameIntent(
      start,
      { type: 'combat.attack', actorId: PLAYER_ID, targetId: 'crown-guard' },
      sequenceRng(d20Face(20), dFace(4, 6), dFace(4, 6))
    )
    const firstCombat = requireCombat(first)
    expect(combatant(firstCombat, 'crown-guard').hp.current).toBe(84)
    expect(firstCombat.phase?.index).toBe(2)
    expect(firstCombat.phase?.changedAtRound).toBe(1)
    expect(firstCombat.phase?.telegraph).toBeNull()
    expect(firstCombat.log.filter((line) => line.startsWith('Фаза 2:'))).toHaveLength(1)

    // Extra Attack gives a second swing in the same turn; the phase must not fire twice.
    const second = reduceGameIntent(
      first,
      { type: 'combat.attack', actorId: PLAYER_ID, targetId: 'crown-guard' },
      sequenceRng(d20Face(20), dFace(1, 6), dFace(1, 6))
    )
    const secondCombat = requireCombat(second)
    expect(combatant(secondCombat, 'crown-guard').hp.current).toBe(79)
    expect(secondCombat.phase?.index).toBe(2)
    expect(secondCombat.phase?.changedAtRound).toBe(1)
    expect(secondCombat.log.filter((line) => line.startsWith('Фаза 2:'))).toHaveLength(1)
  })
})

describe('combat integration: outcome from a real fight', () => {
  it('auto-ends in victory when the last enemy drops and marks it dead', () => {
    const state = arena(
      [
        playerSeed(),
        enemySeed('goblin-1', {
          hp: { current: 1, max: 1, temp: 0 },
          ac: 17
        })
      ],
      [
        { id: PLAYER_ID, x: 1, y: 1 },
        { id: 'goblin-1', x: 2, y: 1 }
      ]
    )
    const start = begun(state, sequenceRng(d20Face(20), d20Face(1)))

    const ended = reduceGameIntent(
      start,
      { type: 'combat.attack', actorId: PLAYER_ID, targetId: 'goblin-1' },
      sequenceRng(d20Face(10), dFace(1, 6))
    )
    const combat = requireCombat(ended)
    const goblin = combatant(combat, 'goblin-1')

    expect(combat.status).toBe('ended')
    expect(goblin.hp.current).toBe(0)
    expect(goblin.conditions).toContain('dead')
    expect(combat.combatants.every((candidate) => !candidate.isActive)).toBe(true)

    const result = buildCombatResult({ combat, before: state.setup })
    expect(result.outcome).toBe('victory')
    expect(result.partyBefore[0]).toMatchObject({ id: PLAYER_ID, hp: 20 })
    expect(result.enemies).toEqual([{ id: 'goblin-1', name: 'Гоблин', defeated: true }])
    expect(result.keyEvents).toContain('Гоблин повержен.')
  })

  it('auto-ends in defeat when the party is down and keeps 0 HP as unconscious', () => {
    const state = arena(
      [
        playerSeed({ hp: { current: 1, max: 20, temp: 0 }, ac: 10 }),
        enemySeed('goblin-1', {
          hp: { current: 7, max: 7, temp: 0 },
          ac: 15,
          initiativeBonus: 20,
          archetypeId: 'goblin'
        })
      ],
      [
        { id: PLAYER_ID, x: 1, y: 1 },
        { id: 'goblin-1', x: 2, y: 1 }
      ]
    )

    // Initiative: player 1, goblin 20; the goblin hits and drops the PC to 0 HP.
    const ended = reduceGameIntent(
      state.snapshot,
      { type: 'combat.begin' },
      sequenceRng(d20Face(1), d20Face(20), d20Face(10), dFace(4, 6))
    )
    const combat = requireCombat(ended)
    const player = combatant(combat, PLAYER_ID)

    expect(combat.status).toBe('ended')
    expect(player.hp.current).toBe(0)
    expect(player.conditions).toContain('unconscious')
    expect(player.conditions).not.toContain('dead')

    const result = buildCombatResult({ combat, before: state.setup })
    expect(result.outcome).toBe('defeat')
    expect(result.partyBefore[0]).toMatchObject({ id: PLAYER_ID, hp: 1 })
    expect(result.partyAfter[0]).toMatchObject({
      id: PLAYER_ID,
      hp: 0,
      conditions: ['unconscious'],
      alive: true
    })
    expect(result.enemies).toEqual([{ id: 'goblin-1', name: 'Гоблин', defeated: false }])
  })
})

describe('combat integration: one combat id and one result per fight', () => {
  function oneHitArena(combatId?: string): Arena {
    return arena(
      [
        playerSeed(),
        enemySeed('goblin-1', {
          hp: { current: 1, max: 1, temp: 0 },
          ac: 17
        })
      ],
      [
        { id: PLAYER_ID, x: 1, y: 1 },
        { id: 'goblin-1', x: 2, y: 1 }
      ],
      combatId === undefined ? {} : { combatId }
    )
  }

  it('keeps the fight id, repeats the same resultId and makes a second end a no-op', () => {
    const state = oneHitArena('combat-integration-one')
    const start = begun(state, sequenceRng(d20Face(20), d20Face(1)))
    const ended = reduceGameIntent(
      start,
      { type: 'combat.attack', actorId: PLAYER_ID, targetId: 'goblin-1' },
      sequenceRng(d20Face(10), dFace(1, 6))
    )
    const combat = requireCombat(ended)
    expect(combat.id).toBe('combat-integration-one')

    const first = buildCombatResult({ combat, before: state.setup })
    const second = buildCombatResult({ combat, before: state.setup })
    expect(first.combatId).toBe('combat-integration-one')
    expect(second.resultId).toBe(first.resultId)
    expect(second.digest).toBe(first.digest)

    const repeatedEnd = reduceGameIntent(ended, { type: 'combat.end' })
    expect(requireCombat(repeatedEnd).id).toBe('combat-integration-one')
    expect(requireCombat(repeatedEnd)).toEqual(combat)

    // A later fight of the same encounter gets a fresh id and a fresh result.
    const nextState = oneHitArena()
    expect(nextState.setup.id).not.toBe('combat-integration-one')
    const nextStart = begun(nextState, sequenceRng(d20Face(20), d20Face(1)))
    const nextEnded = reduceGameIntent(
      nextStart,
      { type: 'combat.attack', actorId: PLAYER_ID, targetId: 'goblin-1' },
      sequenceRng(d20Face(10), dFace(1, 6))
    )
    const nextResult = buildCombatResult({
      combat: requireCombat(nextEnded),
      before: nextState.setup
    })
    expect(nextResult.combatId).toBe(nextState.setup.id)
    expect(nextResult.resultId).not.toBe(first.resultId)
  })
})
