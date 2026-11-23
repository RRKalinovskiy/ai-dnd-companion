import { describe, expect, it } from 'vitest'

import { createEmptySnapshot, createInitialSnapshot } from '@content/seed'
import { createMockSnapshot } from '../../src/renderer/mock/mockApi'
import { GameSnapshotSchema } from '@shared/contracts'
import { LEGACY_CAMPAIGN_ID, WorldConfigSchema } from '@shared/world'

describe('seed and mock world/campaign parity', () => {
  it('uses the same authored legacy world in seed, empty snapshot and mock', () => {
    const seed = createInitialSnapshot()
    const empty = createEmptySnapshot()
    const mock = createMockSnapshot()

    for (const snapshot of [seed, empty, mock]) {
      expect(snapshot.schemaVersion).toBe(2)
      expect(snapshot.revision).toBe(0)
      expect(snapshot.world.id).toBe(LEGACY_CAMPAIGN_ID)
      expect(WorldConfigSchema.safeParse(snapshot.world).success).toBe(true)
      expect(snapshot.world.hardcore).toBe(false)
      expect(snapshot.campaign.status).toBe('active')
      expect(snapshot.campaign.stage).toBe('act-1')
      expect(snapshot.campaign.milestones).toEqual([])
    }

    expect(mock.world).toEqual(seed.world)
    expect(mock.campaign).toEqual(seed.campaign)
    expect(empty.campaign.lastSessionId).toBe('session-empty')
    expect(GameSnapshotSchema.parse(mock).world).toEqual(seed.world)
  })

  it('does not leak secrets into the default world/campaign snapshot', () => {
    const serialized = JSON.stringify(createMockSnapshot())

    expect(serialized).not.toContain('SECRET_MARKER')
    expect(serialized).not.toContain('secrets')
  })

  it('returns independent world/campaign copies', () => {
    const first = createInitialSnapshot()
    first.world.name = 'Изменённый мир'
    first.campaign.milestones.push({
      id: 'injected',
      title: 'Подмена',
      act: 'act-1',
      kind: 'side',
      status: 'pending'
    })

    const second = createInitialSnapshot()
    expect(second.world.name).toBe('Осколки короны')
    expect(second.campaign.milestones).toEqual([])
  })
})
