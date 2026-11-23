import { afterEach, describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import { GameService, createGameService } from '../../src/main/services'
import type { GameSnapshot } from '@shared/contracts'
import { LEGACY_CAMPAIGN_ID } from '@shared/world'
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

function withoutV2Fields(snapshot: GameSnapshot): GameSnapshot {
  const { schemaVersion, revision, world, campaign, ...legacy } = snapshot
  void schemaVersion
  void revision
  void world
  void campaign
  return legacy as unknown as GameSnapshot
}

describe('GameService snapshot v2', () => {
  it('accepts the seed with world/campaign and increments revision on dispatch', async () => {
    const db = storage()
    const initial = createInitialSnapshot()
    const service = createGameService({ storage: db, initialSnapshot: initial })

    const before = await service.getSnapshot()
    expect(before.schemaVersion).toBe(2)
    expect(before.revision).toBe(0)
    expect(before.world.id).toBe(LEGACY_CAMPAIGN_ID)
    expect(before.campaign.status).toBe('active')

    const after = await service.dispatch({
      type: 'dice.roll',
      request: { expression: '1d20', mode: 'normal' }
    })

    expect(after.revision).toBe(1)
    expect(after.world).toEqual(before.world)
    expect(after.campaign).toEqual(before.campaign)

    const persisted = db.snapshots.latest(initial.sessionId)
    expect(persisted?.snapshot.world.id).toBe(LEGACY_CAMPAIGN_ID)
    expect(persisted?.snapshot.campaign.stage).toBe('act-1')
    expect(persisted?.snapshot.revision).toBe(1)
  })

  it('defaults an old snapshot to the legacy world/campaign on construction', async () => {
    const db = storage()
    const legacy = withoutV2Fields(createInitialSnapshot())
    const service = new GameService(db, legacy)

    const snapshot = await service.getSnapshot()
    expect(snapshot.schemaVersion).toBe(2)
    expect(snapshot.revision).toBe(0)
    expect(snapshot.world.id).toBe(LEGACY_CAMPAIGN_ID)
    expect(snapshot.campaign.status).toBe('active')
    expect(snapshot.campaign.lastSessionId).toBe(snapshot.sessionId)
  })

  it('rejects an invalid world before it can be persisted', async () => {
    const db = storage()
    const initial = createInitialSnapshot()

    expect(
      () =>
        new GameService(db, {
          ...initial,
          world: { ...initial.world, hardcoreMode: true } as unknown as GameSnapshot['world']
        })
    ).toThrow()
  })
})
