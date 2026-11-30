import type {
  AiUsage,
  DirectorTurnRequest,
  GameSnapshot
} from '@shared/contracts'
import type { AiDirectorResponse, DirectorSuccessorState } from '@shared/director'
import type { CompanyStatus, HeroId, WorldId } from '@shared/world'
import { findMerchant } from '@content/merchants'

import { resolveCompanionProposal } from './companionProposal'
import {
  buildCompanionAddInput,
  type CompanionTemplate
} from './companionTemplates'
import { buildDirectorJsonRepairPrompt } from './directorPrompt'
import {
  buildDirectorTurnContext,
  directorSceneKey,
  type DirectorTurnContext,
  type DirectorTurnScope
} from './directorTurnContext'
import {
  analyzeNarrationStyle,
  buildNarrationRewritePrompt,
  isNarrationStyleValid,
  reportNarrationStyleRewrite,
  shouldRewriteStyle,
  type NarrationStyleAnalysis
} from './narrationStyle'
import { ProposalStore, type ProposalRecord } from './proposalStore'
import {
  V0_DIRECTOR_POLICIES,
  validateDirectorResponse,
  type DirectorAllowlist,
  type DirectorCompanionState,
  type DirectorErrorCode,
  type DirectorPolicies,
  type DirectorReceipt,
  type DirectorValidationSuccess,
  type ValidatedDirectorDirective
} from './validator'

/**
 * V0 AI director orchestration (V0 plan E3.3/8.4, freeze §2/§5.1).
 *
 * Pipeline:
 *   build main-owned context -> provider port -> one validator -> ProposalStore
 *   -> receipts -> one host action per accepted `encounter.start`/`trade.open`.
 *
 * Trust boundary: the renderer still sends only `DirectorTurnRequest`.
 * Policy, allowlist, action port and provider are injected by main.
 *
 * V0 scope:
 * - `encounter.start` and authored `trade.open` are the only directives with a
 *   runtime effect; `combatPolicy=auto`/`tradePolicy=auto` calls
 *   `DirectorActionPort.applyAction` exactly once, `confirm` leaves a pending
 *   card until the host confirms it, `disabled` is rejected by the validator.
 * - `trade.offer`, memory, notification, `trade.priceAdjust` and destructive
 *   directives are settled as `policy-denied` under `V0_DIRECTOR_POLICIES` and
 *   never mutate state. An accepted authored `trade.open + trade.offer` batch
 *   still opens the window; only the offer receipt is denied.
 * - provider offline/error returns an error, zero receipts and zero actions.
 *
 * This module has no GameService, storage, Electron or UI imports. The host
 * supplies the provider and action ports so combat/trade owners can integrate
 * without a second director pipeline.
 */

export const PROVIDER_ERROR_CODES = [
  'provider-timeout',
  'provider-rate-limit',
  'provider-auth',
  'provider-unavailable',
  'provider-invalid',
  'provider-failed'
] as const

export type DirectorProviderErrorCode = (typeof PROVIDER_ERROR_CODES)[number]

export type DirectorServiceErrorCode =
  | DirectorErrorCode
  | DirectorProviderErrorCode
  | 'internal'

/**
 * One repair retry is allowed after `invalid-json`: same context, stricter
 * instruction, lower temperature and a floor that fits a full 1800-character
 * narration envelope. A second parse failure returns the original error.
 */
export const DIRECTOR_REPAIR_TEMPERATURE = 0.2
export const DIRECTOR_REPAIR_MAX_OUTPUT_TOKENS = 1600
export const INVALID_JSON_LOG_TEXT_LENGTH = 80

/** Safe provider failure. The message is shown to the player only if needed. */
export class DirectorProviderError extends Error {
  readonly code: DirectorProviderErrorCode

  constructor(code: DirectorProviderErrorCode, message?: string, options?: ErrorOptions) {
    super(message ?? defaultProviderMessage(code), options)
    this.name = 'DirectorProviderError'
    this.code = code
  }
}

/**
 * Raw provider response. `usage` is host telemetry and never part of the model
 * envelope (freeze §2.1).
 */
export interface DirectorProviderOutput {
  raw: unknown
  usage?: AiUsage
}

/**
 * Optional per-call provider overrides. Used only by the JSON repair retry;
 * a normal turn leaves both fields unset.
 */
export interface DirectorProviderCompletionOptions {
  maxOutputTokens?: number
  temperature?: number
}

/**
 * Injected provider boundary. A real adapter sends `context.worldPrompt` and
 * `context.userPrompt` and returns the raw `AiDirectorResponse` JSON.
 */
export interface DirectorProviderPort {
  complete(
    context: DirectorTurnContext,
    options?: DirectorProviderCompletionOptions
  ): Promise<DirectorProviderOutput>
}

/**
 * Internal host action (freeze §5.1/Appendix A.2). `combat.start` stays a
 * `ServerIntent`; `trade.open` is the main-owned trade route. The host
 * implementation must be idempotent per `sourceDirectiveId`; the service calls
 * it at most once per accepted directive.
 */
export type DirectorAction =
  | { type: 'encounter.start'; encounterId: string }
  | { type: 'trade.open'; merchantId: string }

export interface DirectorActionPort {
  applyAction(action: DirectorAction, sourceDirectiveId: string): Promise<void>
}

/**
 * Authoritative company facts re-read on confirm (TOCTOU). `CompanyService`
 * implements this port; the director never owns storage.
 */
export interface DirectorCompanionCompanyState {
  heroActive: boolean
  companyId: string
  companyStatus: CompanyStatus
  capacity: number
  activeCount: number
  activeTemplateIds: readonly string[]
}

/** Main-owned values copied from an authored template, never model input. */
export interface DirectorCompanionAddInput {
  templateId: string
  name: string
  source: 'ai'
  status: 'active'
  profile: Record<string, unknown>
}

export interface DirectorCompanionCompanyPort {
  getCompanionState(
    worldId: WorldId,
    heroId: HeroId
  ): Promise<DirectorCompanionCompanyState>
  addCompanion(
    worldId: WorldId,
    heroId: HeroId,
    input: DirectorCompanionAddInput
  ): Promise<{ id: string; templateId: string | null }>
}

/**
 * Authoritative successor gate for `successor.create` (W6.3). The director
 * never reads the hero/world tables itself; `DeathService` owns the predicate.
 */
export interface DirectorSuccessorPort {
  getDirectorSuccessorState(
    worldId: WorldId,
    heroId: HeroId
  ): Promise<DirectorSuccessorState>
}

/**
 * W5.2 companion wiring: the company port, the authored template registry and
 * the content NPC allowlist. All three are main-owned; none is renderer input.
 */
export interface DirectorCompanionRuntime {
  company: DirectorCompanionCompanyPort
  templates: readonly CompanionTemplate[]
  npcIds: readonly string[]
}

export interface AiDirectorServiceOptions {
  provider: DirectorProviderPort
  actionPort: DirectorActionPort
  /** Shared in-memory store. Production creates one per app lifecycle. */
  store?: ProposalStore
  /**
   * Main-owned policy overrides. V0 defaults are `V0_DIRECTOR_POLICIES`;
   * renderer input can never set these.
   */
  policy?: Partial<DirectorPolicies>
  /** Main-owned content allowlist overrides (never renderer-supplied). */
  allow?: Partial<DirectorAllowlist>
  /** Companion registry/company port; absent means `companion.add` is denied. */
  companion?: DirectorCompanionRuntime
  /** World/hero successor predicate; absent means the snapshot fallback is used. */
  successor?: DirectorSuccessorPort
  /** Injected clock for deterministic TTL/anti-spam tests. */
  now?: () => number
}

export interface DirectorTurnError {
  code: DirectorServiceErrorCode
  message: string
}

export interface DirectorTurnResult {
  turnId: string
  seq: number
  narration: string
  addressed: string[]
  suggestions: string[]
  receipts: DirectorReceipt[]
  proposal: ProposalRecord | null
  /** True when ProposalStore returned the cached receipts for this turnId. */
  deduplicated: boolean
  error?: DirectorTurnError
  usage?: AiUsage
}

export type DirectorConfirmationErrorCode =
  | 'unknown-id'
  | 'stale-state'
  | 'policy-denied'
  | 'invalid-args'
  | 'company-full'
  | 'duplicate-companion'
  | 'no-active-hero'
  | 'conflict'
  | 'internal'

export type DirectorConfirmationResolution =
  | 'applied'
  | 'declined'
  | 'already-resolved'

export interface DirectorConfirmationResult {
  ok: boolean
  applied: number
  deduplicated: boolean
  /** Typed outcome for cards that can be resolved only once (W5.2). */
  resolution?: DirectorConfirmationResolution
  /** New companion id after a successful `companion.add` confirm. */
  companionId?: string
  proposal: ProposalRecord | null
  receipts: DirectorReceipt[]
  error?: {
    code: DirectorConfirmationErrorCode
    message: string
  }
}

interface CachedTurn {
  seq: number
  result: DirectorTurnResult
}

interface InFlightTurn {
  seq: number
  promise: Promise<DirectorTurnResult>
}

export class AiDirectorService {
  private readonly provider: DirectorProviderPort
  private readonly actionPort: DirectorActionPort
  private readonly store: ProposalStore
  private readonly policy: Partial<DirectorPolicies> | undefined
  private readonly allow: Partial<DirectorAllowlist> | undefined
  private readonly companion: DirectorCompanionRuntime | undefined
  private readonly successor: DirectorSuccessorPort | undefined
  private readonly now: () => number

  /** Full results by turnId so a replay is narration-idempotent too. */
  private readonly turnCache = new Map<string, CachedTurn>()
  private readonly inFlight = new Map<string, InFlightTurn>()
  private readonly confirmations = new Map<string, Promise<DirectorConfirmationResult>>()

  constructor(options: AiDirectorServiceOptions) {
    this.provider = options.provider
    this.actionPort = options.actionPort
    this.now = options.now ?? Date.now
    this.store = options.store ?? new ProposalStore({ now: this.now })
    this.policy = options.policy
    this.companion = options.companion
    this.successor = options.successor
    this.allow = mergeAllow(options.companion, options.allow)
  }

  /**
   * Handles one player turn. All side effects are gated by the validator and
   * the injected ports; the authoritative snapshot is only read.
   */
  async handleTurn(
    request: DirectorTurnRequest,
    snapshot: GameSnapshot,
    mapBrief?: string
  ): Promise<DirectorTurnResult> {
    const successorState = await this.loadSuccessorState(snapshot)
    const context = buildDirectorTurnContext(snapshot, request, {
      ...(this.policy !== undefined ? { policy: this.policy } : {}),
      ...(this.allow !== undefined ? { allow: this.allow } : {}),
      ...(successorState !== undefined ? { successor: successorState } : {}),
      ...(mapBrief !== undefined ? { mapBrief } : {})
    })

    if (this.companion !== undefined && context.scope !== null) {
      const companionState = await this.loadCompanionState(context.scope)
      if (companionState !== undefined) {
        context.state.companion = companionState
      }
    }

    const cached = this.turnCache.get(context.turnId)
    if (cached !== undefined) {
      if (cached.seq !== context.seq) {
        return staleTurnResult(context)
      }

      // Reflect TTL expiry or a confirmation made by another caller before
      // returning cached narration/receipts.
      const stored = this.store.getProposal(context.turnId)
      if (stored !== undefined) {
        return cloneResult(
          {
            ...cached.result,
            receipts: stored.receipts.map(cloneReceipt),
            proposal: stored
          },
          true
        )
      }

      return cloneResult(cached.result, true)
    }

    const pending = this.inFlight.get(context.turnId)
    if (pending !== undefined) {
      if (pending.seq !== context.seq) {
        return staleTurnResult(context)
      }
      return pending.promise.then((result) => cloneResult(result, true))
    }

    const promise = this.runTurn(context)
      .catch(() =>
        this.failureResult(
          context,
          'internal',
          'Внутренняя ошибка AI-директора.'
        )
      )
      .finally(() => {
        const current = this.inFlight.get(context.turnId)
        if (current?.seq === context.seq) {
          this.inFlight.delete(context.turnId)
        }
      })

    this.inFlight.set(context.turnId, { seq: context.seq, promise })
    return promise.then((result) => cloneResult(result))
  }

  /**
   * Applies a pending card after an explicit host/UI confirmation. V0 knows
   * `encounter.start` and authored `trade.open`; every other pending directive
   * is settled as `policy-denied` because its runtime is not connected in this
   * slice. A mixed authored `trade.open + trade.offer` card applies the open
   * and denies only the offer receipt, so the card itself still succeeds.
   *
   * When the host supplies the authoritative snapshot, the card is rejected as
   * `stale-state` if the revision, scene, combat or open trade changed since
   * the proposal was created (freeze §2.5). Repeating confirmation is a no-op:
   * receipts already `applied` are never sent to the host port twice.
   * Concurrent calls for one proposal share a single operation.
   */
  confirmProposal(
    proposalId: string,
    snapshot?: GameSnapshot
  ): Promise<DirectorConfirmationResult> {
    const pending = this.confirmations.get(proposalId)
    if (pending !== undefined) {
      return pending
    }

    const promise = this.confirmPendingProposal(proposalId, snapshot).finally(() => {
      this.confirmations.delete(proposalId)
    })
    this.confirmations.set(proposalId, promise)
    return promise
  }

  /** Player declined the card: settle every pending receipt, no host effect. */
  declineProposal(proposalId: string): Promise<DirectorConfirmationResult> {
    const pending = this.confirmations.get(proposalId)
    if (pending !== undefined) {
      return pending
    }

    const promise = this.declinePendingProposal(proposalId).finally(() => {
      this.confirmations.delete(proposalId)
    })
    this.confirmations.set(proposalId, promise)
    return promise
  }

  private async declinePendingProposal(
    proposalId: string
  ): Promise<DirectorConfirmationResult> {
    const proposal = this.store.getProposal(proposalId)
    if (proposal === undefined) {
      return confirmationFailure('unknown-id', [], null)
    }

    if (proposal.status === 'expired') {
      return confirmationFailure('stale-state', proposal.receipts, proposal)
    }

    if (proposal.status !== 'pending') {
      return {
        ok: true,
        applied: 0,
        deduplicated: true,
        resolution: 'already-resolved',
        proposal,
        receipts: proposal.receipts
      }
    }

    const updated = this.rejectPending(proposalId, 'policy-denied') ?? proposal
    this.refreshCachedProposal(proposal.turnId, updated)

    return {
      ok: true,
      applied: 0,
      deduplicated: false,
      resolution: 'declined',
      proposal: updated,
      receipts: updated.receipts
    }
  }

  private async confirmPendingProposal(
    proposalId: string,
    snapshot?: GameSnapshot
  ): Promise<DirectorConfirmationResult> {
    const proposal = this.store.getProposal(proposalId)
    if (proposal === undefined) {
      return confirmationFailure('unknown-id', [], null)
    }

    if (proposal.status === 'expired') {
      return confirmationFailure('stale-state', proposal.receipts, proposal)
    }

    if (proposal.status !== 'pending') {
      return {
        ok: true,
        applied: 0,
        deduplicated: true,
        resolution: 'already-resolved',
        proposal,
        receipts: proposal.receipts
      }
    }

    if (proposal.domain === 'companion') {
      return this.confirmCompanionProposal(proposal, snapshot)
    }

    if (snapshot !== undefined && this.isStaleProposal(proposal, snapshot)) {
      const updated = this.rejectPending(proposalId, 'stale-state') ?? proposal
      this.refreshCachedProposal(proposal.turnId, updated)
      return confirmationFailure('stale-state', updated.receipts, updated)
    }

    const pending = proposal.receipts.filter((receipt) => receipt.status === 'pending')
    let applied = 0
    let denied = 0
    let error: DirectorConfirmationResult['error']

    for (const receipt of pending) {
      const resolution = actionForReceipt(receipt)
      if (!resolution.ok) {
        const settled = this.store.settle({
          proposalId,
          directiveId: receipt.directiveId,
          status: 'rejected',
          code: resolution.code
        })
        if (settled.ok) {
          denied += 1
          error ??= {
            code: resolution.code,
            message: resolution.message
          }
        }
        continue
      }

      try {
        await this.actionPort.applyAction(resolution.action, receipt.directiveId)
        const settled = this.store.settle({
          proposalId,
          directiveId: receipt.directiveId,
          status: 'applied',
          entityId: resolution.entityId
        })
        if (settled.ok) {
          applied += 1
        } else {
          error ??= {
            code: confirmationCodeOf(settled.code),
            message: 'Не удалось отметить действие как применённое.'
          }
        }
      } catch {
        this.store.settle({
          proposalId,
          directiveId: receipt.directiveId,
          status: 'rejected',
          code: 'internal'
        })
        error ??= {
          code: 'internal',
          message:
            resolution.action.type === 'encounter.start'
              ? 'Не удалось начать бой.'
              : 'Не удалось открыть торговлю.'
        }
      }
    }

    // A denied follow-up receipt must not fail the whole card: authored
    // `trade.open + trade.offer` still opens the trade window.
    if (applied > 0 && denied > 0 && error?.code === 'policy-denied') {
      error = undefined
    }

    const updated = this.store.getProposal(proposalId) ?? proposal
    this.refreshCachedProposal(proposal.turnId, updated)

    return {
      ok: error === undefined,
      applied,
      deduplicated: false,
      ...(applied > 0 ? { resolution: 'applied' as const } : {}),
      proposal: updated,
      receipts: updated.receipts,
      ...(error !== undefined ? { error } : {})
    }
  }

  /**
   * Loads the authoritative successor predicate before the prompt is built, so
   * the model receives the real `canCreate` value and cannot be tricked by a
   * stale dead-hero snapshot. A failed read falls back to the builder default,
   * whose `canCreate` is true only for a dead hero in a non-hardcore snapshot.
   */
  private async loadSuccessorState(
    snapshot: GameSnapshot
  ): Promise<DirectorSuccessorState | undefined> {
    if (this.successor === undefined) {
      return undefined
    }
    const scope = scopeOfSnapshot(snapshot)
    if (scope === null) {
      return undefined
    }

    try {
      return await this.successor.getDirectorSuccessorState(
        scope.worldId,
        scope.heroId
      )
    } catch {
      return undefined
    }
  }

  /**
   * Loads the authoritative company snapshot for the turn validator. A failed
   * read leaves `state.companion` absent, which makes `companion.add` fail
   * closed with `policy-denied` instead of creating an unprovable card.
   */
  private async loadCompanionState(
    scope: DirectorTurnScope
  ): Promise<DirectorCompanionState | undefined> {
    if (this.companion === undefined) {
      return undefined
    }

    try {
      const state = await this.companion.company.getCompanionState(
        scope.worldId,
        scope.heroId
      )
      return {
        heroActive: state.heroActive,
        companyId: state.companyId,
        companyStatus: state.companyStatus,
        capacity: state.capacity,
        activeCount: state.activeCount,
        activeTemplateIds: [...state.activeTemplateIds]
      }
    } catch {
      return undefined
    }
  }

  /**
   * Confirm path for `companion.add` (W5.2).
   *
   * Every fact is re-read from main-owned state at confirm time (TOCTOU):
   * world/hero binding, combat, authored template, live hero/company and
   * capacity/duplicate. `CompanyService.addCompanion` then re-checks capacity
   * and duplicate atomically before the single write. The proposal receipt is
   * settled exactly once; a repeated confirm never adds a second companion.
   */
  private async confirmCompanionProposal(
    proposal: ProposalRecord,
    snapshot?: GameSnapshot
  ): Promise<DirectorConfirmationResult> {
    const resolution = resolveCompanionProposal(proposal, 'confirm')
    if (!resolution.apply) {
      if (resolution.reason === 'already-resolved') {
        return {
          ok: true,
          applied: 0,
          deduplicated: true,
          resolution: 'already-resolved',
          proposal,
          receipts: proposal.receipts
        }
      }
      return this.rejectCompanion(
        proposal,
        'invalid-args',
        'В предложении нет корректного компаньона.'
      )
    }

    const runtime = this.companion
    if (runtime === undefined) {
      return this.rejectCompanion(
        proposal,
        'policy-denied',
        'Добавление компаньона сейчас недоступно.'
      )
    }

    const template = runtime.templates.find(
      (candidate) => candidate.templateId === resolution.templateId
    )
    if (template === undefined) {
      return this.rejectCompanion(
        proposal,
        'unknown-id',
        'Этот компаньон не входит в список доступных шаблонов.'
      )
    }

    if (snapshot === undefined) {
      return confirmationFailure('invalid-args', proposal.receipts, proposal)
    }

    if (snapshot.combat !== null) {
      return this.rejectCompanion(
        proposal,
        'policy-denied',
        'В бою нельзя добавить компаньона.'
      )
    }

    const boundScope = scopeOfProposal(proposal)
    const currentScope = scopeOfSnapshot(snapshot)
    if (
      boundScope === null ||
      currentScope === null ||
      boundScope.worldId !== currentScope.worldId ||
      boundScope.heroId !== currentScope.heroId
    ) {
      return this.rejectCompanion(
        proposal,
        'stale-state',
        defaultValidationMessage('stale-state')
      )
    }

    const revision =
      typeof snapshot.revision === 'number' ? snapshot.revision : 0
    if (
      proposal.seq !== revision ||
      (proposal.scene.length > 0 &&
        proposal.scene !== directorSceneKey(snapshot))
    ) {
      return this.rejectCompanion(
        proposal,
        'stale-state',
        defaultValidationMessage('stale-state')
      )
    }

    let state: DirectorCompanionCompanyState
    try {
      state = await runtime.company.getCompanionState(
        boundScope.worldId,
        boundScope.heroId
      )
    } catch (error: unknown) {
      const code = companionCompanyErrorCode(error)
      return this.rejectCompanion(proposal, code, companionErrorMessage(code))
    }

    if (!state.heroActive) {
      return this.rejectCompanion(
        proposal,
        'no-active-hero',
        companionErrorMessage('no-active-hero')
      )
    }
    if (state.companyStatus !== 'active') {
      return this.rejectCompanion(
        proposal,
        'policy-denied',
        companionErrorMessage('policy-denied')
      )
    }
    if (state.activeTemplateIds.includes(template.templateId)) {
      return this.rejectCompanion(
        proposal,
        'duplicate-companion',
        companionErrorMessage('duplicate-companion')
      )
    }
    if (state.activeCount >= state.capacity) {
      return this.rejectCompanion(
        proposal,
        'company-full',
        companionErrorMessage('company-full')
      )
    }

    let added: { id: string; templateId: string | null }
    try {
      added = await runtime.company.addCompanion(
        boundScope.worldId,
        boundScope.heroId,
        buildCompanionAddInput(template)
      )
    } catch (error: unknown) {
      const code = companionCompanyErrorCode(error)
      return this.rejectCompanion(proposal, code, companionErrorMessage(code))
    }

    const settled = this.store.settle({
      proposalId: proposal.proposalId,
      directiveId: resolution.directiveId,
      status: 'applied'
    })
    const updated = this.store.getProposal(proposal.proposalId) ?? proposal
    this.refreshCachedProposal(proposal.turnId, updated)

    if (!settled.ok) {
      return {
        ok: false,
        applied: 1,
        deduplicated: false,
        resolution: 'applied',
        companionId: added.id,
        proposal: updated,
        receipts: updated.receipts,
        error: {
          code: confirmationCodeOf(settled.code),
          message:
            'Компаньон добавлен, но предложение не удалось отметить применённым.'
        }
      }
    }

    return {
      ok: true,
      applied: 1,
      deduplicated: false,
      resolution: 'applied',
      companionId: added.id,
      proposal: updated,
      receipts: updated.receipts
    }
  }

  /** Settle the companion receipt as rejected and expose a safe typed error. */
  private rejectCompanion(
    proposal: ProposalRecord,
    code: DirectorConfirmationErrorCode,
    message: string
  ): DirectorConfirmationResult {
    const receipt = proposal.receipts.find(
      (candidate) =>
        candidate.type === 'companion.add' && candidate.status === 'pending'
    )
    if (receipt !== undefined) {
      this.store.settle({
        proposalId: proposal.proposalId,
        directiveId: receipt.directiveId,
        status: 'rejected',
        code
      })
    }

    const updated = this.store.getProposal(proposal.proposalId) ?? proposal
    this.refreshCachedProposal(proposal.turnId, updated)

    return {
      ok: false,
      applied: 0,
      deduplicated: false,
      proposal: updated,
      receipts: updated.receipts,
      error: { code, message }
    }
  }

  private async runTurn(context: DirectorTurnContext): Promise<DirectorTurnResult> {
    let output: DirectorProviderOutput

    try {
      output = await this.provider.complete(context)
    } catch (error: unknown) {
      const code = providerCodeOf(error)
      return this.failureResult(context, code, defaultProviderMessage(code))
    }

    if (!isProviderOutput(output)) {
      return this.failureResult(
        context,
        'provider-invalid',
        defaultProviderMessage('provider-invalid')
      )
    }

    const nowMs = this.now()
    let validation = validateDirectorResponse(output.raw, context, {
      nowMs
    })

    if (!validation.ok && validation.code === 'invalid-json') {
      logInvalidDirectorJson(output.raw)

      // Exactly one repair attempt. A successful parse (and schema validation)
      // replaces the broken output; any second failure keeps the original
      // `invalid-json` result, so this can never loop.
      const repaired = await this.repairInvalidJson(context, nowMs)
      if (repaired !== null) {
        output = repaired.output
        validation = repaired.validation
      }
    }

    if (!validation.ok) {
      return this.failureResult(
        context,
        validation.code,
        defaultValidationMessage(validation.code),
        validation.narration ?? '',
        output.usage,
        validation.receipts
      )
    }

    const narration = await this.applyStyleRewrite(context, validation)

    const base: DirectorTurnResult = {
      turnId: context.turnId,
      seq: context.seq,
      narration,
      addressed: [...validation.response.addressed],
      suggestions: [...validation.response.suggestions],
      receipts: validation.receipts.map(cloneReceipt),
      proposal: null,
      deduplicated: false,
      ...(output.usage !== undefined ? { usage: output.usage } : {})
    }

    if (validation.proposalDomain === null) {
      this.turnCache.set(context.turnId, { seq: context.seq, result: base })
      return base
    }

    const registration = this.store.register({
      turnId: context.turnId,
      seq: context.seq,
      scene: context.sceneKey,
      ...(context.scope !== null
        ? { worldId: context.scope.worldId, heroId: context.scope.heroId }
        : {}),
      domain: validation.proposalDomain,
      receipts: validation.receipts
    })

    if (!registration.ok) {
      const result: DirectorTurnResult = {
        ...base,
        receipts: registration.receipts.map(cloneReceipt),
        error: {
          code: registration.code,
          message: defaultValidationMessage(registration.code)
        }
      }
      return result
    }

    if (registration.deduplicated) {
      const result: DirectorTurnResult = {
        ...base,
        receipts: registration.receipts.map(cloneReceipt),
        proposal: registration.proposal,
        deduplicated: true
      }
      this.turnCache.set(context.turnId, { seq: context.seq, result })
      return result
    }

    const errors = await this.applyAutoDirectives(
      context.turnId,
      validation.directives
    )
    const proposal = this.store.getProposal(context.turnId) ?? registration.proposal
    const result: DirectorTurnResult = {
      ...base,
      receipts: proposal.receipts.map(cloneReceipt),
      proposal,
      ...(errors !== undefined ? { error: errors } : {})
    }

    this.turnCache.set(context.turnId, { seq: context.seq, result })
    return result
  }

  /**
   * One JSON repair retry (never more).
   *
   * The same turn context is used, with the repair instruction appended to the
   * user prompt, `temperature: 0.2` and at least 1600 output tokens. A reply
   * that still cannot be parsed is logged and dropped; the caller keeps the
   * original `invalid-json` failure.
   */
  private async repairInvalidJson(
    context: DirectorTurnContext,
    nowMs: number
  ): Promise<{
    output: DirectorProviderOutput
    validation: DirectorValidationSuccess
  } | null> {
    let output: DirectorProviderOutput

    try {
      output = await this.provider.complete(
        {
          ...context,
          userPrompt: buildDirectorJsonRepairPrompt(context.userPrompt)
        },
        {
          temperature: DIRECTOR_REPAIR_TEMPERATURE,
          maxOutputTokens: DIRECTOR_REPAIR_MAX_OUTPUT_TOKENS
        }
      )
    } catch {
      return null
    }

    if (!isProviderOutput(output)) {
      return null
    }

    const validation = validateDirectorResponse(output.raw, context, { nowMs })
    if (!validation.ok) {
      if (validation.code === 'invalid-json') {
        logInvalidDirectorJson(output.raw)
      }
      return null
    }

    return { output, validation }
  }

  /**
   * At most one editorial pass per turn.
   *
   * The rewrite reuses the same turn context and asks the provider for the same
   * JSON envelope. It is accepted only when the narration stays within
   * 80–1800 characters, contains no markdown, scores strictly better and leaves
   * `addressed`, `suggestions` and `directives` untouched. Any failure keeps the
   * already validated original: there is no retry loop.
   */
  private async applyStyleRewrite(
    context: DirectorTurnContext,
    validation: DirectorValidationSuccess
  ): Promise<string> {
    const original = validation.response.narration
    const before = analyzeNarrationStyle(original)
    if (!shouldRewriteStyle(before)) {
      return original
    }

    const keep = (
      outcome: 'kept' | 'provider-error' | 'invalid-output',
      after?: NarrationStyleAnalysis
    ): string => {
      reportNarrationStyleRewrite({
        turnId: context.turnId,
        outcome,
        scoreBefore: before.score,
        ...(after !== undefined ? { scoreAfter: after.score } : {}),
        tells: before.tells.map((entry) => entry.code)
      })
      return original
    }

    let output: DirectorProviderOutput
    try {
      output = await this.provider.complete({
        ...context,
        userPrompt: buildNarrationRewritePrompt(context.userPrompt, original)
      })
    } catch {
      return keep('provider-error')
    }

    if (!isProviderOutput(output)) {
      return keep('invalid-output')
    }

    const rewritten = validateDirectorResponse(output.raw, context, {
      nowMs: this.now()
    })
    if (!rewritten.ok) {
      return keep('invalid-output')
    }

    if (!sameNarrationEnvelope(validation.response, rewritten.response)) {
      return keep('invalid-output')
    }

    const after = analyzeNarrationStyle(rewritten.response.narration)
    if (
      !isNarrationStyleValid(rewritten.response.narration) ||
      after.score >= before.score
    ) {
      return keep('kept', after)
    }

    reportNarrationStyleRewrite({
      turnId: context.turnId,
      outcome: 'applied',
      scoreBefore: before.score,
      scoreAfter: after.score,
      tells: before.tells.map((entry) => entry.code)
    })
    return rewritten.response.narration
  }

  /**
   * Applies `encounter.start` and authored `trade.open` with decision `apply`.
   * All other domains stay pending (card) or are rejected: no memory,
   * notification, price-adjust or trade-offer runtime is connected in V0.
   * A denied `trade.offer` in the same `auto` batch does not fail the open.
   */
  private async applyAutoDirectives(
    turnId: string,
    directives: readonly ValidatedDirectorDirective[]
  ): Promise<DirectorTurnError | undefined> {
    let error: DirectorTurnError | undefined
    let applied = 0
    let denied = 0

    for (const accepted of directives) {
      if (accepted.decision !== 'apply') {
        continue
      }

      const action = actionForDirective(accepted)
      if (action === null) {
        this.store.settle({
          proposalId: turnId,
          directiveId: accepted.directiveId,
          status: 'rejected',
          code: 'policy-denied'
        })
        denied += 1
        error ??= {
          code: 'policy-denied',
          message: 'Этот тип директивы не применяется в текущей версии.'
        }
        continue
      }

      try {
        await this.actionPort.applyAction(action.action, accepted.directiveId)
        this.store.settle({
          proposalId: turnId,
          directiveId: accepted.directiveId,
          status: 'applied',
          entityId: action.entityId
        })
        applied += 1
      } catch {
        this.store.settle({
          proposalId: turnId,
          directiveId: accepted.directiveId,
          status: 'rejected',
          code: 'internal',
          entityId: action.entityId
        })
        error ??= {
          code: 'internal',
          message:
            action.action.type === 'encounter.start'
              ? 'Не удалось начать бой.'
              : 'Не удалось открыть торговлю.'
        }
      }
    }

    if (applied > 0 && denied > 0 && error?.code === 'policy-denied') {
      return undefined
    }
    return error
  }

  private failureResult(
    context: DirectorTurnContext,
    code: DirectorServiceErrorCode,
    message: string,
    narration = '',
    usage?: AiUsage,
    receipts: readonly DirectorReceipt[] = []
  ): DirectorTurnResult {
    return {
      turnId: context.turnId,
      seq: context.seq,
      narration,
      addressed: [],
      suggestions: [],
      receipts: receipts.map(cloneReceipt),
      proposal: null,
      deduplicated: false,
      error: { code, message },
      ...(usage !== undefined ? { usage } : {})
    }
  }

  /**
   * Freeze §2.5: a card dies on TTL or on a scene/combat change. `revision` is
   * the host seq, so any successful dispatch (manual fight, trade, movement)
   * invalidates the card even when the scene key still looks the same.
   */
  private isStaleProposal(
    proposal: ProposalRecord,
    snapshot: GameSnapshot
  ): boolean {
    const revision =
      typeof snapshot.revision === 'number' ? snapshot.revision : 0
    if (proposal.seq !== revision) {
      return true
    }
    if (
      proposal.scene.length > 0 &&
      proposal.scene !== directorSceneKey(snapshot)
    ) {
      return true
    }
    if (proposal.domain === 'encounter' && snapshot.combat !== null) {
      return true
    }
    if (proposal.domain === 'trade' && snapshot.trade !== null) {
      return true
    }
    return false
  }

  private rejectPending(
    proposalId: string,
    code: 'stale-state' | 'policy-denied'
  ): ProposalRecord | undefined {
    const proposal = this.store.getProposal(proposalId)
    if (proposal === undefined) {
      return undefined
    }

    for (const receipt of proposal.receipts) {
      if (receipt.status !== 'pending') {
        continue
      }
      this.store.settle({
        proposalId,
        directiveId: receipt.directiveId,
        status: 'rejected',
        code
      })
    }

    return this.store.getProposal(proposalId)
  }

  private refreshCachedProposal(turnId: string, proposal: ProposalRecord): void {
    const cached = this.turnCache.get(turnId)
    if (cached === undefined) {
      return
    }

    this.turnCache.set(turnId, {
      seq: cached.seq,
      result: {
        ...cached.result,
        receipts: proposal.receipts.map(cloneReceipt),
        proposal
      }
    })
  }
}

type ReceiptActionResolution =
  | { ok: true; action: DirectorAction; entityId: string }
  | {
      ok: false
      code: 'invalid-args' | 'policy-denied'
      message: string
    }

/**
 * Confirmation must not trust the renderer or the raw model envelope: only the
 * receipt that passed the validator is mapped back to a host action. A
 * `trade.open` receipt whose entity is not an authored merchant is denied,
 * including generated template opens and hand-crafted proposals.
 */
function actionForReceipt(receipt: DirectorReceipt): ReceiptActionResolution {
  if (receipt.type === 'encounter.start') {
    if (receipt.entityId === undefined) {
      return {
        ok: false,
        code: 'invalid-args',
        message: 'В предложении нет корректной встречи.'
      }
    }
    return {
      ok: true,
      action: { type: 'encounter.start', encounterId: receipt.entityId },
      entityId: receipt.entityId
    }
  }

  if (receipt.type === 'trade.open') {
    if (receipt.entityId === undefined) {
      return {
        ok: false,
        code: 'invalid-args',
        message: 'В предложении нет корректного торговца.'
      }
    }
    if (!isAuthoredMerchant(receipt.entityId)) {
      return {
        ok: false,
        code: 'policy-denied',
        message: 'Этот торговец не входит в список V0.'
      }
    }
    return {
      ok: true,
      action: { type: 'trade.open', merchantId: receipt.entityId },
      entityId: receipt.entityId
    }
  }

  return {
    ok: false,
    code: 'policy-denied',
    message: 'Этот тип предложения пока не применяется.'
  }
}

/** Auto-apply path: only authored merchant opens are connected in V0. */
function actionForDirective(
  accepted: ValidatedDirectorDirective
): { action: DirectorAction; entityId: string } | null {
  if (accepted.directive.type === 'encounter.start') {
    return {
      action: {
        type: 'encounter.start',
        encounterId: accepted.directive.encounterId
      },
      entityId: accepted.directive.encounterId
    }
  }

  if (accepted.directive.type === 'trade.open') {
    const merchantId = accepted.directive.merchantId
    if (merchantId === undefined || !isAuthoredMerchant(merchantId)) {
      return null
    }
    return {
      action: { type: 'trade.open', merchantId },
      entityId: merchantId
    }
  }

  return null
}

function isAuthoredMerchant(merchantId: string): boolean {
  return findMerchant(merchantId) !== undefined
}

function isProviderOutput(value: unknown): value is DirectorProviderOutput {
  if (value === null || typeof value !== 'object') {
    return false
  }
  return Object.prototype.hasOwnProperty.call(value, 'raw')
}

/**
 * The style pass may replace only `narration`. Directive key order can differ
 * between two JSON parses, so compare a canonical form instead of raw text.
 */
function sameNarrationEnvelope(
  before: AiDirectorResponse,
  after: AiDirectorResponse
): boolean {
  return (
    canonicalJson(before.addressed) === canonicalJson(after.addressed) &&
    canonicalJson(before.suggestions) === canonicalJson(after.suggestions) &&
    canonicalJson(before.directives) === canonicalJson(after.directives)
  )
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(',')}]`
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(
      ([left], [right]) => left.localeCompare(right)
    )
    return `{${entries
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/**
 * Safe `invalid-json` diagnostic: only length plus 80 characters from each end.
 * The full provider body, headers and API keys never reach the log.
 */
function logInvalidDirectorJson(raw: unknown): void {
  const text = typeof raw === 'string' ? raw : ''
  const head = text.slice(0, INVALID_JSON_LOG_TEXT_LENGTH)
  const tail =
    text.length > INVALID_JSON_LOG_TEXT_LENGTH
      ? text.slice(-INVALID_JSON_LOG_TEXT_LENGTH)
      : ''

  console.warn(
    `[ai] director invalid-json rawLength=${text.length} head=${JSON.stringify(head)} tail=${JSON.stringify(tail)}`
  )
}

function providerCodeOf(error: unknown): DirectorProviderErrorCode {
  if (error instanceof DirectorProviderError) {
    return error.code
  }
  if (error !== null && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code
    if (typeof code === 'string' && isProviderErrorCode(code)) {
      return code
    }
  }
  return 'provider-failed'
}

function isProviderErrorCode(value: string): value is DirectorProviderErrorCode {
  return (PROVIDER_ERROR_CODES as readonly string[]).includes(value)
}

function defaultProviderMessage(code: DirectorProviderErrorCode): string {
  switch (code) {
    case 'provider-timeout':
      return 'AI-провайдер не ответил вовремя.'
    case 'provider-rate-limit':
      return 'AI-провайдер временно ограничил запросы.'
    case 'provider-auth':
      return 'AI-провайдер отклонил ключ доступа. Проверьте настройки AI.'
    case 'provider-unavailable':
      return 'AI-провайдер недоступен. Проверьте настройки AI.'
    case 'provider-invalid':
      return 'AI-провайдер вернул некорректный ответ.'
    case 'provider-failed':
      return 'Не удалось получить ответ AI.'
  }
}

function defaultValidationMessage(code: DirectorErrorCode): string {
  switch (code) {
    case 'invalid-json':
      return 'AI вернул некорректный JSON.'
    case 'invalid-schema':
      return 'AI вернул ответ не по схеме.'
    case 'stale-state':
      return 'Состояние игры изменилось. Повторите действие.'
    case 'unsafe-content':
      return 'AI вернул небезопасный текст.'
    case 'internal':
      return 'Внутренняя ошибка AI-директора.'
    default:
      return 'AI-директор не смог продолжить сцену.'
  }
}

function staleTurnResult(context: DirectorTurnContext): DirectorTurnResult {
  return {
    turnId: context.turnId,
    seq: context.seq,
    narration: '',
    addressed: [],
    suggestions: [],
    receipts: [],
    proposal: null,
    deduplicated: false,
    error: {
      code: 'stale-state',
      message: defaultValidationMessage('stale-state')
    }
  }
}

function confirmationFailure(
  code: DirectorConfirmationErrorCode,
  receipts: readonly DirectorReceipt[],
  proposal: ProposalRecord | null
): DirectorConfirmationResult {
  return {
    ok: false,
    applied: 0,
    deduplicated: false,
    proposal,
    receipts: receipts.map(cloneReceipt),
    error: {
      code,
      message:
        code === 'stale-state'
          ? defaultValidationMessage('stale-state')
          : 'Предложение не найдено или уже неактуально.'
    }
  }
}

function confirmationCodeOf(
  code: 'unknown-id' | 'stale-state' | 'conflict'
): DirectorConfirmationErrorCode {
  return code
}

/**
 * Companion allowlist defaults come from the main-owned runtime; an explicit
 * `allow` override still wins (tests and future authored content), but
 * `undefined` values never erase a default.
 */
function mergeAllow(
  companion: DirectorCompanionRuntime | undefined,
  override: Partial<DirectorAllowlist> | undefined
): Partial<DirectorAllowlist> | undefined {
  const base: Partial<DirectorAllowlist> =
    companion === undefined
      ? {}
      : {
          companionTemplates: companion.templates.map((template) => ({
            id: template.templateId,
            name: template.name,
            role: template.role
          })),
          npcIds: [...companion.npcIds]
        }

  const definedOverride = Object.fromEntries(
    Object.entries(override ?? {}).filter(([, value]) => value !== undefined)
  ) as Partial<DirectorAllowlist>

  const merged = { ...base, ...definedOverride }
  return Object.keys(merged).length === 0 ? undefined : merged
}

function scopeOfSnapshot(snapshot: GameSnapshot): DirectorTurnScope | null {
  return snapshot.worldId !== undefined && snapshot.heroId !== undefined
    ? { worldId: snapshot.worldId, heroId: snapshot.heroId }
    : null
}

function scopeOfProposal(proposal: ProposalRecord): DirectorTurnScope | null {
  return proposal.worldId !== undefined && proposal.heroId !== undefined
    ? { worldId: proposal.worldId, heroId: proposal.heroId }
    : null
}

function typedCodeOf(error: unknown): string | undefined {
  if (error === null || typeof error !== 'object' || !('code' in error)) {
    return undefined
  }
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : undefined
}

/**
 * Maps `CompanyServiceError` to the small confirmation code set. Error text is
 * never forwarded: it may contain profile or storage detail.
 */
function companionCompanyErrorCode(
  error: unknown
): DirectorConfirmationErrorCode {
  switch (typedCodeOf(error)) {
    case 'company-full':
      return 'company-full'
    case 'duplicate-companion':
      return 'duplicate-companion'
    case 'hero-unavailable':
    case 'hero-not-found':
      return 'no-active-hero'
    case 'hero-cross-world':
      return 'stale-state'
    case 'invalid-world-id':
    case 'invalid-hero-id':
    case 'invalid-companion-input':
      return 'invalid-args'
    case 'company-not-found':
    case 'company-unavailable':
    case 'world-archived':
    case 'world-ending':
    case 'world-ended':
      return 'policy-denied'
    default:
      return 'internal'
  }
}

function companionErrorMessage(code: DirectorConfirmationErrorCode): string {
  switch (code) {
    case 'company-full':
      return 'В компании нет свободных мест.'
    case 'duplicate-companion':
      return 'Такой компаньон уже состоит в компании.'
    case 'no-active-hero':
      return 'Нет активного героя для добавления компаньона.'
    case 'unknown-id':
      return 'Этот компаньон не входит в список доступных шаблонов.'
    case 'stale-state':
      return defaultValidationMessage('stale-state')
    case 'policy-denied':
      return 'Добавление компаньона сейчас недоступно.'
    case 'invalid-args':
      return 'Некорректное предложение компаньона.'
    default:
      return 'Не удалось добавить компаньона.'
  }
}

function cloneReceipt(receipt: DirectorReceipt): DirectorReceipt {
  return { ...receipt }
}

function cloneResult(result: DirectorTurnResult, deduplicated = result.deduplicated): DirectorTurnResult {
  return {
    ...result,
    addressed: [...result.addressed],
    suggestions: [...result.suggestions],
    receipts: result.receipts.map(cloneReceipt),
    proposal:
      result.proposal === null
        ? null
        : { ...result.proposal, receipts: result.proposal.receipts.map(cloneReceipt) },
    deduplicated,
    ...(result.error !== undefined ? { error: { ...result.error } } : {}),
    ...(result.usage !== undefined ? { usage: { ...result.usage } } : {})
  }
}

/** Re-exported for callers that need the V0 policy table next to the service. */
export { V0_DIRECTOR_POLICIES }

/** Tolerant director JSON helpers live next to the service they protect. */
export { extractJsonObject, parseDirectorJson } from './jsonExtract'
