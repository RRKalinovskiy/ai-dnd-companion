import type { ZodError } from 'zod'

import {
  AiDirectorResponseSchema,
  type AiDirective,
  type AiDirectorResponse,
  type DirectorSuccessorState,
  type TurnId
} from '@shared/director'
import type { QualityTier, QuestStatus, RelatedEntityKind } from '@shared/phase6'

import { parseDirectorJson } from './jsonExtract'

/**
 * The single AI director validator (freeze §2.4).
 *
 * Pipeline: raw size/depth -> strict parse or fence/prose extraction -> strict
 * envelope -> turnId/seq -> text safety -> batch rules -> allowlist ->
 * policy/state -> receipts.
 *
 * This module is pure: it never writes state, calls a provider or touches the
 * database. Accepted directives are returned as `pending` receipts with a
 * `decision` (`apply` or `confirm`); `ProposalStore` owns idempotency, TTL and
 * one-pending-per-domain, and `AiDirectorService` (a later task) performs the
 * side effects. There is no second envelope: everything is a directive inside
 * `AiDirectorResponse`.
 */

export const MAX_RAW_RESPONSE_BYTES = 24 * 1024
export const MAX_JSON_DEPTH = 8
export const MAX_PENDING_AI_NOTIFICATIONS = 5
export const MAX_AI_PUSHES_PER_GAME_DAY = 10
export const AI_PUSH_ANTI_SPAM_MS = 20_000

/** Stable error/receipt codes from freeze §2.6. Provider codes stay in AiService. */
export type DirectorErrorCode =
  | 'invalid-json'
  | 'invalid-schema'
  | 'unknown-id'
  | 'company-full'
  | 'duplicate-companion'
  | 'no-active-hero'
  | 'tier-unavailable'
  | 'price-adjust-limit'
  | 'price-in-text'
  | 'unknown-item'
  | 'insufficient-quantity'
  | 'insufficient-funds'
  | 'destructive-limit'
  | 'protected-item'
  | 'amount-in-text'
  | 'player-owned'
  | 'not-revealed'
  | 'deleted'
  | 'ui-control'
  | 'stale-state'
  | 'policy-denied'
  | 'invalid-args'
  | 'conflict'
  | 'unsafe-content'
  | 'budget'
  | 'internal'

export type DirectorReceiptStatus = 'applied' | 'rejected' | 'deduplicated' | 'pending'

export interface DirectorReceipt {
  directiveId: string
  type: AiDirective['type']
  status: DirectorReceiptStatus
  code?: DirectorErrorCode
  entityId?: string
}

export type DirectorMode = 'exploration' | 'combat' | 'trade' | 'aftermath' | 'epilogue'
export type DirectorPolicy = 'auto' | 'confirm' | 'disabled'

/**
 * Store/proposal domains. `trade.open`, `trade.offer` and
 * `trade.priceAdjust` share one card; notification pushes and quest timers
 * share the notification card (freeze §2.3/§2.5).
 */
export type ProposalDomain =
  | 'encounter'
  | 'companion'
  | 'trade'
  | 'notification'
  | 'destructive'
  | 'memory'
  | 'successor'

export type DirectorBatchClass = 'domain' | 'destructive' | 'memory' | 'none'

export interface DirectorPolicies {
  combatPolicy: DirectorPolicy
  companionPolicy: DirectorPolicy
  tradePolicy: DirectorPolicy
  priceAdjustPolicy: DirectorPolicy
  destructivePolicy: DirectorPolicy
  notificationPolicy: DirectorPolicy
  memoryPolicy: DirectorPolicy
}

/**
 * Safe V0 defaults: AI may offer combat, a companion and trade through a
 * confirm card; priceAdjust, destructive, notifications and memory are
 * deferred to V1 and are denied by the policy layer (V0 plan §2 and E3.3).
 */
export const V0_DIRECTOR_POLICIES: DirectorPolicies = {
  combatPolicy: 'confirm',
  companionPolicy: 'confirm',
  tradePolicy: 'confirm',
  priceAdjustPolicy: 'disabled',
  destructivePolicy: 'disabled',
  notificationPolicy: 'disabled',
  memoryPolicy: 'disabled'
}

export interface DirectorMerchantTemplateAllow {
  id: string
  tiers: readonly QualityTier[]
}

/**
 * Authored companion template exposed to AI. The name/role are main-owned card
 * fields; the model never sends them back and cannot change the sheet.
 */
export interface DirectorCompanionTemplateAllow {
  id: string
  name?: string
  role?: string
}

/** Ids that main is allowed to pass to AI as choices (freeze §2.4 step 7). */
export interface DirectorAllowlist {
  encounterIds: readonly string[]
  authoredMerchantIds: readonly string[]
  merchantTemplates: readonly DirectorMerchantTemplateAllow[]
  companionTemplates?: readonly DirectorCompanionTemplateAllow[]
  itemIds: readonly string[]
  timerIds: readonly string[]
  npcIds?: readonly string[]
  questIds?: readonly string[]
  factIds?: readonly string[]
  journalIds?: readonly string[]
}

export interface DirectorOwnedItem {
  itemId: string
  qty: number
  protected?: boolean
}

export interface DirectorMerchantStockLine {
  itemId: string
  qty: number
}

export interface DirectorTradeState {
  openMerchantIds?: readonly string[]
  visibleMerchantIds?: readonly string[]
  hostileMerchantIds?: readonly string[]
  /** Generated `merchantInstanceId` values known from the current scene. */
  knownMerchantIds?: readonly string[]
  stockByMerchant?: Readonly<Record<string, readonly DirectorMerchantStockLine[]>>
  authoredTierById?: Readonly<Record<string, QualityTier>>
  adjustedMerchantIds?: readonly string[]
  currentMultiplierByMerchant?: Readonly<Record<string, number>>
}

export interface DirectorMemoryState {
  playerOwnedStableKeys?: readonly string[]
  deletedStableKeys?: readonly string[]
  questStatusByStableKey?: Readonly<Record<string, QuestStatus>>
}

export interface DirectorDestructiveState {
  usedInScene?: boolean
  usedInSession?: number
}

export interface DirectorNotificationState {
  pendingAiCount?: number
  pushesToday?: number
  pendingDedupeKeys?: readonly string[]
  lastAiPushAtMs?: number
}

export type DirectorCompanyStatus = 'active' | 'archived' | 'deleted'

/**
 * Pure snapshot of `CompanyService.getCompany()` for the active hero. The
 * validator receives values only and never reads storage. W4.3/W5.2 load the
 * company and map:
 * - `company.id` / `company.status` / `company.capacity`;
 * - `company.activeCount` (or the count of active companions);
 * - the `templateId` of every active companion.
 *
 * A missing `companion` snapshot means "cannot prove capacity/duplicate/solo";
 * `companion.add` then fails closed with `policy-denied`.
 */
export interface DirectorCompanionState {
  /** False when the active hero is dead/archived. Absent means unknown. */
  heroActive?: boolean
  companyId?: string
  companyStatus?: DirectorCompanyStatus
  capacity?: number
  activeCount?: number
  activeTemplateIds?: readonly string[]
}

export interface DirectorState {
  combatActive: boolean
  companion?: DirectorCompanionState
  /**
   * Main-owned successor availability. Absent means "cannot prove": the
   * validator then rejects `successor.create` instead of trusting narration.
   */
  successor?: DirectorSuccessorState
  ownedItems?: readonly DirectorOwnedItem[]
  walletCp?: number
  trade?: DirectorTradeState
  memory?: DirectorMemoryState
  destructive?: DirectorDestructiveState
  notifications?: DirectorNotificationState
  /** Existing pending cards; the store is the authority, this is a snapshot. */
  pendingDomains?: readonly ProposalDomain[]
}

export interface AiDirectorContext {
  turnId: TurnId
  /** Host-issued `GameSnapshot.revision` at request time. */
  seq: number
  mode: DirectorMode
  /** Player-visible party names for `addressed`. */
  party: readonly string[]
  allow: DirectorAllowlist
  policy: DirectorPolicies
  state: DirectorState
}

export interface ValidatedDirectorDirective {
  directiveId: string
  type: AiDirective['type']
  domain: ProposalDomain
  decision: 'apply' | 'confirm'
  directive: AiDirective
  receipt: DirectorReceipt
}

export interface DirectorValidationSuccess {
  ok: true
  response: AiDirectorResponse
  /**
   * Stable proposal id for the response card (freeze §2.5). It always equals
   * `response.turnId`, so replaying one turn cannot mint a second proposal.
   */
  proposalId: TurnId
  batch: DirectorBatchClass
  /** Primary proposal domain; `null` when the response has no directives. */
  proposalDomain: ProposalDomain | null
  /** Only accepted directives, already carrying their pending receipt. */
  directives: ValidatedDirectorDirective[]
  receipts: DirectorReceipt[]
}

export interface DirectorValidationFailure {
  ok: false
  code: DirectorErrorCode
  /** No directive is ever partially accepted after an envelope failure. */
  receipts: DirectorReceipt[]
  /**
   * Safe narration may still be shown for a schema/batch failure, but never
   * for `unsafe-content` or `stale-state`.
   */
  narration?: string
}

export type DirectorValidationResult = DirectorValidationSuccess | DirectorValidationFailure

export interface ValidateDirectorOptions {
  /** Injectable clock for deterministic notification anti-spam checks. */
  nowMs?: number
}

export function validateDirectorResponse(
  raw: unknown,
  context: AiDirectorContext,
  options: ValidateDirectorOptions = {}
): DirectorValidationResult {
  const envelope = parseEnvelope(raw)
  if (!envelope.ok) {
    return { ok: false, code: envelope.code, receipts: [], ...narrationField(envelope.narration) }
  }

  const response = envelope.response

  if (response.turnId !== context.turnId || response.seq !== context.seq) {
    return { ok: false, code: 'stale-state', receipts: [] }
  }

  const unknownAddressed = response.addressed.find((name) => !context.party.includes(name))
  if (unknownAddressed !== undefined) {
    return {
      ok: false,
      code: 'invalid-schema',
      receipts: [],
      ...narrationField(response.narration)
    }
  }

  const batch = batchClassOf(response.directives)
  if (batch === 'mixed') {
    return {
      ok: false,
      code: 'invalid-schema',
      receipts: [],
      ...narrationField(response.narration)
    }
  }

  const batchError = validateBatchRules(response)
  if (batchError !== undefined) {
    return {
      ok: false,
      code: batchError,
      receipts: [],
      ...narrationField(response.narration)
    }
  }

  const nowMs = options.nowMs ?? Date.now()
  const outcomes = new Array<DirectiveOutcome | undefined>(response.directives.length)
  const openedInBatch = new Set<string>()

  // Authored `trade.open + trade.offer` is one batch: validate opens first so
  // the offer sees the open merchant. Generated offers never pass this way —
  // they require an already-open merchant from the previous turn.
  for (const [index, directive] of response.directives.entries()) {
    if (directive.type !== 'trade.open') {
      continue
    }
    const outcome = validateOne(directive, index, context, response.narration, openedInBatch, nowMs)
    outcomes[index] = outcome
    if (outcome.decision !== undefined && directive.merchantId !== undefined) {
      openedInBatch.add(directive.merchantId)
    }
  }

  for (const [index, directive] of response.directives.entries()) {
    if (outcomes[index] !== undefined) {
      continue
    }
    outcomes[index] = validateOne(
      directive,
      index,
      context,
      response.narration,
      openedInBatch,
      nowMs
    )
  }

  // One pending card per domain. This mirrors ProposalStore; the store remains
  // the authority, but a stale context snapshot must not produce a second card.
  const pendingDomains = new Set(context.state.pendingDomains ?? [])
  if (pendingDomains.size > 0) {
    for (const [index, outcome] of outcomes.entries()) {
      if (outcome === undefined || outcome.decision === undefined) {
        continue
      }
      if (pendingDomains.has(directiveDomainOf(outcome.directive.type))) {
        const directive = response.directives[index]
        if (directive !== undefined) {
          outcomes[index] = denyOutcome(
            directive,
            directiveIdFor(context.turnId, index),
            'conflict',
            outcome.receipt.entityId
          )
        }
      }
    }
  }

  const receipts: DirectorReceipt[] = []
  const directives: ValidatedDirectorDirective[] = []

  for (const [index, outcome] of outcomes.entries()) {
    if (outcome === undefined) {
      continue
    }
    receipts.push(outcome.receipt)
    if (outcome.decision !== undefined) {
      directives.push({
        directiveId: outcome.receipt.directiveId,
        type: outcome.directive.type,
        domain: directiveDomainOf(outcome.directive.type),
        decision: outcome.decision,
        directive: outcome.directive,
        receipt: outcome.receipt
      })
    }
  }

  const firstDirective = response.directives[0]

  return {
    ok: true,
    response,
    proposalId: response.turnId,
    batch,
    proposalDomain:
      firstDirective === undefined ? null : directiveDomainOf(firstDirective.type),
    directives,
    receipts
  }
}

/** Map a directive type to its proposal card domain. */
export function directiveDomainOf(type: AiDirective['type']): ProposalDomain {
  switch (type) {
    case 'encounter.start':
      return 'encounter'
    case 'companion.add':
      return 'companion'
    case 'trade.open':
    case 'trade.offer':
    case 'trade.priceAdjust':
      return 'trade'
    case 'notification.push':
    case 'quest.timer':
      return 'notification'
    case 'successor.create':
      return 'successor'
    case 'inventory.break':
    case 'inventory.confiscate':
    case 'currency.take':
      return 'destructive'
    case 'journal.upsert':
    case 'npc.upsert':
    case 'quest.upsert':
    case 'campaign.fact.upsert':
      return 'memory'
  }
}

interface DirectiveOutcome {
  directive: AiDirective
  receipt: DirectorReceipt
  decision?: 'apply' | 'confirm'
}

type EnvelopeParseResult =
  | { ok: true; response: AiDirectorResponse }
  | { ok: false; code: DirectorErrorCode; narration?: string }

type BatchClass = DirectorBatchClass | 'mixed'

const DOMAIN_DIRECTIVES: ReadonlySet<AiDirective['type']> = new Set([
  'encounter.start',
  'companion.add',
  'trade.open',
  'trade.offer',
  'trade.priceAdjust',
  'notification.push',
  'quest.timer',
  'successor.create'
])

const DESTRUCTIVE_DIRECTIVES: ReadonlySet<AiDirective['type']> = new Set([
  'inventory.break',
  'inventory.confiscate',
  'currency.take'
])

const MEMORY_DIRECTIVES: ReadonlySet<AiDirective['type']> = new Set([
  'journal.upsert',
  'npc.upsert',
  'quest.upsert',
  'campaign.fact.upsert'
])

const CLOSED_QUEST_STATUSES: ReadonlySet<QuestStatus> = new Set([
  'completed',
  'failed',
  'abandoned'
])

const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/
const HTML_OR_URL = /[<>]|(?:https?:\/\/|www\.)/i
const PRICE_IN_TEXT = /\d+(?:[.,]\d+)?\s*(?:%|gp|cp|sp|pp|зм|см|мм|золот|серебр|медн|монет)/i

const textEncoder = new TextEncoder()

function parseEnvelope(raw: unknown): EnvelopeParseResult {
  let candidate: unknown

  if (typeof raw === 'string') {
    if (byteLength(raw) > MAX_RAW_RESPONSE_BYTES) {
      return { ok: false, code: 'invalid-json' }
    }

    // Strict parse first, then the first `{` .. last `}` slice. Fenced JSON,
    // a BOM or prose around the object is accepted; a broken envelope still
    // fails here as typed `invalid-json` for the repair retry.
    const parsed = parseDirectorJson(raw)
    if (!parsed.ok) {
      return { ok: false, code: parsed.code }
    }
    candidate = parsed.value
  } else {
    const serialized = tryStringify(raw)
    if (serialized === undefined) {
      return { ok: false, code: 'invalid-json' }
    }
    if (byteLength(serialized) > MAX_RAW_RESPONSE_BYTES) {
      return { ok: false, code: 'invalid-json' }
    }
    candidate = raw
  }

  if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return { ok: false, code: 'invalid-schema' }
  }

  if (exceedsMaxDepth(candidate, MAX_JSON_DEPTH)) {
    return { ok: false, code: 'unsafe-content' }
  }

  const parsed = AiDirectorResponseSchema.safeParse(candidate)
  if (!parsed.success) {
    return {
      ok: false,
      code: mapZodError(parsed.error),
      ...narrationField(extractSafeNarration(candidate))
    }
  }

  return { ok: true, response: parsed.data }
}

function validateOne(
  directive: AiDirective,
  index: number,
  context: AiDirectorContext,
  narration: string,
  openedInBatch: ReadonlySet<string>,
  nowMs: number
): DirectiveOutcome {
  const directiveId = directiveIdFor(context.turnId, index)
  const entityId = entityIdOf(directive)

  if (hasUnsafeText(directive)) {
    return denyOutcome(directive, directiveId, 'unsafe-content', entityId)
  }

  switch (directive.type) {
    case 'encounter.start': {
      if (context.policy.combatPolicy === 'disabled') {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }
      if (context.state.combatActive || context.mode !== 'exploration') {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }
      if (!context.allow.encounterIds.includes(directive.encounterId)) {
        return denyOutcome(directive, directiveId, 'unknown-id', entityId)
      }
      return acceptOutcome(
        directive,
        directiveId,
        policyDecision(context.policy.combatPolicy),
        entityId
      )
    }

    case 'companion.add': {
      if (context.policy.companionPolicy === 'disabled') {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }
      if (context.state.combatActive || context.mode === 'combat') {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }

      const companion = context.state.companion
      if (companion === undefined) {
        // Fail closed: without a company snapshot the validator cannot prove
        // solo/capacity/duplicate rules.
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }
      if (companion.heroActive === false) {
        return denyOutcome(directive, directiveId, 'no-active-hero', entityId)
      }
      if (
        companion.companyId === undefined ||
        companion.companyStatus !== 'active'
      ) {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }

      const template = (context.allow.companionTemplates ?? []).find(
        (candidate) => candidate.id === directive.templateId
      )
      if (template === undefined) {
        return denyOutcome(directive, directiveId, 'unknown-id', entityId)
      }

      if (directive.npcId !== undefined) {
        if (
          context.allow.npcIds === undefined ||
          !context.allow.npcIds.includes(directive.npcId)
        ) {
          return denyOutcome(directive, directiveId, 'unknown-id', entityId)
        }
      }

      const activeTemplates = companion.activeTemplateIds ?? []
      if (activeTemplates.includes(directive.templateId)) {
        return denyOutcome(directive, directiveId, 'duplicate-companion', entityId)
      }

      const capacity = companion.capacity
      if (capacity === undefined) {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }
      const activeCount = Math.max(
        companion.activeCount ?? 0,
        activeTemplates.length
      )
      if (activeCount >= capacity) {
        return denyOutcome(directive, directiveId, 'company-full', entityId)
      }

      // `auto` remains P1: W5.1 always creates a confirm card for a companion.
      return acceptOutcome(directive, directiveId, 'confirm', entityId)
    }

    case 'trade.open': {
      if (context.policy.tradePolicy === 'disabled') {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }
      if (context.state.combatActive || context.mode === 'combat') {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }

      if (directive.merchantId !== undefined) {
        const merchantId = directive.merchantId
        if (!isKnownMerchant(merchantId, context)) {
          return denyOutcome(directive, directiveId, 'unknown-id', entityId)
        }
        if (!isMerchantVisible(merchantId, context)) {
          return denyOutcome(directive, directiveId, 'policy-denied', entityId)
        }

        const authoredTier = context.state.trade?.authoredTierById?.[merchantId]
        if (
          directive.qualityTier !== undefined &&
          authoredTier !== undefined &&
          directive.qualityTier !== authoredTier
        ) {
          return denyOutcome(directive, directiveId, 'invalid-args', entityId)
        }
      } else if (directive.merchantTemplateId !== undefined) {
        const template = context.allow.merchantTemplates.find(
          (candidate) => candidate.id === directive.merchantTemplateId
        )
        if (template === undefined) {
          return denyOutcome(directive, directiveId, 'unknown-id', entityId)
        }
        if (directive.qualityTier === undefined) {
          return denyOutcome(directive, directiveId, 'invalid-args', entityId)
        }
        if (!template.tiers.includes(directive.qualityTier)) {
          return denyOutcome(directive, directiveId, 'tier-unavailable', entityId)
        }
      } else {
        return denyOutcome(directive, directiveId, 'invalid-schema', entityId)
      }

      if (containsPriceText(directive.greeting) || containsPriceText(narration)) {
        return denyOutcome(directive, directiveId, 'price-in-text', entityId)
      }

      return acceptOutcome(
        directive,
        directiveId,
        policyDecision(context.policy.tradePolicy),
        entityId
      )
    }

    case 'trade.offer': {
      if (context.policy.tradePolicy === 'disabled') {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }
      if (context.state.combatActive || context.mode === 'combat') {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }

      const merchantId = directive.merchantId
      if (!isKnownMerchant(merchantId, context)) {
        return denyOutcome(directive, directiveId, 'unknown-id', entityId)
      }
      if (!isMerchantVisible(merchantId, context)) {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }

      const openInState = context.state.trade?.openMerchantIds?.includes(merchantId) ?? false
      const authored = context.allow.authoredMerchantIds.includes(merchantId)
      const openInBatch = openedInBatch.has(merchantId)
      if (!openInState && !(authored && openInBatch)) {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }

      const totals = aggregateLines(directive.lines)
      for (const itemId of totals.keys()) {
        if (!context.allow.itemIds.includes(itemId)) {
          return denyOutcome(directive, directiveId, 'unknown-item', entityId)
        }
      }

      if (directive.direction === 'buy') {
        const stock = context.state.trade?.stockByMerchant?.[merchantId]
        if (stock === undefined) {
          return denyOutcome(directive, directiveId, 'policy-denied', entityId)
        }
        for (const [itemId, qty] of totals) {
          const stockLine = stock.find((line) => line.itemId === itemId)
          if (stockLine === undefined || stockLine.qty < qty) {
            return denyOutcome(directive, directiveId, 'insufficient-quantity', entityId)
          }
        }
      } else {
        for (const [itemId, qty] of totals) {
          const owned = context.state.ownedItems?.find((item) => item.itemId === itemId)
          if (owned === undefined || owned.qty < qty) {
            return denyOutcome(directive, directiveId, 'insufficient-quantity', entityId)
          }
        }
      }

      return acceptOutcome(
        directive,
        directiveId,
        policyDecision(context.policy.tradePolicy),
        entityId
      )
    }

    case 'trade.priceAdjust': {
      if (context.policy.priceAdjustPolicy === 'disabled') {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }
      if (context.state.combatActive || context.mode === 'combat') {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }

      const merchantId = directive.merchantId
      if (!isKnownMerchant(merchantId, context)) {
        return denyOutcome(directive, directiveId, 'unknown-id', entityId)
      }
      if (!isMerchantVisible(merchantId, context)) {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }

      const open = context.state.trade?.openMerchantIds?.includes(merchantId) ?? false
      if (!open) {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }
      if (context.state.trade?.adjustedMerchantIds?.includes(merchantId) === true) {
        return denyOutcome(directive, directiveId, 'price-adjust-limit', entityId)
      }

      const currentMultiplier =
        context.state.trade?.currentMultiplierByMerchant?.[merchantId] ?? 1
      const nextMultiplier = currentMultiplier * directive.priceMultiplier
      if (nextMultiplier < 0.8 - 1e-9 || nextMultiplier > 1.2 + 1e-9) {
        return denyOutcome(directive, directiveId, 'invalid-args', entityId)
      }

      if (containsPriceText(directive.reason) || containsPriceText(narration)) {
        return denyOutcome(directive, directiveId, 'price-in-text', entityId)
      }

      return acceptOutcome(
        directive,
        directiveId,
        policyDecision(context.policy.priceAdjustPolicy),
        entityId
      )
    }

    case 'notification.push': {
      if (context.policy.notificationPolicy === 'disabled') {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }

      const notifications = context.state.notifications
      if ((notifications?.pendingAiCount ?? 0) >= MAX_PENDING_AI_NOTIFICATIONS) {
        return denyOutcome(directive, directiveId, 'budget', entityId)
      }
      if ((notifications?.pushesToday ?? 0) >= MAX_AI_PUSHES_PER_GAME_DAY) {
        return denyOutcome(directive, directiveId, 'budget', entityId)
      }
      if (
        notifications?.lastAiPushAtMs !== undefined &&
        nowMs - notifications.lastAiPushAtMs < AI_PUSH_ANTI_SPAM_MS
      ) {
        return denyOutcome(directive, directiveId, 'budget', entityId)
      }
      if (notifications?.pendingDedupeKeys?.includes(directive.dedupeKey) === true) {
        return deduplicatedOutcome(directive, directiveId, entityId)
      }

      if (
        directive.relatedEntity !== undefined &&
        !isRelatedEntityAllowed(
          directive.relatedEntity.kind,
          directive.relatedEntity.id,
          context
        )
      ) {
        return denyOutcome(directive, directiveId, 'unknown-id', entityId)
      }

      return acceptOutcome(
        directive,
        directiveId,
        policyDecision(context.policy.notificationPolicy),
        entityId
      )
    }

    case 'quest.timer': {
      if (context.policy.notificationPolicy === 'disabled') {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }
      if (!context.allow.timerIds.includes(directive.timerId)) {
        return denyOutcome(directive, directiveId, 'unknown-id', entityId)
      }
      return acceptOutcome(
        directive,
        directiveId,
        policyDecision(context.policy.notificationPolicy),
        entityId
      )
    }

    /**
     * Successor hand-off is player-owned: the directive only opens the dialog,
     * so it is always a confirm card and never creates a hero by itself.
     * Fail closed when the host could not prove the full predicate.
     */
    case 'successor.create': {
      const successor = context.state.successor
      if (successor === undefined) {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }
      if (successor.heroDead !== true) {
        return denyOutcome(directive, directiveId, 'no-active-hero', entityId)
      }
      if (successor.hardcore === true) {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }
      if (successor.worldEnding !== true) {
        return denyOutcome(directive, directiveId, 'stale-state', entityId)
      }
      if (successor.canCreate !== true) {
        return denyOutcome(directive, directiveId, 'conflict', entityId)
      }
      return acceptOutcome(directive, directiveId, 'confirm', entityId)
    }

    case 'inventory.break':
    case 'inventory.confiscate':
    case 'currency.take': {
      if (context.policy.destructivePolicy === 'disabled') {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }

      const destructive = context.state.destructive
      if (
        destructive?.usedInScene === true ||
        (destructive?.usedInSession ?? 0) >= 3
      ) {
        return denyOutcome(directive, directiveId, 'destructive-limit', entityId)
      }

      if (containsPriceText(directive.reason) || containsPriceText(narration)) {
        return denyOutcome(directive, directiveId, 'amount-in-text', entityId)
      }

      if (directive.type === 'currency.take') {
        if (directive.amountCp > (context.state.walletCp ?? 0)) {
          return denyOutcome(directive, directiveId, 'insufficient-funds', entityId)
        }
      } else {
        const owned = context.state.ownedItems?.find(
          (item) => item.itemId === directive.itemId
        )
        if (owned === undefined) {
          return denyOutcome(directive, directiveId, 'unknown-item', entityId)
        }
        if (owned.protected === true) {
          return denyOutcome(directive, directiveId, 'protected-item', entityId)
        }

        const required = directive.type === 'inventory.confiscate' ? directive.quantity : 1
        if (owned.qty < required) {
          return denyOutcome(directive, directiveId, 'insufficient-quantity', entityId)
        }

        if (
          directive.type === 'inventory.confiscate' &&
          directive.recipientNpcId !== undefined &&
          context.allow.npcIds !== undefined &&
          !context.allow.npcIds.includes(directive.recipientNpcId)
        ) {
          return denyOutcome(directive, directiveId, 'unknown-id', entityId)
        }
      }

      return acceptOutcome(
        directive,
        directiveId,
        policyDecision(context.policy.destructivePolicy),
        entityId
      )
    }

    case 'journal.upsert':
    case 'npc.upsert':
    case 'quest.upsert':
    case 'campaign.fact.upsert': {
      if (context.policy.memoryPolicy === 'disabled') {
        return denyOutcome(directive, directiveId, 'policy-denied', entityId)
      }

      const memory = context.state.memory
      if (memory?.playerOwnedStableKeys?.includes(directive.stableKey) === true) {
        return denyOutcome(directive, directiveId, 'player-owned', entityId)
      }
      if (memory?.deletedStableKeys?.includes(directive.stableKey) === true) {
        return denyOutcome(directive, directiveId, 'deleted', entityId)
      }

      if (directive.op !== 'create' && directive.targetId !== undefined) {
        const targetIds = memoryTargetIdsFor(directive.type, context.allow)
        if (targetIds !== undefined && !targetIds.includes(directive.targetId)) {
          return denyOutcome(directive, directiveId, 'unknown-id', entityId)
        }
      }

      if (directive.type === 'quest.upsert') {
        const currentStatus = memory?.questStatusByStableKey?.[directive.stableKey]
        if (currentStatus !== undefined && CLOSED_QUEST_STATUSES.has(currentStatus)) {
          return denyOutcome(directive, directiveId, 'policy-denied', entityId)
        }
      }

      const decision =
        directive.type === 'quest.upsert' &&
        CLOSED_QUEST_STATUSES.has(directive.status)
          ? 'confirm'
          : policyDecision(context.policy.memoryPolicy)

      return acceptOutcome(directive, directiveId, decision, entityId)
    }
  }
}

function validateBatchRules(response: AiDirectorResponse): DirectorErrorCode | undefined {
  const directives = response.directives
  const batch = batchClassOf(directives)

  if (batch === 'mixed') {
    return 'invalid-schema'
  }
  if (batch === 'destructive' && directives.length !== 1) {
    return 'invalid-schema'
  }
  if (batch === 'domain' && directives.length > 3) {
    return 'invalid-schema'
  }
  if (batch === 'memory' && directives.length > 3) {
    return 'invalid-schema'
  }

  const count = (type: AiDirective['type']): number =>
    directives.filter((directive) => directive.type === type).length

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
      return 'invalid-schema'
    }
  }

  if (count('encounter.start') > 0 && directives.length > 1) {
    return 'invalid-schema'
  }
  if (count('companion.add') > 0 && directives.length > 1) {
    return 'invalid-schema'
  }
  if (count('trade.priceAdjust') > 0 && directives.length > 1) {
    return 'invalid-schema'
  }
  if (count('successor.create') > 0 && directives.length > 1) {
    return 'invalid-schema'
  }
  if (
    count('journal.upsert') > 1 ||
    count('npc.upsert') > 1 ||
    count('campaign.fact.upsert') > 2
  ) {
    return 'invalid-schema'
  }

  return undefined
}

function batchClassOf(directives: readonly AiDirective[]): BatchClass {
  let result: DirectorBatchClass | undefined
  for (const directive of directives) {
    const current = batchClassOfType(directive.type)
    if (result !== undefined && result !== current) {
      return 'mixed'
    }
    result = current
  }
  return result ?? 'none'
}

function batchClassOfType(type: AiDirective['type']): DirectorBatchClass {
  if (DOMAIN_DIRECTIVES.has(type)) {
    return 'domain'
  }
  if (DESTRUCTIVE_DIRECTIVES.has(type)) {
    return 'destructive'
  }
  if (MEMORY_DIRECTIVES.has(type)) {
    return 'memory'
  }
  return 'none'
}

function denyOutcome(
  directive: AiDirective,
  directiveId: string,
  code: DirectorErrorCode,
  entityId?: string
): DirectiveOutcome {
  return {
    directive,
    receipt: {
      directiveId,
      type: directive.type,
      status: 'rejected',
      code,
      ...(entityId !== undefined ? { entityId } : {})
    }
  }
}

function acceptOutcome(
  directive: AiDirective,
  directiveId: string,
  decision: 'apply' | 'confirm',
  entityId?: string
): DirectiveOutcome {
  return {
    directive,
    decision,
    receipt: {
      directiveId,
      type: directive.type,
      status: 'pending',
      ...(entityId !== undefined ? { entityId } : {})
    }
  }
}

function deduplicatedOutcome(
  directive: AiDirective,
  directiveId: string,
  entityId?: string
): DirectiveOutcome {
  return {
    directive,
    receipt: {
      directiveId,
      type: directive.type,
      status: 'deduplicated',
      ...(entityId !== undefined ? { entityId } : {})
    }
  }
}

function policyDecision(policy: DirectorPolicy): 'apply' | 'confirm' {
  return policy === 'auto' ? 'apply' : 'confirm'
}

function directiveIdFor(turnId: TurnId, index: number): string {
  return `${turnId}:${index}`
}

function entityIdOf(directive: AiDirective): string | undefined {
  switch (directive.type) {
    case 'encounter.start':
      return directive.encounterId
    case 'companion.add':
      return directive.templateId
    case 'trade.open':
      return directive.merchantId ?? directive.merchantTemplateId
    case 'trade.offer':
    case 'trade.priceAdjust':
      return directive.merchantId
    case 'notification.push':
      return directive.dedupeKey
    case 'quest.timer':
      return directive.timerId
    case 'successor.create':
      return undefined
    case 'inventory.break':
    case 'inventory.confiscate':
      return directive.itemId
    case 'currency.take':
      return undefined
    case 'journal.upsert':
    case 'npc.upsert':
    case 'quest.upsert':
    case 'campaign.fact.upsert':
      return directive.targetId ?? directive.stableKey
  }
}

function isKnownMerchant(merchantId: string, context: AiDirectorContext): boolean {
  if (context.allow.authoredMerchantIds.includes(merchantId)) {
    return true
  }
  const trade = context.state.trade
  return (
    trade?.knownMerchantIds?.includes(merchantId) === true ||
    trade?.openMerchantIds?.includes(merchantId) === true ||
    trade?.visibleMerchantIds?.includes(merchantId) === true ||
    trade?.hostileMerchantIds?.includes(merchantId) === true ||
    trade?.stockByMerchant?.[merchantId] !== undefined
  )
}

function isMerchantVisible(merchantId: string, context: AiDirectorContext): boolean {
  const trade = context.state.trade
  if (trade?.hostileMerchantIds?.includes(merchantId) === true) {
    return false
  }
  if (trade?.visibleMerchantIds === undefined) {
    return true
  }
  return trade.visibleMerchantIds.includes(merchantId)
}

function isRelatedEntityAllowed(
  kind: RelatedEntityKind,
  id: string,
  context: AiDirectorContext
): boolean {
  switch (kind) {
    case 'encounter':
      return context.allow.encounterIds.includes(id)
    case 'merchant':
      return isKnownMerchant(id, context)
    case 'item':
      return context.allow.itemIds.includes(id)
    case 'timer':
      return context.allow.timerIds.includes(id)
    case 'npc':
      return context.allow.npcIds === undefined || context.allow.npcIds.includes(id)
    case 'quest':
      return context.allow.questIds === undefined || context.allow.questIds.includes(id)
    case 'location':
    case 'journal':
    case 'combat':
      return true
  }
}

function memoryTargetIdsFor(
  type: 'journal.upsert' | 'npc.upsert' | 'quest.upsert' | 'campaign.fact.upsert',
  allow: DirectorAllowlist
): readonly string[] | undefined {
  switch (type) {
    case 'journal.upsert':
      return allow.journalIds
    case 'npc.upsert':
      return allow.npcIds
    case 'quest.upsert':
      return allow.questIds
    case 'campaign.fact.upsert':
      return allow.factIds
  }
}

function aggregateLines(
  lines: readonly { itemId: string; qty: number }[]
): Map<string, number> {
  const totals = new Map<string, number>()
  for (const line of lines) {
    totals.set(line.itemId, (totals.get(line.itemId) ?? 0) + line.qty)
  }
  return totals
}

function hasUnsafeText(value: unknown): boolean {
  if (typeof value === 'string') {
    return CONTROL_CHARACTERS.test(value) || HTML_OR_URL.test(value)
  }
  if (Array.isArray(value)) {
    return value.some((entry) => hasUnsafeText(entry))
  }
  if (value !== null && typeof value === 'object') {
    return Object.values(value).some((entry) => hasUnsafeText(entry))
  }
  return false
}

function containsPriceText(value: string): boolean {
  return PRICE_IN_TEXT.test(value)
}

function mapZodError(error: ZodError): DirectorErrorCode {
  const unsafe = error.issues.some(
    (issue) =>
      issue.message.includes('HTML') ||
      issue.message.includes('ссылки') ||
      issue.message.includes('Управляющие')
  )
  return unsafe ? 'unsafe-content' : 'invalid-schema'
}

function extractSafeNarration(candidate: object): string | undefined {
  const narration = (candidate as { narration?: unknown }).narration
  if (typeof narration !== 'string') {
    return undefined
  }
  if (narration.length < 80 || narration.length > 1800) {
    return undefined
  }
  if (CONTROL_CHARACTERS.test(narration) || HTML_OR_URL.test(narration)) {
    return undefined
  }
  return narration
}

function narrationField(
  narration: string | undefined
): { narration?: string } {
  return narration === undefined ? {} : { narration }
}

function byteLength(value: string): number {
  return textEncoder.encode(value).length
}

function tryStringify(value: unknown): string | undefined {
  try {
    return JSON.stringify(value)
  } catch {
    return undefined
  }
}

function exceedsMaxDepth(value: unknown, maxDepth: number): boolean {
  const seen = new WeakSet<object>()
  const stack: Array<{ node: unknown; depth: number }> = [{ node: value, depth: 1 }]

  while (stack.length > 0) {
    const current = stack.pop()
    if (current === undefined) {
      break
    }

    const { node, depth } = current
    if (node === null || typeof node !== 'object') {
      continue
    }
    if (depth > maxDepth) {
      return true
    }
    if (seen.has(node)) {
      return true
    }
    seen.add(node)

    const children = Array.isArray(node) ? node : Object.values(node)
    for (const child of children) {
      stack.push({ node: child, depth: depth + 1 })
    }
  }

  return false
}
