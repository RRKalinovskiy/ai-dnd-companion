import { describe, expect, it, vi } from 'vitest'

import { createInitialSnapshot } from '@content/seed'

import { toDirectorProposalView } from '../../src/main/aiDirector/directorProposalView'
import {
  AiDirectorService,
  type DirectorAction
} from '../../src/main/aiDirector/directorService'
import { ProposalStore } from '../../src/main/aiDirector/proposalStore'

const NARRATION =
  'Мирта откладывает тряпку и поднимает глаза от прилавка. В лавке пахнет воском и дорожной пылью, а на полке позвякивают склянки. Она ждёт, что скажет путник.'

const TRADE_OPEN = {
  type: 'trade.open',
  merchantId: 'merchant-mirta',
  greeting: 'Мирта кивает и приглашает войти в лавку.'
} as const

function envelope(
  turnId: string,
  directives: readonly unknown[] = [],
  seq = 0
): Record<string, unknown> {
  return {
    v: 1,
    turnId,
    seq,
    narration: NARRATION,
    addressed: [],
    suggestions: [],
    directives
  }
}

function harness(raw: unknown, options: { auto?: boolean } = {}) {
  const applyAction = vi.fn(
    async (_action: DirectorAction, _sourceDirectiveId: string) => undefined
  )
  const store = new ProposalStore({ now: () => 0 })
  const service = new AiDirectorService({
    provider: { complete: async () => ({ raw }) },
    actionPort: { applyAction },
    store,
    allow: {
      encounterIds: ['goblin-ambush'],
      authoredMerchantIds: ['merchant-mirta']
    },
    ...(options.auto === true ? { policy: { tradePolicy: 'auto' } } : {})
  })

  return { service, applyAction, store, snapshot: createInitialSnapshot() }
}

describe('AiDirectorService trade.open confirmation', () => {
  it('opens the authored merchant exactly once on confirm and exposes the merchant card', async () => {
    const turn = 'turn-trade-confirm-1'
    const { service, applyAction, snapshot } = harness(envelope(turn, [TRADE_OPEN]))

    const result = await service.handleTurn(
      { playerIntent: 'Захожу в лавку Мирты.', turnId: turn },
      snapshot
    )

    expect(result.proposal?.status).toBe('pending')
    expect(toDirectorProposalView(result.proposal)).toMatchObject({
      kind: 'trade',
      title: 'Мирта',
      merchantId: 'merchant-mirta'
    })
    expect(applyAction).not.toHaveBeenCalled()

    const confirmed = await service.confirmProposal(turn, snapshot)

    expect(confirmed.ok).toBe(true)
    expect(confirmed.applied).toBe(1)
    expect(confirmed.proposal?.status).toBe('applied')
    expect(confirmed.receipts[0]).toMatchObject({
      directiveId: `${turn}:0`,
      type: 'trade.open',
      status: 'applied',
      entityId: 'merchant-mirta'
    })
    expect(applyAction).toHaveBeenCalledTimes(1)
    expect(applyAction).toHaveBeenCalledWith(
      { type: 'trade.open', merchantId: 'merchant-mirta' },
      `${turn}:0`
    )

    const repeated = await service.confirmProposal(turn, snapshot)
    expect(repeated.ok).toBe(true)
    expect(repeated.applied).toBe(0)
    expect(repeated.deduplicated).toBe(true)
    expect(applyAction).toHaveBeenCalledTimes(1)
  })

  it('applies trade.open once under tradePolicy=auto', async () => {
    const turn = 'turn-trade-auto-1'
    const { service, applyAction, snapshot } = harness(envelope(turn, [TRADE_OPEN]), {
      auto: true
    })

    const result = await service.handleTurn(
      { playerIntent: 'Захожу в лавку Мирты.', turnId: turn },
      snapshot
    )

    expect(result.error).toBeUndefined()
    expect(result.proposal?.status).toBe('applied')
    expect(result.receipts[0]?.status).toBe('applied')
    expect(applyAction).toHaveBeenCalledTimes(1)
    expect(applyAction).toHaveBeenCalledWith(
      { type: 'trade.open', merchantId: 'merchant-mirta' },
      `${turn}:0`
    )
  })

  it('declines without opening trade and rejects a stale card after a revision change', async () => {
    const declinedTurn = 'turn-trade-decline-1'
    const declinedHarness = harness(envelope(declinedTurn, [TRADE_OPEN]))
    await declinedHarness.service.handleTurn(
      { playerIntent: 'Захожу в лавку Мирты.', turnId: declinedTurn },
      declinedHarness.snapshot
    )

    const declined = await declinedHarness.service.declineProposal(declinedTurn)
    expect(declined.ok).toBe(true)
    expect(declined.proposal?.status).toBe('rejected')
    expect(declinedHarness.applyAction).not.toHaveBeenCalled()

    const staleTurn = 'turn-trade-stale-1'
    const staleHarness = harness(envelope(staleTurn, [TRADE_OPEN]))
    await staleHarness.service.handleTurn(
      { playerIntent: 'Захожу в лавку Мирты.', turnId: staleTurn },
      staleHarness.snapshot
    )

    const evolved = structuredClone(staleHarness.snapshot)
    evolved.revision += 1
    const stale = await staleHarness.service.confirmProposal(staleTurn, evolved)

    expect(stale.ok).toBe(false)
    expect(stale.error?.code).toBe('stale-state')
    expect(stale.receipts[0]?.code).toBe('stale-state')
    expect(staleHarness.applyAction).not.toHaveBeenCalled()
  })

  it('opens the merchant when a pending trade.open + trade.offer card is confirmed', async () => {
    const turn = 'turn-trade-mixed-1'
    const store = new ProposalStore({ now: () => 0 })
    store.register({
      turnId: turn,
      seq: 0,
      domain: 'trade',
      receipts: [
        {
          directiveId: `${turn}:0`,
          type: 'trade.open',
          status: 'pending',
          entityId: 'merchant-mirta'
        },
        {
          directiveId: `${turn}:1`,
          type: 'trade.offer',
          status: 'pending',
          entityId: 'merchant-mirta'
        }
      ]
    })
    const applyAction = vi.fn(async () => undefined)
    const service = new AiDirectorService({
      provider: { complete: async () => ({ raw: envelope(turn) }) },
      actionPort: { applyAction },
      store
    })

    const confirmed = await service.confirmProposal(turn, createInitialSnapshot())

    expect(confirmed.ok).toBe(true)
    expect(confirmed.applied).toBe(1)
    expect(confirmed.proposal?.status).toBe('applied')
    expect(confirmed.receipts).toEqual([
      {
        directiveId: `${turn}:0`,
        type: 'trade.open',
        status: 'applied',
        entityId: 'merchant-mirta'
      },
      {
        directiveId: `${turn}:1`,
        type: 'trade.offer',
        status: 'rejected',
        code: 'policy-denied',
        entityId: 'merchant-mirta'
      }
    ])
    expect(applyAction).toHaveBeenCalledTimes(1)
    expect(applyAction).toHaveBeenCalledWith(
      { type: 'trade.open', merchantId: 'merchant-mirta' },
      `${turn}:0`
    )
  })

  it('denies a hand-crafted non-authored merchant without calling the host', async () => {
    const turn = 'turn-trade-guard-1'
    const store = new ProposalStore({ now: () => 0 })
    store.register({
      turnId: turn,
      seq: 0,
      domain: 'trade',
      receipts: [
        {
          directiveId: `${turn}:0`,
          type: 'trade.open',
          status: 'pending',
          entityId: 'merchant-fake'
        }
      ]
    })
    const applyAction = vi.fn(async () => undefined)
    const service = new AiDirectorService({
      provider: { complete: async () => ({ raw: envelope(turn) }) },
      actionPort: { applyAction },
      store
    })

    const confirmed = await service.confirmProposal(turn, createInitialSnapshot())

    expect(confirmed.ok).toBe(false)
    expect(confirmed.error?.code).toBe('policy-denied')
    expect(confirmed.receipts[0]).toMatchObject({
      status: 'rejected',
      code: 'policy-denied'
    })
    expect(applyAction).not.toHaveBeenCalled()
  })
})
