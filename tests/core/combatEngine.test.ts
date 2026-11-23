import { describe, expect, it } from 'vitest'
import type {
  CombatState,
  Combatant,
  GameIntent,
  GameSnapshot
} from '@shared/contracts'
import { GameSnapshotSchema } from '@shared/contracts'
import { createInitialSnapshot } from '@content/seed'
import { reduceGameIntent } from '@core/engine'
import type { Rng } from '@core/rng'
import { EMPTY_COMBAT_ECONOMY } from '@shared/contracts'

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

function startSnapshot(): GameSnapshot {
  return GameSnapshotSchema.parse(createInitialSnapshot())
}

function startEncounter(snapshot: GameSnapshot): GameSnapshot {
  return reduceGameIntent(snapshot, {
    type: 'combat.start',
    encounterId: 'goblin-ambush',
    sourceDirectiveId: 'turn-test-combat-engine:0'
  })
}

function beginEncounter(snapshot: GameSnapshot, rng: Rng = sequenceRng(...Array(7).fill(0.5))): GameSnapshot {
  return reduceGameIntent(snapshot, { type: 'combat.begin' }, rng)
}

function combatOf(snapshot: GameSnapshot): CombatState {
  if (snapshot.combat === null) throw new Error('missing combat')
  return snapshot.combat
}

function combatantOf(combat: CombatState, id: string): Combatant {
  const combatant = combat.combatants.find((candidate) => candidate.id === id)
  if (combatant === undefined) throw new Error(`missing combatant ${id}`)
  return combatant
}

function withTokens(
  snapshot: GameSnapshot,
  placements: Array<{ id: string; x: number; y: number }>
): GameSnapshot {
  const combat = combatOf(snapshot)
  return {
    ...snapshot,
    combat: {
      ...combat,
      tokens: combat.combatants.map((combatant) => {
        const placement = placements.find((candidate) => candidate.id === combatant.id)
        const current = combat.tokens?.find((token) => token.combatantId === combatant.id)
        return {
          combatantId: combatant.id,
          cell: placement === undefined ? (current?.cell ?? { x: 0, y: 0 }) : { x: placement.x, y: placement.y },
          size: current?.size ?? 1
        }
      })
    }
  }
}

function makeDuelFixture(): GameSnapshot {
  const hero: Combatant = {
    id: 'hero',
    name: 'Герой',
    kind: 'player',
    characterId: 'hero',
    hp: { current: 20, max: 20, temp: 0 },
    ac: 10,
    initiative: 20,
    conditions: [],
    isActive: true,
    economy: { ...EMPTY_COMBAT_ECONOMY }
  }
  const companion: Combatant = {
    id: 'companion',
    name: 'Спутник',
    kind: 'companion',
    characterId: 'companion',
    hp: { current: 20, max: 20, temp: 0 },
    ac: 12,
    initiative: 15,
    conditions: [],
    isActive: false,
    economy: { ...EMPTY_COMBAT_ECONOMY },
    speed: 30
  }
  const goblin: Combatant = {
    id: 'goblin-1',
    name: 'Гоблин',
    kind: 'enemy',
    archetypeId: 'goblin',
    hp: { current: 30, max: 30, temp: 0 },
    ac: 13,
    initiative: 10,
    conditions: [],
    isActive: false,
    economy: { ...EMPTY_COMBAT_ECONOMY },
    speed: 30,
    initiativeBonus: 2,
    dexterity: 14
  }

  const snapshot = startSnapshot()
  return {
    ...snapshot,
    character: {
      ...snapshot.character,
      id: 'hero',
      name: 'Герой',
      hp: { current: 20, max: 20, temp: 0 },
      ac: 10,
      speed: 30,
      initiativeBonus: 0
    },
    companions: [
      {
        sheet: {
          ...snapshot.companions[0]!.sheet,
          id: 'companion',
          name: 'Спутник',
          hp: { current: 20, max: 20, temp: 0 },
          ac: 12,
          speed: 30,
          initiativeBonus: 0,
          classes: [{ classId: 'fighter', level: 1 }],
          spells: [],
          spellSlots: {}
        },
        profile: {
          ...snapshot.companions[0]!.profile,
          characterId: 'companion'
        }
      }
    ],
    combat: {
      id: 'combat-duel',
      encounterId: 'test-duel',
      round: 1,
      turnIndex: 0,
      status: 'active',
      combatants: [hero, companion, goblin],
      log: [],
      setup: { mapId: 'test-map', width: 8, height: 8 },
      tokens: [
        { combatantId: 'hero', cell: { x: 1, y: 1 }, size: 1 },
        { combatantId: 'companion', cell: { x: 2, y: 2 }, size: 1 },
        { combatantId: 'goblin-1', cell: { x: 2, y: 1 }, size: 1 }
      ],
      phase: null
    }
  }
}

describe('reduceGameIntent: combat setup and begin', () => {
  it('starts an authored encounter in setup with deterministic tokens', () => {
    const snapshot = startSnapshot()
    const started = startEncounter(snapshot)
    const combat = combatOf(started)

    expect(snapshot.combat).toBeNull()
    expect(combat.status).toBe('setup')
    expect(combat.id.startsWith('combat-goblin-ambush-')).toBe(true)
    expect(combat.encounterId).toBe('goblin-ambush')
    expect(combat.combatants).toHaveLength(7)
    expect(combat.combatants.filter((combatant) => combatant.kind === 'player')).toHaveLength(1)
    expect(combat.combatants.filter((combatant) => combatant.kind === 'companion')).toHaveLength(2)
    expect(combat.combatants.filter((combatant) => combatant.kind === 'enemy')).toHaveLength(4)
    expect(combat.combatants.every((combatant) => !combatant.isActive)).toBe(true)
    expect(combat.combatants.every((combatant) => combatant.initiative === 0)).toBe(true)
    expect(combat.tokens).toHaveLength(7)
    expect(combat.setup?.mapId).toBe('forest-road')
  })

  it('rolls initiative on begin and resolves enemy-first turns automatically', () => {
    const started = startEncounter(startSnapshot())
    // Party rolls 1, enemies roll 19: an enemy acts before the player.
    const rng = sequenceRng(0, 0, 0, 0.9, 0.9, 0.9, 0.9)
    const begun = reduceGameIntent(started, { type: 'combat.begin' }, rng)
    const combat = combatOf(begun)
    const active = combat.combatants.find((combatant) => combatant.isActive)

    expect(combat.status).toBe('active')
    expect(active?.kind).toBe('player')
    expect(combat.combatants.filter((combatant) => combatant.isActive)).toHaveLength(1)
  })

  it('rejects begin outside setup', () => {
    const begun = beginEncounter(startEncounter(startSnapshot()))
    expect(() =>
      reduceGameIntent(begun, { type: 'combat.begin' }, sequenceRng())
    ).toThrow(/уже начался/i)
  })
})

describe('reduceGameIntent: combat move and attack', () => {
  it('moves the active player and spends movement', () => {
    const begun = beginEncounter(startEncounter(startSnapshot()))
    const combat = combatOf(begun)
    const hero = combat.combatants.find((combatant) => combatant.isActive)
    if (hero === undefined) throw new Error('missing active hero')
    const beforeToken = combat.tokens?.find((token) => token.combatantId === hero.id)
    if (beforeToken === undefined) throw new Error('missing hero token')

    const moved = reduceGameIntent(begun, {
      type: 'combat.move',
      combatantId: hero.id,
      to: { x: beforeToken.cell.x - 1, y: beforeToken.cell.y }
    })
    const movedCombat = combatOf(moved)
    const token = movedCombat.tokens?.find((candidate) => candidate.combatantId === hero.id)

    expect(token?.cell).toEqual({ x: beforeToken.cell.x - 1, y: beforeToken.cell.y })
    expect(combatantOf(movedCombat, hero.id).economy.movementUsed).toBe(5)
  })

  it('resolves an attack against AC and synchronizes HP', () => {
    let snapshot = beginEncounter(startEncounter(startSnapshot()))
    const combat = combatOf(snapshot)
    const hero = combat.combatants.find((combatant) => combatant.isActive)
    if (hero === undefined) throw new Error('missing active hero')
    const goblin = combatantOf(combat, 'goblin-1')
    snapshot = withTokens(snapshot, [
      { id: hero.id, x: 1, y: 3 },
      { id: goblin.id, x: 2, y: 3 }
    ])

    const attacked = reduceGameIntent(
      snapshot,
      { type: 'combat.attack', actorId: hero.id, targetId: goblin.id },
      // d20 15 hits AC 15; the damage die is a 4.
      sequenceRng(0.7, 0.5)
    )
    const attackedGoblin = combatantOf(combatOf(attacked), goblin.id)

    expect(attackedGoblin.hp.current).toBeLessThan(attackedGoblin.hp.max)
    expect(attackedGoblin.conditions).toContain('dead')
    expect(combatantOf(combatOf(attacked), hero.id).economy.actionUsed).toBe(true)
  })

  it('ends combat without deleting combat state', () => {
    const begun = beginEncounter(startEncounter(startSnapshot()))
    const ended = reduceGameIntent(begun, { type: 'combat.end' })

    expect(combatOf(ended).status).toBe('ended')
    expect(combatOf(ended).combatants).toHaveLength(7)
    expect(combatOf(ended).combatants.every((combatant) => !combatant.isActive)).toBe(true)
  })
})

describe('reduceGameIntent: non-player turn loop', () => {
  it('runs companion and enemy scripts before returning to the player', () => {
    const snapshot = makeDuelFixture()
    const after = reduceGameIntent(
      snapshot,
      { type: 'combat.next-turn' },
      // Companion attack: d20 10, damage 3; goblin attack: d20 10, damage 3.
      sequenceRng(0.5, 0.4, 0.5, 0.4)
    )
    const combat = combatOf(after)

    expect(combat.combatants.find((combatant) => combatant.isActive)?.id).toBe('hero')
    expect(combat.round).toBe(2)
    expect(combatantOf(combat, 'companion').economy.actionUsed).toBe(true)
    expect(combatantOf(combat, 'goblin-1').economy.actionUsed).toBe(true)
    // The goblin targets the weakest/first party member; at least one party
    // sheet must have taken the scripted hit.
    expect(
      combatantOf(combat, 'hero').hp.current + combatantOf(combat, 'companion').hp.current
    ).toBeLessThan(40)
  })

  it('is deterministic for the same state and the same seed', () => {
    const snapshot = makeDuelFixture()
    const first = reduceGameIntent(
      snapshot,
      { type: 'combat.next-turn' },
      sequenceRng(0.5, 0.4, 0.5, 0.4)
    )
    const second = reduceGameIntent(
      snapshot,
      { type: 'combat.next-turn' },
      sequenceRng(0.5, 0.4, 0.5, 0.4)
    )

    expect(second.combat).toEqual(first.combat)
  })

  it('does not run a player turn automatically', () => {
    const begun = beginEncounter(startEncounter(startSnapshot()))
    const after = reduceGameIntent(begun, { type: 'combat.next-turn' }, sequenceRng(...Array(20).fill(0.5)))
    const combat = combatOf(after)

    expect(combat.combatants.find((combatant) => combatant.isActive)?.kind).toBe('player')
    expect(GameSnapshotSchema.safeParse(after).success).toBe(true)
  })
})
