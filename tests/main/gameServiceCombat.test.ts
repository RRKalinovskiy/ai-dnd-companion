import { afterEach, describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import { createGameService } from '../../src/main/services'
import type { GameSnapshot } from '@shared/contracts'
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

function sequenceRng(...values: number[]): () => number {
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

describe('GameService combat integration', () => {
  it('routes start/begin/move through the new core and bumps revision once per intent', async () => {
    const db = storage()
    const initial = createInitialSnapshot()
    const service = createGameService({
      storage: db,
      initialSnapshot: initial,
      // Seven initiative rolls, party first.
      rng: sequenceRng(...Array(7).fill(0.5))
    })

    const started = await service.startCombat({
      type: 'combat.start',
      encounterId: 'goblin-ambush',
      sourceDirectiveId: 'turn-test-combat:0'
    })
    expect(started.revision).toBe(1)
    expect(started.combat?.status).toBe('setup')
    expect(started.combat?.tokens).toHaveLength(7)

    const begun = await service.dispatch({ type: 'combat.begin' })
    expect(begun.revision).toBe(2)
    expect(begun.combat?.status).toBe('active')
    const active = begun.combat?.combatants.find((combatant) => combatant.isActive)
    expect(active?.kind).toBe('player')

    const token = begun.combat?.tokens?.find(
      (candidate) => candidate.combatantId === active?.id
    )
    if (token === undefined) throw new Error('missing active token')

    const moved = await service.dispatch({
      type: 'combat.move',
      combatantId: active!.id,
      to: { x: token.cell.x - 1, y: token.cell.y }
    })
    expect(moved.revision).toBe(3)
    expect(
      moved.combat?.tokens?.find((candidate) => candidate.combatantId === active!.id)?.cell
    ).toEqual({ x: token.cell.x - 1, y: token.cell.y })

    const persisted: GameSnapshot | undefined = db.snapshots.latest(initial.sessionId)?.snapshot
    expect(persisted?.revision).toBe(3)
    expect(persisted?.combat?.status).toBe('active')
    const events = db.events.list(initial.sessionId, 0)
    expect(events.map((event) => event.type)).toEqual([
      'combat.start',
      'combat.begin',
      'combat.move'
    ])
    expect(events[0]?.payload).toMatchObject({
      encounterId: 'goblin-ambush',
      sourceDirectiveId: 'turn-test-combat:0'
    })
  })

  it('assigns a different combatId to a second fight of the same encounter', async () => {
    const db = storage()
    const initial = createInitialSnapshot()
    const service = createGameService({ storage: db, initialSnapshot: initial })

    const first = await service.startCombat({
      type: 'combat.start',
      encounterId: 'goblin-ambush',
      sourceDirectiveId: 'turn-test-combat:0'
    })
    await service.dispatch({ type: 'combat.end' })
    const second = await service.startCombat({
      type: 'combat.start',
      encounterId: 'goblin-ambush',
      sourceDirectiveId: 'turn-test-combat:1'
    })

    expect(first.combat?.encounterId).toBe('goblin-ambush')
    expect(second.combat?.encounterId).toBe('goblin-ambush')
    expect(first.combat?.id).not.toBe(second.combat?.id)
    expect(first.combat?.id.startsWith('combat-goblin-ambush-')).toBe(true)
    expect(second.combat?.id.startsWith('combat-goblin-ambush-')).toBe(true)
    expect(second.revision).toBe(3)
  })
})
