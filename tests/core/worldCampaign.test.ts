import { describe, expect, it } from 'vitest'

import {
  CampaignTransitionError,
  advanceCampaignStage,
  completeCampaignMilestone,
  nextCampaignStage,
  setCampaignMilestoneStatus
} from '@core/campaign'
import {
  WorldConfigError,
  assertWorldConfigImmutable,
  compileWorldConfig,
  validateWorldConfig,
  worldConfigsEqual
} from '@core/world'
import {
  CampaignStateSchema,
  WorldConfigSchema,
  createLegacyCampaignState,
  createLegacyWorldConfig
} from '@shared/world'

const MAIN_ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const MAIN_TIMESTAMP = '2026-11-21T00:00:00.000Z'

function draft(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'Осколки короны',
    genreId: 'dark-fantasy',
    toneId: 'grim',
    setting: { region: 'Ольховый Брод' },
    sessionLength: 'campaign',
    goal: { kind: 'preset', presetId: 'return-the-sun-disc' },
    difficulty: 'balanced',
    contentBoundaries: { lines: [], veils: [] },
    ...overrides
  }
}

describe('compileWorldConfig', () => {
  it('compiles a strict draft and defaults hardcore to false', () => {
    const config = compileWorldConfig(draft(), {
      id: MAIN_ID,
      createdAt: MAIN_TIMESTAMP,
      seed: '0123456789abcdef'
    })

    expect(config.schemaVersion).toBe(1)
    expect(config.id).toBe(MAIN_ID)
    expect(config.hardcore).toBe(false)
    expect(config.seed).toBe('0123456789abcdef')
    expect(config.createdAt).toBe(MAIN_TIMESTAMP)
    expect(WorldConfigSchema.safeParse(config).success).toBe(true)
  })

  it('rejects unknown, main-owned and unknown draft fields', () => {
    expect(() =>
      compileWorldConfig(draft({ hardcoreAcknowledged: true }), {
        id: MAIN_ID,
        createdAt: MAIN_TIMESTAMP,
        seed: '0123456789abcdef'
      })
    ).toThrow(WorldConfigError)

    expect(() =>
      compileWorldConfig(draft({ id: MAIN_ID }), {
        id: MAIN_ID,
        createdAt: MAIN_TIMESTAMP,
        seed: '0123456789abcdef'
      })
    ).toThrow(WorldConfigError)

    expect(() =>
      compileWorldConfig(draft({ evil: true }), {
        id: MAIN_ID,
        createdAt: MAIN_TIMESTAMP,
        seed: '0123456789abcdef'
      })
    ).toThrow(WorldConfigError)
  })

  it('requires an explicit acknowledgement for hardcore', () => {
    const hardcoreDraft = draft({ hardcore: true })

    try {
      compileWorldConfig(hardcoreDraft, {
        id: MAIN_ID,
        createdAt: MAIN_TIMESTAMP,
        seed: '0123456789abcdef'
      })
      throw new Error('expected hardcore rejection')
    } catch (error) {
      expect(error).toBeInstanceOf(WorldConfigError)
      expect((error as WorldConfigError).code).toBe('hardcore-unacknowledged')
    }

    const acknowledged = compileWorldConfig(
      hardcoreDraft,
      { id: MAIN_ID, createdAt: MAIN_TIMESTAMP, seed: '0123456789abcdef' },
      { hardcoreAcknowledged: true }
    )
    expect(acknowledged.hardcore).toBe(true)
  })

  it('requires a UUID v4 id, a seed and valid main fields', () => {
    expect(() =>
      compileWorldConfig(draft(), {
        id: 'campaign-legacy',
        createdAt: MAIN_TIMESTAMP,
        seed: '0123456789abcdef'
      })
    ).toThrow(WorldConfigError)

    try {
      compileWorldConfig(draft(), { id: MAIN_ID, createdAt: MAIN_TIMESTAMP })
      throw new Error('expected seed rejection')
    } catch (error) {
      expect((error as WorldConfigError).code).toBe('seed-required')
    }

    expect(() =>
      compileWorldConfig(draft(), {
        id: MAIN_ID,
        createdAt: 'not-a-date',
        seed: '0123456789abcdef'
      })
    ).toThrow(WorldConfigError)
  })

  it('treats the compiled configuration as immutable', () => {
    const current = createLegacyWorldConfig()
    const same = createLegacyWorldConfig()

    expect(worldConfigsEqual(current, same)).toBe(true)
    expect(() => assertWorldConfigImmutable(current, same)).not.toThrow()
    expect(() =>
      assertWorldConfigImmutable(current, { ...same, name: 'Другой мир' })
    ).toThrow(WorldConfigError)
  })

  it('rejects unknown fields when validating a stored config', () => {
    const valid = createLegacyWorldConfig()
    expect(() => validateWorldConfig(valid)).not.toThrow()
    expect(() =>
      validateWorldConfig({ ...valid, genre: 'legacy-alias' })
    ).toThrow(WorldConfigError)
  })
})

describe('campaign transitions', () => {
  function campaignWithMilestones(): ReturnType<typeof createLegacyCampaignState> {
    return CampaignStateSchema.parse({
      ...createLegacyCampaignState(),
      milestones: [
        {
          id: 'milestone-sun-disc',
          title: 'Вернуть Солнечный диск',
          act: 'act-1',
          kind: 'main',
          status: 'pending'
        }
      ]
    })
  }

  it('advances exactly one stage and never skips acts', () => {
    const initial = createLegacyCampaignState()

    expect(nextCampaignStage('act-1')).toBe('act-2')
    expect(nextCampaignStage('ended')).toBeNull()

    const act2 = advanceCampaignStage(initial)
    expect(act2.stage).toBe('act-2')
    expect(act2.status).toBe('active')
    expect(act2).not.toHaveProperty('revision')

    const act3 = advanceCampaignStage(act2, 'act-3')
    expect(act3.stage).toBe('act-3')

    expect(() => advanceCampaignStage(initial, 'finale')).toThrow(CampaignTransitionError)
    try {
      advanceCampaignStage(initial, 'finale')
    } catch (error) {
      expect((error as CampaignTransitionError).code).toBe('stage-skipped')
    }

    expect(() => advanceCampaignStage(act3, 'act-2')).toThrow(CampaignTransitionError)
    try {
      advanceCampaignStage(act3, 'act-2')
    } catch (error) {
      expect((error as CampaignTransitionError).code).toBe('stage-backwards')
    }
  })

  it('stops at ended and refuses non-active campaigns', () => {
    const finale = CampaignStateSchema.parse({
      ...createLegacyCampaignState(),
      stage: 'finale'
    })
    const ended = advanceCampaignStage(finale)
    expect(ended.stage).toBe('ended')
    expect(() => advanceCampaignStage(ended)).toThrow(CampaignTransitionError)

    const endedStatus = CampaignStateSchema.parse({
      ...createLegacyCampaignState(),
      status: 'ended',
      stage: 'ended',
      ending: {
        cause: 'goal-complete',
        at: MAIN_TIMESTAMP,
        title: 'Финал',
        summary: '',
        epitaph: '',
        hardcore: false,
        finalSeq: 12
      }
    })
    expect(() => advanceCampaignStage(endedStatus)).toThrow(CampaignTransitionError)
  })

  it('completes a pending milestone once and keeps terminal status immutable', () => {
    const initial = campaignWithMilestones()
    const done = completeCampaignMilestone(initial, 'milestone-sun-disc', MAIN_TIMESTAMP)

    expect(done.milestones[0]?.status).toBe('done')
    expect(done.milestones[0]?.completedAt).toBe(MAIN_TIMESTAMP)
    expect(completeCampaignMilestone(initial, 'milestone-sun-disc', MAIN_TIMESTAMP)).toEqual(done)

    expect(() =>
      setCampaignMilestoneStatus(done, 'milestone-sun-disc', 'failed')
    ).toThrow(CampaignTransitionError)

    expect(() => completeCampaignMilestone(initial, 'missing')).toThrow(
      CampaignTransitionError
    )
  })

  it('rejects invalid campaign state before applying a transition', () => {
    const invalid = {
      ...createLegacyCampaignState(),
      revision: 3
    } as ReturnType<typeof createLegacyCampaignState>

    expect(() => advanceCampaignStage(invalid)).toThrow(CampaignTransitionError)
  })
})
