import { describe, expect, it } from 'vitest'

import {
  CampaignStateSchema,
  WorldConfigSchema,
  createLegacyCampaignState,
  createLegacyWorldConfig,
  type WorldConfig
} from '@shared/world'
import {
  CAMPAIGN_BLOCK_MAX_CHARS,
  SECRET_MARKER,
  SYSTEM_PREFIX_MAX_CHARS,
  WORLD_BLOCK_MAX_CHARS,
  buildCampaignBlock,
  buildWorldBlock,
  compileWorldPrompt,
  worldPromptCompiler
} from '../../src/main/ai/worldPrompt'

const CANARY = 'SECRET_MARKER'

const LEGACY_WORLD = createLegacyWorldConfig()
const LEGACY_CAMPAIGN = createLegacyCampaignState('session-prompt-test')

function extremeWorld(): WorldConfig {
  return WorldConfigSchema.parse({
    ...LEGACY_WORLD,
    name: 'Мир, который не помещается в бюджет',
    genreId: 'dark-fantasy',
    toneId: 'grim',
    toneNotes: `${CANARY} ${'т'.repeat(180)}`,
    setting: {
      region: 'Ольховый Брод и окрестные земли',
      description: `${CANARY} ${'о'.repeat(585)}`
    },
    sessionLength: 'campaign',
    goal: { kind: 'custom', customText: `${CANARY} ${'ц'.repeat(280)}` },
    difficulty: 'brutal',
    hardcore: true,
    contentBoundaries: {
      lines: Array.from({ length: 8 }, (_, index) => `Л${index} ${'л'.repeat(70)}`.slice(0, 80)),
      veils: Array.from({ length: 8 }, (_, index) => `В${index} ${'в'.repeat(70)}`.slice(0, 80)),
      notes: `${CANARY} ${'п'.repeat(285)}`
    }
  })
}

type WorldConfigSchemaOutput = ReturnType<typeof WorldConfigSchema.parse>

function extremeCampaign() {
  return CampaignStateSchema.parse({
    ...LEGACY_CAMPAIGN,
    status: 'ended',
    stage: 'ended',
    arcNumber: 9,
    milestones: Array.from({ length: 12 }, (_, index) => ({
      id: `milestone-${index}`,
      title: `Веха ${index} ${'в'.repeat(180)}`.slice(0, 200),
      act: 'finale',
      kind: index % 2 === 0 ? 'main' : 'side',
      status: index % 3 === 0 ? 'done' : 'pending'
    })),
    deadline: { kind: 'game-time', dueAtGameMinutes: 123_456 },
    ending: {
      cause: 'goal-complete',
      at: '2026-11-21T12:00:00.000Z',
      title: `Финал ${'ф'.repeat(190)}`.slice(0, 200),
      summary: `${CANARY} ${'и'.repeat(3900)}`,
      epitaph: `${CANARY} ${'э'.repeat(485)}`,
      hardcore: true,
      finalSeq: 42
    }
  })
}

describe('WorldPromptCompiler', () => {
  it('enforces the frozen character budgets', () => {
    const world = extremeWorld()
    const campaign = extremeCampaign()

    const compiled = compileWorldPrompt(world, campaign)

    expect(compiled.worldChars).toBeLessThanOrEqual(WORLD_BLOCK_MAX_CHARS)
    expect(compiled.campaignChars).toBeLessThanOrEqual(CAMPAIGN_BLOCK_MAX_CHARS)
    expect(compiled.systemChars).toBeLessThanOrEqual(SYSTEM_PREFIX_MAX_CHARS)
    expect(compiled.worldBlock.length).toBe(compiled.worldChars)
    expect(compiled.campaignBlock.length).toBe(compiled.campaignChars)
    expect(compiled.systemPrefix.length).toBe(compiled.systemChars)
    expect(compiled.truncated.world).toBe(true)
    expect(compiled.truncated.campaign).toBe(true)
  })

  it('keeps the required world labels and difficulty as a label only', () => {
    const world = extremeWorld()
    const compiled = compileWorldPrompt(world, LEGACY_CAMPAIGN)

    expect(compiled.worldBlock).toContain('Жанр (genreId): dark-fantasy')
    expect(compiled.worldBlock).toContain('Тон (toneId): grim')
    expect(compiled.worldBlock).toContain('Длина (sessionLength): campaign')
    expect(compiled.worldBlock).toContain('Сложность (difficulty): brutal — жестокий')
    expect(compiled.worldBlock).not.toContain('множитель урона')
    expect(compiled.worldBlock).not.toContain('HP')
    expect(compiled.worldBlock).not.toContain('AC')
  })

  it('never emits id, seed, createdAt or schemaVersion', () => {
    const world = extremeWorld()
    const compiled = compileWorldPrompt(world, extremeCampaign())
    const haystack = [
      compiled.worldBlock,
      compiled.campaignBlock,
      compiled.systemPrefix
    ].join('\n')

    expect(haystack).not.toContain(world.id)
    expect(haystack).not.toContain(world.seed)
    expect(haystack).not.toContain(world.createdAt)
    expect(haystack).not.toContain('schemaVersion')
    expect(haystack).not.toContain('sessionId')
    expect(haystack).not.toContain(LEGACY_CAMPAIGN.lastSessionId)
  })

  it('redacts the synthetic canary from every compiled block', () => {
    const world = extremeWorld()
    const campaign = extremeCampaign()
    const compiled = compileWorldPrompt(world, campaign)
    const haystack = [
      compiled.worldBlock,
      compiled.campaignBlock,
      compiled.systemPrefix
    ].join('\n')

    expect(haystack).not.toContain(CANARY)
    expect(haystack).not.toContain(SECRET_MARKER)
    expect(haystack).toContain('[redacted]')
  })

  it('is deterministic for identical inputs', () => {
    const world = extremeWorld()
    const campaign = extremeCampaign()

    expect(compileWorldPrompt(world, campaign)).toEqual(
      compileWorldPrompt(structuredClone(world), structuredClone(campaign))
    )
    expect(worldPromptCompiler.compile(world, campaign)).toEqual(
      compileWorldPrompt(world, campaign)
    )
  })

  it('honours explicit per-block limits', () => {
    const worldBlock = buildWorldBlock(extremeWorld(), 240)
    const campaignBlock = buildCampaignBlock(extremeCampaign(), 180)

    expect(worldBlock.text.length).toBeLessThanOrEqual(240)
    expect(worldBlock.truncated).toBe(true)
    expect(campaignBlock.text.length).toBeLessThanOrEqual(180)
    expect(campaignBlock.truncated).toBe(true)
  })

  it('includes the ending only when the campaign is ending/ended', () => {
    const ended = compileWorldPrompt(LEGACY_WORLD, extremeCampaign())
    expect(ended.campaignBlock).toContain('Финал: goal-complete')

    const active = compileWorldPrompt(LEGACY_WORLD, LEGACY_CAMPAIGN)
    expect(active.campaignBlock).not.toContain('Финал:')
    expect(active.campaignBlock).toContain('Кампания: active')
  })

  it('does not duplicate scene/party/player data into the system prefix', () => {
    const compiled = compileWorldPrompt(LEGACY_WORLD, LEGACY_CAMPAIGN)

    expect(compiled.systemPrefix).not.toContain('<scene>')
    expect(compiled.systemPrefix).not.toContain('<party>')
    expect(compiled.systemPrefix).not.toContain('playerIntent:')
    expect(compiled.systemPrefix).toContain('[МИР]')
    expect(compiled.systemPrefix).toContain('[КАМПАНИЯ]')
  })
})
