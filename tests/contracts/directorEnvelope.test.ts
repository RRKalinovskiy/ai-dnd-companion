import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { GameIntentSchema } from '@shared/contracts'
import {
  AiDirectiveSchema,
  AiDirectorResponseSchema,
  ServerIntentSchema
} from '@shared/director'

function fixture(relativePath: string): unknown {
  const path = fileURLToPath(new URL(`./fixtures/${relativePath}`, import.meta.url))
  return JSON.parse(readFileSync(path, 'utf8')) as unknown
}

const VALID_ENVELOPE = fixture('valid/directorEnvelope.json')

describe('AiDirectorResponse envelope', () => {
  it('parses the single canonical envelope', () => {
    const parsed = AiDirectorResponseSchema.safeParse(VALID_ENVELOPE)

    expect(parsed.success).toBe(true)
    if (!parsed.success) {
      return
    }

    expect(parsed.data.v).toBe(1)
    expect(parsed.data.turnId).toBe('turn-000001')
    expect(parsed.data.directives).toHaveLength(1)
    expect(parsed.data.directives[0]?.type).toBe('encounter.start')
  })

  it('rejects legacy memory arrays and other unknown top-level fields', () => {
    const parsed = AiDirectorResponseSchema.safeParse(
      fixture('invalid/directorEnvelope-unknown-field.json')
    )

    expect(parsed.success).toBe(false)
  })

  it('rejects a mixed domain/memory batch', () => {
    const mixed = {
      v: 1,
      turnId: 'turn-000002',
      seq: 1,
      narration:
        'Гоблины высыпают из-за поворота дороги, потрясая ржавыми клинками. Вожак в меховой накидке указывает на повозку и что-то хрипло командует остальным.',
      addressed: [],
      suggestions: [],
      directives: [
        {
          type: 'encounter.start',
          encounterId: 'goblin-ambush',
          reason: 'Гоблины перекрыли дорогу'
        },
        {
          type: 'journal.upsert',
          stableKey: 'journal:olhovy-brod:ambush',
          op: 'create',
          title: 'Засада на дороге',
          body: 'Гоблины напали на караван.',
          tags: [],
          importance: 2
        }
      ]
    }

    expect(AiDirectorResponseSchema.safeParse(mixed).success).toBe(false)
  })

  it('allows authored trade.open + trade.offer in one domain batch', () => {
    const batch = {
      v: 1,
      turnId: 'turn-000004',
      seq: 3,
      narration:
        'Гоблины высыпают из-за поворота дороги, потрясая ржавыми клинками. Вожак в меховой накидке указывает на повозку и что-то хрипло командует остальным.',
      addressed: [],
      suggestions: [],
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
    }

    expect(AiDirectorResponseSchema.safeParse(batch).success).toBe(true)
  })

  it('rejects encounter.start combined with another domain directive', () => {
    const batch = {
      v: 1,
      turnId: 'turn-000005',
      seq: 4,
      narration:
        'Гоблины высыпают из-за поворота дороги, потрясая ржавыми клинками. Вожак в меховой накидке указывает на повозку и что-то хрипло командует остальным.',
      addressed: [],
      suggestions: [],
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
    }

    expect(AiDirectorResponseSchema.safeParse(batch).success).toBe(false)
  })

  it('rejects destructive batches with more than one directive', () => {
    const destructive = {
      v: 1,
      turnId: 'turn-000003',
      seq: 2,
      narration:
        'Гоблины высыпают из-за поворота дороги, потрясая ржавыми клинками. Вожак в меховой накидке указывает на повозку и что-то хрипло командует остальным.',
      addressed: [],
      suggestions: [],
      directives: [
        {
          type: 'inventory.break',
          itemId: 'torch',
          severity: 'broken',
          reason: 'Факел сломан',
          idempotencyKey: 'break-torch-1'
        },
        {
          type: 'currency.take',
          amountCp: 5,
          reason: 'Пошлина',
          idempotencyKey: 'take-5cp-1'
        }
      ]
    }

    expect(AiDirectorResponseSchema.safeParse(destructive).success).toBe(false)
  })
})

describe('AiDirective union', () => {
  const directives: unknown[] = [
    {
      type: 'encounter.start',
      encounterId: 'goblin-ambush',
      reason: 'Гоблины перекрыли дорогу',
      scale: 'standard'
    },
    {
      type: 'trade.open',
      merchantTemplateId: 'merchant-template-common',
      qualityTier: 'common',
      greeting: 'Мирта кивает на полки.'
    },
    {
      type: 'trade.offer',
      merchantId: 'merchant-mirta',
      direction: 'buy',
      lines: [{ itemId: 'torch', qty: 1 }]
    },
    {
      type: 'trade.priceAdjust',
      merchantId: 'merchant-mirta',
      priceMultiplier: 0.95,
      reason: 'Мирта уступает постоянному покупателю',
      idempotencyKey: 'price-mirta-1',
      expiresInMinutes: 60
    },
    {
      type: 'notification.push',
      title: 'Караван прибыл',
      body: 'На дороге показался караван.',
      delayMinutes: 30,
      importance: 'normal',
      dedupeKey: 'caravan-arrived'
    },
    { type: 'quest.timer', timerId: 'timer-sun-disc' },
    {
      type: 'inventory.break',
      itemId: 'torch',
      severity: 'broken',
      reason: 'Факел сломан',
      idempotencyKey: 'break-torch-1'
    },
    {
      type: 'inventory.confiscate',
      itemId: 'torch',
      quantity: 1,
      reason: 'Стража изымает факел',
      idempotencyKey: 'confiscate-torch-1'
    },
    {
      type: 'currency.take',
      amountCp: 5,
      reason: 'Пошлина',
      idempotencyKey: 'take-5cp-1'
    },
    {
      type: 'journal.upsert',
      stableKey: 'journal:olhovy-brod:ambush',
      op: 'create',
      title: 'Засада на дороге',
      body: 'Гоблины напали на караван.',
      tags: ['дорога'],
      importance: 2
    },
    {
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
    },
    {
      type: 'quest.upsert',
      stableKey: 'quest:olhovy-brod:sun-disc',
      op: 'create',
      title: 'Вернуть Солнечный диск',
      objective: 'Найти реликвию храма',
      status: 'active',
      steps: [{ text: 'Обыскать склад', done: false }],
      importance: 3
    },
    {
      type: 'campaign.fact.upsert',
      stableKey: 'fact:olhovy-brod:selvin-krou',
      op: 'create',
      kind: 'relationship',
      subjectKey: 'selvin-krou',
      predicate: 'works-for',
      value: 'Селвин Кроу связан с речным складом.',
      importance: 2
    }
  ]

  it('accepts all 13 frozen directive types', () => {
    expect(directives).toHaveLength(13)
    for (const directive of directives) {
      const parsed = AiDirectiveSchema.safeParse(directive)
      expect(parsed.success, JSON.stringify(directive)).toBe(true)
    }
  })

  it('rejects AI-supplied trade item ids on trade.open', () => {
    const withItemIds = {
      type: 'trade.open',
      merchantTemplateId: 'merchant-template-common',
      qualityTier: 'common',
      greeting: 'Мирта кивает на полки.',
      itemIds: ['torch']
    }

    expect(AiDirectiveSchema.safeParse(withItemIds).success).toBe(false)
    expect(
      AiDirectiveSchema.safeParse(fixture('invalid/directive-tradeOpen-unknown-field.json'))
        .success
    ).toBe(false)
  })

  it('requires template XOR authored merchant plus a tier for templates', () => {
    expect(
      AiDirectiveSchema.safeParse({
        type: 'trade.open',
        greeting: 'Мирта кивает на полки.'
      }).success
    ).toBe(false)

    expect(
      AiDirectiveSchema.safeParse({
        type: 'trade.open',
        merchantId: 'merchant-mirta',
        merchantTemplateId: 'merchant-template-common',
        qualityTier: 'common',
        greeting: 'Мирта кивает на полки.'
      }).success
    ).toBe(false)

    expect(
      AiDirectiveSchema.safeParse({
        type: 'trade.open',
        merchantTemplateId: 'merchant-template-common',
        greeting: 'Мирта кивает на полки.'
      }).success
    ).toBe(false)
  })

  it('rejects secrets, visibility and attitude on npc.upsert', () => {
    const base = {
      type: 'npc.upsert',
      stableKey: 'npc:olhovy-brod:selvin-krou',
      op: 'create',
      name: 'Селвин Кроу',
      role: '',
      faction: '',
      location: '',
      goals: [],
      fears: [],
      lastSeen: '',
      importance: 2
    }

    expect(
      AiDirectiveSchema.safeParse({ ...base, secrets: ['SECRET_MARKER'] }).success
    ).toBe(false)
    expect(AiDirectiveSchema.safeParse({ ...base, visibility: 'secret' }).success).toBe(
      false
    )
    expect(AiDirectiveSchema.safeParse({ ...base, attitude: 3 }).success).toBe(false)
  })

  it('rejects AI critical notifications, real clock and absolute due time', () => {
    const base = {
      type: 'notification.push',
      title: 'Караван прибыл',
      body: 'На дороге показался караван.',
      delayMinutes: 0,
      importance: 'normal',
      dedupeKey: 'caravan-arrived'
    }

    expect(
      AiDirectiveSchema.safeParse({ ...base, importance: 'critical' }).success
    ).toBe(false)
    expect(AiDirectiveSchema.safeParse({ ...base, clock: 'real' }).success).toBe(false)
    expect(AiDirectiveSchema.safeParse({ ...base, dueAtUtc: '2026-11-21T00:10:00.000Z' }).success).toBe(
      false
    )
  })

  it('requires expectedRevision for memory updates', () => {
    const updateWithoutRevision = {
      type: 'npc.upsert',
      stableKey: 'npc:olhovy-brod:selvin-krou',
      op: 'update',
      targetId: 'npc-selvin-krou',
      name: 'Селвин Кроу',
      role: '',
      faction: '',
      location: '',
      goals: [],
      fears: [],
      lastSeen: '',
      importance: 2
    }

    expect(AiDirectiveSchema.safeParse(updateWithoutRevision).success).toBe(false)
  })
})

describe('internal ServerIntent', () => {
  it('accepts AI-only combat.start with sourceDirectiveId', () => {
    const parsed = ServerIntentSchema.safeParse({
      type: 'combat.start',
      encounterId: 'goblin-ambush',
      sourceDirectiveId: 'turn-000001:0'
    })

    expect(parsed.success).toBe(true)
  })

  it('rejects combat.start without sourceDirectiveId', () => {
    expect(
      ServerIntentSchema.safeParse({
        type: 'combat.start',
        encounterId: 'goblin-ambush'
      }).success
    ).toBe(false)
  })

  it('keeps combat.start out of the public renderer intent schema', () => {
    const parsed = GameIntentSchema.safeParse({
      type: 'combat.start',
      encounterId: 'goblin-ambush'
    })

    expect(parsed.success).toBe(false)
  })
})
