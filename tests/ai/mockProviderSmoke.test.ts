import { afterEach, describe, expect, it, vi } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import { createStorage, type Storage } from '@storage/index'

import {
  createDirectorService,
  type AiService,
  createGameService
} from '../../src/main/services'
import {
  createMockAiService,
  type MockDirectorFailure,
  type MockDirectorScenario
} from '../mocks/aiProvider'

/**
 * Deterministic V0 smoke for the AI-only happy path and the two safe failure
 * modes (V0 plan 10.2, S1/S2/S5).
 *
 * The mock never touches the network. A stubbed `fetch` throws if any code
 * path tries to leave the process, so an accidental real provider call is a
 * failed test rather than a silent network request.
 */

let openStorage: Storage | null = null

function storage(): Storage {
  openStorage = createStorage(':memory:')
  return openStorage
}

afterEach(() => {
  openStorage?.close()
  openStorage = null
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function installNetworkGuard(): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(() => {
    throw new Error('network must not be used by the deterministic mock AI smoke')
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function setup(options: {
  scenario?: MockDirectorScenario
  failure?: MockDirectorFailure
}): {
  db: Storage
  initial: ReturnType<typeof createInitialSnapshot>
  game: ReturnType<typeof createGameService>
  director: ReturnType<typeof createDirectorService>
} {
  const db = storage()
  const initial = createInitialSnapshot()
  const game = createGameService({
    storage: db,
    initialSnapshot: initial,
    rng: () => 0.5
  })
  const ai = createMockAiService(options) as unknown as AiService
  const director = createDirectorService(ai, game)

  return { db, initial, game, director }
}

function eventTypes(db: Storage, sessionId: string): string[] {
  return db.events.list(sessionId, 0).map((event) => event.type)
}

describe('deterministic mock AI smoke', () => {
  it('offline AI starts zero combats and zero trades with a provider error', async () => {
    const fetchMock = installNetworkGuard()
    const { db, initial, game, director } = setup({
      scenario: 'encounter',
      failure: 'offline'
    })

    const turn = await director.handleTurn(
      { playerIntent: 'Иду по дороге.' },
      await game.getSnapshot()
    )

    expect(turn.error?.code).toBe('provider-unavailable')
    expect(turn.proposal).toBeNull()
    expect(turn.receipts).toEqual([])

    const snapshot = await game.getSnapshot()
    expect(snapshot.combat).toBeNull()
    expect(snapshot.trade).toBeNull()
    expect(snapshot.revision).toBe(0)
    expect(eventTypes(db, initial.sessionId)).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('malformed provider output applies no directives and leaves the save untouched', async () => {
    const fetchMock = installNetworkGuard()
    const { db, initial, game, director } = setup({
      scenario: 'encounter',
      failure: 'invalid-json'
    })

    const turn = await director.handleTurn(
      { playerIntent: 'Иду по дороге.' },
      await game.getSnapshot()
    )

    expect(turn.error?.code).toBe('invalid-json')
    expect(turn.proposal).toBeNull()
    expect((await game.getSnapshot()).combat).toBeNull()
    expect(eventTypes(db, initial.sessionId)).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('valid encounter.start waits for confirm, then creates exactly one setup combat', async () => {
    const fetchMock = installNetworkGuard()
    const { db, initial, game, director } = setup({ scenario: 'encounter' })

    const turn = await director.handleTurn(
      { playerIntent: 'Иду по дороге.' },
      await game.getSnapshot()
    )

    expect(turn.error).toBeUndefined()
    expect(turn.proposal?.status).toBe('pending')
    expect(turn.receipts[0]).toMatchObject({
      type: 'encounter.start',
      status: 'pending',
      entityId: 'goblin-ambush'
    })
    expect((await game.getSnapshot()).combat).toBeNull()

    const confirmed = await director.confirmProposal(
      turn.turnId,
      await game.getSnapshot()
    )

    expect(confirmed.ok).toBe(true)
    expect(confirmed.applied).toBe(1)
    expect(confirmed.proposal?.status).toBe('applied')

    const started = await game.getSnapshot()
    expect(started.revision).toBe(1)
    expect(started.combat?.status).toBe('setup')
    expect(started.combat?.encounterId).toBe('goblin-ambush')
    expect(eventTypes(db, initial.sessionId)).toEqual(['combat.start'])

    const repeated = await director.confirmProposal(
      turn.turnId,
      await game.getSnapshot()
    )
    expect(repeated.ok).toBe(true)
    expect(repeated.applied).toBe(0)
    expect(repeated.deduplicated).toBe(true)
    expect((await game.getSnapshot()).revision).toBe(1)
    expect(eventTypes(db, initial.sessionId)).toEqual(['combat.start'])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('valid trade.open waits for confirm, then opens the authored merchant exactly once', async () => {
    const fetchMock = installNetworkGuard()
    const { db, initial, game, director } = setup({ scenario: 'trade' })

    const turn = await director.handleTurn(
      { playerIntent: 'Захожу в лавку Мирты.' },
      await game.getSnapshot()
    )

    expect(turn.error).toBeUndefined()
    expect(turn.proposal?.status).toBe('pending')
    expect(turn.receipts[0]).toMatchObject({
      type: 'trade.open',
      status: 'pending',
      entityId: 'merchant-mirta'
    })
    expect((await game.getSnapshot()).trade).toBeNull()

    const confirmed = await director.confirmProposal(
      turn.turnId,
      await game.getSnapshot()
    )

    expect(confirmed.ok).toBe(true)
    expect(confirmed.applied).toBe(1)

    const opened = await game.getSnapshot()
    expect(opened.revision).toBe(1)
    expect(opened.trade?.merchant.merchantId).toBe('merchant-mirta')
    expect(opened.trade?.merchant.name).toBe('Мирта')
    expect(eventTypes(db, initial.sessionId)).toEqual(['trade.open'])

    const repeated = await director.confirmProposal(
      turn.turnId,
      await game.getSnapshot()
    )
    expect(repeated.applied).toBe(0)
    expect(eventTypes(db, initial.sessionId)).toEqual(['trade.open'])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('keeps the known P1 behavior: authored open + offer opens the window and rejects only the offer', async () => {
    const fetchMock = installNetworkGuard()
    const { game, director } = setup({ scenario: 'trade-open-offer' })

    const turn = await director.handleTurn(
      { playerIntent: 'Захожу в лавку Мирты.' },
      await game.getSnapshot()
    )

    expect(turn.error).toBeUndefined()
    expect(turn.proposal?.status).toBe('pending')
    expect(turn.receipts.map((receipt) => receipt.type)).toEqual([
      'trade.open',
      'trade.offer'
    ])

    const confirmed = await director.confirmProposal(
      turn.turnId,
      await game.getSnapshot()
    )

    // V0 does not implement the `trade.offer` follow-up (known P1). The card
    // must still succeed because the authored `trade.open` is valid.
    expect(confirmed.ok).toBe(true)
    expect(confirmed.applied).toBe(1)

    const opened = await game.getSnapshot()
    expect(opened.trade?.merchant.merchantId).toBe('merchant-mirta')

    const offerReceipt = confirmed.receipts.find(
      (receipt) => receipt.type === 'trade.offer'
    )
    expect(offerReceipt?.status).toBe('rejected')
    expect(offerReceipt?.code).toBeDefined()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
