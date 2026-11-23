import type { TurnId } from '@shared/director'

import type { ProposalRecord } from './proposalStore'
import type { DirectorValidationSuccess } from './validator'

/**
 * Pure companion proposal projection (Phase 7 W5.1).
 *
 * The validator accepts `companion.add` only as a confirm card. This module
 * turns an accepted validation into the small main-owned card payload and
 * decides whether a confirm may call `CompanyService` at all. It never writes
 * storage and never builds a sheet; `W5.2` owns the actual apply.
 */

export interface CompanionAddProposal {
  /** Stable per response: always the validated `turnId` (freeze §2.5). */
  proposalId: TurnId
  directiveId: string
  templateId: string
  npcId?: string
  reason: string
}

export function companionAddProposalOf(
  validation: DirectorValidationSuccess
): CompanionAddProposal | null {
  const accepted = validation.directives.find(
    (entry) => entry.directive.type === 'companion.add'
  )
  if (
    accepted === undefined ||
    accepted.directive.type !== 'companion.add' ||
    accepted.decision !== 'confirm'
  ) {
    return null
  }

  return {
    proposalId: validation.proposalId,
    directiveId: accepted.directiveId,
    templateId: accepted.directive.templateId,
    ...(accepted.directive.npcId !== undefined
      ? { npcId: accepted.directive.npcId }
      : {}),
    reason: accepted.directive.reason
  }
}

export type CompanionProposalDecision = 'confirm' | 'decline'

export type CompanionProposalResolution =
  | {
      apply: true
      proposalId: string
      directiveId: string
      templateId: string
    }
  | {
      apply: false
      proposalId: string
      reason: 'declined' | 'already-resolved' | 'not-companion'
    }

/**
 * Confirm/decline gate over a `ProposalStore` record.
 *
 * - `apply: true` is possible only while the companion receipt is pending, so
 *   a repeated confirm cannot call `CompanyService` twice for one proposalId;
 * - decline never yields `apply`, and a repeat decline is `already-resolved`
 *   (a no-op);
 * - the caller settles the proposal after the apply (`status: 'applied'`) and
 *   on decline (`status: 'rejected'`).
 */
export function resolveCompanionProposal(
  proposal: Pick<ProposalRecord, 'proposalId' | 'status' | 'receipts'>,
  decision: CompanionProposalDecision
): CompanionProposalResolution {
  const receipt = proposal.receipts.find(
    (candidate) => candidate.type === 'companion.add'
  )
  if (receipt === undefined || receipt.entityId === undefined) {
    return {
      apply: false,
      proposalId: proposal.proposalId,
      reason: 'not-companion'
    }
  }
  if (proposal.status !== 'pending' || receipt.status !== 'pending') {
    return {
      apply: false,
      proposalId: proposal.proposalId,
      reason: 'already-resolved'
    }
  }
  if (decision === 'decline') {
    return {
      apply: false,
      proposalId: proposal.proposalId,
      reason: 'declined'
    }
  }

  return {
    apply: true,
    proposalId: proposal.proposalId,
    directiveId: receipt.directiveId,
    templateId: receipt.entityId
  }
}
