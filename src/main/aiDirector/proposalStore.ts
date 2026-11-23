import { DirectiveIdSchema, TurnIdSchema } from '@shared/director'
import type { HeroId, WorldId } from '@shared/world'

import { directiveDomainOf } from './validator'
import type {
  DirectorErrorCode,
  DirectorReceipt,
  ProposalDomain
} from './validator'

/**
 * In-memory proposal store (freeze §2.5, §2.6).
 *
 * One `proposalId` per AI response and it equals `turnId`. `directiveId` is
 * host-computed as `<turnId>:<index>`; the model never sends it. Domain cards
 * live for 10 real minutes, memory proposals for 7 days (freeze §2.5), and
 * only one proposal per domain may be pending at a time.
 *
 * The store has no storage/DB dependency. `AiDirectorService` (a later task)
 * applies accepted directives and calls `settle`; replaying the same `turnId`
 * returns the cached receipts and never creates a second proposal.
 */

export const DOMAIN_PROPOSAL_TTL_MS = 10 * 60 * 1000
export const MEMORY_PROPOSAL_TTL_MS = 7 * 24 * 60 * 60 * 1000

export type ProposalStatus = 'pending' | 'applied' | 'rejected' | 'expired'

export interface ProposalRecord {
  /** Always `turnId` (freeze §2.5). */
  proposalId: string
  turnId: string
  seq: number
  /** Main-owned scene key captured when the card was created. */
  scene: string
  /**
   * Main-owned active world/hero binding (W5.2). A `companion.add` confirm is
   * rejected when the current snapshot points at another world or hero.
   */
  worldId?: WorldId
  heroId?: HeroId
  domain: ProposalDomain
  status: ProposalStatus
  createdAtMs: number
  expiresAtMs: number
  receipts: DirectorReceipt[]
}

export interface RegisterProposalInput {
  turnId: string
  seq: number
  /** Optional in unit tests; production always passes `directorSceneKey`. */
  scene?: string
  /** Active world/hero binding captured by the main-owned turn context. */
  worldId?: WorldId
  heroId?: HeroId
  domain: ProposalDomain
  /** Receipts produced by the validator, in response order. */
  receipts: readonly DirectorReceipt[]
}

export type RegisterProposalResult =
  | {
      ok: true
      /** True on an idempotent replay; cached receipts are returned unchanged. */
      deduplicated: boolean
      proposal: ProposalRecord
      receipts: DirectorReceipt[]
    }
  | {
      ok: false
      code: 'stale-state' | 'conflict' | 'invalid-args'
      receipts: DirectorReceipt[]
    }

export interface SettleProposalInput {
  proposalId: string
  directiveId: string
  status: 'applied' | 'rejected' | 'deduplicated'
  code?: DirectorErrorCode
  entityId?: string
}

export type SettleProposalResult =
  | { ok: true; proposal: ProposalRecord; receipt: DirectorReceipt }
  | { ok: false; code: 'unknown-id' | 'stale-state' | 'conflict'; receipt?: DirectorReceipt }

export interface ProposalStoreOptions {
  /** Injected clock for deterministic tests. Defaults to `Date.now`. */
  now?: () => number
  domainTtlMs?: number
  memoryTtlMs?: number
}

export class ProposalStore {
  private readonly now: () => number
  private readonly domainTtlMs: number
  private readonly memoryTtlMs: number

  private readonly proposals = new Map<string, ProposalRecord>()
  private readonly turns = new Map<
    string,
    { seq: number; proposal: ProposalRecord }
  >()
  private readonly pendingByDomain = new Map<ProposalDomain, string>()
  private lastSeq = -1

  constructor(options: ProposalStoreOptions = {}) {
    this.now = options.now ?? Date.now
    this.domainTtlMs = options.domainTtlMs ?? DOMAIN_PROPOSAL_TTL_MS
    this.memoryTtlMs = options.memoryTtlMs ?? MEMORY_PROPOSAL_TTL_MS
  }

  /**
   * Registers the validator result for one turn.
   *
   * - same `turnId` + same `seq`: idempotent replay, cached receipts, no write;
   * - same `turnId` + different `seq`: `stale-state`;
   * - a newer turn with `seq < lastSeq`: `stale-state`, 0 cards;
   * - another pending proposal in the same domain: `conflict`.
   */
  register(input: RegisterProposalInput): RegisterProposalResult {
    this.expire()

    if (!TurnIdSchema.safeParse(input.turnId).success) {
      return { ok: false, code: 'invalid-args', receipts: [] }
    }
    if (!Number.isInteger(input.seq) || input.seq < 0) {
      return { ok: false, code: 'invalid-args', receipts: [] }
    }
    for (const receipt of input.receipts) {
      if (
        !DirectiveIdSchema.safeParse(receipt.directiveId).success ||
        !receipt.directiveId.startsWith(`${input.turnId}:`) ||
        directiveDomainOf(receipt.type) !== input.domain
      ) {
        return { ok: false, code: 'invalid-args', receipts: [] }
      }
    }

    const existing = this.turns.get(input.turnId)
    if (existing !== undefined) {
      if (existing.seq !== input.seq) {
        return { ok: false, code: 'stale-state', receipts: [] }
      }
      return {
        ok: true,
        deduplicated: true,
        proposal: cloneProposal(existing.proposal),
        receipts: cloneReceipts(existing.proposal.receipts)
      }
    }

    if (input.seq < this.lastSeq) {
      return { ok: false, code: 'stale-state', receipts: [] }
    }

    const pending = input.receipts.some((receipt) => receipt.status === 'pending')
    const pendingId = this.pendingByDomain.get(input.domain)
    if (pending && pendingId !== undefined) {
      return {
        ok: false,
        code: 'conflict',
        receipts: input.receipts.map((receipt) =>
          receipt.status === 'pending'
            ? { ...receipt, status: 'rejected' as const, code: 'conflict' as const }
            : { ...receipt }
        )
      }
    }

    const createdAtMs = this.now()
    const anySettled = input.receipts.some(
      (receipt) =>
        receipt.status === 'applied' ||
        receipt.status === 'deduplicated'
    )
    const ttl = input.domain === 'memory' ? this.memoryTtlMs : this.domainTtlMs

    const proposal: ProposalRecord = {
      proposalId: input.turnId,
      turnId: input.turnId,
      seq: input.seq,
      scene: input.scene ?? '',
      ...(input.worldId !== undefined ? { worldId: input.worldId } : {}),
      ...(input.heroId !== undefined ? { heroId: input.heroId } : {}),
      domain: input.domain,
      status: pending ? 'pending' : anySettled ? 'applied' : 'rejected',
      createdAtMs,
      expiresAtMs: createdAtMs + ttl,
      receipts: cloneReceipts(input.receipts)
    }

    this.proposals.set(proposal.proposalId, proposal)
    this.turns.set(proposal.turnId, { seq: proposal.seq, proposal })
    this.lastSeq = Math.max(this.lastSeq, proposal.seq)
    if (pending) {
      this.pendingByDomain.set(proposal.domain, proposal.proposalId)
    }

    return {
      ok: true,
      deduplicated: false,
      proposal: cloneProposal(proposal),
      receipts: cloneReceipts(proposal.receipts)
    }
  }

  /** Cached receipts for a turn, including an already-rejected/expired one. */
  getReceipts(turnId: string): DirectorReceipt[] | undefined {
    this.expire()
    const turn = this.turns.get(turnId)
    return turn === undefined ? undefined : cloneReceipts(turn.proposal.receipts)
  }

  getProposal(proposalId: string): ProposalRecord | undefined {
    this.expire()
    const proposal = this.proposals.get(proposalId)
    return proposal === undefined ? undefined : cloneProposal(proposal)
  }

  getPending(domain: ProposalDomain): ProposalRecord | undefined {
    this.expire()
    const proposalId = this.pendingByDomain.get(domain)
    if (proposalId === undefined) {
      return undefined
    }
    const proposal = this.proposals.get(proposalId)
    return proposal === undefined ? undefined : cloneProposal(proposal)
  }

  listPendingDomains(): ProposalDomain[] {
    this.expire()
    return [...this.pendingByDomain.keys()]
  }

  listProposals(): ProposalRecord[] {
    this.expire()
    return [...this.proposals.values()].map(cloneProposal)
  }

  /**
   * Settles one directive receipt. Repeating the same status is a no-op;
   * changing an already settled receipt is a conflict.
   */
  settle(input: SettleProposalInput): SettleProposalResult {
    this.expire()

    const proposal = this.proposals.get(input.proposalId)
    if (proposal === undefined) {
      return { ok: false, code: 'unknown-id' }
    }
    if (proposal.status === 'expired') {
      return { ok: false, code: 'stale-state' }
    }

    const receipt = proposal.receipts.find(
      (candidate) => candidate.directiveId === input.directiveId
    )
    if (receipt === undefined) {
      return { ok: false, code: 'unknown-id' }
    }

    if (receipt.status === input.status) {
      return {
        ok: true,
        proposal: cloneProposal(proposal),
        receipt: { ...receipt }
      }
    }
    if (receipt.status !== 'pending') {
      return { ok: false, code: 'conflict', receipt: { ...receipt } }
    }

    receipt.status = input.status
    if (input.code !== undefined) {
      receipt.code = input.code
    } else {
      delete receipt.code
    }
    if (input.entityId !== undefined) {
      receipt.entityId = input.entityId
    }

    proposal.status = proposalStatusOf(proposal.receipts)
    if (proposal.status !== 'pending') {
      this.clearPending(proposal)
    }

    return {
      ok: true,
      proposal: cloneProposal(proposal),
      receipt: { ...receipt }
    }
  }

  /** Expires pending cards and turns their unresolved receipts into `stale-state`. */
  expire(nowMs: number = this.now()): ProposalRecord[] {
    const expired: ProposalRecord[] = []

    for (const [domain, proposalId] of [...this.pendingByDomain.entries()]) {
      const proposal = this.proposals.get(proposalId)
      if (proposal === undefined) {
        this.pendingByDomain.delete(domain)
        continue
      }
      if (nowMs < proposal.expiresAtMs) {
        continue
      }

      proposal.status = 'expired'
      proposal.receipts = proposal.receipts.map((receipt) =>
        receipt.status === 'pending'
          ? { ...receipt, status: 'rejected' as const, code: 'stale-state' as const }
          : { ...receipt }
      )
      this.pendingByDomain.delete(domain)
      expired.push(cloneProposal(proposal))
    }

    return expired
  }

  /** Test/assembly helper; production creates one store per app lifecycle. */
  reset(): void {
    this.proposals.clear()
    this.turns.clear()
    this.pendingByDomain.clear()
    this.lastSeq = -1
  }

  private clearPending(proposal: ProposalRecord): void {
    if (this.pendingByDomain.get(proposal.domain) === proposal.proposalId) {
      this.pendingByDomain.delete(proposal.domain)
    }
  }
}

function proposalStatusOf(receipts: readonly DirectorReceipt[]): ProposalStatus {
  if (receipts.some((receipt) => receipt.status === 'pending')) {
    return 'pending'
  }
  if (
    receipts.some(
      (receipt) =>
        receipt.status === 'applied' || receipt.status === 'deduplicated'
    )
  ) {
    return 'applied'
  }
  return 'rejected'
}

function cloneReceipt(receipt: DirectorReceipt): DirectorReceipt {
  return { ...receipt }
}

function cloneReceipts(receipts: readonly DirectorReceipt[]): DirectorReceipt[] {
  return receipts.map(cloneReceipt)
}

function cloneProposal(proposal: ProposalRecord): ProposalRecord {
  return {
    ...proposal,
    receipts: cloneReceipts(proposal.receipts)
  }
}
