import { describe, expect, it, vi } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type {
  AiConnectionTest,
  AiNarrationRequest,
  AiNarrationResponse,
  AiSettings,
  DirectorTurnRequest,
  GameIntent,
  GameSnapshot
} from '@shared/contracts'
import { IpcChannels, type IpcChannel } from '@shared/ipc'

import {
  AiDirectorService,
  DirectorProviderError,
  type DirectorProviderOutput,
  type DirectorTurnResult
} from '../../src/main/aiDirector/directorService'
import { toAiNarrationResponse } from '../../src/main/aiDirector/directorIpcAdapter'
import type { DirectorTurnContext } from '../../src/main/aiDirector/directorTurnContext'
import {
  ProposalStore,
  DOMAIN_PROPOSAL_TTL_MS
} from '../../src/main/aiDirector/proposalStore'
import {
  V0_DIRECTOR_POLICIES,
  type DirectorAllowlist,
  type DirectorPolicies
} from '../../src/main/aiDirector/validator'
import {
  registerIpcHandlers,
  type AiService,
  type GameService,
  type IpcRegistrar,
  type SettingsService
} from '../../src/main/ipc'

const NARRATION =
  'Дорога уходит в сумерки, и впереди слышен хриплый смех. Гоблины выбираются из-за камней, перекрывая путь каравану. Вожак поднимает ржавый клинок и указывает на повозку.'

const ENCOUNTER_DIRECTIVE = {
  type: 'encounter.start',
  encounterId: 'goblin-ambush',
  reason: 'Гоблины перекрыли дорогу',
  scale: 'standard'
} as const

const JOURNAL_DIRECTIVE = {
  type: 'journal.upsert',
  stableKey: 'journal:olhovy-brod:ambush',
  op: 'create',
  title: 'Засада на дороге',
  body: 'Гоблины напали на караван.',
  tags: [],
  importance: 2
} as const

const NOTIFICATION_DIRECTIVE = {
  type: 'notification.push',
  title: 'Караван прибыл',
  body: 'На дороге показался караван.',
  delayMinutes: 30,
  importance: 'normal',
  dedupeKey: 'caravan-arrived'
} as const

const DESTRUCTIVE_DIRECTIVE = {
  type: 'inventory.break',
  itemId: 'torch',
  severity: 'broken',
  reason: 'Факел сломан',
  idempotencyKey: 'break-torch-1'
} as const

const PRICE_ADJUST_DIRECTIVE = {
  type: 'trade.priceAdjust',
  merchantId: 'merchant-mirta',
  priceMultiplier: 0.95,
  reason: 'Мирта уступает постоянному покупателю',
  idempotencyKey: 'price-mirta-1',
  expiresInMinutes: 60
} as const

interface HarnessOptions {
  raw?: unknown
  providerError?: Error
  policy?: Partial<DirectorPolicies>
  allow?: Partial<DirectorAllowlist>
  store?: ProposalStore
  snapshot?: GameSnapshot
}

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

function harness(options: HarnessOptions = {}) {
  const snapshot = options.snapshot ?? createInitialSnapshot()
  const complete = vi.fn(async () => {
    if (options.providerError !== undefined) {
      throw options.providerError
    }
    return { raw: options.raw !== undefined ? options.raw : envelope('turn-default') }
  })
  const applyAction = vi.fn(async () => undefined)
  const store = options.store ?? new ProposalStore({ now: () => 0 })
  const service = new AiDirectorService({
    provider: { complete },
    actionPort: { applyAction },
    store,
    allow: { encounterIds: ['goblin-ambush'], ...options.allow },
    ...(options.policy !== undefined ? { policy: options.policy } : {})
  })

  return { service, complete, applyAction, store, snapshot }
}

describe('AiDirectorService encounter flow', () => {
  it('creates a pending card on confirm and never starts combat', async () => {
    const turn = 'turn-confirm-1'
    const { service, applyAction, store, snapshot } = harness({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE])
    })
    const before = structuredClone(snapshot)

    const result = await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    expect(result.error).toBeUndefined()
    expect(result.receipts).toEqual([
      {
        directiveId: `${turn}:0`,
        type: 'encounter.start',
        status: 'pending',
        entityId: 'goblin-ambush'
      }
    ])
    expect(result.proposal?.status).toBe('pending')
    expect(store.getPending('encounter')?.proposalId).toBe(turn)
    expect(applyAction).not.toHaveBeenCalled()
    expect(snapshot).toEqual(before)
  })

  it('applies exactly one encounter start for combatPolicy auto', async () => {
    const turn = 'turn-auto-1'
    const { service, applyAction, store, snapshot } = harness({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE]),
      policy: { combatPolicy: 'auto' }
    })
    const before = structuredClone(snapshot)

    const result = await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    expect(applyAction).toHaveBeenCalledTimes(1)
    expect(applyAction).toHaveBeenCalledWith(
      { type: 'encounter.start', encounterId: 'goblin-ambush' },
      `${turn}:0`
    )
    expect(result.receipts).toEqual([
      {
        directiveId: `${turn}:0`,
        type: 'encounter.start',
        status: 'applied',
        entityId: 'goblin-ambush'
      }
    ])
    expect(result.proposal?.status).toBe('applied')
    expect(result.error).toBeUndefined()
    expect(store.getPending('encounter')).toBeUndefined()
    expect(snapshot).toEqual(before)
  })

  it('passes trusted policy and allow overrides into the prompt and validator context', async () => {
    const turn = 'turn-overrides-1'
    const contexts: DirectorTurnContext[] = []
    const service = new AiDirectorService({
      provider: {
        complete: async (context) => {
          contexts.push(context)
          return { raw: envelope(turn, [ENCOUNTER_DIRECTIVE]) }
        }
      },
      actionPort: { applyAction: async () => undefined },
      store: new ProposalStore({ now: () => 0 }),
      policy: { combatPolicy: 'auto' },
      allow: { encounterIds: ['goblin-ambush'] }
    })
    const snapshot = createInitialSnapshot()

    await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    const context = contexts[0]
    expect(context?.policy.combatPolicy).toBe('auto')
    expect(context?.userContext.policy.combatPolicy).toBe('auto')
    expect(context?.allow.encounterIds).toEqual(['goblin-ambush'])
    expect(context?.userContext.allow.encounterIds).toEqual(['goblin-ambush'])
  })

  it('applies a confirmed encounter exactly once after confirmProposal', async () => {
    const turn = 'turn-confirm-2'
    const { service, applyAction, snapshot } = harness({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE])
    })

    const result = await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )
    expect(result.proposal?.status).toBe('pending')

    const confirmed = await service.confirmProposal(turn)
    expect(confirmed.ok).toBe(true)
    expect(confirmed.applied).toBe(1)
    expect(confirmed.receipts[0]?.status).toBe('applied')
    expect(confirmed.proposal?.status).toBe('applied')
    expect(applyAction).toHaveBeenCalledTimes(1)

    const repeated = await service.confirmProposal(turn)
    expect(repeated.ok).toBe(true)
    expect(repeated.applied).toBe(0)
    expect(repeated.deduplicated).toBe(true)
    expect(applyAction).toHaveBeenCalledTimes(1)
  })

  it('shares one confirmation operation for concurrent confirm calls', async () => {
    const turn = 'turn-confirm-concurrent-1'
    const { service, applyAction, snapshot } = harness({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE])
    })

    await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    const [first, second] = await Promise.all([
      service.confirmProposal(turn),
      service.confirmProposal(turn)
    ])

    expect(first.applied).toBe(1)
    expect(second.applied).toBe(1)
    expect(first.receipts[0]?.status).toBe('applied')
    expect(second.receipts[0]?.status).toBe('applied')
    expect(applyAction).toHaveBeenCalledTimes(1)
  })

  it('denies combatPolicy disabled without a callback or pending card', async () => {
    const turn = 'turn-disabled-1'
    const { service, applyAction, store, snapshot } = harness({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE]),
      policy: { combatPolicy: 'disabled' }
    })

    const result = await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    expect(applyAction).not.toHaveBeenCalled()
    expect(result.receipts).toEqual([
      {
        directiveId: `${turn}:0`,
        type: 'encounter.start',
        status: 'rejected',
        code: 'policy-denied',
        entityId: 'goblin-ambush'
      }
    ])
    expect(result.proposal?.status).toBe('rejected')
    expect(store.getPending('encounter')).toBeUndefined()
    expect(result.narration).toBe(NARRATION)
  })

  it('rejects an unknown encounter id with no combat', async () => {
    const turn = 'turn-unknown-1'
    const { service, applyAction, snapshot } = harness({
      raw: envelope(turn, [
        { ...ENCOUNTER_DIRECTIVE, encounterId: 'not-in-allowlist' }
      ])
    })

    const result = await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    expect(applyAction).not.toHaveBeenCalled()
    expect(result.receipts[0]).toMatchObject({
      directiveId: `${turn}:0`,
      status: 'rejected',
      code: 'unknown-id',
      entityId: 'not-in-allowlist'
    })
  })
})

describe('AiDirectorService provider and validation failures', () => {
  it('returns a provider error and zero combats when AI is offline', async () => {
    const turn = 'turn-offline-1'
    const { service, applyAction, store, snapshot } = harness({
      providerError: new DirectorProviderError('provider-unavailable')
    })

    const result = await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    expect(result.error?.code).toBe('provider-unavailable')
    expect(result.receipts).toEqual([])
    expect(result.proposal).toBeNull()
    expect(result.narration).toBe('')
    expect(applyAction).not.toHaveBeenCalled()
    expect(store.listProposals()).toEqual([])
  })

  it('keeps safe narration but applies nothing for an invalid envelope', async () => {
    const turn = 'turn-invalid-1'
    const { service, applyAction, snapshot } = harness({
      raw: { ...envelope(turn, [ENCOUNTER_DIRECTIVE]), extra: true }
    })

    const result = await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    expect(result.error?.code).toBe('invalid-schema')
    expect(result.narration).toBe(NARRATION)
    expect(result.receipts).toEqual([])
    expect(applyAction).not.toHaveBeenCalled()
  })

  it('returns stale-state when provider seq differs from the host revision', async () => {
    const turn = 'turn-stale-1'
    const { service, applyAction, store, snapshot } = harness({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE], 7),
      policy: { combatPolicy: 'auto' }
    })

    const result = await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    expect(result.error?.code).toBe('stale-state')
    expect(result.receipts).toEqual([])
    expect(result.narration).toBe('')
    expect(applyAction).not.toHaveBeenCalled()
    expect(store.listProposals()).toEqual([])
  })

  it('rejects a non-object director envelope with invalid-schema', async () => {
    const turn = 'turn-provider-invalid-1'
    const { service, applyAction, snapshot } = harness({
      raw: null
    })

    const result = await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    expect(result.error?.code).toBe('invalid-schema')
    expect(result.receipts).toEqual([])
    expect(applyAction).not.toHaveBeenCalled()
  })

  it('maps a malformed provider port result to provider-invalid', async () => {
    const snapshot = createInitialSnapshot()
    const applyAction = vi.fn(async () => undefined)
    const service = new AiDirectorService({
      provider: {
        complete: async () => null as unknown as DirectorProviderOutput
      },
      actionPort: { applyAction },
      store: new ProposalStore({ now: () => 0 })
    })

    const result = await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: 'turn-port-invalid-1' },
      snapshot
    )

    expect(result.error?.code).toBe('provider-invalid')
    expect(result.receipts).toEqual([])
    expect(result.narration).toBe('')
    expect(applyAction).not.toHaveBeenCalled()
  })
})

describe('AiDirectorService idempotency and stale state', () => {
  it('replays the same turn without a second provider call or callback', async () => {
    const turn = 'turn-duplicate-1'
    const { service, complete, applyAction, snapshot } = harness({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE]),
      policy: { combatPolicy: 'auto' }
    })

    const first = await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )
    const replay = await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    expect(first.deduplicated).toBe(false)
    expect(replay.deduplicated).toBe(true)
    expect(replay.receipts).toEqual(first.receipts)
    expect(complete).toHaveBeenCalledTimes(1)
    expect(applyAction).toHaveBeenCalledTimes(1)
  })

  it('uses ProposalStore as the idempotency authority across service instances', async () => {
    const turn = 'turn-duplicate-2'
    const store = new ProposalStore({ now: () => 0 })
    const first = harness({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE]),
      policy: { combatPolicy: 'auto' },
      store
    })
    const secondComplete = vi.fn(async () => ({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE])
    }))
    const secondApply = vi.fn(async () => undefined)
    const secondService = new AiDirectorService({
      provider: { complete: secondComplete },
      actionPort: { applyAction: secondApply },
      store,
      allow: { encounterIds: ['goblin-ambush'] },
      policy: { combatPolicy: 'auto' }
    })

    const firstResult = await first.service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      first.snapshot
    )
    const replay = await secondService.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      first.snapshot
    )

    expect(firstResult.proposal?.status).toBe('applied')
    expect(replay.deduplicated).toBe(true)
    expect(replay.receipts[0]?.status).toBe('applied')
    expect(secondApply).not.toHaveBeenCalled()
    expect(store.listProposals()).toHaveLength(1)
  })

  it('marks a reused turnId with a new revision as stale-state', async () => {
    const turn = 'turn-duplicate-3'
    const { service, complete, applyAction, snapshot } = harness({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE]),
      policy: { combatPolicy: 'auto' }
    })

    await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    const evolved = structuredClone(snapshot)
    evolved.revision = 1
    const stale = await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      evolved
    )

    expect(stale.error?.code).toBe('stale-state')
    expect(stale.receipts).toEqual([])
    expect(complete).toHaveBeenCalledTimes(1)
    expect(applyAction).toHaveBeenCalledTimes(1)
  })

  it('rejects a new turn whose seq is behind ProposalStore lastSeq', async () => {
    const store = new ProposalStore({ now: () => 0 })
    const firstSnapshot = createInitialSnapshot()
    firstSnapshot.revision = 5
    const first = harness({
      raw: envelope('turn-seq-5', [ENCOUNTER_DIRECTIVE], 5),
      policy: { combatPolicy: 'auto' },
      store,
      snapshot: firstSnapshot
    })
    await first.service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: 'turn-seq-5' },
      firstSnapshot
    )

    const staleSnapshot = createInitialSnapshot()
    staleSnapshot.revision = 4
    const secondComplete = vi.fn(async () => ({
      raw: envelope('turn-seq-4', [ENCOUNTER_DIRECTIVE], 4)
    }))
    const secondApply = vi.fn(async () => undefined)
    const secondService = new AiDirectorService({
      provider: { complete: secondComplete },
      actionPort: { applyAction: secondApply },
      store,
      allow: { encounterIds: ['goblin-ambush'] },
      policy: { combatPolicy: 'auto' }
    })

    const stale = await secondService.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: 'turn-seq-4' },
      staleSnapshot
    )

    expect(stale.error?.code).toBe('stale-state')
    expect(secondApply).not.toHaveBeenCalled()
  })

  it('returns cached narration for a no-directive turn and replays as no-op', async () => {
    const turn = 'turn-empty-1'
    const { service, complete, snapshot } = harness({
      raw: envelope(turn, [])
    })

    const first = await service.handleTurn(
      { playerIntent: 'Оглядываюсь.', turnId: turn },
      snapshot
    )
    const replay = await service.handleTurn(
      { playerIntent: 'Оглядываюсь.', turnId: turn },
      snapshot
    )

    expect(first.receipts).toEqual([])
    expect(first.proposal).toBeNull()
    expect(replay.deduplicated).toBe(true)
    expect(replay.narration).toBe(first.narration)
    expect(complete).toHaveBeenCalledTimes(1)
  })

  it('reflects card TTL on a cached replay without starting combat', async () => {
    const clock = { value: 0 }
    const turn = 'turn-cache-ttl-1'
    const store = new ProposalStore({ now: () => clock.value })
    const { service, complete, applyAction, snapshot } = harness({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE]),
      store
    })

    await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    clock.value = DOMAIN_PROPOSAL_TTL_MS
    const replay = await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    expect(replay.proposal?.status).toBe('expired')
    expect(replay.receipts[0]?.status).toBe('rejected')
    expect(replay.receipts[0]?.code).toBe('stale-state')
    expect(complete).toHaveBeenCalledTimes(1)
    expect(applyAction).not.toHaveBeenCalled()
  })
})

describe('AiDirectorService V0 policy denials', () => {
  it('denies memory, notification, priceAdjust and destructive batches without mutation', async () => {
    const cases = [
      { name: 'journal', directive: JOURNAL_DIRECTIVE },
      { name: 'notification', directive: NOTIFICATION_DIRECTIVE },
      { name: 'destructive', directive: DESTRUCTIVE_DIRECTIVE },
      { name: 'price-adjust', directive: PRICE_ADJUST_DIRECTIVE }
    ] as const

    for (const [index, testCase] of cases.entries()) {
      const turn = `turn-denied-${index}`
      const { service, applyAction, store, snapshot } = harness({
        raw: envelope(turn, [testCase.directive])
      })
      const before = structuredClone(snapshot)

      const result = await service.handleTurn(
        { playerIntent: 'Продолжаю сцену.', turnId: turn },
        snapshot
      )

      expect(result.receipts, testCase.name).toEqual([
        expect.objectContaining({
          directiveId: `${turn}:0`,
          status: 'rejected',
          code: 'policy-denied'
        })
      ])
      expect(result.proposal?.status, testCase.name).toBe('rejected')
      expect(store.getPending('memory')).toBeUndefined()
      expect(store.getPending('notification')).toBeUndefined()
      expect(store.getPending('destructive')).toBeUndefined()
      expect(store.getPending('trade')).toBeUndefined()
      expect(applyAction).not.toHaveBeenCalled()
      expect(snapshot, testCase.name).toEqual(before)
    }
  })

  it('keeps V0 defaults when the service is constructed without policy overrides', async () => {
    const turn = 'turn-v0-default-1'
    const { service, snapshot } = harness({
      raw: envelope(turn, [JOURNAL_DIRECTIVE])
    })

    const result = await service.handleTurn(
      { playerIntent: 'Записываю в журнал.', turnId: turn },
      snapshot
    )

    expect(result.receipts[0]?.code).toBe('policy-denied')
    expect(result.error).toBeUndefined()
    expect(result.narration).toBe(NARRATION)
    expect(V0_DIRECTOR_POLICIES.memoryPolicy).toBe('disabled')
  })

  it('does not mutate memory even if the validator is configured with auto memory', async () => {
    const turn = 'turn-memory-guard-1'
    const { service, applyAction, snapshot } = harness({
      raw: envelope(turn, [JOURNAL_DIRECTIVE]),
      policy: { memoryPolicy: 'auto' }
    })
    const before = structuredClone(snapshot)

    const result = await service.handleTurn(
      { playerIntent: 'Записываю в журнал.', turnId: turn },
      snapshot
    )

    expect(result.receipts[0]?.code).toBe('policy-denied')
    expect(result.error?.code).toBe('policy-denied')
    expect(applyAction).not.toHaveBeenCalled()
    expect(snapshot).toEqual(before)
  })
})

describe('AiDirectorService confirmation edge cases', () => {
  it('rejects a confirmation after the snapshot revision changed', async () => {
    const turn = 'turn-confirm-stale-revision'
    const { service, applyAction, snapshot } = harness({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE])
    })

    const result = await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )
    expect(result.proposal?.scene).toBe(`scene:${snapshot.world.setting.region}`)

    const evolved = structuredClone(snapshot)
    evolved.revision += 1

    const confirmed = await service.confirmProposal(turn, evolved)

    expect(confirmed.ok).toBe(false)
    expect(confirmed.error?.code).toBe('stale-state')
    expect(confirmed.applied).toBe(0)
    expect(confirmed.proposal?.status).toBe('rejected')
    expect(confirmed.receipts[0]?.code).toBe('stale-state')
    expect(applyAction).not.toHaveBeenCalled()

    const repeated = await service.confirmProposal(turn, evolved)
    expect(repeated.ok).toBe(true)
    expect(repeated.applied).toBe(0)
    expect(applyAction).not.toHaveBeenCalled()
  })

  it('rejects a confirmation when the scene changed at the same revision', async () => {
    const turn = 'turn-confirm-stale-scene'
    const { service, applyAction, snapshot } = harness({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE])
    })

    await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    const evolved = structuredClone(snapshot)
    evolved.world.setting.region = 'Совсем другая сцена'

    const confirmed = await service.confirmProposal(turn, evolved)

    expect(confirmed.ok).toBe(false)
    expect(confirmed.error?.code).toBe('stale-state')
    expect(applyAction).not.toHaveBeenCalled()
  })

  it('rejects a confirmation when an active combat already exists', async () => {
    const turn = 'turn-confirm-combat-guard'
    const { service, applyAction, snapshot } = harness({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE])
    })

    await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    const evolved = structuredClone(snapshot)
    evolved.combat = {
      id: 'combat-manual',
      encounterId: 'goblin-ambush',
      round: 1,
      turnIndex: 0,
      status: 'active',
      combatants: [],
      log: []
    } as unknown as NonNullable<GameSnapshot['combat']>

    const confirmed = await service.confirmProposal(turn, evolved)

    expect(confirmed.ok).toBe(false)
    expect(confirmed.error?.code).toBe('stale-state')
    expect(confirmed.applied).toBe(0)
    expect(applyAction).not.toHaveBeenCalled()
  })

  it('declines a pending card without starting combat', async () => {
    const turn = 'turn-decline-1'
    const { service, applyAction, store, snapshot } = harness({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE])
    })

    await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    const declined = await service.declineProposal(turn)

    expect(declined.ok).toBe(true)
    expect(declined.applied).toBe(0)
    expect(declined.proposal?.status).toBe('rejected')
    expect(declined.receipts[0]?.status).toBe('rejected')
    expect(declined.receipts[0]?.code).toBe('policy-denied')
    expect(store.getPending('encounter')).toBeUndefined()
    expect(applyAction).not.toHaveBeenCalled()
  })

  it('rejects a confirmation after the domain TTL and never applies combat', async () => {
    const clock = { value: 0 }
    const turn = 'turn-confirm-expired-1'
    const store = new ProposalStore({ now: () => clock.value })
    const { service, applyAction, snapshot } = harness({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE]),
      store
    })

    await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )

    clock.value = DOMAIN_PROPOSAL_TTL_MS
    const confirmed = await service.confirmProposal(turn)

    expect(confirmed.ok).toBe(false)
    expect(confirmed.error?.code).toBe('stale-state')
    expect(confirmed.applied).toBe(0)
    expect(applyAction).not.toHaveBeenCalled()
  })

  it('rejects an unknown proposal, and settles callback failure as internal', async () => {
    const turn = 'turn-confirm-failure-1'
    const { service, applyAction, snapshot } = harness({
      raw: envelope(turn, [ENCOUNTER_DIRECTIVE])
    })
    const unknown = await service.confirmProposal('turn-does-not-exist')
    expect(unknown.ok).toBe(false)
    expect(unknown.error?.code).toBe('unknown-id')

    await service.handleTurn(
      { playerIntent: 'Иду по дороге.', turnId: turn },
      snapshot
    )
    applyAction.mockRejectedValueOnce(new Error('combat port failed'))

    const failed = await service.confirmProposal(turn)
    expect(failed.ok).toBe(false)
    expect(failed.error?.code).toBe('internal')
    expect(failed.receipts[0]?.status).toBe('rejected')
    expect(failed.receipts[0]?.code).toBe('internal')
    expect(applyAction).toHaveBeenCalledTimes(1)
  })
})

describe('director IPC adapter', () => {
  const SETTINGS: AiSettings = {
    providerId: 'test',
    baseUrl: 'https://example.com/v1',
    model: 'test-model',
    headers: {},
    temperature: 0.7,
    maxTokens: 100,
    budgetUsd: 1
  }
  const CONNECTION: AiConnectionTest = { ok: true, message: 'ok' }

  function result(overrides: Partial<DirectorTurnResult> = {}): DirectorTurnResult {
    return {
      turnId: 'turn-ipc-1',
      seq: 0,
      narration: NARRATION,
      addressed: ['Лиэль'],
      suggestions: ['Осмотреться'],
      receipts: [],
      proposal: null,
      deduplicated: false,
      ...overrides
    }
  }

  function ipcHarness(serviceResult: DirectorTurnResult) {
    const handlers = new Map<
      IpcChannel,
      (event: unknown, ...args: unknown[]) => Promise<unknown>
    >()
    const snapshot = createInitialSnapshot()
    const narrate = vi.fn(
      async (_request: AiNarrationRequest): Promise<AiNarrationResponse> => ({
        narration: 'legacy path',
        addressed: [],
        suggestions: []
      })
    )
    const handleTurn = vi.fn(
      async (_request: DirectorTurnRequest, _snapshot: GameSnapshot) => serviceResult
    )

    const gameService: GameService = {
      getSnapshot: async () => structuredClone(snapshot),
      dispatch: async (_intent: GameIntent) => {
        throw new Error('dispatch is not expected in this test')
      }
    }
    const settingsService: SettingsService = {
      getSettings: async () => SETTINGS,
      saveSettings: async () => SETTINGS,
      hasApiKey: async () => true,
      setApiKey: async () => undefined,
      importOpenCodeKey: async () => undefined
    }
    const aiService: AiService = {
      testConnection: async () => CONNECTION,
      narrate
    }
    const ipc = {
      handle(channel: IpcChannel, listener: (event: unknown, ...args: unknown[]) => Promise<unknown>) {
        handlers.set(channel, listener)
      }
    } as unknown as IpcRegistrar

    registerIpcHandlers({
      ipc,
      gameService,
      settingsService,
      aiService,
      directorService: { handleTurn },
      getVersion: () => 'test'
    })

    return {
      handleTurn,
      narrate,
      call: async (payload: unknown) => {
        const handler = handlers.get(IpcChannels.aiDirectorTurn)
        if (handler === undefined) {
          throw new Error('director handler is not registered')
        }
        return handler(undefined, payload)
      }
    }
  }

  it('routes ai:director-turn through AiDirectorService and keeps the renderer response', async () => {
    const harness = ipcHarness(result())

    const response = await harness.call({ playerIntent: '  Иду по дороге.  ' })

    expect(response).toEqual({
      narration: NARRATION,
      addressed: ['Лиэль'],
      suggestions: ['Осмотреться'],
      proposal: null
    })
    expect(harness.handleTurn).toHaveBeenCalledTimes(1)
    expect(harness.narrate).not.toHaveBeenCalled()
    expect(harness.handleTurn.mock.calls[0]?.[0]).toEqual({
      playerIntent: 'Иду по дороге.'
    })
  })

  it('rejects renderer-owned context before the director service is called', async () => {
    const harness = ipcHarness(result())

    await expect(
      harness.call({
        playerIntent: 'Иду по дороге.',
        policy: { combatPolicy: 'auto' }
      })
    ).rejects.toThrow(/Некорректные данные/)
    expect(harness.handleTurn).not.toHaveBeenCalled()
  })

  it('surfaces a safe provider error when the service has no narration', async () => {
    const harness = ipcHarness(
      result({
        narration: '',
        addressed: [],
        suggestions: [],
        error: { code: 'provider-unavailable', message: 'AI-провайдер недоступен.' }
      })
    )

    await expect(harness.call({ playerIntent: 'Иду по дороге.' })).rejects.toThrow(
      'AI-провайдер недоступен.'
    )
  })

  it('maps an empty narration without an error to a safe route error', () => {
    expect(() => toAiNarrationResponse(result({ narration: '   ' }))).toThrow(
      'AI-мастер не вернул текст сцены.'
    )
  })
})
