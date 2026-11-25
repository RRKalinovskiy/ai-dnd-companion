import type { DirectorProposalView } from '@shared/ai'

import { getEncounter } from '@content/encounters'
import { findMerchant } from '@content/merchants'

import type { ProposalRecord } from './proposalStore'

/**
 * Maps a main-owned proposal record to the safe renderer card projection.
 *
 * Only `encounter`/`trade` cards are confirmable in V0 and only while pending.
 * Receipts, seq, scene, policy and TTL timestamps in milliseconds stay in main.
 */
export function toDirectorProposalView(
  proposal: ProposalRecord | null
): DirectorProposalView | null {
  if (proposal === null || proposal.status !== 'pending') {
    return null
  }
  if (
    proposal.domain !== 'encounter' &&
    proposal.domain !== 'trade' &&
    proposal.domain !== 'successor'
  ) {
    return null
  }

  const pending = proposal.receipts.find((receipt) => receipt.status === 'pending')
  const entityId = pending?.entityId

  if (proposal.domain === 'successor') {
    return {
      proposalId: proposal.proposalId,
      kind: 'successor',
      title: 'Наследник',
      action: { type: 'successor' },
      expiresAt: new Date(proposal.expiresAtMs).toISOString()
    }
  }

  if (proposal.domain === 'encounter') {
    const encounter = entityId === undefined ? undefined : getEncounter(entityId)
    if (entityId === undefined || encounter === undefined) {
      return null
    }

    return {
      proposalId: proposal.proposalId,
      kind: 'encounter',
      title: encounter.name,
      encounterId: entityId,
      expiresAt: new Date(proposal.expiresAtMs).toISOString()
    }
  }

  const merchant = entityId === undefined ? undefined : findMerchant(entityId)
  return {
    proposalId: proposal.proposalId,
    kind: 'trade',
    title: merchant?.name ?? 'Торговец',
    ...(entityId !== undefined ? { merchantId: entityId } : {}),
    expiresAt: new Date(proposal.expiresAtMs).toISOString()
  }
}
