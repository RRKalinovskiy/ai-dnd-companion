import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { GameSnapshotSchema } from '@shared/contracts'
import { createInitialSnapshot } from '@content/seed'
import { FEATURE_FLAGS } from '@shared/features'
import {
  CampaignStateSchema,
  GameSnapshotV2Schema,
  ItemRaritySchema,
  LoadoutTierSchema,
  WorldConfigDraftSchema,
  WorldConfigSchema
} from '@shared/phase6'
import { LEGACY_CAMPAIGN_ID, createLegacyCampaignState } from '@shared/world'

function fixture(relativePath: string): unknown {
  const path = fileURLToPath(new URL(`./fixtures/${relativePath}`, import.meta.url))
  return JSON.parse(readFileSync(path, 'utf8')) as unknown
}

const VALID_WORLD = fixture('valid/worldConfig.json')
const VALID_CAMPAIGN = fixture('valid/campaignState.json')

describe('WorldConfig', () => {
  it('parses the frozen world configuration', () => {
    const parsed = WorldConfigSchema.safeParse(VALID_WORLD)

    expect(parsed.success).toBe(true)
    if (!parsed.success) {
      return
    }

    expect(parsed.data.schemaVersion).toBe(1)
    expect(parsed.data.genreId).toBe('dark-fantasy')
    expect(parsed.data.hardcore).toBe(false)
    expect(parsed.data.customGenre).toBeUndefined()
  })

  it('rejects unknown fields', () => {
    expect(
      WorldConfigSchema.safeParse(fixture('invalid/worldConfig-unknown-field.json')).success
    ).toBe(false)
  })

  it('requires customGenre only for genreId=custom', () => {
    const withoutCustomGenre = {
      ...(VALID_WORLD as Record<string, unknown>),
      genreId: 'custom'
    }
    expect(WorldConfigSchema.safeParse(withoutCustomGenre).success).toBe(false)

    const custom = {
      ...(VALID_WORLD as Record<string, unknown>),
      genreId: 'custom',
      customGenre: 'Стимпанк'
    }
    expect(WorldConfigSchema.safeParse(custom).success).toBe(true)

    const customOnPreset = {
      ...(VALID_WORLD as Record<string, unknown>),
      customGenre: 'Стимпанк'
    }
    expect(WorldConfigSchema.safeParse(customOnPreset).success).toBe(false)
  })

  it('keeps main-owned fields out of the renderer draft', () => {
    const draft = {
      name: 'Осколки короны',
      genreId: 'dark-fantasy',
      toneId: 'grim',
      setting: { region: 'Ольховый Брод' },
      sessionLength: 'campaign',
      goal: { kind: 'preset', presetId: 'return-the-sun-disc' },
      difficulty: 'balanced',
      contentBoundaries: { lines: [], veils: [] }
    }

    expect(WorldConfigDraftSchema.safeParse(draft).success).toBe(true)
    expect(
      WorldConfigDraftSchema.safeParse({ ...draft, schemaVersion: 1 }).success
    ).toBe(false)
    expect(WorldConfigDraftSchema.safeParse({ ...draft, id: 'world-1' }).success).toBe(
      false
    )
  })
})

describe('CampaignState', () => {
  it('parses active campaign state without a second revision field', () => {
    const parsed = CampaignStateSchema.safeParse(VALID_CAMPAIGN)

    expect(parsed.success).toBe(true)
    if (!parsed.success) {
      return
    }

    expect(parsed.data.status).toBe('active')
    expect(parsed.data.stage).toBe('act-1')
    expect(parsed.data).not.toHaveProperty('revision')
  })

  it('rejects the retired revision field and unknown fields', () => {
    expect(
      CampaignStateSchema.safeParse(
        fixture('invalid/campaignState-unknown-field.json')
      ).success
    ).toBe(false)
  })

  it('accepts all six campaign ending causes', () => {
    const base = {
      status: 'ending',
      stage: 'ended',
      arcNumber: 1,
      milestones: [],
      deadline: { kind: 'milestones', remaining: 0 },
      startedAt: '2026-11-21T00:00:00.000Z',
      lastSessionId: 'session-phase-0'
    }

    for (const cause of [
      'character-death',
      'tpk',
      'goal-complete',
      'goal-failed',
      'player-ended',
      'one-shot-complete'
    ]) {
      const parsed = CampaignStateSchema.safeParse({
        ...base,
        ending: {
          cause,
          at: '2026-11-21T00:00:00.000Z',
          title: 'Финал',
          summary: 'История завершена.',
          epitaph: 'Память о героях.',
          hardcore: false,
          finalSeq: 10
        }
      })
      expect(parsed.success).toBe(true)
    }
  })
})

function withoutV2Fields(snapshot: ReturnType<typeof createInitialSnapshot>): unknown {
  const { schemaVersion, revision, world, campaign, ...legacy } = snapshot
  void schemaVersion
  void revision
  void world
  void campaign
  return legacy
}

describe('GameSnapshot v2', () => {
  it('parses an old snapshot without V2 fields using legacy defaults', () => {
    const legacy = withoutV2Fields(createInitialSnapshot())

    const parsed = GameSnapshotV2Schema.parse(legacy)
    expect(parsed.schemaVersion).toBe(2)
    expect(parsed.revision).toBe(0)
    expect(parsed.world.id).toBe(LEGACY_CAMPAIGN_ID)
    expect(parsed.world.schemaVersion).toBe(1)
    expect(parsed.world.hardcore).toBe(false)
    expect(parsed.campaign.status).toBe('active')
    expect(parsed.campaign.stage).toBe('act-1')
    expect(parsed.campaign).not.toHaveProperty('revision')
    expect(parsed.sessionId).toBe('session-phase-0')
  })

  it('keeps world and campaign in the real GameSnapshot schema', () => {
    const snapshot = createInitialSnapshot()
    const parsed = GameSnapshotSchema.parse(snapshot)

    expect(parsed.schemaVersion).toBe(2)
    expect(parsed.revision).toBe(0)
    expect(parsed.world).toEqual(snapshot.world)
    expect(parsed.campaign).toEqual(snapshot.campaign)
    expect(GameSnapshotV2Schema.parse(snapshot)).toEqual(parsed)
  })

  it('rejects an unknown world field inside a snapshot', () => {
    const snapshot = createInitialSnapshot()
    const parsed = GameSnapshotSchema.safeParse({
      ...snapshot,
      world: { ...snapshot.world, hardcoreMode: true }
    })

    expect(parsed.success).toBe(false)
  })

  it('drops known retired root keys but rejects arbitrary unknown root fields', () => {
    const snapshot = createInitialSnapshot()
    const marker = 'CANARY_LEGACY_ROOT_SECRET_DO_NOT_SHIP'

    const parsed = GameSnapshotSchema.parse({
      ...snapshot,
      snapshotVersion: 1,
      campaignRevision: 7,
      secrets: [marker]
    })

    expect(parsed).not.toHaveProperty('snapshotVersion')
    expect(parsed).not.toHaveProperty('campaignRevision')
    expect(parsed).not.toHaveProperty('secrets')
    expect(JSON.stringify(parsed)).not.toContain(marker)

    expect(GameSnapshotSchema.safeParse({ ...snapshot, hardcoreMode: true }).success).toBe(
      false
    )
    expect(GameSnapshotSchema.safeParse({ ...snapshot, schemaVersion: 1 }).success).toBe(false)
  })

  it('keeps nested world and campaign strict inside the snapshot', () => {
    const snapshot = createInitialSnapshot()

    expect(
      GameSnapshotSchema.safeParse({
        ...snapshot,
        world: { ...snapshot.world, hardcoreMode: true }
      }).success
    ).toBe(false)

    expect(
      GameSnapshotSchema.safeParse({
        ...snapshot,
        campaign: { ...snapshot.campaign, revision: 3 }
      }).success
    ).toBe(false)
  })
})

describe('legacy world/campaign defaults', () => {
  it('accepts only the legacy campaign id as a non-UUID world id', () => {
    const validWorld = VALID_WORLD as Record<string, unknown>
    expect(
      WorldConfigSchema.safeParse({ ...validWorld, id: LEGACY_CAMPAIGN_ID }).success
    ).toBe(true)
    expect(WorldConfigSchema.safeParse({ ...validWorld, id: 'world-1' }).success).toBe(false)
  })

  it('builds a deterministic active legacy campaign', () => {
    const campaign = createLegacyCampaignState('session-empty')

    expect(campaign.status).toBe('active')
    expect(campaign.stage).toBe('act-1')
    expect(campaign.arcNumber).toBe(1)
    expect(campaign.milestones).toEqual([])
    expect(campaign.ending).toBeNull()
    expect(campaign.lastSessionId).toBe('session-empty')
    expect(campaign).not.toHaveProperty('revision')
  })

  it('requires ending exactly for ending/ended status', () => {
    const active = createLegacyCampaignState()

    expect(
      CampaignStateSchema.safeParse({ ...active, status: 'ended', ending: null }).success
    ).toBe(false)
    expect(
      CampaignStateSchema.safeParse({
        ...active,
        status: 'active',
        ending: {
          cause: 'goal-complete',
          at: '2026-11-21T00:00:00.000Z',
          title: 'Финал',
          summary: '',
          epitaph: '',
          hardcore: false,
          finalSeq: 1
        }
      }).success
    ).toBe(false)
  })
})

describe('frozen enums and feature flags', () => {
  it('keeps ItemRarity and LoadoutTier as separate canonical enums', () => {
    expect(ItemRaritySchema.options).toEqual([
      'common',
      'uncommon',
      'rare',
      'very-rare',
      'legendary'
    ])
    expect(LoadoutTierSchema.options).toEqual([
      'pauper',
      'commoner',
      'adventurer',
      'veteran',
      'lord'
    ])
  })

  it('defaults testTools to false and keeps the network flag', () => {
    expect(FEATURE_FLAGS.testTools).toBe(false)
    expect(FEATURE_FLAGS.network).toBe(false)
  })
})
