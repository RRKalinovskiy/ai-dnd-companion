import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import type { DirectorReceipt } from '../../src/main/aiDirector/validator'
import {
  DOMAIN_PROPOSAL_TTL_MS,
  MEMORY_PROPOSAL_TTL_MS,
  ProposalStore
} from '../../src/main/aiDirector/proposalStore'
import {
  V0_DIRECTOR_POLICIES,
  validateDirectorResponse,
  type AiDirectorContext
} from '../../src/main/aiDirector/validator'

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

function context(): AiDirectorContext {
  return {
    turnId: 'turn-000001',
    seq: 0,
    mode: 'exploration',
    party: ['Лиэль'],
    allow: {
      encounterIds: ['goblin-ambush'],
      authoredMerchantIds: ['merchant-mirta'],
      merchantTemplates: [{ id: 'merchant-template-common', tiers: ['common'] }],
      itemIds: ['torch'],
      timerIds: ['timer-sun-disc']
    },
    policy: { ...V0_DIRECTOR_POLICIES },
    state: { combatActive: false, pendingDomains: [] }
  }
}

function pendingReceipt(
  directiveId: string,
  type: DirectorReceipt['type'] = 'encounter.start'
): DirectorReceipt {
  return { directiveId, type, status: 'pending' }
}

function storeAt(clock: { value: number }): ProposalStore {
  return new ProposalStore({ now: () => clock.value })
}

describe('ProposalStore', () => {
  it('uses turnId as proposalId and a 10 minute domain TTL', () => {
    const clock = { value: 1_000_000 }
    const store = storeAt(clock)

    const result = store.register({
      turnId: 'turn-000001',
      seq: 3,
      domain: 'encounter',
      receipts: [pendingReceipt('turn-000001:0')]
    })

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.deduplicated).toBe(false)
    expect(result.proposal.proposalId).toBe('turn-000001')
    expect(result.proposal.turnId).toBe('turn-000001')
    expect(result.proposal.expiresAtMs).toBe(
      clock.value + DOMAIN_PROPOSAL_TTL_MS
    )
    expect(result.receipts).toEqual([pendingReceipt('turn-000001:0')])
    expect(store.getPending('encounter')?.proposalId).toBe('turn-000001')
  })

  it('replays the same turnId idempotently without a second proposal', () => {
    const clock = { value: 0 }
    const store = storeAt(clock)
    const input = {
      turnId: 'turn-000001',
      seq: 0,
      domain: 'encounter' as const,
      receipts: [pendingReceipt('turn-000001:0')]
    }

    const first = store.register(input)
    clock.value += 60_000
    const replay = store.register(input)

    expect(first.ok).toBe(true)
    expect(replay.ok).toBe(true)
    if (!first.ok || !replay.ok) {
      return
    }
    expect(replay.deduplicated).toBe(true)
    expect(replay.receipts).toEqual(first.receipts)
    expect(replay.proposal.expiresAtMs).toBe(first.proposal.expiresAtMs)
    expect(store.listProposals()).toHaveLength(1)
    expect(store.getPending('encounter')?.proposalId).toBe('turn-000001')
  })

  it('allows only one pending proposal per domain', () => {
    const clock = { value: 0 }
    const store = storeAt(clock)

    const first = store.register({
      turnId: 'turn-000001',
      seq: 1,
      domain: 'encounter',
      receipts: [pendingReceipt('turn-000001:0')]
    })
    const second = store.register({
      turnId: 'turn-000002',
      seq: 2,
      domain: 'encounter',
      receipts: [pendingReceipt('turn-000002:0')]
    })
    const otherDomain = store.register({
      turnId: 'turn-000003',
      seq: 3,
      domain: 'trade',
      receipts: [
        { directiveId: 'turn-000003:0', type: 'trade.open', status: 'pending' }
      ]
    })

    expect(first.ok).toBe(true)
    expect(second.ok).toBe(false)
    if (second.ok) {
      return
    }
    expect(second.code).toBe('conflict')
    expect(second.receipts[0]?.status).toBe('rejected')
    expect(second.receipts[0]?.code).toBe('conflict')
    expect(otherDomain.ok).toBe(true)
    expect(store.listPendingDomains().sort()).toEqual(['encounter', 'trade'])
  })

  it('rejects stale seq values and turnId reuse with a different seq', () => {
    const clock = { value: 0 }
    const store = storeAt(clock)

    store.register({
      turnId: 'turn-000005',
      seq: 5,
      domain: 'encounter',
      receipts: [pendingReceipt('turn-000005:0')]
    })

    const stale = store.register({
      turnId: 'turn-000004',
      seq: 4,
      domain: 'trade',
      receipts: [
        { directiveId: 'turn-000004:0', type: 'trade.open', status: 'pending' }
      ]
    })
    const reused = store.register({
      turnId: 'turn-000005',
      seq: 6,
      domain: 'encounter',
      receipts: [pendingReceipt('turn-000005:0')]
    })

    expect(stale.ok).toBe(false)
    expect(stale.ok ? undefined : stale.code).toBe('stale-state')
    expect(reused.ok).toBe(false)
    expect(reused.ok ? undefined : reused.code).toBe('stale-state')
  })

  it('expires a domain card after 10 real minutes and frees the domain', () => {
    const clock = { value: 0 }
    const store = storeAt(clock)
    const input = {
      turnId: 'turn-000001',
      seq: 0,
      domain: 'encounter' as const,
      receipts: [pendingReceipt('turn-000001:0')]
    }

    const registered = store.register(input)
    expect(registered.ok).toBe(true)

    clock.value = DOMAIN_PROPOSAL_TTL_MS - 1
    expect(store.expire()).toEqual([])
    expect(store.getPending('encounter')).toBeDefined()

    clock.value = DOMAIN_PROPOSAL_TTL_MS
    const expired = store.expire()
    expect(expired).toHaveLength(1)
    expect(expired[0]?.status).toBe('expired')
    expect(expired[0]?.receipts[0]?.status).toBe('rejected')
    expect(expired[0]?.receipts[0]?.code).toBe('stale-state')
    expect(store.getPending('encounter')).toBeUndefined()

    const replay = store.register(input)
    expect(replay.ok).toBe(true)
    if (!replay.ok) {
      return
    }
    expect(replay.deduplicated).toBe(true)
    expect(replay.receipts[0]?.code).toBe('stale-state')

    const next = store.register({
      turnId: 'turn-000002',
      seq: 1,
      domain: 'encounter',
      receipts: [pendingReceipt('turn-000002:0')]
    })
    expect(next.ok).toBe(true)
  })

  it('keeps memory proposals for 7 days', () => {
    const clock = { value: 0 }
    const store = storeAt(clock)

    store.register({
      turnId: 'turn-000010',
      seq: 0,
      domain: 'memory',
      receipts: [
        {
          directiveId: 'turn-000010:0',
          type: 'journal.upsert',
          status: 'pending'
        }
      ]
    })

    clock.value = DOMAIN_PROPOSAL_TTL_MS
    expect(store.getPending('memory')).toBeDefined()

    clock.value = MEMORY_PROPOSAL_TTL_MS
    expect(store.expire()).toHaveLength(1)
    expect(store.getPending('memory')).toBeUndefined()
  })

  it('settles receipts idempotently and rejects a conflicting settle', () => {
    const clock = { value: 0 }
    const store = storeAt(clock)

    store.register({
      turnId: 'turn-000001',
      seq: 0,
      domain: 'encounter',
      receipts: [pendingReceipt('turn-000001:0')]
    })

    const applied = store.settle({
      proposalId: 'turn-000001',
      directiveId: 'turn-000001:0',
      status: 'applied',
      entityId: 'goblin-ambush'
    })
    const repeat = store.settle({
      proposalId: 'turn-000001',
      directiveId: 'turn-000001:0',
      status: 'applied'
    })
    const conflicting = store.settle({
      proposalId: 'turn-000001',
      directiveId: 'turn-000001:0',
      status: 'rejected',
      code: 'internal'
    })

    expect(applied.ok).toBe(true)
    expect(repeat.ok).toBe(true)
    if (!repeat.ok) {
      return
    }
    expect(repeat.receipt.status).toBe('applied')
    expect(repeat.receipt.entityId).toBe('goblin-ambush')
    expect(conflicting.ok).toBe(false)
    expect(conflicting.ok ? undefined : conflicting.code).toBe('conflict')
    expect(store.getPending('encounter')).toBeUndefined()
  })

  it('validates directive id shape and turn prefix', () => {
    const clock = { value: 0 }
    const store = storeAt(clock)

    const wrongPrefix = store.register({
      turnId: 'turn-000001',
      seq: 0,
      domain: 'encounter',
      receipts: [pendingReceipt('turn-000002:0')]
    })
    const malformed = store.register({
      turnId: 'turn-000001',
      seq: 0,
      domain: 'encounter',
      receipts: [pendingReceipt('directive-0')]
    })

    expect(wrongPrefix.ok).toBe(false)
    expect(wrongPrefix.ok ? undefined : wrongPrefix.code).toBe('invalid-args')
    expect(malformed.ok).toBe(false)
    expect(malformed.ok ? undefined : malformed.code).toBe('invalid-args')
  })

  it('integrates with the validator and deduplicates a replayed response', () => {
    const clock = { value: 0 }
    const store = storeAt(clock)
    const validated = validateDirectorResponse(VALID_ENVELOPE, context())

    expect(validated.ok).toBe(true)
    if (!validated.ok || validated.proposalDomain === null) {
      return
    }

    const first = store.register({
      turnId: validated.response.turnId,
      seq: validated.response.seq,
      domain: validated.proposalDomain,
      receipts: validated.receipts
    })
    const replay = store.register({
      turnId: validated.response.turnId,
      seq: validated.response.seq,
      domain: validated.proposalDomain,
      receipts: validated.receipts
    })

    expect(first.ok).toBe(true)
    expect(replay.ok).toBe(true)
    if (!first.ok || !replay.ok) {
      return
    }
    expect(first.receipts[0]?.status).toBe('pending')
    expect(replay.deduplicated).toBe(true)
    expect(replay.receipts).toEqual(first.receipts)
    expect(store.listProposals()).toHaveLength(1)

    store.settle({
      proposalId: first.proposal.proposalId,
      directiveId: first.receipts[0]?.directiveId ?? '',
      status: 'applied'
    })
    expect(store.getPending(validated.proposalDomain)).toBeUndefined()
  })
})
