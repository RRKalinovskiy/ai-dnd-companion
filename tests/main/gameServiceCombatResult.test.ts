import { afterEach, describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import { startEncounterCombat } from '@content/encounters'
import { beginCombat } from '@core/combat/machine'
import { combatantSeedFromSheet } from '@core/combat/seeds'
import { createGameService } from '../../src/main/services'
import type { CombatState, GameSnapshot } from '@shared/contracts'
import type { CombatResult } from '@shared/phase6'
import { createStorage, type Storage } from '@storage/index'

let openStorage: Storage | null = null

function storage(): Storage {
  openStorage = createStorage(':memory:')
  return openStorage
}

afterEach(() => {
  openStorage?.close()
  openStorage = null
})

function partyRows(combat: CombatState | null | undefined): Array<[string, number]> {
  return (combat?.combatants ?? [])
    .filter((combatant) => combatant.kind === 'player' || combatant.kind === 'companion')
    .map((combatant) => [combatant.id, combatant.hp.current])
}

function persistedResult(storageRef: Storage, sessionId: string): CombatResult | undefined {
  return storageRef.snapshots.latest(sessionId)?.snapshot.combat?.result ?? undefined
}

describe('GameService combat result persistence', () => {
  it('builds the result once on combat.end and keeps resultId stable on repeat', async () => {
    const db = storage()
    const initial = createInitialSnapshot()
    const service = createGameService({
      storage: db,
      initialSnapshot: initial,
      rng: () => 0.5
    })

    const started = await service.startCombat({
      type: 'combat.start',
      encounterId: 'goblin-ambush',
      sourceDirectiveId: 'turn-test-result:0'
    })
    await service.dispatch({ type: 'combat.begin' })
    const ended = await service.dispatch({ type: 'combat.end' })

    expect(ended.combat?.status).toBe('ended')
    const result = ended.combat?.result
    expect(result).toBeDefined()
    if (result === undefined || result === null) throw new Error('missing combat result')

    expect(result.outcome).toBe('defeat')
    expect(result.combatId).toBe(ended.combat?.id)
    expect(result.encounterId).toBe('goblin-ambush')
    expect(result.rounds).toBe(1)
    expect(result.xp).toBe(0)
    expect(result.loot).toEqual([])
    expect(result.objective).toBe('failed')
    expect(result.resultId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    )
    expect(result.partyBefore.map((member) => [member.id, member.hp])).toEqual(
      partyRows(started.combat)
    )
    expect(result.partyAfter.map((member) => [member.id, member.hp])).toEqual(
      partyRows(ended.combat)
    )
    expect(ended.campaign.status).toBe('active')
    expect(persistedResult(db, initial.sessionId)).toEqual(result)

    const repeated = await service.dispatch({ type: 'combat.end' })
    expect(repeated.combat?.result).toEqual(result)
    expect(repeated.combat?.result?.resultId).toBe(result.resultId)
    expect(repeated.revision).toBe(ended.revision + 1)
    expect(persistedResult(db, initial.sessionId)).toEqual(result)
  })

  it('passes an explicit retreat through the same result builder', async () => {
    const db = storage()
    const initial = createInitialSnapshot()
    const service = createGameService({
      storage: db,
      initialSnapshot: initial,
      rng: () => 0.5
    })

    await service.startCombat({
      type: 'combat.start',
      encounterId: 'goblin-ambush',
      sourceDirectiveId: 'turn-test-result:1'
    })
    await service.dispatch({ type: 'combat.begin' })
    const ended = await service.dispatch({ type: 'combat.end', outcome: 'retreat' })

    expect(ended.combat?.result?.outcome).toBe('retreat')
    expect(ended.combat?.result?.loot).toEqual([])
    expect(ended.combat?.result?.objective).toBe('failed')
    expect(ended.campaign.status).toBe('active')
  })

  it('builds the result when an attack auto-ends the combat', async () => {
    const db = storage()
    const initial = createInitialSnapshot()
    const setup = startEncounterCombat('goblin-ambush', [
      combatantSeedFromSheet(initial.character, 'player'),
      ...initial.companions.map((companion) =>
        combatantSeedFromSheet(companion.sheet, 'companion')
      )
    ])
    const active = beginCombat(setup, () => 0.5)
    const player = active.combatants.find((combatant) => combatant.kind === 'player')
    const enemies = active.combatants.filter((combatant) => combatant.kind === 'enemy')
    if (player === undefined || enemies.length === 0) throw new Error('bad fixture')
    const target = enemies[enemies.length - 1]!
    const playerToken = active.tokens?.find(
      (token) => token.combatantId === player.id
    )
    if (playerToken === undefined) throw new Error('missing player token')

    const combat: CombatState = {
      ...active,
      combatants: active.combatants.map((combatant) => {
        if (combatant.kind === 'enemy') {
          const last = combatant.id === target.id
          return {
            ...combatant,
            hp: { ...combatant.hp, current: last ? 1 : 0 },
            conditions: last ? [] : ['dead'],
            isActive: false
          }
        }
        return {
          ...combatant,
          isActive: combatant.id === player.id
        }
      }),
      tokens: active.tokens?.map((token) =>
        token.combatantId === target.id
          ? {
              ...token,
              cell: { x: playerToken.cell.x + 1, y: playerToken.cell.y }
            }
          : token
      )
    }
    const service = createGameService({
      storage: db,
      initialSnapshot: { ...initial, combat },
      rng: () => 0.5
    })

    const ended = await service.dispatch({
      type: 'combat.attack',
      actorId: player.id,
      targetId: target.id
    })

    expect(ended.combat?.status).toBe('ended')
    expect(ended.combat?.result?.outcome).toBe('victory')
    expect(ended.combat?.result?.enemies.every((enemy) => enemy.defeated)).toBe(true)
    expect(ended.campaign.status).toBe('active')
    expect(persistedResult(db, initial.sessionId)?.resultId).toBe(
      ended.combat?.result?.resultId
    )
  })

  it('builds a victory from a restored ended snapshot using the captured before-state', async () => {
    const db = storage()
    const initial = createInitialSnapshot()
    const setup = startEncounterCombat('goblin-ambush', [
      combatantSeedFromSheet(initial.character, 'player'),
      ...initial.companions.map((companion) =>
        combatantSeedFromSheet(companion.sheet, 'companion')
      )
    ])
    const active = beginCombat(setup, () => 0.5)
    const ended: CombatState = {
      ...active,
      status: 'ended',
      combatants: active.combatants.map((combatant) => {
        if (combatant.kind === 'enemy') {
          return {
            ...combatant,
            hp: { ...combatant.hp, current: 0 },
            conditions: ['dead'],
            isActive: false
          }
        }
        if (combatant.kind === 'player') {
          return {
            ...combatant,
            hp: { ...combatant.hp, current: 5 },
            isActive: false
          }
        }
        return { ...combatant, isActive: false }
      })
    }
    const snapshot: GameSnapshot = { ...initial, combat: ended }
    const service = createGameService({ storage: db, initialSnapshot: snapshot })

    const restored = await service.getSnapshot()
    const result = restored.combat?.result
    expect(result?.outcome).toBe('victory')
    expect(result?.partyBefore[0]?.hp).toBe(initial.character.hp.current)
    expect(result?.partyAfter[0]?.hp).toBe(5)
    expect(result?.enemies.every((enemy) => enemy.defeated)).toBe(true)

    const dispatched = await service.dispatch({ type: 'combat.end' })
    expect(dispatched.combat?.result?.resultId).toBe(result?.resultId)
    expect(restored.campaign.status).toBe('active')
    expect(persistedResult(db, initial.sessionId)?.resultId).toBe(result?.resultId)
  })
})
