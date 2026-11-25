import { z } from 'zod'

import {
  FactKindSchema,
  IdempotencyKeySchema,
  ImportanceSchema,
  MemoryStableKeySchema,
  QualityTierSchema,
  QuestStatusSchema,
  RelatedEntitySchema
} from './phase6'
import { TurnIdSchema, type TurnId } from './primitives'

export { TurnIdSchema }
export type { TurnId }

/**
 * The single AI director envelope (freeze §2). There is no second envelope:
 * encounter offers, memory arrays and trade/notification messages are all
 * directives inside this object.
 *
 * W1 only freezes the schema. The validator, allowlist, policy checks and
 * proposal store are W1/W2 implementation tasks.
 */

const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/
const HTML_OR_URL = /[<>]|(?:https?:\/\/|www\.)/i

/** Plain text per freeze §2.4: no HTML, URLs or control characters. */
function plainText(min: number, max: number) {
  return z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((value) => !HTML_OR_URL.test(value), {
      message: 'HTML и ссылки запрещены.'
    })
    .refine((value) => !CONTROL_CHARACTERS.test(value), {
      message: 'Управляющие символы запрещены.'
    })
}

/** Host-generated `<turnId>:<index>`; the model never sends this field. */
export const DirectiveIdSchema = z
  .string()
  .regex(/^turn-[A-Za-z0-9-]{1,40}:\d{1,3}$/, 'Некорректный directiveId.')
export type DirectiveId = z.infer<typeof DirectiveIdSchema>

export const DirectiveLineSchema = z
  .object({
    itemId: z.string().min(1).max(100),
    qty: z.number().int().min(1).max(99)
  })
  .strict()
export type DirectiveLine = z.infer<typeof DirectiveLineSchema>

export const AiEncounterStartDirectiveSchema = z
  .object({
    type: z.literal('encounter.start'),
    encounterId: z.string().min(1).max(100),
    reason: plainText(1, 200),
    scale: z.enum(['small', 'standard', 'large']).optional()
  })
  .strict()
export type AiEncounterStartDirective = z.infer<typeof AiEncounterStartDirectiveSchema>

/**
 * AI may only propose an authored companion template (freeze amendment §3,
 * Phase 7 §4). The template owns the sheet, level, role and portrait; main
 * builds the real companion in W5.2. Consequently `name`, `displayName`,
 * stats, level, HP/AC, items, abilities, inventory, currency, loyalty,
 * portrait and sheet are not part of the strict object and are rejected.
 */
export const AiCompanionAddDirectiveSchema = z
  .object({
    type: z.literal('companion.add'),
    templateId: z.string().trim().min(1).max(100),
    npcId: z.string().trim().min(1).max(100).optional(),
    reason: plainText(1, 200)
  })
  .strict()
export type AiCompanionAddDirective = z.infer<typeof AiCompanionAddDirectiveSchema>

/**
 * `merchantId` XOR `merchantTemplateId`; a template always needs
 * `qualityTier`. The cross-field check runs on the directive union below, so
 * this member stays a plain discriminated-union option. Authored-tier
 * equality remains a state predicate in the W1 validator.
 */
export const AiTradeOpenDirectiveSchema = z
  .object({
    type: z.literal('trade.open'),
    merchantId: z.string().min(1).max(100).optional(),
    merchantTemplateId: z.string().min(1).max(100).optional(),
    qualityTier: QualityTierSchema.optional(),
    greeting: plainText(1, 280)
  })
  .strict()
export type AiTradeOpenDirective = z.infer<typeof AiTradeOpenDirectiveSchema>

export const AiTradeOfferDirectiveSchema = z
  .object({
    type: z.literal('trade.offer'),
    merchantId: z.string().min(1).max(100),
    direction: z.enum(['buy', 'sell']),
    lines: z.array(DirectiveLineSchema).min(1).max(8)
  })
  .strict()
export type AiTradeOfferDirective = z.infer<typeof AiTradeOfferDirectiveSchema>

/** P1 delivery, but the frozen union includes it so the validator is complete. */
export const AiTradePriceAdjustDirectiveSchema = z
  .object({
    type: z.literal('trade.priceAdjust'),
    merchantId: z.string().min(1).max(100),
    priceMultiplier: z
      .number()
      .min(0.85)
      .max(1.15)
      .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-9, {
        message: 'priceMultiplier должен иметь не более двух знаков.'
      }),
    reason: plainText(1, 200),
    idempotencyKey: IdempotencyKeySchema,
    expiresInMinutes: z.number().int().min(1).max(720)
  })
  .strict()
export type AiTradePriceAdjustDirective = z.infer<typeof AiTradePriceAdjustDirectiveSchema>

/**
 * AI notifications are game-clock only, `importance<=high`, no critical and
 * no absolute due time. Those constraints are enforced structurally: the
 * forbidden fields are not part of the strict object.
 */
export const AiNotificationPushDirectiveSchema = z
  .object({
    type: z.literal('notification.push'),
    title: plainText(1, 80),
    body: plainText(1, 500),
    delayMinutes: z.number().int().min(0).max(43_200),
    relatedEntity: RelatedEntitySchema.optional(),
    importance: z.enum(['low', 'normal', 'high']),
    dedupeKey: IdempotencyKeySchema
  })
  .strict()
export type AiNotificationPushDirective = z.infer<typeof AiNotificationPushDirectiveSchema>

export const AiQuestTimerDirectiveSchema = z
  .object({
    type: z.literal('quest.timer'),
    timerId: z.string().min(1).max(100)
  })
  .strict()
export type AiQuestTimerDirective = z.infer<typeof AiQuestTimerDirectiveSchema>

// Destructive batch: exactly these three. Delivery is P1; the contract is
// frozen now so no other destructive directive can appear later.

export const AiInventoryBreakDirectiveSchema = z
  .object({
    type: z.literal('inventory.break'),
    itemId: z.string().min(1).max(100),
    severity: z.enum(['broken', 'destroyed']),
    reason: plainText(1, 200),
    idempotencyKey: IdempotencyKeySchema
  })
  .strict()
export type AiInventoryBreakDirective = z.infer<typeof AiInventoryBreakDirectiveSchema>

export const AiInventoryConfiscateDirectiveSchema = z
  .object({
    type: z.literal('inventory.confiscate'),
    itemId: z.string().min(1).max(100),
    quantity: z.number().int().min(1).max(99),
    reason: plainText(1, 200),
    recipientNpcId: z.string().min(1).max(100).optional(),
    idempotencyKey: IdempotencyKeySchema
  })
  .strict()
export type AiInventoryConfiscateDirective = z.infer<
  typeof AiInventoryConfiscateDirectiveSchema
>

export const AiCurrencyTakeDirectiveSchema = z
  .object({
    type: z.literal('currency.take'),
    amountCp: z.number().int().min(0),
    reason: plainText(1, 200),
    idempotencyKey: IdempotencyKeySchema
  })
  .strict()
export type AiCurrencyTakeDirective = z.infer<typeof AiCurrencyTakeDirectiveSchema>

// Memory batch. AI never sends visibility/source/session/revision/timestamps:
// the strict objects below reject them, so secrets cannot be written by AI.

const memoryEnvelopeShape = {
  stableKey: MemoryStableKeySchema,
  targetId: z.string().min(1).max(100).optional(),
  expectedRevision: z.number().int().min(0).optional(),
  importance: ImportanceSchema,
  confidence: z.number().min(0).max(1).optional()
}

function requireUpdateTarget(
  directive: { op: string; targetId?: string | undefined; expectedRevision?: number | undefined },
  ctx: z.RefinementCtx
): void {
  if (directive.op === 'create') {
    return
  }

  if (directive.targetId === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['targetId'],
      message: 'targetId обязателен для update/append.'
    })
  }

  if (directive.expectedRevision === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['expectedRevision'],
      message: 'expectedRevision обязателен для update/append.'
    })
  }
}

export const AiJournalUpsertDirectiveSchema = z
  .object({
    type: z.literal('journal.upsert'),
    ...memoryEnvelopeShape,
    op: z.enum(['create', 'update', 'append']),
    title: z.string().trim().min(1).max(200),
    body: z.string().max(4000),
    tags: z.array(z.string().min(1).max(40)).max(20)
  })
  .strict()
export type AiJournalUpsertDirective = z.infer<typeof AiJournalUpsertDirectiveSchema>

export const AiNpcUpsertDirectiveSchema = z
  .object({
    type: z.literal('npc.upsert'),
    ...memoryEnvelopeShape,
    op: z.enum(['create', 'update']),
    name: z.string().trim().min(1).max(200),
    role: z.string().max(200),
    faction: z.string().max(200),
    location: z.string().max(200),
    goals: z.array(z.string().max(500)).max(20),
    fears: z.array(z.string().max(500)).max(20),
    lastSeen: z.string().max(100),
    notesAppend: z.string().max(2000).optional()
  })
  .strict()
export type AiNpcUpsertDirective = z.infer<typeof AiNpcUpsertDirectiveSchema>

export const AiQuestStepSchema = z
  .object({
    text: z.string().max(500),
    done: z.boolean()
  })
  .strict()
export type AiQuestStep = z.infer<typeof AiQuestStepSchema>

export const AiQuestUpsertDirectiveSchema = z
  .object({
    type: z.literal('quest.upsert'),
    ...memoryEnvelopeShape,
    op: z.enum(['create', 'update']),
    title: z.string().trim().min(1).max(200),
    objective: z.string().max(500),
    status: QuestStatusSchema,
    steps: z.array(AiQuestStepSchema).max(20),
    timerId: z.string().min(1).max(100).optional(),
    evidenceRefs: z.array(z.string().min(1).max(200)).max(20).optional()
  })
  .strict()
export type AiQuestUpsertDirective = z.infer<typeof AiQuestUpsertDirectiveSchema>

/**
 * The AI master may only ask the player to choose a successor after the active
 * hero has died in a non-hardcore world. The directive carries no name, gender
 * or sheet: the dialog collects those and `successor:create` owns the transfer.
 */
export const AiSuccessorCreateDirectiveSchema = z
  .object({
    type: z.literal('successor.create'),
    reason: plainText(1, 200)
  })
  .strict()
export type AiSuccessorCreateDirective = z.infer<
  typeof AiSuccessorCreateDirectiveSchema
>

/**
 * Host-owned availability projection for `successor.create`. It is built from
 * the active world/hero and is never accepted from the renderer or the model.
 */
export const DirectorSuccessorStateSchema = z
  .object({
    heroDead: z.boolean(),
    worldEnding: z.boolean(),
    hardcore: z.boolean(),
    canCreate: z.boolean()
  })
  .strict()
export type DirectorSuccessorState = z.infer<typeof DirectorSuccessorStateSchema>

export const AiCampaignFactUpsertDirectiveSchema = z
  .object({
    type: z.literal('campaign.fact.upsert'),
    ...memoryEnvelopeShape,
    op: z.enum(['create', 'update']),
    kind: FactKindSchema,
    subjectKey: z.string().min(1).max(100),
    predicate: z.string().min(1).max(200),
    value: z.string().min(1).max(2000),
    objectKey: z.string().min(1).max(100).optional(),
    threadStatus: z.enum(['open', 'resolved', 'dormant']).optional(),
    title: z.string().max(200).optional(),
    body: z.string().max(1000).optional()
  })
  .strict()
export type AiCampaignFactUpsertDirective = z.infer<
  typeof AiCampaignFactUpsertDirectiveSchema
>

const AiDirectiveUnionSchema = z.discriminatedUnion('type', [
  AiEncounterStartDirectiveSchema,
  AiCompanionAddDirectiveSchema,
  AiTradeOpenDirectiveSchema,
  AiTradeOfferDirectiveSchema,
  AiTradePriceAdjustDirectiveSchema,
  AiNotificationPushDirectiveSchema,
  AiQuestTimerDirectiveSchema,
  AiInventoryBreakDirectiveSchema,
  AiInventoryConfiscateDirectiveSchema,
  AiCurrencyTakeDirectiveSchema,
  AiJournalUpsertDirectiveSchema,
  AiNpcUpsertDirectiveSchema,
  AiQuestUpsertDirectiveSchema,
  AiCampaignFactUpsertDirectiveSchema,
  AiSuccessorCreateDirectiveSchema
])
type AiDirectiveUnion = z.infer<typeof AiDirectiveUnionSchema>

function validateDirectiveSemantics(
  directive: AiDirectiveUnion,
  ctx: z.RefinementCtx
): void {
  if (directive.type === 'trade.open') {
    const hasMerchant = directive.merchantId !== undefined
    const hasTemplate = directive.merchantTemplateId !== undefined

    if (hasMerchant === hasTemplate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['merchantId'],
        message: 'Нужен ровно один из merchantId/merchantTemplateId.'
      })
    }

    if (hasTemplate && directive.qualityTier === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['qualityTier'],
        message: 'qualityTier обязателен для merchantTemplateId.'
      })
    }
    return
  }

  if (
    directive.type === 'journal.upsert' ||
    directive.type === 'npc.upsert' ||
    directive.type === 'quest.upsert' ||
    directive.type === 'campaign.fact.upsert'
  ) {
    requireUpdateTarget(directive, ctx)
  }
}

/** One discriminated union; cross-field semantics live in the same schema. */
export const AiDirectiveSchema = AiDirectiveUnionSchema.superRefine(
  validateDirectiveSemantics
)
export type AiDirective = z.infer<typeof AiDirectiveSchema>

type DirectiveBatch = 'domain' | 'destructive' | 'memory'

const DOMAIN_DIRECTIVES: ReadonlySet<string> = new Set([
  'encounter.start',
  'companion.add',
  'trade.open',
  'trade.offer',
  'trade.priceAdjust',
  'notification.push',
  'quest.timer',
  'successor.create'
])

const DESTRUCTIVE_DIRECTIVES: ReadonlySet<string> = new Set([
  'inventory.break',
  'inventory.confiscate',
  'currency.take'
])

const MEMORY_DIRECTIVES: ReadonlySet<string> = new Set([
  'journal.upsert',
  'npc.upsert',
  'quest.upsert',
  'campaign.fact.upsert'
])

function batchOf(type: string): DirectiveBatch | null {
  if (DOMAIN_DIRECTIVES.has(type)) {
    return 'domain'
  }
  if (DESTRUCTIVE_DIRECTIVES.has(type)) {
    return 'destructive'
  }
  if (MEMORY_DIRECTIVES.has(type)) {
    return 'memory'
  }
  return null
}

/**
 * The frozen envelope plus the batch rules that can be decided without state
 * (one class per response, destructive exactly one, solo directives). State
 * predicates, allowlists and policies remain in the W1 validator.
 */
export const AiDirectorResponseSchema = z
  .object({
    v: z.literal(1),
    turnId: TurnIdSchema,
    seq: z.number().int().min(0),
    narration: plainText(80, 1800),
    addressed: z.array(z.string().trim().min(1).max(100)).max(8),
    suggestions: z.array(plainText(3, 90)).max(3),
    directives: z.array(AiDirectiveSchema).max(3),
    confidence: z.number().min(0).max(1).optional()
  })
  .strict()
  .superRefine((response, ctx) => {
    const classes = new Set<DirectiveBatch>()
    for (const directive of response.directives) {
      const batch = batchOf(directive.type)
      if (batch !== null) {
        classes.add(batch)
      }
    }

    if (classes.size > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['directives'],
        message: 'Смешивание domain/destructive/memory batch запрещено.'
      })
      return
    }

    const batch = classes.values().next().value
    if (batch === 'destructive' && response.directives.length !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['directives'],
        message: 'Destructive batch содержит ровно одну директиву.'
      })
    }

    const count = (type: AiDirective['type']): number =>
      response.directives.filter((directive) => directive.type === type).length

    for (const type of [
      'encounter.start',
      'companion.add',
      'trade.open',
      'trade.offer',
      'trade.priceAdjust',
      'notification.push',
      'quest.timer',
      'successor.create'
    ] as const) {
      if (count(type) > 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['directives'],
          message: `Директива ${type} допускается не более одной.`
        })
      }
    }

    if (count('encounter.start') > 0 && response.directives.length > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['directives'],
        message: 'encounter.start должен быть единственной директивой ответа.'
      })
    }

    if (count('companion.add') > 0 && response.directives.length > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['directives'],
        message: 'companion.add должен быть единственной директивой ответа.'
      })
    }

    if (count('trade.priceAdjust') > 0 && response.directives.length > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['directives'],
        message: 'trade.priceAdjust должен быть единственной директивой ответа.'
      })
    }

    if (count('successor.create') > 0 && response.directives.length > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['directives'],
        message: 'successor.create должен быть единственной директивой ответа.'
      })
    }

    if (count('journal.upsert') > 1 || count('npc.upsert') > 1 || count('campaign.fact.upsert') > 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['directives'],
        message: 'Memory batch превышает лимиты новых записей.'
      })
    }
  })
export type AiDirectorResponse = z.infer<typeof AiDirectorResponseSchema>

/**
 * Internal-only combat start (freeze §5.1, Appendix A.2). It is never a
 * renderer `GameIntent`; the renderer has no manual combat-start surface.
 */
export const ServerIntentSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('combat.start'),
      encounterId: z.string().min(1).max(100),
      sourceDirectiveId: DirectiveIdSchema
    })
    .strict()
])
export type ServerIntent = z.infer<typeof ServerIntentSchema>
