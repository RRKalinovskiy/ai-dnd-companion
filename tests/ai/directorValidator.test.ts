import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  V0_DIRECTOR_POLICIES,
  validateDirectorResponse,
  type AiDirectorContext,
  type DirectorPolicies
} from '../../src/main/aiDirector/validator'

const NARRATION =
  'Гоблины высыпают из-за поворота дороги, потрясая ржавыми клинками. Вожак в меховой накидке указывает на повозку и что-то хрипло командует остальным.'

function fixture(relativePath: string): unknown {
  const path = fileURLToPath(
    new URL(`../contracts/fixtures/${relativePath}`, import.meta.url)
  )
  return JSON.parse(readFileSync(path, 'utf8')) as unknown
}

const VALID_ENVELOPE = fixture('valid/directorEnvelope.json') as Record<
  string,
  unknown
>

interface ContextOverrides {
  turnId?: string
  seq?: number
  mode?: AiDirectorContext['mode']
  party?: readonly string[]
  allow?: Partial<AiDirectorContext['allow']>
  policy?: Partial<DirectorPolicies>
  state?: Partial<AiDirectorContext['state']>
}

function context(overrides: ContextOverrides = {}): AiDirectorContext {
  const base: AiDirectorContext = {
    turnId: 'turn-000001',
    seq: 0,
    mode: 'exploration',
    party: ['Лиэль'],
    allow: {
      encounterIds: ['goblin-ambush'],
      authoredMerchantIds: ['merchant-mirta'],
      merchantTemplates: [{ id: 'merchant-template-common', tiers: ['common'] }],
      itemIds: ['torch', 'hempen-rope', 'potion-of-healing'],
      timerIds: ['timer-sun-disc'],
      npcIds: ['npc-selvin-krou'],
      questIds: ['quest-sun-disc'],
      factIds: ['fact-selvin-krou'],
      journalIds: ['journal-ambush']
    },
    policy: { ...V0_DIRECTOR_POLICIES },
    state: {
      combatActive: false,
      pendingDomains: [],
      ownedItems: [{ itemId: 'torch', qty: 2 }],
      walletCp: 50,
      trade: {
        openMerchantIds: [],
        visibleMerchantIds: ['merchant-mirta'],
        hostileMerchantIds: [],
        stockByMerchant: {
          'merchant-mirta': [
            { itemId: 'torch', qty: 5 },
            { itemId: 'hempen-rope', qty: 3 }
          ]
        },
        authoredTierById: { 'merchant-mirta': 'rare' }
      },
      destructive: { usedInScene: false, usedInSession: 0 },
      notifications: { pendingAiCount: 0, pushesToday: 0, pendingDedupeKeys: [] }
    }
  }

  return {
    ...base,
    ...(overrides.turnId !== undefined ? { turnId: overrides.turnId } : {}),
    ...(overrides.seq !== undefined ? { seq: overrides.seq } : {}),
    ...(overrides.mode !== undefined ? { mode: overrides.mode } : {}),
    ...(overrides.party !== undefined ? { party: overrides.party } : {}),
    allow: { ...base.allow, ...overrides.allow },
    policy: { ...base.policy, ...overrides.policy },
    state: { ...base.state, ...overrides.state }
  }
}

function envelope(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    v: 1,
    turnId: 'turn-000001',
    seq: 0,
    narration: NARRATION,
    addressed: [],
    suggestions: [],
    directives: [],
    ...overrides
  }
}

const JOURNAL_DIRECTIVE = {
  type: 'journal.upsert',
  stableKey: 'journal:olhovy-brod:ambush',
  op: 'create',
  title: 'Засада на дороге',
  body: 'Гоблины напали на караван.',
  tags: [],
  importance: 2
} as const

const NPC_DIRECTIVE = {
  type: 'npc.upsert',
  stableKey: 'npc:olhovy-brod:selvin-krou',
  op: 'create',
  name: 'Селвин Кроу',
  role: 'Складской смотритель',
  faction: '',
  location: 'Речной склад',
  goals: [],
  fears: [],
  lastSeen: '2026-11-21',
  importance: 2
} as const

const QUEST_DIRECTIVE = {
  type: 'quest.upsert',
  stableKey: 'quest:olhovy-brod:sun-disc',
  op: 'create',
  title: 'Вернуть Солнечный диск',
  objective: 'Найти реликвию храма',
  status: 'active',
  steps: [{ text: 'Обыскать склад', done: false }],
  importance: 3
} as const

const DESTRUCTIVE_DIRECTIVE = {
  type: 'inventory.break',
  itemId: 'torch',
  severity: 'broken',
  reason: 'Факел сломан',
  idempotencyKey: 'break-torch-1'
} as const

const COMPANION_DIRECTIVE = {
  type: 'companion.add',
  templateId: 'comp-dorna',
  reason: 'Дорна предлагает идти вместе.'
} as const

describe('director validator envelope', () => {
  it('accepts the canonical envelope and computes host directive ids', () => {
    const result = validateDirectorResponse(VALID_ENVELOPE, context())

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }

    expect(result.batch).toBe('domain')
    expect(result.proposalDomain).toBe('encounter')
    expect(result.directives).toHaveLength(1)
    expect(result.directives[0]?.directiveId).toBe('turn-000001:0')
    expect(result.directives[0]?.decision).toBe('confirm')
    expect(result.receipts).toEqual([
      {
        directiveId: 'turn-000001:0',
        type: 'encounter.start',
        status: 'pending',
        entityId: 'goblin-ambush'
      }
    ])
  })

  it('rejects a second envelope / unknown top-level field', () => {
    const result = validateDirectorResponse(
      fixture('invalid/directorEnvelope-unknown-field.json'),
      context()
    )

    expect(result.ok).toBe(false)
    if (result.ok) {
      return
    }
    expect(result.code).toBe('invalid-schema')
    expect(result.receipts).toEqual([])
    expect(result.narration).toBe(NARRATION)
  })

  it('rejects mixed batches and never partially accepts them', () => {
    const result = validateDirectorResponse(
      envelope({
        directives: [
          {
            type: 'encounter.start',
            encounterId: 'goblin-ambush',
            reason: 'Гоблины перекрыли дорогу'
          },
          JOURNAL_DIRECTIVE
        ]
      }),
      context({ policy: { memoryPolicy: 'auto' } })
    )

    expect(result.ok).toBe(false)
    if (result.ok) {
      return
    }
    expect(result.code).toBe('invalid-schema')
    expect(result.receipts).toEqual([])
    expect(result.narration).toBe(NARRATION)
  })

  it('rejects turnId and seq mismatches as stale-state without receipts', () => {
    const wrongTurn = validateDirectorResponse(
      VALID_ENVELOPE,
      context({ turnId: 'turn-000002' })
    )
    const wrongSeq = validateDirectorResponse(VALID_ENVELOPE, context({ seq: 7 }))

    for (const result of [wrongTurn, wrongSeq]) {
      expect(result.ok).toBe(false)
      if (result.ok) {
        continue
      }
      expect(result.code).toBe('stale-state')
      expect(result.receipts).toEqual([])
      expect(result.narration).toBeUndefined()
    }
  })

  it('rejects addressed names that are not in the host party', () => {
    const result = validateDirectorResponse(
      { ...VALID_ENVELOPE, addressed: ['Незнакомец'] },
      context()
    )

    expect(result.ok).toBe(false)
    if (result.ok) {
      return
    }
    expect(result.code).toBe('invalid-schema')
  })

  it('rejects unknown encounter ids with an unknown-id receipt', () => {
    const result = validateDirectorResponse(
      envelope({
        directives: [
          {
            type: 'encounter.start',
            encounterId: 'unknown-encounter',
            reason: 'Что-то приближается'
          }
        ]
      }),
      context()
    )

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.directives).toEqual([])
    expect(result.receipts).toEqual([
      {
        directiveId: 'turn-000001:0',
        type: 'encounter.start',
        status: 'rejected',
        code: 'unknown-id',
        entityId: 'unknown-encounter'
      }
    ])
  })

  it('keeps narration on policy rejection but applies no directive', () => {
    const result = validateDirectorResponse(
      VALID_ENVELOPE,
      context({ policy: { combatPolicy: 'disabled' } })
    )

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.response.narration).toBe(NARRATION)
    expect(result.directives).toEqual([])
    expect(result.receipts[0]?.code).toBe('policy-denied')
  })

  it('denies memory and notification routes under V0 policies', () => {
    const memory = validateDirectorResponse(
      envelope({ directives: [JOURNAL_DIRECTIVE] }),
      context()
    )
    const notification = validateDirectorResponse(
      envelope({
        directives: [
          {
            type: 'notification.push',
            title: 'Караван прибыл',
            body: 'На дороге показался караван.',
            delayMinutes: 30,
            importance: 'normal',
            dedupeKey: 'caravan-arrived'
          }
        ]
      }),
      context()
    )

    for (const result of [memory, notification]) {
      expect(result.ok).toBe(true)
      if (!result.ok) {
        continue
      }
      expect(result.directives).toEqual([])
      expect(result.receipts[0]?.status).toBe('rejected')
      expect(result.receipts[0]?.code).toBe('policy-denied')
    }
  })

  it('rejects secrets, visibility and attitude on npc.upsert', () => {
    const forbidden = [
      { secrets: ['SECRET_MARKER'] },
      { visibility: 'secret' },
      { attitude: 3 },
      { source: 'ai' },
      { revision: 2 },
      { lockedFields: ['name'] },
      { status: 'active' }
    ]

    for (const extra of forbidden) {
      const result = validateDirectorResponse(
        envelope({
          directives: [{ ...NPC_DIRECTIVE, ...extra }]
        }),
        context({ policy: { memoryPolicy: 'auto' } })
      )

      expect(result.ok, JSON.stringify(extra)).toBe(false)
      if (result.ok) {
        continue
      }
      expect(result.code).toBe('invalid-schema')
      expect(JSON.stringify(result)).not.toContain('SECRET_MARKER')
    }
  })

  it('requires encounter.start to be solo', () => {
    const result = validateDirectorResponse(
      envelope({
        directives: [
          {
            type: 'encounter.start',
            encounterId: 'goblin-ambush',
            reason: 'Гоблины перекрыли дорогу'
          },
          {
            type: 'notification.push',
            title: 'Караван прибыл',
            body: 'На дороге показался караван.',
            delayMinutes: 0,
            importance: 'normal',
            dedupeKey: 'caravan-arrived'
          }
        ]
      }),
      context({ policy: { notificationPolicy: 'auto' } })
    )

    expect(result.ok).toBe(false)
    if (result.ok) {
      return
    }
    expect(result.code).toBe('invalid-schema')
  })

  it('accepts authored trade.open + trade.offer as one domain batch', () => {
    const result = validateDirectorResponse(
      envelope({
        directives: [
          {
            type: 'trade.open',
            merchantId: 'merchant-mirta',
            greeting: 'Мирта кивает на полки.'
          },
          {
            type: 'trade.offer',
            merchantId: 'merchant-mirta',
            direction: 'buy',
            lines: [{ itemId: 'torch', qty: 1 }]
          }
        ]
      }),
      context()
    )

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.batch).toBe('domain')
    expect(result.proposalDomain).toBe('trade')
    expect(result.directives.map((directive) => directive.type)).toEqual([
      'trade.open',
      'trade.offer'
    ])
    expect(result.receipts.every((receipt) => receipt.status === 'pending')).toBe(
      true
    )
  })

  it('denies a generated merchant offer in the same turn as trade.open', () => {
    const generatedId = 'mi_0123456789abcdef'
    const result = validateDirectorResponse(
      envelope({
        directives: [
          {
            type: 'trade.open',
            merchantTemplateId: 'merchant-template-common',
            qualityTier: 'common',
            greeting: 'Торговка раскладывает товар.'
          },
          {
            type: 'trade.offer',
            merchantId: generatedId,
            direction: 'buy',
            lines: [{ itemId: 'torch', qty: 1 }]
          }
        ]
      }),
      context({
        state: {
          trade: {
            openMerchantIds: [],
            visibleMerchantIds: [generatedId],
            knownMerchantIds: [generatedId],
            stockByMerchant: {
              [generatedId]: [{ itemId: 'torch', qty: 5 }]
            }
          }
        }
      })
    )

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.directives.map((directive) => directive.type)).toEqual([
      'trade.open'
    ])
    expect(result.receipts[1]?.code).toBe('policy-denied')
  })

  it('rejects unavailable tiers and authored tier mismatches', () => {
    const unavailable = validateDirectorResponse(
      envelope({
        directives: [
          {
            type: 'trade.open',
            merchantTemplateId: 'merchant-template-common',
            qualityTier: 'rare',
            greeting: 'Торговка раскладывает товар.'
          }
        ]
      }),
      context()
    )
    const mismatch = validateDirectorResponse(
      envelope({
        directives: [
          {
            type: 'trade.open',
            merchantId: 'merchant-mirta',
            qualityTier: 'common',
            greeting: 'Мирта кивает на полки.'
          }
        ]
      }),
      context()
    )

    expect(unavailable.ok && unavailable.receipts[0]?.code).toBe(
      'tier-unavailable'
    )
    expect(mismatch.ok && mismatch.receipts[0]?.code).toBe('invalid-args')
  })

  it('rejects unknown and under-stocked trade offer lines', () => {
    const openTrade = {
      trade: {
        openMerchantIds: ['merchant-mirta'],
        visibleMerchantIds: ['merchant-mirta'],
        stockByMerchant: {
          'merchant-mirta': [{ itemId: 'torch', qty: 5 }]
        }
      }
    }
    const unknownItem = validateDirectorResponse(
      envelope({
        directives: [
          {
            type: 'trade.offer',
            merchantId: 'merchant-mirta',
            direction: 'buy',
            lines: [{ itemId: 'mystery-item', qty: 1 }]
          }
        ]
      }),
      context({ state: openTrade })
    )
    const underStocked = validateDirectorResponse(
      envelope({
        directives: [
          {
            type: 'trade.offer',
            merchantId: 'merchant-mirta',
            direction: 'buy',
            lines: [{ itemId: 'torch', qty: 99 }]
          }
        ]
      }),
      context({ state: openTrade })
    )

    expect(unknownItem.ok && unknownItem.receipts[0]?.code).toBe('unknown-item')
    expect(underStocked.ok && underStocked.receipts[0]?.code).toBe(
      'insufficient-quantity'
    )
  })

  it('enforces priceAdjust policy, visit limit, cumulative clamp and text safety', () => {
    const priceAdjust = {
      type: 'trade.priceAdjust',
      merchantId: 'merchant-mirta',
      priceMultiplier: 0.95,
      reason: 'Мирта уступает постоянному покупателю',
      idempotencyKey: 'price-mirta-1',
      expiresInMinutes: 60
    }
    const openTrade = {
      trade: {
        openMerchantIds: ['merchant-mirta'],
        adjustedMerchantIds: [] as string[],
        currentMultiplierByMerchant: { 'merchant-mirta': 1 }
      }
    }

    const disabled = validateDirectorResponse(
      envelope({ directives: [priceAdjust] }),
      context({ state: openTrade })
    )
    const accepted = validateDirectorResponse(
      envelope({ directives: [priceAdjust] }),
      context({
        policy: { priceAdjustPolicy: 'confirm' },
        state: openTrade
      })
    )
    const limited = validateDirectorResponse(
      envelope({ directives: [priceAdjust] }),
      context({
        policy: { priceAdjustPolicy: 'confirm' },
        state: {
          trade: {
            openMerchantIds: ['merchant-mirta'],
            adjustedMerchantIds: ['merchant-mirta']
          }
        }
      })
    )
    const clamped = validateDirectorResponse(
      envelope({
        directives: [{ ...priceAdjust, priceMultiplier: 1.15 }]
      }),
      context({
        policy: { priceAdjustPolicy: 'confirm' },
        state: {
          trade: {
            openMerchantIds: ['merchant-mirta'],
            currentMultiplierByMerchant: { 'merchant-mirta': 1.15 }
          }
        }
      })
    )
    const pricedText = validateDirectorResponse(
      envelope({
        directives: [{ ...priceAdjust, reason: 'Скидка 15%' }]
      }),
      context({
        policy: { priceAdjustPolicy: 'confirm' },
        state: openTrade
      })
    )

    expect(disabled.ok && disabled.receipts[0]?.code).toBe('policy-denied')
    expect(accepted.ok && accepted.receipts[0]?.status).toBe('pending')
    expect(limited.ok && limited.receipts[0]?.code).toBe('price-adjust-limit')
    expect(clamped.ok && clamped.receipts[0]?.code).toBe('invalid-args')
    expect(pricedText.ok && pricedText.receipts[0]?.code).toBe('price-in-text')
  })

  it('accepts a single destructive directive when policy allows it', () => {
    const result = validateDirectorResponse(
      envelope({ directives: [DESTRUCTIVE_DIRECTIVE] }),
      context({ policy: { destructivePolicy: 'confirm' } })
    )

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.batch).toBe('destructive')
    expect(result.receipts[0]?.status).toBe('pending')
  })

  it('rejects destructive batches with two directives or a non-P1 type', () => {
    const two = validateDirectorResponse(
      envelope({
        directives: [
          DESTRUCTIVE_DIRECTIVE,
          {
            type: 'currency.take',
            amountCp: 5,
            reason: 'Пошлина',
            idempotencyKey: 'take-5cp-1'
          }
        ]
      }),
      context({ policy: { destructivePolicy: 'auto' } })
    )
    const nonP1 = validateDirectorResponse(
      envelope({
        directives: [
          {
            type: 'inventory.delete',
            itemId: 'torch',
            reason: 'Удалить факел',
            idempotencyKey: 'delete-torch-1'
          }
        ]
      }),
      context({ policy: { destructivePolicy: 'auto' } })
    )

    expect(two.ok).toBe(false)
    expect(nonP1.ok).toBe(false)
  })

  it('enforces destructive state predicates', () => {
    const limit = validateDirectorResponse(
      envelope({ directives: [DESTRUCTIVE_DIRECTIVE] }),
      context({
        policy: { destructivePolicy: 'confirm' },
        state: { destructive: { usedInScene: true, usedInSession: 1 } }
      })
    )
    const protectedItem = validateDirectorResponse(
      envelope({ directives: [DESTRUCTIVE_DIRECTIVE] }),
      context({
        policy: { destructivePolicy: 'confirm' },
        state: { ownedItems: [{ itemId: 'torch', qty: 2, protected: true }] }
      })
    )
    const noFunds = validateDirectorResponse(
      envelope({
        directives: [
          {
            type: 'currency.take',
            amountCp: 100,
            reason: 'Пошлина',
            idempotencyKey: 'take-100cp-1'
          }
        ]
      }),
      context({ policy: { destructivePolicy: 'confirm' }, state: { walletCp: 50 } })
    )

    expect(limit.ok && limit.receipts[0]?.code).toBe('destructive-limit')
    expect(protectedItem.ok && protectedItem.receipts[0]?.code).toBe(
      'protected-item'
    )
    expect(noFunds.ok && noFunds.receipts[0]?.code).toBe('insufficient-funds')
  })

  it('accepts notification.push with quest.timer and deduplicates a known key', () => {
    const push = {
      type: 'notification.push',
      title: 'Караван прибыл',
      body: 'На дороге показался караван.',
      delayMinutes: 30,
      importance: 'normal',
      dedupeKey: 'caravan-arrived'
    }
    const timer = { type: 'quest.timer', timerId: 'timer-sun-disc' }
    const accepted = validateDirectorResponse(
      envelope({ directives: [push, timer] }),
      context({ policy: { notificationPolicy: 'auto' } })
    )
    const duplicate = validateDirectorResponse(
      envelope({ directives: [push] }),
      context({
        policy: { notificationPolicy: 'auto' },
        state: {
          notifications: {
            pendingAiCount: 0,
            pushesToday: 0,
            pendingDedupeKeys: ['caravan-arrived']
          }
        }
      })
    )

    expect(accepted.ok && accepted.directives).toHaveLength(2)
    expect(duplicate.ok && duplicate.receipts[0]?.status).toBe('deduplicated')
    expect(duplicate.ok && duplicate.directives).toEqual([])
  })

  it('rejects unsafe directive text with unsafe-content, keeping safe narration', () => {
    const result = validateDirectorResponse(
      envelope({
        directives: [
          { ...JOURNAL_DIRECTIVE, body: '<script>alert(1)</script>' }
        ]
      }),
      context({ policy: { memoryPolicy: 'auto' } })
    )

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.response.narration).toBe(NARRATION)
    expect(result.directives).toEqual([])
    expect(result.receipts[0]?.code).toBe('unsafe-content')
  })

  it('rejects unsafe narration at envelope level', () => {
    const result = validateDirectorResponse(
      envelope({
        narration: `${NARRATION} <script>alert(1)</script>`
      }),
      context()
    )

    expect(result.ok).toBe(false)
    if (result.ok) {
      return
    }
    expect(result.code).toBe('unsafe-content')
    expect(result.narration).toBeUndefined()
  })

  it('rejects oversized raw responses and too-deep JSON', () => {
    const oversized = validateDirectorResponse(
      'x'.repeat(24 * 1024 + 1),
      context()
    )

    let nested: Record<string, unknown> = { value: 1 }
    for (let index = 0; index < 10; index += 1) {
      nested = { child: nested }
    }
    const tooDeep = validateDirectorResponse(
      { ...VALID_ENVELOPE, extra: nested },
      context()
    )

    expect(oversized.ok).toBe(false)
    expect(oversized.ok ? undefined : oversized.code).toBe('invalid-json')
    expect(tooDeep.ok).toBe(false)
    expect(tooDeep.ok ? undefined : tooDeep.code).toBe('unsafe-content')
  })

  it('rejects a second pending card in the same domain as conflict', () => {
    const result = validateDirectorResponse(
      VALID_ENVELOPE,
      context({ state: { pendingDomains: ['encounter'] } })
    )

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.directives).toEqual([])
    expect(result.receipts[0]?.code).toBe('conflict')
  })

  it('rejects a companion.add combined with another directive', () => {
    const result = validateDirectorResponse(
      envelope({
        directives: [
          COMPANION_DIRECTIVE,
          {
            type: 'trade.open',
            merchantId: 'merchant-mirta',
            greeting: 'Мирта кивает на полки.'
          }
        ]
      }),
      context()
    )

    expect(result.ok).toBe(false)
    if (result.ok) {
      return
    }
    expect(result.code).toBe('invalid-schema')
    expect(result.receipts).toEqual([])
  })

  it('denies companion.add when no company snapshot is supplied', () => {
    const result = validateDirectorResponse(
      envelope({ directives: [COMPANION_DIRECTIVE] }),
      context()
    )

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.directives).toEqual([])
    expect(result.receipts[0]?.code).toBe('policy-denied')
  })

  it('enforces memory player-owned, deleted and closed-quest state', () => {
    const playerOwned = validateDirectorResponse(
      envelope({ directives: [JOURNAL_DIRECTIVE] }),
      context({
        policy: { memoryPolicy: 'auto' },
        state: {
          memory: {
            playerOwnedStableKeys: ['journal:olhovy-brod:ambush']
          }
        }
      })
    )
    const deleted = validateDirectorResponse(
      envelope({ directives: [JOURNAL_DIRECTIVE] }),
      context({
        policy: { memoryPolicy: 'auto' },
        state: {
          memory: { deletedStableKeys: ['journal:olhovy-brod:ambush'] }
        }
      })
    )
    const closedQuest = validateDirectorResponse(
      envelope({ directives: [QUEST_DIRECTIVE] }),
      context({
        policy: { memoryPolicy: 'auto' },
        state: {
          memory: {
            questStatusByStableKey: {
              'quest:olhovy-brod:sun-disc': 'completed'
            }
          }
        }
      })
    )

    expect(playerOwned.ok && playerOwned.receipts[0]?.code).toBe('player-owned')
    expect(deleted.ok && deleted.receipts[0]?.code).toBe('deleted')
    expect(closedQuest.ok && closedQuest.receipts[0]?.code).toBe('policy-denied')
  })
})
