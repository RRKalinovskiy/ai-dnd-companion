import { describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import { npcs } from '@content/npcs'
import { GameSnapshotSchema, type GameSnapshot } from '@shared/contracts'

import {
  AiDirectorService,
  type DirectorProviderPort
} from '../../src/main/aiDirector/directorService'
import {
  companionTemplates,
  directorCompanionTemplateAllowlist,
  directorNpcIds
} from '../../src/main/aiDirector/companionTemplates'
import { DIRECTOR_RESPONSE_RULES } from '../../src/main/aiDirector/directorPrompt'
import type { DirectorTurnContext } from '../../src/main/aiDirector/directorTurnContext'
import { ProposalStore } from '../../src/main/aiDirector/proposalStore'
import {
  createCampaignServicesFixture,
  WORLD_A,
  WORLD_B,
  type CampaignServicesFixture
} from './campaignServicesFixture'

const NARRATION =
  'Дорна опускает щит и внимательно смотрит на героя. За её спиной слышен спокойный шаг Кая, который уже проверяет, нет ли поблизости чужих глаз и ушей.'

const DORNA = companionTemplates.find((template) => template.templateId === 'comp-dorna')
const KAI = companionTemplates.find((template) => template.templateId === 'comp-kai')

if (DORNA === undefined || KAI === undefined) {
  throw new Error('authored companion templates are missing')
}

const DORNA_TEMPLATE = DORNA

function companionSnapshot(
  worldId: string,
  heroId: string,
  revision = 0
): GameSnapshot {
  return GameSnapshotSchema.parse({
    ...createInitialSnapshot(),
    schemaVersion: 3,
    revision,
    worldId,
    heroId,
    companyId: 'company-fixture',
    companions: []
  })
}

function combatSnapshot(base: GameSnapshot): GameSnapshot {
  return GameSnapshotSchema.parse({
    ...base,
    combat: {
      id: 'combat-companion-1',
      encounterId: 'goblin-ambush',
      round: 1,
      turnIndex: 0,
      status: 'active',
      combatants: [
        {
          id: 'pc-1',
          name: 'Аэлита',
          kind: 'player',
          hp: { current: 10, max: 10, temp: 0 },
          ac: 15,
          initiative: 10,
          conditions: [],
          isActive: true
        }
      ],
      log: []
    }
  })
}

function envelope(
  turnId: string,
  templateId: string,
  reason: string,
  seq = 0
): Record<string, unknown> {
  return {
    v: 1,
    turnId,
    seq,
    narration: NARRATION,
    addressed: [],
    suggestions: [],
    directives: [{ type: 'companion.add', templateId, reason }]
  }
}

interface HarnessOptions {
  templateId?: string
  reason?: string
  turnId?: string
  allowTemplates?: Array<{ id: string; name?: string; role?: string }>
}

async function harness(options: HarnessOptions = {}) {
  const fixture = await createCampaignServicesFixture()
  const turnId = options.turnId ?? 'turn-companion-confirm-1'
  const templateId = options.templateId ?? DORNA_TEMPLATE.templateId
  const reason = options.reason ?? 'Дорна предлагает идти вместе.'
  const raw = envelope(turnId, templateId, reason)
  const store = new ProposalStore({ now: () => 0 })
  const contexts: DirectorTurnContext[] = []

  const provider: DirectorProviderPort = {
    async complete(context) {
      contexts.push(context)
      return { raw }
    }
  }

  const service = new AiDirectorService({
    provider,
    actionPort: { applyAction: async () => undefined },
    store,
    allow: {
      companionTemplates:
        options.allowTemplates ?? directorCompanionTemplateAllowlist(),
      npcIds: [...directorNpcIds]
    },
    companion: {
      company: fixture.companies,
      templates: companionTemplates,
      npcIds: directorNpcIds
    }
  })

  const snapshot = companionSnapshot(WORLD_A, fixture.heroA1.id)
  return { fixture, store, service, turnId, snapshot, contexts }
}

async function propose(
  h: Awaited<ReturnType<typeof harness>>,
  snapshot: GameSnapshot = h.snapshot
) {
  const result = await h.service.handleTurn(
    { playerIntent: 'Позови Дорну в отряд.', turnId: h.turnId },
    snapshot
  )
  expect(result.error).toBeUndefined()
  expect(result.proposal?.status).toBe('pending')
  return result
}

function companionsOf(
  fixture: CampaignServicesFixture,
  worldId: string,
  heroId: string
) {
  return fixture.companies.getCompany(worldId, heroId)
}

describe('main-owned companion template allowlist', () => {
  it('builds stable templates from authored content without AI fields', () => {
    expect(companionTemplates.map((template) => template.templateId)).toEqual([
      'comp-dorna',
      'comp-kai'
    ])
    for (const template of companionTemplates) {
      expect(template.name.length).toBeGreaterThan(0)
      expect(template.role.length).toBeGreaterThan(0)
      expect(template.sheetId).toBe(template.templateId)
      expect(template.profile).toHaveProperty('personality')
    }

    expect(directorCompanionTemplateAllowlist()).toEqual([
      { id: 'comp-dorna', name: 'Дорна Камневер', role: 'жрица' },
      { id: 'comp-kai', name: 'Кай Воробей', role: 'вор' }
    ])
    expect([...directorNpcIds]).toEqual(npcs.map((npc) => npc.id))
    expect(JSON.stringify(directorCompanionTemplateAllowlist())).not.toContain(
      'personality'
    )
  })

  it('exposes the companion directive and template ids in the prompt', async () => {
    const h = await harness()
    await propose(h)

    expect(DIRECTOR_RESPONSE_RULES).toContain('companion.add')
    expect(DIRECTOR_RESPONSE_RULES).toContain('allow.companionTemplateIds')
    expect(DIRECTOR_RESPONSE_RULES).toContain('reason')
    expect(DIRECTOR_RESPONSE_RULES).toContain('не смешивается с другими директивами')

    const context = h.contexts[0]
    expect(context).toBeDefined()
    expect(context?.userContext.allow.companionTemplateIds).toEqual([
      'comp-dorna',
      'comp-kai'
    ])
    expect(context?.allow.companionTemplates?.map((entry) => entry.id)).toEqual([
      'comp-dorna',
      'comp-kai'
    ])
    expect(context?.allow.npcIds).toEqual([...directorNpcIds])
    expect(context?.userContext.allow.npcIds).toEqual([...directorNpcIds])
    expect(context?.userPrompt).toContain('companionTemplateIds')
    expect(context?.userPrompt).not.toContain('personality')
  })
})

describe('companion.add confirm/apply', () => {
  it('applies exactly one main-built companion and emits one companion.added event', async () => {
    const h = await harness()
    const turn = await propose(h)

    expect(turn.proposal?.worldId).toBe(WORLD_A)
    expect(turn.proposal?.heroId).toBe(h.fixture.heroA1.id)

    const confirmed = await h.service.confirmProposal(h.turnId, h.snapshot)
    expect(confirmed.ok).toBe(true)
    expect(confirmed.applied).toBe(1)
    expect(confirmed.resolution).toBe('applied')
    expect(confirmed.companionId).toBeDefined()
    expect(confirmed.receipts[0]).toMatchObject({
      directiveId: `${h.turnId}:0`,
      type: 'companion.add',
      status: 'applied',
      entityId: 'comp-dorna'
    })

    const company = await companionsOf(h.fixture, WORLD_A, h.fixture.heroA1.id)
    expect(company.companions).toHaveLength(1)
    const added = company.companions[0]
    expect(added).toMatchObject({
      name: 'Дорна Камневер',
      templateId: 'comp-dorna',
      source: 'ai',
      status: 'active'
    })
    expect(added?.profile).toMatchObject({
      characterId: 'comp-dorna',
      loyalty: 2,
      controlMode: 'ai',
      tactics: 'support'
    })
    expect(h.fixture.companyEvents).toEqual([
      {
        type: 'companion.added',
        worldId: WORLD_A,
        heroId: h.fixture.heroA1.id,
        companionId: confirmed.companionId,
        templateId: 'comp-dorna'
      }
    ])
  })

  it('treats a repeated confirm as already resolved and never adds a second companion', async () => {
    const h = await harness()
    await propose(h)

    const first = await h.service.confirmProposal(h.turnId, h.snapshot)
    expect(first.ok).toBe(true)
    expect(first.applied).toBe(1)

    const repeated = await h.service.confirmProposal(h.turnId, h.snapshot)
    expect(repeated.ok).toBe(true)
    expect(repeated.applied).toBe(0)
    expect(repeated.deduplicated).toBe(true)
    expect(repeated.resolution).toBe('already-resolved')
    expect(repeated.companionId).toBeUndefined()
    expect(repeated.proposal?.status).toBe('applied')

    const company = await companionsOf(h.fixture, WORLD_A, h.fixture.heroA1.id)
    expect(company.companions).toHaveLength(1)
    expect(h.fixture.companyEvents).toHaveLength(1)
  })

  it('declines as a no-op, settles the card once and writes nothing', async () => {
    const h = await harness()
    await propose(h)

    const declined = await h.service.declineProposal(h.turnId)
    expect(declined.ok).toBe(true)
    expect(declined.applied).toBe(0)
    expect(declined.resolution).toBe('declined')
    expect(declined.proposal?.status).toBe('rejected')
    expect(declined.receipts[0]).toMatchObject({
      type: 'companion.add',
      status: 'rejected'
    })

    const repeated = await h.service.declineProposal(h.turnId)
    expect(repeated.ok).toBe(true)
    expect(repeated.resolution).toBe('already-resolved')

    const company = await companionsOf(h.fixture, WORLD_A, h.fixture.heroA1.id)
    expect(company.companions).toEqual([])
    expect(h.fixture.companyEvents).toEqual([])
  })
})

describe('companion.add confirm TOCTOU re-checks', () => {
  it('rejects a company that became full after the card was created', async () => {
    const h = await harness()
    await h.fixture.storage.companies.update(
      { worldId: WORLD_A, heroId: h.fixture.heroA1.id },
      { capacity: 1 }
    )
    await propose(h)

    await h.fixture.companies.addCompanion(WORLD_A, h.fixture.heroA1.id, {
      name: 'Стражник',
      source: 'player'
    })

    const confirmed = await h.service.confirmProposal(h.turnId, h.snapshot)
    expect(confirmed.ok).toBe(false)
    expect(confirmed.applied).toBe(0)
    expect(confirmed.error?.code).toBe('company-full')
    expect(confirmed.receipts[0]).toMatchObject({
      status: 'rejected',
      code: 'company-full'
    })

    const company = await companionsOf(h.fixture, WORLD_A, h.fixture.heroA1.id)
    expect(company.companions).toHaveLength(1)
    expect(h.fixture.companyEvents).toHaveLength(1)
  })

  it('rejects a duplicate active template added after the card was created', async () => {
    const h = await harness()
    await propose(h)

    await h.fixture.companies.addCompanion(WORLD_A, h.fixture.heroA1.id, {
      name: 'Дорна (наём)',
      templateId: 'comp-dorna',
      source: 'player'
    })

    const confirmed = await h.service.confirmProposal(h.turnId, h.snapshot)
    expect(confirmed.ok).toBe(false)
    expect(confirmed.error?.code).toBe('duplicate-companion')
    expect(confirmed.receipts[0]).toMatchObject({
      status: 'rejected',
      code: 'duplicate-companion'
    })

    const company = await companionsOf(h.fixture, WORLD_A, h.fixture.heroA1.id)
    expect(company.companions).toHaveLength(1)
  })

  it('rejects combat that started after the card was created', async () => {
    const h = await harness()
    await propose(h)

    const confirmed = await h.service.confirmProposal(
      h.turnId,
      combatSnapshot(h.snapshot)
    )
    expect(confirmed.ok).toBe(false)
    expect(confirmed.error?.code).toBe('policy-denied')
    expect(confirmed.receipts[0]).toMatchObject({
      status: 'rejected',
      code: 'policy-denied'
    })

    const company = await companionsOf(h.fixture, WORLD_A, h.fixture.heroA1.id)
    expect(company.companions).toEqual([])
  })

  it('fails closed for an unknown template id on confirm', async () => {
    const h = await harness()
    const unknownTurn = 'turn-companion-unknown-1'

    const registration = h.store.register({
      turnId: unknownTurn,
      seq: 0,
      domain: 'companion',
      receipts: [
        {
          directiveId: `${unknownTurn}:0`,
          type: 'companion.add',
          status: 'pending',
          entityId: 'comp-unknown'
        }
      ]
    })
    expect(registration.ok).toBe(true)

    const confirmed = await h.service.confirmProposal(unknownTurn, h.snapshot)
    expect(confirmed.ok).toBe(false)
    expect(confirmed.error?.code).toBe('unknown-id')
    expect(confirmed.proposal?.status).toBe('rejected')
    expect(confirmed.receipts[0]).toMatchObject({
      status: 'rejected',
      code: 'unknown-id'
    })

    const company = await companionsOf(h.fixture, WORLD_A, h.fixture.heroA1.id)
    expect(company.companions).toEqual([])
  })

  it('rejects a hero that is no longer active on confirm', async () => {
    const h = await harness()
    await propose(h)

    await h.fixture.heroes.markHeroDead(WORLD_A, h.fixture.heroA1.id)

    const confirmed = await h.service.confirmProposal(h.turnId, h.snapshot)
    expect(confirmed.ok).toBe(false)
    expect(confirmed.error?.code).toBe('no-active-hero')
    expect(confirmed.receipts[0]).toMatchObject({
      status: 'rejected',
      code: 'no-active-hero'
    })

    const company = await companionsOf(h.fixture, WORLD_A, h.fixture.heroA1.id)
    expect(company.companions).toEqual([])
  })

  it('denies a card from another world/hero on confirm', async () => {
    const h = await harness()
    await propose(h)

    const otherWorld = companionSnapshot(WORLD_B, h.fixture.heroB1.id)
    const confirmed = await h.service.confirmProposal(h.turnId, otherWorld)
    expect(confirmed.ok).toBe(false)
    expect(confirmed.error?.code).toBe('stale-state')
    expect(confirmed.receipts[0]).toMatchObject({
      status: 'rejected',
      code: 'stale-state'
    })

    expect(
      (await companionsOf(h.fixture, WORLD_A, h.fixture.heroA1.id)).companions
    ).toEqual([])
    expect(
      (await companionsOf(h.fixture, WORLD_B, h.fixture.heroB1.id)).companions
    ).toEqual([])
  })

  it('does not write AI text, stats or secret markers into the record or events', async () => {
    const h = await harness({ reason: 'SECRET_MARKER: доверься мне' })
    await propose(h)

    const confirmed = await h.service.confirmProposal(h.turnId, h.snapshot)
    expect(confirmed.ok).toBe(true)

    const company = await companionsOf(h.fixture, WORLD_A, h.fixture.heroA1.id)
    expect(company.companions).toHaveLength(1)
    expect(company.companions[0]?.name).toBe('Дорна Камневер')
    expect(JSON.stringify(company.companions)).not.toContain('SECRET_MARKER')
    expect(JSON.stringify(h.fixture.companyEvents)).not.toContain('SECRET_MARKER')
    expect(JSON.stringify(confirmed)).not.toContain('SECRET_MARKER')
  })
})
