import { describe, expect, it } from 'vitest'

import {
  AiDirectiveSchema,
  AiDirectorResponseSchema
} from '../../src/shared/director'
import {
  companionAddProposalOf,
  resolveCompanionProposal
} from '../../src/main/aiDirector/companionProposal'
import { ProposalStore } from '../../src/main/aiDirector/proposalStore'
import {
  V0_DIRECTOR_POLICIES,
  validateDirectorResponse,
  type AiDirectorContext,
  type DirectorCompanionState
} from '../../src/main/aiDirector/validator'

const NARRATION =
  'Дорна опускает щит и внимательно смотрит на героя. За её спиной слышен спокойный шаг Кая, который уже проверяет, нет ли поблизости чужих глаз и ушей.'

const COMPANION_DIRECTIVE = {
  type: 'companion.add',
  templateId: 'comp-dorna',
  reason: 'Дорна предлагает идти вместе.'
} as const

const ALLOWED_TEMPLATES = [
  { id: 'comp-dorna', name: 'Дорна Камневер', role: 'жрица' },
  { id: 'comp-kai', name: 'Кай Воробей', role: 'вор' }
] as const

interface ContextOverrides {
  mode?: AiDirectorContext['mode']
  allow?: Partial<AiDirectorContext['allow']>
  policy?: Partial<AiDirectorContext['policy']>
  combatActive?: boolean
  companion?: Partial<DirectorCompanionState>
  pendingDomains?: AiDirectorContext['state']['pendingDomains']
}

function context(overrides: ContextOverrides = {}): AiDirectorContext {
  const companion: DirectorCompanionState = {
    heroActive: true,
    companyId: 'company-a',
    companyStatus: 'active',
    capacity: 3,
    activeCount: 0,
    activeTemplateIds: [],
    ...overrides.companion
  }

  return {
    turnId: 'turn-000001',
    seq: 0,
    mode: overrides.mode ?? 'exploration',
    party: ['Лиэль'],
    allow: {
      encounterIds: ['goblin-ambush'],
      authoredMerchantIds: ['merchant-mirta'],
      merchantTemplates: [],
      itemIds: ['torch'],
      timerIds: [],
      npcIds: ['npc-selvin-krou'],
      companionTemplates: ALLOWED_TEMPLATES,
      ...overrides.allow
    },
    policy: { ...V0_DIRECTOR_POLICIES, ...overrides.policy },
    state: {
      combatActive: overrides.combatActive ?? false,
      companion,
      ...(overrides.pendingDomains !== undefined
        ? { pendingDomains: overrides.pendingDomains }
        : {})
    }
  }
}

function envelope(
  directives: readonly unknown[],
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    v: 1,
    turnId: 'turn-000001',
    seq: 0,
    narration: NARRATION,
    addressed: [],
    suggestions: [],
    directives,
    ...overrides
  }
}

describe('companion.add contract', () => {
  it('accepts only templateId/npcId/reason and rejects every main-owned field', () => {
    expect(AiDirectiveSchema.safeParse(COMPANION_DIRECTIVE).success).toBe(true)
    expect(
      AiDirectiveSchema.safeParse({
        ...COMPANION_DIRECTIVE,
        npcId: 'npc-selvin-krou'
      }).success
    ).toBe(true)

    const forbidden: Record<string, unknown> = {
      name: 'Дорна',
      displayName: 'Дорна',
      stats: { str: 13 },
      level: 9,
      hp: 75,
      ac: 18,
      items: ['mace'],
      abilities: { wis: 16 },
      inventory: [],
      currency: { gp: 15 },
      loyalty: 2,
      controlMode: 'ai',
      tactics: 'support',
      portrait: 'dorna.png',
      sheet: { id: 'comp-dorna' }
    }

    for (const [key, value] of Object.entries(forbidden)) {
      expect(
        AiDirectiveSchema.safeParse({ ...COMPANION_DIRECTIVE, [key]: value }).success,
        key
      ).toBe(false)
    }
  })

  it('rejects a companion.add mixed with another directive (solo rule)', () => {
    const response = envelope([
      COMPANION_DIRECTIVE,
      {
        type: 'trade.open',
        merchantId: 'merchant-mirta',
        greeting: 'Мирта кивает на полки.'
      }
    ])

    expect(AiDirectorResponseSchema.safeParse(response).success).toBe(false)
  })

  it('rejects an empty or whitespace-only templateId at schema level', () => {
    for (const templateId of ['', '   ']) {
      const result = validateDirectorResponse(
        envelope([{ ...COMPANION_DIRECTIVE, templateId }]),
        context()
      )
      expect(result.ok, JSON.stringify(templateId)).toBe(false)
      if (result.ok) {
        continue
      }
      expect(result.code).toBe('invalid-schema')
      expect(result.receipts).toEqual([])
    }
  })
})

describe('companion.add validator', () => {
  it('accepts an allowlisted template as a confirm card with a stable proposalId', () => {
    const first = validateDirectorResponse(
      envelope([COMPANION_DIRECTIVE]),
      context()
    )
    const replay = validateDirectorResponse(
      envelope([COMPANION_DIRECTIVE]),
      context()
    )

    expect(first.ok).toBe(true)
    expect(replay.ok).toBe(true)
    if (!first.ok || !replay.ok) {
      return
    }

    expect(first.proposalId).toBe('turn-000001')
    expect(first.proposalId).toBe(first.response.turnId)
    expect(replay.proposalId).toBe(first.proposalId)
    expect(first.batch).toBe('domain')
    expect(first.proposalDomain).toBe('companion')
    expect(first.directives).toHaveLength(1)
    expect(first.directives[0]).toMatchObject({
      directiveId: 'turn-000001:0',
      type: 'companion.add',
      domain: 'companion',
      decision: 'confirm'
    })
    expect(first.receipts).toEqual([
      {
        directiveId: 'turn-000001:0',
        type: 'companion.add',
        status: 'pending',
        entityId: 'comp-dorna'
      }
    ])

    expect(companionAddProposalOf(first)).toEqual({
      proposalId: 'turn-000001',
      directiveId: 'turn-000001:0',
      templateId: 'comp-dorna',
      reason: 'Дорна предлагает идти вместе.'
    })
  })

  it('rejects stats or a name injected into the envelope', () => {
    const cases = [{ stats: { hp: 75 } }, { name: 'Дорна' }]

    for (const extra of cases) {
      const result = validateDirectorResponse(
        envelope([{ ...COMPANION_DIRECTIVE, ...extra }]),
        context()
      )
      expect(result.ok).toBe(false)
      if (result.ok) {
        continue
      }
      expect(result.code).toBe('invalid-schema')
      expect(result.receipts).toEqual([])
    }
  })

  it('rejects an unknown or not-allowlisted template with unknown-id', () => {
    const unknown = validateDirectorResponse(
      envelope([{ ...COMPANION_DIRECTIVE, templateId: 'comp-unknown' }]),
      context()
    )
    const notAllowlisted = validateDirectorResponse(
      envelope([{ ...COMPANION_DIRECTIVE, templateId: 'comp-kai' }]),
      context({ allow: { companionTemplates: [ALLOWED_TEMPLATES[0]] } })
    )

    const cases = [
      { result: unknown, entityId: 'comp-unknown' },
      { result: notAllowlisted, entityId: 'comp-kai' }
    ]

    for (const { result, entityId } of cases) {
      expect(result.ok).toBe(true)
      if (!result.ok) {
        continue
      }
      expect(result.directives).toEqual([])
      expect(result.receipts[0]).toMatchObject({
        status: 'rejected',
        code: 'unknown-id',
        entityId
      })
    }
  })

  it('rejects a full company and a duplicate active template', () => {
    const full = validateDirectorResponse(
      envelope([COMPANION_DIRECTIVE]),
      context({
        companion: {
          capacity: 2,
          activeCount: 2,
          activeTemplateIds: ['comp-kai', 'comp-legacy']
        }
      })
    )
    const duplicate = validateDirectorResponse(
      envelope([COMPANION_DIRECTIVE]),
      context({
        companion: {
          capacity: 3,
          activeCount: 1,
          activeTemplateIds: ['comp-dorna']
        }
      })
    )

    expect(full.ok && full.receipts[0]?.code).toBe('company-full')
    expect(duplicate.ok && duplicate.receipts[0]?.code).toBe(
      'duplicate-companion'
    )
  })

  it('rejects companion.add during combat in both combat signals', () => {
    const activeCombat = validateDirectorResponse(
      envelope([COMPANION_DIRECTIVE]),
      context({ combatActive: true })
    )
    const combatMode = validateDirectorResponse(
      envelope([COMPANION_DIRECTIVE]),
      context({ mode: 'combat' })
    )

    for (const result of [activeCombat, combatMode]) {
      expect(result.ok).toBe(true)
      if (!result.ok) {
        continue
      }
      expect(result.directives).toEqual([])
      expect(result.receipts[0]?.code).toBe('policy-denied')
    }
  })

  it('rejects a solo hero, a dead hero and disabled policy', () => {
    const solo = validateDirectorResponse(
      envelope([COMPANION_DIRECTIVE]),
      context({
        companion: {
          companyId: undefined,
          companyStatus: undefined,
          capacity: undefined,
          activeCount: 0
        }
      })
    )
    const deadHero = validateDirectorResponse(
      envelope([COMPANION_DIRECTIVE]),
      context({ companion: { heroActive: false } })
    )
    const disabled = validateDirectorResponse(
      envelope([COMPANION_DIRECTIVE]),
      context({ policy: { companionPolicy: 'disabled' } })
    )

    expect(solo.ok && solo.receipts[0]?.code).toBe('policy-denied')
    expect(deadHero.ok && deadHero.receipts[0]?.code).toBe('no-active-hero')
    expect(disabled.ok && disabled.receipts[0]?.code).toBe('policy-denied')
  })

  it('validates npcId against the host NPC allowlist', () => {
    const known = validateDirectorResponse(
      envelope([
        { ...COMPANION_DIRECTIVE, npcId: 'npc-selvin-krou' }
      ]),
      context()
    )
    const unknown = validateDirectorResponse(
      envelope([{ ...COMPANION_DIRECTIVE, npcId: 'npc-unknown' }]),
      context()
    )

    expect(known.ok && known.directives).toHaveLength(1)
    expect(unknown.ok && unknown.receipts[0]?.code).toBe('unknown-id')
  })

  it('rejects unsafe reason text without accepting the directive', () => {
    const result = validateDirectorResponse(
      envelope([
        { ...COMPANION_DIRECTIVE, reason: '<script>alert(1)</script>' }
      ]),
      context()
    )

    expect(result.ok).toBe(false)
    if (result.ok) {
      return
    }
    expect(result.code).toBe('unsafe-content')
    expect(result.receipts).toEqual([])
  })
})

describe('companion proposal confirm/decline', () => {
  function validated() {
    const result = validateDirectorResponse(
      envelope([COMPANION_DIRECTIVE]),
      context()
    )
    expect(result.ok).toBe(true)
    if (!result.ok) {
      throw new Error('companion directive must validate')
    }
    const accepted = result.directives[0]
    expect(accepted).toBeDefined()
    if (accepted === undefined) {
      throw new Error('companion directive must be accepted')
    }
    return { result, accepted }
  }

  it('uses one stable proposalId and deduplicates a replayed turn', () => {
    const { result } = validated()
    const store = new ProposalStore({ now: () => 0 })
    const registration = store.register({
      turnId: result.proposalId,
      seq: result.response.seq,
      domain: 'companion',
      receipts: result.receipts
    })

    expect(registration.ok).toBe(true)
    if (!registration.ok) {
      return
    }
    expect(registration.proposal.proposalId).toBe(result.proposalId)

    const replay = store.register({
      turnId: result.proposalId,
      seq: result.response.seq,
      domain: 'companion',
      receipts: result.receipts
    })
    expect(replay.ok).toBe(true)
    if (!replay.ok) {
      return
    }
    expect(replay.deduplicated).toBe(true)
    expect(store.listProposals()).toHaveLength(1)
  })

  it('declines as a no-op and treats a repeated decline as resolved', () => {
    const { result, accepted } = validated()
    const store = new ProposalStore({ now: () => 0 })
    const registration = store.register({
      turnId: result.proposalId,
      seq: result.response.seq,
      domain: 'companion',
      receipts: result.receipts
    })
    expect(registration.ok).toBe(true)
    if (!registration.ok) {
      return
    }

    expect(
      resolveCompanionProposal(registration.proposal, 'decline')
    ).toMatchObject({ apply: false, reason: 'declined' })

    const declined = store.settle({
      proposalId: result.proposalId,
      directiveId: accepted.directiveId,
      status: 'rejected',
      code: 'policy-denied'
    })
    expect(declined.ok).toBe(true)

    const after = store.getProposal(result.proposalId)
    expect(after?.status).toBe('rejected')
    expect(resolveCompanionProposal(after!, 'decline')).toMatchObject({
      apply: false,
      reason: 'already-resolved'
    })

    const repeat = store.settle({
      proposalId: result.proposalId,
      directiveId: accepted.directiveId,
      status: 'rejected',
      code: 'policy-denied'
    })
    expect(repeat.ok).toBe(true)
    expect(store.getProposal(result.proposalId)?.status).toBe('rejected')
  })

  it('allows exactly one confirm apply per proposalId', () => {
    const { result, accepted } = validated()
    const store = new ProposalStore({ now: () => 0 })
    const registration = store.register({
      turnId: result.proposalId,
      seq: result.response.seq,
      domain: 'companion',
      receipts: result.receipts
    })
    expect(registration.ok).toBe(true)
    if (!registration.ok) {
      return
    }

    const first = resolveCompanionProposal(registration.proposal, 'confirm')
    expect(first).toMatchObject({
      apply: true,
      proposalId: result.proposalId,
      directiveId: accepted.directiveId,
      templateId: 'comp-dorna'
    })

    let applies = 0
    if (first.apply) {
      applies += 1
      const settled = store.settle({
        proposalId: first.proposalId,
        directiveId: first.directiveId,
        status: 'applied',
        entityId: first.templateId
      })
      expect(settled.ok).toBe(true)
    }

    const applied = store.getProposal(result.proposalId)
    expect(applied?.status).toBe('applied')
    const second = resolveCompanionProposal(applied!, 'confirm')
    expect(second).toMatchObject({ apply: false, reason: 'already-resolved' })
    if (second.apply) {
      applies += 1
    }
    expect(applies).toBe(1)

    const repeat = store.settle({
      proposalId: result.proposalId,
      directiveId: accepted.directiveId,
      status: 'applied',
      entityId: 'comp-dorna'
    })
    expect(repeat.ok).toBe(true)
    expect(store.listPendingDomains()).toEqual([])
  })
})
