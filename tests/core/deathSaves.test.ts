import { describe, expect, it } from 'vitest'

import type { Combatant, CombatState, GameSnapshot } from '@shared/contracts'
import { EMPTY_COMBAT_ECONOMY, GameSnapshotSchema } from '@shared/contracts'
import { createInitialSnapshot } from '@content/seed'
import { endCombat, nextTurn, resolveAttack } from '@core/combat'
import { buildCombatResult, resolveCombatOutcome } from '@core/combatResult'
import {
  isDyingCombatant,
  isStableCombatant,
  rollDeathSave,
  stabilizeCombatant
} from '@core/deathSaves'
import { createSeededRng, type Rng } from '@core/rng'
import { applySpellCast } from '@core/spellcasting'

/**
 * W8.1 simplified death saves. These tests drive the pure rules boundary with
 * a deterministic RNG; no storage, Electron or renderer is involved.
 */

const HERO_ID = 'pc-liyel'
const ALLY_ID = 'pc-bran'
const GOBLIN_ID = 'goblin-1'

function face(value: number, sides = 20): Rng {
  return () => (value - 1) / sides
}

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

function makeCombatant(
  overrides: Partial<Combatant> & Pick<Combatant, 'id' | 'name'>
): Combatant {
  return {
    kind: 'enemy',
    hp: { current: 7, max: 7, temp: 0 },
    ac: 13,
    initiative: 0,
    conditions: [],
    isActive: false,
    economy: { ...EMPTY_COMBAT_ECONOMY },
    ...overrides
  }
}

function dyingHero(overrides: Partial<Combatant> = {}): Combatant {
  return makeCombatant({
    id: HERO_ID,
    name: 'Лиэль',
    kind: 'player',
    characterId: HERO_ID,
    hp: { current: 0, max: 20, temp: 0 },
    ac: 15,
    conditions: ['unconscious'],
    isActive: true,
    initiative: 20,
    deathSaves: { successes: 0, failures: 0, stable: false },
    ...overrides
  })
}

interface CombatOptions {
  activeId?: string
  includeAlly?: boolean
  player?: Partial<Combatant>
  ally?: Partial<Combatant>
}

function makeCombat(options: CombatOptions = {}): CombatState {
  const activeId = options.activeId ?? HERO_ID
  const combatants: Combatant[] = [
    dyingHero(options.player),
    ...(options.includeAlly === true
      ? [
          makeCombatant({
            id: ALLY_ID,
            name: 'Бран',
            kind: 'player',
            characterId: ALLY_ID,
            hp: { current: 18, max: 18, temp: 0 },
            ac: 16,
            initiative: 10,
            ...options.ally
          })
        ]
      : []),
    makeCombatant({
      id: GOBLIN_ID,
      name: 'Гоблин',
      hp: { current: 7, max: 7, temp: 0 },
      ac: 13,
      initiative: 5
    })
  ]

  return {
    id: 'combat-death-saves',
    encounterId: 'death-saves',
    round: 1,
    turnIndex: 0,
    status: 'active',
    deathSavesEnabled: true,
    combatants: combatants.map((combatant) => ({
      ...combatant,
      isActive: combatant.id === activeId
    })),
    log: ['Бой начался.']
  }
}

function combatant(combat: CombatState, id: string): Combatant {
  const found = combat.combatants.find((candidate) => candidate.id === id)
  if (found === undefined) {
    throw new Error(`Combatant ${id} is missing`)
  }
  return found
}

describe('death saves: core rules', () => {
  it('kills a hero after three failed saves', () => {
    let combat = makeCombat()
    for (let turn = 0; turn < 3; turn += 1) {
      combat = rollDeathSave(combat, HERO_ID, face(5)).combat
    }

    const hero = combatant(combat, HERO_ID)
    expect(hero.hp.current).toBe(0)
    expect(hero.conditions).toContain('dead')
    expect(hero.conditions).not.toContain('unconscious')
    expect(hero.isActive).toBe(false)
    expect(hero.deathSaves).toMatchObject({ successes: 0, failures: 3 })
    expect(isDyingCombatant(hero)).toBe(false)
  })

  it('stabilizes a hero after three successful saves and resets counters', () => {
    let combat = makeCombat()
    for (let turn = 0; turn < 3; turn += 1) {
      combat = rollDeathSave(combat, HERO_ID, face(15)).combat
    }

    const hero = combatant(combat, HERO_ID)
    expect(hero.hp.current).toBe(0)
    expect(hero.conditions).toContain('unconscious')
    expect(hero.conditions).not.toContain('dead')
    expect(hero.deathSaves).toEqual({ successes: 0, failures: 0, stable: true })
    expect(isStableCombatant(hero)).toBe(true)
    expect(isDyingCombatant(hero)).toBe(false)
  })

  it('revives a hero on a natural 20 with 1 HP and no counters', () => {
    const result = rollDeathSave(makeCombat(), HERO_ID, face(20))
    const hero = combatant(result.combat, HERO_ID)

    expect(result.revived).toBe(true)
    expect(result.natural).toBe(20)
    expect(hero.hp.current).toBe(1)
    expect(hero.conditions).not.toContain('unconscious')
    expect(hero.deathSaves).toBeUndefined()
    expect(isDyingCombatant(hero)).toBe(false)
  })

  it('adds two failures on a natural 1', () => {
    const first = rollDeathSave(makeCombat(), HERO_ID, face(1))
    expect(first.criticalFailure).toBe(true)
    expect(combatant(first.combat, HERO_ID).deathSaves).toMatchObject({ failures: 2 })
    expect(first.dead).toBe(false)

    const second = rollDeathSave(first.combat, HERO_ID, face(1))
    expect(second.dead).toBe(true)
    expect(combatant(second.combat, HERO_ID).conditions).toContain('dead')
  })

  it('adds one failure for damage at 0 HP and two for a critical hit', () => {
    const normal = resolveAttack({
      combat: makeCombat({ activeId: GOBLIN_ID }),
      actorId: GOBLIN_ID,
      targetId: HERO_ID,
      attackBonus: 10,
      damageExpression: '1d4',
      rng: sequenceRng(face(15)(), face(2, 4)())
    })
    const normalHero = combatant(normal.combat, HERO_ID)
    expect(normal.hit).toBe(true)
    expect(normalHero.hp.current).toBe(0)
    expect(normalHero.deathSaves).toMatchObject({ failures: 1 })

    const critical = resolveAttack({
      combat: makeCombat({ activeId: GOBLIN_ID }),
      actorId: GOBLIN_ID,
      targetId: HERO_ID,
      attackBonus: 10,
      damageExpression: '1d4',
      rng: sequenceRng(face(20)(), face(2, 4)(), face(3, 4)())
    })
    const criticalHero = combatant(critical.combat, HERO_ID)
    expect(critical.critical).toBe(true)
    expect(criticalHero.deathSaves).toMatchObject({ failures: 2 })
  })

  it('kills a hero when damage takes the failure counter to three', () => {
    const result = resolveAttack({
      combat: makeCombat({
        activeId: GOBLIN_ID,
        player: { deathSaves: { successes: 1, failures: 2, stable: false } }
      }),
      actorId: GOBLIN_ID,
      targetId: HERO_ID,
      attackBonus: 10,
      damageExpression: '1d4',
      rng: sequenceRng(face(15)(), face(2, 4)())
    })

    const hero = combatant(result.combat, HERO_ID)
    expect(hero.conditions).toContain('dead')
    expect(result.combat.status).toBe('ended')
  })

  it('resets counters when healing brings the hero above 0 HP', () => {
    const base = createInitialSnapshot()
    const cleric = base.companions[0]!
    const player = base.character
    const snapshot: GameSnapshot = GameSnapshotSchema.parse({
      ...base,
      character: {
        ...player,
        hp: { ...player.hp, current: 0, temp: 0 },
        conditions: ['unconscious']
      },
      combat: {
        id: 'combat-heal',
        encounterId: 'heal',
        round: 1,
        turnIndex: 1,
        status: 'active',
        deathSavesEnabled: true,
        combatants: [
          makeCombatant({
            id: player.id,
            name: player.name,
            kind: 'player',
            characterId: player.id,
            hp: { current: 0, max: player.hp.max, temp: 0 },
            ac: player.ac,
            conditions: ['unconscious'],
            deathSaves: { successes: 1, failures: 1, stable: false }
          }),
          makeCombatant({
            id: cleric.sheet.id,
            name: cleric.sheet.name,
            kind: 'companion',
            characterId: cleric.sheet.id,
            hp: { ...cleric.sheet.hp },
            ac: cleric.sheet.ac,
            isActive: true
          }),
          makeCombatant({ id: GOBLIN_ID, name: 'Гоблин' })
        ],
        log: []
      }
    })

    const healed = applySpellCast(
      snapshot,
      {
        type: 'spell.cast',
        actorId: cleric.sheet.id,
        spellId: 'healing-word',
        targetIds: [player.id],
        slotLevel: 1
      },
      () => 0.5
    )

    const hero = healed.combat?.combatants.find((candidate) => candidate.id === player.id)
    expect(hero?.hp.current).toBeGreaterThan(0)
    expect(hero?.deathSaves).toBeUndefined()
    expect(hero?.conditions).not.toContain('unconscious')
  })

  it('clears counters on explicit stabilization', () => {
    const stabilized = stabilizeCombatant(
      makeCombat({ player: { deathSaves: { successes: 1, failures: 2, stable: false } } }),
      HERO_ID
    )
    const hero = combatant(stabilized, HERO_ID)

    expect(hero.deathSaves).toEqual({ successes: 0, failures: 0, stable: true })
    expect(hero.conditions).toContain('unconscious')
    expect(isStableCombatant(hero)).toBe(true)
  })

  it('returns tpk when every player is dead and character-death when one survives', () => {
    let bothDying = makeCombat({
      includeAlly: true,
      ally: {
        hp: { current: 0, max: 18, temp: 0 },
        conditions: ['unconscious'],
        deathSaves: { successes: 0, failures: 0, stable: false }
      }
    })
    for (let turn = 0; turn < 3; turn += 1) {
      bothDying = rollDeathSave(bothDying, HERO_ID, face(5)).combat
      bothDying = rollDeathSave(bothDying, ALLY_ID, face(5)).combat
    }
    const ended = nextTurn(bothDying)
    expect(ended.status).toBe('ended')

    const tpk = buildCombatResult({
      combat: ended,
      before: makeCombat({ includeAlly: true }).combatants,
      v0Only: false
    })
    expect(tpk.outcome).toBe('tpk')
    expect(tpk.partyAfter.every((member) => member.alive === false)).toBe(true)

    let oneDead = makeCombat({ includeAlly: true })
    for (let turn = 0; turn < 3; turn += 1) {
      oneDead = rollDeathSave(oneDead, HERO_ID, face(5)).combat
    }
    const partial = buildCombatResult({
      combat: endCombat(oneDead),
      before: makeCombat({ includeAlly: true }).combatants,
      v0Only: false
    })
    expect(partial.outcome).toBe('character-death')
    expect(partial.partyAfter.some((member) => member.alive)).toBe(true)
  })

  it('does not turn a companion or enemy death into a terminal outcome', () => {
    const combat = makeCombat({
      includeAlly: true,
      ally: {
        kind: 'companion',
        hp: { current: 0, max: 18, temp: 0 },
        conditions: ['unconscious']
      }
    })
    const ended = endCombat(combat)
    expect(resolveCombatOutcome(ended)).toBe('defeat')

    const result = buildCombatResult({
      combat: ended,
      before: makeCombat({ includeAlly: true }).combatants
    })
    expect(result.outcome).toBe('defeat')
  })

  it('is deterministic for a seeded RNG', () => {
    function run(seed: number): { naturals: number[]; state: CombatState } {
      const rng = createSeededRng(seed)
      let combat = makeCombat()
      const naturals: number[] = []
      for (let turn = 0; turn < 6; turn += 1) {
        const save = rollDeathSave(combat, HERO_ID, rng)
        naturals.push(save.natural)
        combat = save.combat
        if (!isDyingCombatant(combatant(combat, HERO_ID))) {
          break
        }
      }
      return { naturals, state: combat }
    }

    const first = run(20261123)
    const second = run(20261123)
    expect(second.naturals).toEqual(first.naturals)
    expect(second.state).toEqual(first.state)

    const different = run(20261124)
    expect(different.naturals).not.toEqual(first.naturals)
  })
})
