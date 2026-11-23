import { describe, expect, it } from 'vitest'
import type { CombatState } from '@shared/contracts'
import { checkBossPhase } from '@core/combat/boss'
import {
  attackCombatant,
  beginCombat,
  endCombat,
  moveCombatant,
  nextTurn,
  startCombat
} from '@core/combat/machine'
import { createSeededRng, type Rng } from '@core/rng'
import type { CombatantSeed, StartCombatInput } from '@core/combat/types'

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
  overrides: Partial<CombatantSeed> = {}
): CombatantSeed {
  return {
    ...makeHero(id, name, overrides),
    kind: 'enemy'
  }
}

function makeInput(
  combatants: CombatantSeed[],
  overrides: Partial<StartCombatInput> = {}
): StartCombatInput {
  return {
    encounterId: 'test-arena',
    map: { id: 'test-map', width: 20, height: 12 },
    combatants,
    ...overrides
  }
}

function withTokens(
  input: StartCombatInput,
  placements: Array<{ id: string; x: number; y: number }>
): StartCombatInput {
  return {
    ...input,
    tokens: placements.map((placement) => ({
      combatantId: placement.id,
      cell: { x: placement.x, y: placement.y }
    }))
  }
}

function combatant(combat: CombatState, id: string) {
  const found = combat.combatants.find((candidate) => candidate.id === id)
  if (found === undefined) {
    throw new Error(`Combatant ${id} not found`)
  }
  return found
}

describe('combat state machine: setup and begin', () => {
  it('startCombat returns a setup with tokens and no initiative', () => {
    const input = withTokens(
      makeInput([makeHero('hero', 'Элара'), makeEnemy('goblin', 'Гоблин')], {
        objective: 'Выжить.'
      }),
      [
        { id: 'hero', x: 2, y: 2 },
        { id: 'goblin', x: 4, y: 2 }
      ]
    )
    const combat = startCombat(input)

    expect(combat.status).toBe('setup')
    expect(combat.round).toBe(1)
    expect(combat.turnIndex).toBe(0)
    expect(combat.combatants.every((candidate) => candidate.initiative === 0)).toBe(true)
    expect(combat.combatants.every((candidate) => !candidate.isActive)).toBe(true)
    expect(combat.setup).toEqual({
      mapId: 'test-map',
      width: 20,
      height: 12,
      objective: 'Выжить.'
    })
    expect(combat.tokens).toEqual([
      { combatantId: 'hero', cell: { x: 2, y: 2 }, size: 1 },
      { combatantId: 'goblin', cell: { x: 4, y: 2 }, size: 1 }
    ])
    expect(combat.phase).toBeNull()
    expect(combat.log[0]).toContain('Подготовка боя')
  })

  it('auto-places party and enemies deterministically inside their spawn zones', () => {
    const input = makeInput(
      [
        makeHero('hero', 'Элара'),
        makeHero('ally', 'Дорна'),
        makeEnemy('goblin', 'Гоблин')
      ],
      {
        combatId: 'combat-test-arena',
        spawns: {
          party: { x: 1, y: 1, width: 2, height: 3 },
          enemies: { x: 16, y: 4, width: 2, height: 3 }
        }
      }
    )

    const first = startCombat(input)
    const second = startCombat(structuredClone(input))

    expect(first).toEqual(second)
    expect(first.tokens).toEqual([
      { combatantId: 'hero', cell: { x: 1, y: 1 }, size: 1 },
      { combatantId: 'ally', cell: { x: 2, y: 1 }, size: 1 },
      { combatantId: 'goblin', cell: { x: 16, y: 4 }, size: 1 }
    ])
  })

  it('mints a unique combat id per fight and keeps encounterId separate', () => {
    const first = startCombat(makeInput([makeHero('hero', 'Элара')]))
    const second = startCombat(makeInput([makeHero('hero', 'Элара')]))

    expect(first.encounterId).toBe('test-arena')
    expect(second.encounterId).toBe('test-arena')
    expect(first.id).not.toBe(second.id)
    expect(first.id.startsWith('combat-test-arena-')).toBe(true)
    expect(second.id.startsWith('combat-test-arena-')).toBe(true)
  })

  it('rejects malformed setup input', () => {
    expect(() => startCombat(makeInput([]))).toThrow(/хотя бы один участник/)
    expect(() =>
      startCombat(
        makeInput([
          makeHero('same', 'Первый'),
          makeHero('same', 'Второй')
        ])
      )
    ).toThrow(/Повторяющийся идентификатор/)
    expect(() =>
      startCombat(
        withTokens(
          makeInput([makeHero('hero', 'Герой'), makeEnemy('goblin', 'Гоблин')]),
          [
            { id: 'hero', x: 1, y: 1 },
            { id: 'goblin', x: 1, y: 1 }
          ]
        )
      )
    ).toThrow(/пересекается/)
  })

  it('beginCombat rolls initiative, sorts, and activates exactly one combatant', () => {
    const combat = startCombat(
      withTokens(
        makeInput([
          makeHero('hero', 'Элара', { initiativeBonus: -1 }),
          makeEnemy('goblin', 'Гоблин', { initiativeBonus: 2 })
        ]),
        [
          { id: 'hero', x: 2, y: 2 },
          { id: 'goblin', x: 8, y: 2 }
        ]
      )
    )

    // Hero rolls 10 - 1 = 9; goblin rolls 20 + 2 = 22.
    const active = beginCombat(combat, sequenceRng(d20Face(10), d20Face(20)))

    expect(active.status).toBe('active')
    expect(active.round).toBe(1)
    expect(active.combatants.map((candidate) => candidate.id)).toEqual(['goblin', 'hero'])
    expect(active.turnIndex).toBe(0)
    expect(combatant(active, 'goblin').isActive).toBe(true)
    expect(combatant(active, 'hero').isActive).toBe(false)
    expect(combatant(active, 'goblin').initiative).toBe(22)
    expect(combatant(active, 'hero').initiative).toBe(9)
    expect(active.log.some((line) => line.includes('Инициатива: Гоблин — 22'))).toBe(true)
    expect(active.log.some((line) => line.includes('Ход: Гоблин'))).toBe(true)
    expect(combat.status).toBe('setup')
    expect(combat.combatants.every((candidate) => candidate.initiative === 0)).toBe(true)
  })

  it('rejects a second begin and a begin after end', () => {
    const setup = startCombat(
      withTokens(makeInput([makeHero('hero', 'Элара')]), [{ id: 'hero', x: 2, y: 2 }])
    )
    const active = beginCombat(setup, sequenceRng(d20Face(10)))

    expect(() => beginCombat(active, sequenceRng(d20Face(10)))).toThrow(/уже начался/)
    expect(() => beginCombat(endCombat(active), sequenceRng(d20Face(10)))).toThrow(
      /уже завершён/
    )
  })
})

describe('combat state machine: movement', () => {
  function battle(overrides: Partial<CombatantSeed> = {}, enemyCell = { x: 10, y: 10 }) {
    const setup = startCombat(
      withTokens(
        makeInput([
          makeHero('hero', 'Элара', overrides),
          makeEnemy('goblin', 'Гоблин', { hp: { current: 20, max: 20, temp: 0 } })
        ]),
        [
          { id: 'hero', x: 2, y: 2 },
          { id: 'goblin', x: enemyCell.x, y: enemyCell.y }
        ]
      )
    )
    return beginCombat(setup, sequenceRng(d20Face(20), d20Face(1)))
  }

  it('spends exactly 5 ft per Chebyshev step and blocks an over-budget move', () => {
    const combat = battle()

    const moved = moveCombatant({
      combat,
      combatantId: 'hero',
      to: { x: 8, y: 2 }
    })

    expect(combatant(moved, 'hero').economy.movementUsed).toBe(30)
    expect(moved.tokens?.find((token) => token.combatantId === 'hero')?.cell).toEqual({
      x: 8,
      y: 2
    })
    expect(moved.log.some((line) => line.includes('30 фт (30/30)'))).toBe(true)

    expect(() =>
      moveCombatant({ combat: moved, combatantId: 'hero', to: { x: 8, y: 3 } })
    ).toThrow(/Недостаточно движения/)
    expect(combatant(combat, 'hero').economy.movementUsed).toBe(0)
  })

  it('rejects a move beyond the speed budget before mutating state', () => {
    const combat = battle()

    expect(() =>
      moveCombatant({ combat, combatantId: 'hero', to: { x: 9, y: 2 } })
    ).toThrow(/Недостаточно движения/)
    expect(combatant(combat, 'hero').economy.movementUsed).toBe(0)
  })

  it('honours a reduced speed and a slower combatant', () => {
    const combat = battle({ speed: 20 })
    const moved = moveCombatant({ combat, combatantId: 'hero', to: { x: 6, y: 2 } })
    expect(combatant(moved, 'hero').economy.movementUsed).toBe(20)

    expect(() =>
      moveCombatant({ combat: moved, combatantId: 'hero', to: { x: 7, y: 2 } })
    ).toThrow(/Недостаточно движения/)
  })

  it('rejects occupied cells, out-of-bounds targets, and inactive combatants', () => {
    const combat = battle({}, { x: 4, y: 2 })

    expect(() =>
      moveCombatant({ combat, combatantId: 'hero', to: { x: 4, y: 2 } })
    ).toThrow(/занята/)

    expect(() =>
      moveCombatant({ combat, combatantId: 'hero', to: { x: 30, y: 2 } })
    ).toThrow(/вне карты/)

    expect(() =>
      moveCombatant({ combat, combatantId: 'goblin', to: { x: 9, y: 9 } })
    ).toThrow(/Сейчас не ход/)
  })

  it('validates an explicit path and charges its full length', () => {
    const combat = battle()

    const moved = moveCombatant({
      combat,
      combatantId: 'hero',
      to: { x: 4, y: 4 },
      path: [
        { x: 3, y: 3 },
        { x: 4, y: 4 }
      ]
    })

    expect(combatant(moved, 'hero').economy.movementUsed).toBe(10)

    expect(() =>
      moveCombatant({
        combat,
        combatantId: 'hero',
        to: { x: 4, y: 4 },
        path: [
          { x: 3, y: 3 },
          { x: 5, y: 5 }
        ]
      })
    ).toThrow(/соседних клеток/)
  })
})

describe('combat state machine: attacks', () => {
  function battle(targetOverrides: Partial<CombatantSeed> = {}) {
    const setup = startCombat(
      withTokens(
        makeInput([
          makeHero('hero', 'Элара'),
          makeEnemy('goblin', 'Гоблин', {
            hp: { current: 20, max: 20, temp: 0 },
            ...targetOverrides
          })
        ]),
        [
          { id: 'hero', x: 2, y: 2 },
          { id: 'goblin', x: 3, y: 2 }
        ]
      )
    )
    return beginCombat(setup, sequenceRng(d20Face(20), d20Face(1)))
  }

  it('hits against AC, applies damage and HP loss, and spends the attack action', () => {
    const combat = battle()
    // d20 = 10, +5 = 15 vs AC 15; damage 5 + 3 = 8.
    const result = attackCombatant({
      combat,
      actorId: 'hero',
      targetId: 'goblin',
      profile: { name: 'Меч', attackBonus: 5, damageExpression: '1d8+3' },
      rng: sequenceRng(d20Face(10), dFace(5, 8))
    })

    expect(result.hit).toBe(true)
    expect(result.critical).toBe(false)
    expect(result.damage).toBe(8)
    expect(result.roll).toEqual({ natural: 10, total: 15, attackBonus: 5, targetAc: 15 })
    expect(combatant(result.combat, 'goblin').hp.current).toBe(12)
    expect(combatant(result.combat, 'hero').economy.actionUsed).toBe(true)
    expect(result.combat.log.some((line) => line.includes('попадание'))).toBe(true)
    expect(result.combat.log.some((line) => line.includes('Урон: 8'))).toBe(true)
    expect(combatant(combat, 'goblin').hp.current).toBe(20)
  })

  it('misses below AC and deals no damage', () => {
    const combat = battle()
    const result = attackCombatant({
      combat,
      actorId: 'hero',
      targetId: 'goblin',
      profile: { attackBonus: 5, damageExpression: '1d8+3' },
      rng: sequenceRng(d20Face(5))
    })

    expect(result.hit).toBe(false)
    expect(result.damage).toBe(0)
    expect(combatant(result.combat, 'goblin').hp.current).toBe(20)
    expect(combatant(result.combat, 'hero').economy.actionUsed).toBe(true)
  })

  it('rejects a second attack after the action is spent', () => {
    const first = attackCombatant({
      combat: battle(),
      actorId: 'hero',
      targetId: 'goblin',
      profile: { attackBonus: 5, damageExpression: '1d8+3' },
      rng: sequenceRng(d20Face(10), dFace(5, 8))
    })

    expect(() =>
      attackCombatant({
        combat: first.combat,
        actorId: 'hero',
        targetId: 'goblin',
        profile: { attackBonus: 5, damageExpression: '1d8+3' },
        rng: sequenceRng(d20Face(10), dFace(5, 8))
      })
    ).toThrow(/Действие уже использовано/)
  })

  it('rejects an out-of-reach target before spending the action', () => {
    const setup = startCombat(
      withTokens(
        makeInput([
          makeHero('hero', 'Элара'),
          makeEnemy('goblin', 'Гоблин')
        ]),
        [
          { id: 'hero', x: 2, y: 2 },
          { id: 'goblin', x: 4, y: 2 }
        ]
      )
    )
    const combat = beginCombat(setup, sequenceRng(d20Face(20), d20Face(1)))

    expect(() =>
      attackCombatant({
        combat,
        actorId: 'hero',
        targetId: 'goblin',
        profile: { attackBonus: 5, damageExpression: '1d8+3', reachFeet: 5 },
        rng: sequenceRng(d20Face(10))
      })
    ).toThrow(/вне досягаемости/)
    expect(combatant(combat, 'hero').economy.actionUsed).toBe(false)
  })

  it('supports a reach weapon and multiple attacks per action', () => {
    const setup = startCombat(
      withTokens(
        makeInput([
          makeHero('hero', 'Элара'),
          makeEnemy('goblin', 'Гоблин', { hp: { current: 40, max: 40, temp: 0 } })
        ]),
        [
          { id: 'hero', x: 2, y: 2 },
          { id: 'goblin', x: 4, y: 2 }
        ]
      )
    )
    const combat = beginCombat(setup, sequenceRng(d20Face(20), d20Face(1)))
    const first = attackCombatant({
      combat,
      actorId: 'hero',
      targetId: 'goblin',
      profile: { attackBonus: 5, damageExpression: '1d8+3', reachFeet: 10 },
      maxAttacks: 2,
      rng: sequenceRng(d20Face(10), dFace(5, 8))
    })

    expect(combatant(first.combat, 'hero').economy.attacksRemaining).toBe(1)

    const second = attackCombatant({
      combat: first.combat,
      actorId: 'hero',
      targetId: 'goblin',
      profile: { attackBonus: 5, damageExpression: '1d8+3', reachFeet: 10 },
      maxAttacks: 2,
      rng: sequenceRng(d20Face(10), dFace(3, 8))
    })

    expect(combatant(second.combat, 'goblin').hp.current).toBe(40 - 8 - 6)
    expect(combatant(second.combat, 'hero').economy.attacksRemaining).toBe(0)
  })
})

describe('combat state machine: turns, end, and phases', () => {
  it('advances turns, skips the dead, and increments the round after the last turn', () => {
    const setup = startCombat(
      withTokens(
        makeInput([
          makeHero('first', 'Первый'),
          makeHero('second', 'Второй'),
          makeEnemy('goblin', 'Гоблин')
        ]),
        [
          { id: 'first', x: 1, y: 1 },
          { id: 'second', x: 2, y: 1 },
          { id: 'goblin', x: 15, y: 8 }
        ]
      )
    )
    // Initiative: first 20, second 10, goblin 1.
    const combat = beginCombat(
      setup,
      sequenceRng(d20Face(20), d20Face(10), d20Face(1))
    )

    const secondTurn = nextTurn(combat)
    expect(secondTurn.round).toBe(1)
    expect(combatant(secondTurn, 'second').isActive).toBe(true)
    expect(combatant(secondTurn, 'second').economy).toEqual(combatant(combat, 'second').economy)

    const enemyTurn = nextTurn(secondTurn)
    expect(enemyTurn.round).toBe(1)
    expect(combatant(enemyTurn, 'goblin').isActive).toBe(true)

    const wrapped = nextTurn(enemyTurn)
    expect(wrapped.round).toBe(2)
    expect(combatant(wrapped, 'first').isActive).toBe(true)
    expect(wrapped.log.some((line) => line.includes('Раунд 2'))).toBe(true)
  })

  it('ends a combat idempotently and refuses further turns', () => {
    const setup = startCombat(
      withTokens(
        makeInput([makeHero('hero', 'Элара'), makeEnemy('goblin', 'Гоблин')]),
        [
          { id: 'hero', x: 2, y: 2 },
          { id: 'goblin', x: 4, y: 2 }
        ]
      )
    )
    const combat = beginCombat(setup, sequenceRng(d20Face(20), d20Face(1)))
    const ended = endCombat(combat)

    expect(ended.status).toBe('ended')
    expect(ended.combatants.every((candidate) => !candidate.isActive)).toBe(true)
    expect(endCombat(ended)).toBe(ended)
    expect(() => nextTurn(ended)).toThrow(/уже завершён/)
  })

  function bossBattle(bossHp: number) {
    const setup = startCombat(
      withTokens(
        makeInput(
          [
            makeHero('hero', 'Элара'),
            makeEnemy('crown-guard', 'Страж короны', {
              hp: { current: bossHp, max: 180, temp: 0 }
            })
          ],
          {
            boss: {
              combatantId: 'crown-guard',
              name: 'Страж короны',
              phase2Name: 'Ярость короны',
              atHpPercent: 50
            }
          }
        ),
        [
          { id: 'hero', x: 2, y: 2 },
          { id: 'crown-guard', x: 3, y: 2 }
        ]
      )
    )
    return beginCombat(setup, sequenceRng(d20Face(20), d20Face(1)))
  }

  it('transitions a boss to phase 2 exactly once at the HP threshold', () => {
    const combat = bossBattle(96)
    const result = attackCombatant({
      combat,
      actorId: 'hero',
      targetId: 'crown-guard',
      profile: { attackBonus: 50, damageExpression: '1d10+5' },
      rng: sequenceRng(d20Face(10), dFace(5, 10))
    })

    expect(combatant(result.combat, 'crown-guard').hp.current).toBe(86)
    expect(result.combat.phase?.index).toBe(2)
    expect(result.combat.phase?.name).toBe('Страж короны')
    expect(result.combat.phase?.phase2Name).toBe('Ярость короны')
    expect(result.combat.phase?.changedAtRound).toBe(1)
    expect(result.combat.log.some((line) => line.includes('Фаза 2: Ярость короны'))).toBe(true)

    const stillPhase2 = checkBossPhase({
      ...result.combat,
      round: 3,
      combatants: result.combat.combatants.map((candidate) =>
        candidate.id === 'crown-guard'
          ? { ...candidate, hp: { ...candidate.hp, current: 10 } }
          : candidate
      )
    })
    expect(stillPhase2.phase?.index).toBe(2)
    expect(stillPhase2.phase?.changedAtRound).toBe(1)
  })

  it('does not transition above the threshold and transitions at exactly 50%', () => {
    const above = bossBattle(96)
    const notYet = checkBossPhase({
      ...above,
      combatants: above.combatants.map((candidate) =>
        candidate.id === 'crown-guard'
          ? { ...candidate, hp: { ...candidate.hp, current: 91 } }
          : candidate
      )
    })
    expect(notYet.phase?.index).toBe(1)

    const exactlyHalf = checkBossPhase({
      ...above,
      combatants: above.combatants.map((candidate) =>
        candidate.id === 'crown-guard'
          ? { ...candidate, hp: { ...candidate.hp, current: 90 } }
          : candidate
      )
    })
    expect(exactlyHalf.phase?.index).toBe(2)
    expect(exactlyHalf.phase?.changedAtRound).toBe(1)
  })
})

describe('combat state machine: determinism', () => {
  it('produces identical states for identical seeds and actions', () => {
    const run = (): CombatState => {
      const rng = createSeededRng(20261121)
      const setup = startCombat(
        withTokens(
          makeInput(
            [
              makeHero('hero', 'Элара'),
              makeEnemy('goblin', 'Гоблин', {
                hp: { current: 40, max: 40, temp: 0 }
              })
            ],
            { combatId: 'combat-determinism' }
          ),
          [
            { id: 'hero', x: 2, y: 2 },
            { id: 'goblin', x: 6, y: 2 }
          ]
        )
      )
      const active = beginCombat(setup, rng)
      const moved = moveCombatant({
        combat: active,
        combatantId: 'hero',
        to: { x: 5, y: 2 }
      })
      const attacked = attackCombatant({
        combat: moved,
        actorId: 'hero',
        targetId: 'goblin',
        profile: { attackBonus: 5, damageExpression: '1d8+3' },
        rng
      })
      return nextTurn(attacked.combat)
    }

    expect(run()).toEqual(run())
  })
})
