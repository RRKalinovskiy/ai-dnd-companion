import { describe, expect, it } from 'vitest'
import type { Combatant, CombatEconomy, CombatState } from '@shared/contracts'
import {
  endCombat,
  nextTurn,
  resolveAttack,
  startCombat,
  type CombatantSeed
} from '@core/combat'
import type { Rng } from '@core/rng'

/** A brand-new action economy, independent of `economy.ts` internals. */
function freshEconomy(): CombatEconomy {
  return {
    actionUsed: false,
    bonusActionUsed: false,
    reactionUsed: false,
    attacksRemaining: 0,
    movementUsed: 0,
    bonusActionSpellCast: false,
    leveledSpellCast: false
  }
}

/** A partially spent economy used to prove that turn transitions do not reset everyone. */
function spentEconomy(overrides: Partial<CombatEconomy> = {}): CombatEconomy {
  return {
    actionUsed: true,
    bonusActionUsed: true,
    reactionUsed: true,
    attacksRemaining: 1,
    movementUsed: 15,
    bonusActionSpellCast: true,
    leveledSpellCast: true,
    ...overrides
  }
}

/**
 * Deterministic RNG: returns the supplied values in order and fails if the
 * code under test asks for more randomness than the test planned.
 */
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

/** Maps a desired d20 face to a value the rng can return. */
function d20Face(face: number): number {
  return (face - 1) / 20
}

/** Maps a desired dN face to a value the rng can return. */
function dFace(face: number, sides: number): number {
  return (face - 1) / sides
}

function makeSeed(
  overrides: Partial<CombatantSeed> & Pick<CombatantSeed, 'id' | 'name'>
): CombatantSeed {
  return {
    kind: 'enemy',
    hp: { current: 10, max: 10, temp: 0 },
    ac: 15,
    initiative: 0,
    conditions: [],
    isActive: false,
    economy: freshEconomy(),
    ...overrides
  }
}

function makeCombatant(
  overrides: Partial<Combatant> & Pick<Combatant, 'id' | 'name'>
): Combatant {
  return {
    kind: 'enemy',
    hp: { current: 20, max: 20, temp: 0 },
    ac: 15,
    initiative: 10,
    conditions: [],
    isActive: false,
    economy: freshEconomy(),
    ...overrides
  }
}

function makeCombat(combatants: Combatant[]): CombatState {
  return {
    id: 'combat-test',
    encounterId: 'test',
    round: 1,
    turnIndex: 0,
    status: 'active',
    combatants,
    log: ['Бой начался.']
  }
}

function combatantById(combat: CombatState, id: string): Combatant {
  const combatant = combat.combatants.find((candidate) => candidate.id === id)
  if (combatant === undefined) {
    throw new Error(`Combatant ${id} not found in test state`)
  }
  return combatant
}

describe('startCombat', () => {
  it('rolls initiative and orders combatants from highest to lowest', () => {
    const seedA = makeSeed({ id: 'a', name: 'Альфа', initiativeBonus: 3 })
    const seedB = makeSeed({ id: 'b', name: 'Бета', initiativeBonus: 1 })

    // A: 1 + 3 = 4, B: 20 + 1 = 21.
    const combat = startCombat(
      { encounterId: 'ambush', combatants: [seedA, seedB] },
      sequenceRng(d20Face(1), d20Face(20))
    )

    expect(combat.status).toBe('active')
    expect(combat.round).toBe(1)
    expect(combat.turnIndex).toBe(0)
    expect(combat.combatants.map((combatant) => combatant.id)).toEqual(['b', 'a'])
    expect(combat.combatants[0]?.initiative).toBe(21)
    expect(combat.combatants[1]?.initiative).toBe(4)
    expect(combat.combatants[0]?.isActive).toBe(true)
    expect(combat.combatants[1]?.isActive).toBe(false)
    expect(combat.log.some((line) => line.includes('Инициатива: Бета — 21'))).toBe(true)
    expect(combat.log.some((line) => line.includes('Ход: Бета'))).toBe(true)
  })

  it('breaks initiative ties by Dexterity and then by name', () => {
    const slowDex = makeSeed({ id: 'slow', name: 'Альфа', dexterity: 10 })
    const fastDex = makeSeed({ id: 'fast', name: 'Бета', dexterity: 16 })

    const byDex = startCombat(
      { encounterId: 'ties', combatants: [slowDex, fastDex] },
      sequenceRng(d20Face(10), d20Face(10))
    )
    expect(byDex.combatants.map((combatant) => combatant.id)).toEqual(['fast', 'slow'])

    const anna = makeSeed({ id: 'anna', name: 'Анна', dexterity: 12 })
    const boris = makeSeed({ id: 'boris', name: 'Борис', dexterity: 12 })

    const byName = startCombat(
      { encounterId: 'ties', combatants: [boris, anna] },
      sequenceRng(d20Face(10), d20Face(10))
    )
    expect(byName.combatants.map((combatant) => combatant.id)).toEqual(['anna', 'boris'])
  })

  it('does not mutate the seed combatants', () => {
    const seeds = [
      makeSeed({ id: 'a', name: 'Альфа', initiativeBonus: 2 }),
      makeSeed({ id: 'b', name: 'Бета' })
    ]
    const snapshot = structuredClone(seeds)

    startCombat({ encounterId: 'test', combatants: seeds }, sequenceRng(0.5, 0.6))

    expect(seeds).toEqual(snapshot)
    expect(seeds[0]?.initiative).toBe(0)
    expect(seeds[0]?.isActive).toBe(false)
  })

  it('gives every combatant a fresh independent economy', () => {
    const fresh = makeSeed({ id: 'fresh', name: 'Свежий' })
    const dirty = makeSeed({ id: 'dirty', name: 'Потрёпанный', economy: spentEconomy() })
    const seeds = [fresh, dirty]
    const snapshot = structuredClone(seeds)

    const combat = startCombat(
      { encounterId: 'economy', combatants: seeds },
      sequenceRng(d20Face(10), d20Face(5))
    )

    for (const combatant of combat.combatants) {
      expect(combatant.economy).toEqual(freshEconomy())
    }
    // Every combatant owns its own object, so spending for one cannot leak.
    expect(combat.combatants[0]?.economy).not.toBe(combat.combatants[1]?.economy)
    expect(combat.combatants[0]?.economy).not.toBe(fresh.economy)

    // Exactly one combatant holds the turn.
    expect(combat.combatants.filter((combatant) => combatant.isActive)).toHaveLength(1)

    // The seed's spent economy and its object identity stay untouched.
    expect(seeds).toEqual(snapshot)
    expect(dirty.economy).toEqual(spentEconomy())
  })

  it('rejects an empty combat, duplicate ids, and a fully defeated party', () => {
    expect(() => startCombat({ encounterId: 'empty', combatants: [] })).toThrow(
      /хотя бы один участник/
    )

    expect(() =>
      startCombat({
        encounterId: 'dupes',
        combatants: [
          makeSeed({ id: 'same', name: 'Первый' }),
          makeSeed({ id: 'same', name: 'Второй' })
        ]
      })
    ).toThrow(/Повторяющийся идентификатор/)

    expect(() =>
      startCombat({
        encounterId: 'dead',
        combatants: [makeSeed({ id: 'dead', name: 'Мёртвый', hp: { current: 0, max: 10, temp: 0 } })]
      })
    ).toThrow(/все участники уже повержены/i)
  })
})

describe('resolveAttack', () => {
  const actor = makeCombatant({
    id: 'actor',
    name: 'Герой',
    kind: 'player',
    isActive: true
  })
  const target = makeCombatant({
    id: 'target',
    name: 'Гоблин',
    ac: 15,
    hp: { current: 20, max: 20, temp: 0 }
  })

  it('hits when d20 + attackBonus reaches AC and applies damage', () => {
    const combat = makeCombat([actor, target])
    const before = structuredClone(combat)

    const result = resolveAttack({
      combat,
      actorId: 'actor',
      targetId: 'target',
      attackBonus: 5,
      damageExpression: '1d8+3',
      // d20 = 10, damage die = 5.
      rng: sequenceRng(d20Face(10), dFace(5, 8))
    })

    expect(result.hit).toBe(true)
    expect(result.critical).toBe(false)
    expect(result.damage).toBe(8)
    expect(result.roll).toEqual({
      natural: 10,
      total: 15,
      attackBonus: 5,
      targetAc: 15
    })
    expect(combatantById(result.combat, 'target').hp.current).toBe(12)
    expect(result.combat.log.some((line) => line.includes('попадание'))).toBe(true)
    expect(result.combat.log.some((line) => line.includes('Урон: 8'))).toBe(true)

    // Input is untouched.
    expect(combat).toEqual(before)
    expect(result.combat).not.toBe(combat)
    expect(result.combat.combatants).not.toBe(combat.combatants)
  })

  it('does not spend action economy: that is the engine responsibility', () => {
    const armedActor = {
      ...actor,
      economy: spentEconomy({ actionUsed: false, bonusActionUsed: false, attacksRemaining: 2 })
    }
    const combat = makeCombat([armedActor, target])
    const economyBefore = structuredClone(armedActor.economy)

    const result = resolveAttack({
      combat,
      actorId: 'actor',
      targetId: 'target',
      attackBonus: 5,
      damageExpression: '1d8+3',
      rng: sequenceRng(d20Face(10), dFace(5, 8))
    })

    expect(combatantById(result.combat, 'actor').economy).toEqual(economyBefore)
  })

  it('misses below AC and rolls no damage', () => {
    const combat = makeCombat([actor, target])
    const before = structuredClone(combat)

    const result = resolveAttack({
      combat,
      actorId: 'actor',
      targetId: 'target',
      attackBonus: 5,
      damageExpression: '1d8+3',
      // d20 = 5; the lack of a second value proves no damage was rolled.
      rng: sequenceRng(d20Face(5))
    })

    expect(result.hit).toBe(false)
    expect(result.critical).toBe(false)
    expect(result.damage).toBe(0)
    expect(combatantById(result.combat, 'target').hp.current).toBe(20)
    expect(combat).toEqual(before)
  })

  it('treats a natural 1 as an automatic miss even against a low AC', () => {
    const weakTarget = { ...target, ac: 2 }
    const combat = makeCombat([actor, weakTarget])

    const result = resolveAttack({
      combat,
      actorId: 'actor',
      targetId: 'target',
      attackBonus: 20,
      damageExpression: '1d8+3',
      rng: sequenceRng(d20Face(1))
    })

    expect(result.hit).toBe(false)
    expect(result.roll.natural).toBe(1)
    expect(result.combat.log.some((line) => line.includes('натуральная 1'))).toBe(true)
  })

  it('crits on a natural 20, doubles dice and adds the modifier once', () => {
    const combat = makeCombat([actor, target])
    const before = structuredClone(combat)

    const result = resolveAttack({
      combat,
      actorId: 'actor',
      targetId: 'target',
      attackBonus: 5,
      damageExpression: '1d8+3',
      // d20 = 20; the doubled expression is 2d8+3, dice show 1 and 5.
      rng: sequenceRng(d20Face(20), dFace(1, 8), dFace(5, 8))
    })

    expect(result.hit).toBe(true)
    expect(result.critical).toBe(true)
    expect(result.damage).toBe(9)
    expect(combatantById(result.combat, 'target').hp.current).toBe(11)
    expect(result.combat.log.some((line) => line.includes('критическое'))).toBe(true)
    expect(result.combat.log.some((line) => line.includes('2d8+3'))).toBe(true)
    expect(combat).toEqual(before)
  })

  it('a natural 20 hits even when the total is below AC', () => {
    const armoured = { ...target, ac: 30 }
    const combat = makeCombat([actor, armoured])

    const result = resolveAttack({
      combat,
      actorId: 'actor',
      targetId: 'target',
      attackBonus: 0,
      damageExpression: '1d4',
      rng: sequenceRng(d20Face(20), dFace(4, 4), dFace(2, 4))
    })

    expect(result.hit).toBe(true)
    expect(result.critical).toBe(true)
    expect(result.damage).toBe(6)
  })

  it('lets temporary HP absorb damage first', () => {
    const shielded = {
      ...target,
      hp: { current: 20, max: 20, temp: 5 }
    }
    const combat = makeCombat([actor, shielded])

    const result = resolveAttack({
      combat,
      actorId: 'actor',
      targetId: 'target',
      attackBonus: 5,
      damageExpression: '1d8+3',
      rng: sequenceRng(d20Face(10), dFace(5, 8))
    })

    const updated = combatantById(result.combat, 'target')
    expect(updated.hp).toEqual({ current: 17, max: 20, temp: 0 })
    expect(updated.conditions).toEqual([])
  })

  it('marks a defeated enemy as dead and a defeated ally as unconscious', () => {
    const fragileEnemy = { ...target, hp: { current: 5, max: 5, temp: 0 } }
    const enemyCombat = makeCombat([actor, fragileEnemy])

    const enemyResult = resolveAttack({
      combat: enemyCombat,
      actorId: 'actor',
      targetId: 'target',
      attackBonus: 5,
      damageExpression: '1d8+3',
      rng: sequenceRng(d20Face(10), dFace(5, 8))
    })

    const deadEnemy = combatantById(enemyResult.combat, 'target')
    expect(deadEnemy.hp.current).toBe(0)
    expect(deadEnemy.conditions).toContain('dead')
    expect(deadEnemy.isActive).toBe(false)

    const fragileAlly = {
      ...target,
      kind: 'player' as const,
      hp: { current: 5, max: 5, temp: 0 }
    }
    const allyCombat = makeCombat([actor, fragileAlly])

    const allyResult = resolveAttack({
      combat: allyCombat,
      actorId: 'actor',
      targetId: 'target',
      attackBonus: 5,
      damageExpression: '1d8+3',
      rng: sequenceRng(d20Face(10), dFace(5, 8))
    })

    expect(combatantById(allyResult.combat, 'target').conditions).toContain('unconscious')
  })

  it('rejects invalid targets, defeated combatants, and inactive combat', () => {
    expect(() =>
      resolveAttack({
        combat: makeCombat([actor, target]),
        actorId: 'actor',
        targetId: 'missing',
        attackBonus: 5,
        damageExpression: '1d8+3',
        rng: sequenceRng(d20Face(10))
      })
    ).toThrow(/не найден/i)

    expect(() =>
      resolveAttack({
        combat: makeCombat([actor, target]),
        actorId: 'actor',
        targetId: 'actor',
        attackBonus: 5,
        damageExpression: '1d8+3',
        rng: sequenceRng(d20Face(10))
      })
    ).toThrow(/самого себя/i)

    expect(() =>
      resolveAttack({
        combat: makeCombat([actor, target]),
        actorId: 'actor',
        targetId: 'target',
        attackBonus: 5,
        damageExpression: 'eight-sided',
        rng: sequenceRng(d20Face(10))
      })
    ).toThrow(/Не удалось рассчитать урон/)

    const deadTarget = { ...target, hp: { current: 0, max: 20, temp: 0 } }
    expect(() =>
      resolveAttack({
        combat: makeCombat([actor, deadTarget]),
        actorId: 'actor',
        targetId: 'target',
        attackBonus: 5,
        damageExpression: '1d8+3',
        rng: sequenceRng(d20Face(10))
      })
    ).toThrow(/уже повержен/i)

    expect(() =>
      resolveAttack({
        combat: { ...makeCombat([actor, target]), status: 'ended' },
        actorId: 'actor',
        targetId: 'target',
        attackBonus: 5,
        damageExpression: '1d8+3',
        rng: sequenceRng(d20Face(10))
      })
    ).toThrow(/уже завершён/i)
  })
})

describe('resolveAttack concentration', () => {
  const actor = makeCombatant({
    id: 'actor',
    name: 'Герой',
    kind: 'player',
    isActive: true
  })

  function concentratingTarget(overrides: Partial<Combatant> = {}): Combatant {
    return makeCombatant({
      id: 'target',
      name: 'Гоблин',
      hp: { current: 40, max: 40, temp: 0 },
      concentrationSpellId: 'faerie-fire',
      conditions: ['faerie-fired'],
      conditionSources: { 'faerie-fired': 'faerie-fire' },
      conditionTimers: { 'faerie-fired': 3 },
      ...overrides
    })
  }

  it('breaks concentration and removes its conditions on a failed save', () => {
    const target = concentratingTarget()
    const combat = makeCombat([actor, target])
    const before = structuredClone(combat)

    const result = resolveAttack({
      combat,
      actorId: 'actor',
      targetId: 'target',
      attackBonus: 5,
      damageExpression: '1d8+3',
      targetConcentrationSaveBonus: 1,
      // Hit: 10 + 5 = 15 vs AC 15. Damage: 5 + 3 = 8, DC 10.
      // Save: 3 + 1 = 4 < 10.
      rng: sequenceRng(d20Face(10), dFace(5, 8), d20Face(3))
    })

    const updated = combatantById(result.combat, 'target')
    expect(updated.concentrationSpellId).toBeUndefined()
    expect(Object.prototype.hasOwnProperty.call(updated, 'concentrationSpellId')).toBe(false)
    expect(updated.conditions).toEqual([])
    expect(updated.conditionSources).toBeUndefined()
    expect(updated.conditionTimers).toBeUndefined()
    expect(updated.hp.current).toBe(32)
    expect(result.combat.log).toContain(
      'Концентрация Гоблин на «faerie-fire» прервана (DC 10).'
    )

    // The input state, including nested condition dictionaries, is untouched.
    expect(combat).toEqual(before)
    expect(result.combat).not.toBe(combat)
    expect(result.combat.combatants).not.toBe(combat.combatants)
  })

  it('keeps concentration and its conditions on a successful save', () => {
    const target = concentratingTarget()
    const combat = makeCombat([actor, target])
    const before = structuredClone(combat)

    const result = resolveAttack({
      combat,
      actorId: 'actor',
      targetId: 'target',
      attackBonus: 5,
      damageExpression: '1d8+3',
      // Damage 8, DC 10. The omitted bonus defaults to 0: 15 >= 10.
      rng: sequenceRng(d20Face(10), dFace(5, 8), d20Face(15))
    })

    const updated = combatantById(result.combat, 'target')
    expect(updated.concentrationSpellId).toBe('faerie-fire')
    expect(updated.conditions).toEqual(['faerie-fired'])
    expect(updated.conditionSources).toEqual({ 'faerie-fired': 'faerie-fire' })
    expect(updated.conditionTimers).toEqual({ 'faerie-fired': 3 })
    expect(result.combat.log).toContain('Концентрация Гоблин сохранена (DC 10, проверка 15).')
    expect(combat).toEqual(before)
  })

  it('does not check concentration when the target is not concentrating', () => {
    const target = makeCombatant({ id: 'target', name: 'Гоблин' })
    const combat = makeCombat([actor, target])

    const result = resolveAttack({
      combat,
      actorId: 'actor',
      targetId: 'target',
      attackBonus: 5,
      damageExpression: '1d8+3',
      // Only attack and damage dice: an extra roll would exhaust the sequence.
      rng: sequenceRng(d20Face(10), dFace(5, 8))
    })

    expect(result.hit).toBe(true)
    expect(combatantById(result.combat, 'target').concentrationSpellId).toBeUndefined()
    expect(result.combat.log.some((line) => line.includes('Концентрация'))).toBe(false)
  })

  it('cleans up conditions from the broken spell across the whole combat', () => {
    const target = concentratingTarget({
      conditions: ['faerie-fired', 'prone'],
      conditionSources: { 'faerie-fired': 'faerie-fire', prone: 'trip' },
      conditionTimers: { 'faerie-fired': 3, prone: 2 }
    })
    const bystander = makeCombatant({
      id: 'bystander',
      name: 'Соратник',
      kind: 'player',
      conditions: ['faerie-fired', 'blessed'],
      conditionSources: { 'faerie-fired': 'faerie-fire', blessed: 'bless' },
      conditionTimers: { 'faerie-fired': 1, blessed: 5 }
    })
    const combat = makeCombat([actor, target, bystander])

    const result = resolveAttack({
      combat,
      actorId: 'actor',
      targetId: 'target',
      attackBonus: 5,
      damageExpression: '1d8+3',
      // Damage 8, DC 10. Save: 2 < 10.
      rng: sequenceRng(d20Face(10), dFace(5, 8), d20Face(2))
    })

    const updatedTarget = combatantById(result.combat, 'target')
    expect(updatedTarget.conditions).toEqual(['prone'])
    expect(updatedTarget.conditionSources).toEqual({ prone: 'trip' })
    expect(updatedTarget.conditionTimers).toEqual({ prone: 2 })

    const updatedBystander = combatantById(result.combat, 'bystander')
    expect(updatedBystander.conditions).toEqual(['blessed'])
    expect(updatedBystander.conditionSources).toEqual({ blessed: 'bless' })
    expect(updatedBystander.conditionTimers).toEqual({ blessed: 5 })
  })

  it('makes no check when the hit deals zero damage', () => {
    const target = concentratingTarget()
    const combat = makeCombat([actor, target])

    const result = resolveAttack({
      combat,
      actorId: 'actor',
      targetId: 'target',
      attackBonus: 5,
      damageExpression: '1d4-4',
      // Attack hits; damage die 4 gives exactly 0. No save roll is planned.
      rng: sequenceRng(d20Face(10), dFace(4, 4))
    })

    expect(result.hit).toBe(true)
    expect(result.damage).toBe(0)
    expect(combatantById(result.combat, 'target').concentrationSpellId).toBe('faerie-fire')
    expect(result.combat.log.some((line) => line.includes('Концентрация'))).toBe(false)
  })

  it('makes no check on a miss', () => {
    const target = concentratingTarget()
    const combat = makeCombat([actor, target])

    const result = resolveAttack({
      combat,
      actorId: 'actor',
      targetId: 'target',
      attackBonus: 5,
      damageExpression: '1d8+3',
      // d20 = 5: 10 vs AC 15 is a miss; no damage and no save.
      rng: sequenceRng(d20Face(5))
    })

    expect(result.hit).toBe(false)
    expect(result.damage).toBe(0)
    expect(combatantById(result.combat, 'target').concentrationSpellId).toBe('faerie-fire')
    expect(result.combat.log.some((line) => line.includes('Концентрация'))).toBe(false)
  })
})

describe('nextTurn', () => {
  it('skips defeated combatants and starts a new round after the last turn', () => {
    const first = makeCombatant({
      id: 'first',
      name: 'Первый',
      isActive: true,
      economy: spentEconomy()
    })
    const dead = makeCombatant({ id: 'dead', name: 'Мёртвый', hp: { current: 0, max: 10, temp: 0 } })
    const third = makeCombatant({ id: 'third', name: 'Третий', economy: spentEconomy() })

    const combat = makeCombat([first, dead, third])
    const afterSkip = nextTurn(combat)

    expect(afterSkip.turnIndex).toBe(2)
    expect(afterSkip.round).toBe(1)
    expect(combatantById(afterSkip, 'third').isActive).toBe(true)
    expect(combatantById(afterSkip, 'first').isActive).toBe(false)
    expect(combatantById(afterSkip, 'dead').isActive).toBe(false)
    expect(afterSkip.combatants.filter((combatant) => combatant.isActive)).toHaveLength(1)

    const afterWrap = nextTurn(afterSkip)

    expect(afterWrap.turnIndex).toBe(0)
    expect(afterWrap.round).toBe(2)
    expect(combatantById(afterWrap, 'first').isActive).toBe(true)
    expect(afterWrap.log.some((line) => line.includes('Раунд 2'))).toBe(true)

    // Input states are untouched.
    expect(combat.turnIndex).toBe(0)
    expect(combat.round).toBe(1)
    expect(afterSkip.round).toBe(1)
  })

  it('resets only the incoming combatant economy and leaves the rest untouched', () => {
    const first = makeCombatant({
      id: 'first',
      name: 'Первый',
      isActive: true,
      economy: spentEconomy()
    })
    const second = makeCombatant({
      id: 'second',
      name: 'Второй',
      economy: spentEconomy({ attacksRemaining: 2, movementUsed: 5 })
    })
    const third = makeCombatant({
      id: 'third',
      name: 'Третий',
      economy: spentEconomy({ actionUsed: false, attacksRemaining: 0, movementUsed: 25 })
    })
    const combat = makeCombat([first, second, third])
    const snapshot = structuredClone(combat)

    const next = nextTurn(combat)

    // The incoming combatant gets a brand-new economy...
    expect(combatantById(next, 'second').isActive).toBe(true)
    expect(combatantById(next, 'second').economy).toEqual(freshEconomy())
    expect(combatantById(next, 'second').economy).not.toBe(second.economy)

    // ...while the previous combatant keeps its spent economy.
    expect(combatantById(next, 'first').economy).toEqual(spentEconomy())
    // ...and combatants waiting for their turn are not reset either.
    expect(combatantById(next, 'third').economy).toEqual(
      spentEconomy({ actionUsed: false, attacksRemaining: 0, movementUsed: 25 })
    )

    expect(next.combatants.filter((combatant) => combatant.isActive)).toHaveLength(1)

    // The input state (including every economy) is untouched.
    expect(combat).toEqual(snapshot)
    expect(combat.combatants[0]?.isActive).toBe(true)
  })

  it('resets the incoming economy after skipping a defeated combatant', () => {
    const first = makeCombatant({ id: 'first', name: 'Первый', isActive: true, economy: spentEconomy() })
    const dead = makeCombatant({
      id: 'dead',
      name: 'Мёртвый',
      hp: { current: 0, max: 10, temp: 0 },
      economy: spentEconomy({ movementUsed: 30 })
    })
    const third = makeCombatant({ id: 'third', name: 'Третий', economy: spentEconomy() })

    const next = nextTurn(makeCombat([first, dead, third]))

    expect(next.turnIndex).toBe(2)
    expect(combatantById(next, 'third').economy).toEqual(freshEconomy())
    expect(combatantById(next, 'dead').economy).toEqual(spentEconomy({ movementUsed: 30 }))
    expect(combatantById(next, 'first').economy).toEqual(spentEconomy())
    expect(next.combatants.filter((combatant) => combatant.isActive)).toHaveLength(1)
  })

  it('ends the combat when only one living combatant remains', () => {
    const survivor = makeCombatant({ id: 'survivor', name: 'Выживший', isActive: true })
    const defeated = makeCombatant({
      id: 'defeated',
      name: 'Павший',
      hp: { current: 0, max: 10, temp: 0 }
    })

    const combat = makeCombat([survivor, defeated])
    const ended = nextTurn(combat)

    expect(ended.status).toBe('ended')
    expect(ended.combatants.every((combatant) => !combatant.isActive)).toBe(true)
    expect(ended.log.some((line) => line.includes('остался единственным живым'))).toBe(true)
    expect(combat.status).toBe('active')
  })

  it('rejects a finished combat', () => {
    const combat = makeCombat([makeCombatant({ id: 'a', name: 'А' })])
    const ended = endCombat(combat)

    expect(() => nextTurn(ended)).toThrow(/уже завершён/i)
  })
})

describe('endCombat', () => {
  it('sets status to ended, clears active flags, and is idempotent', () => {
    const combat = makeCombat([
      makeCombatant({ id: 'a', name: 'А', isActive: true }),
      makeCombatant({ id: 'b', name: 'Б' })
    ])

    const ended = endCombat(combat)
    expect(ended.status).toBe('ended')
    expect(ended.combatants.every((combatant) => !combatant.isActive)).toBe(true)
    expect(ended.log.at(-1)).toBe('Бой завершён.')
    expect(combat.status).toBe('active')
    expect(combat.combatants[0]?.isActive).toBe(true)

    expect(endCombat(ended)).toBe(ended)
  })
})
